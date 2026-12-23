import type { DownloadJob, SegmentState, SpeedSample } from '../types';
import {
  MIN_VALID_MEDIA_BYTES,
  getCorsProxyCandidates,
  isInvalidMediaContentType,
  isMediaFilename,
  isSameOriginUrl,
  triggerAnchorDownload,
  validateMediaBlob,
} from './saveFile';
import { buildMirrorUrl, isYouTubeUrl } from './youtubeMirror';

interface TurboSegmentBuffer {
  index: number;
  start: number;
  end: number; // inclusive; -1 means open-ended single stream
  downloaded: number;
  chunks: Uint8Array[];
  status: SegmentState['status'];
  speedBps: number;
}

interface TurboSession {
  job: DownloadJob;
  originalUrl: string;
  url: string;
  filename: string;
  mimeType: string;
  connections: number;
  totalBytes: number;
  supportsRanges: boolean;
  segments: TurboSegmentBuffer[];
  controllers: AbortController[];
  paused: boolean;
  cancelled: boolean;
  completed: boolean;
  backendAvailable: boolean;
  proxyCandidates: string[];
  proxyIndex: number;
  lastSampleBytes: number;
  lastSampleTime: number;
  sampleTimer: number | null;
  onUpdate: (job: DownloadJob) => void;
  onMirrorFallback?: (job: DownloadJob) => void;
}

const activeSessions = new Map<string, TurboSession>();
const completedBlobUrls = new Map<string, string>();

export function getTurboBlobUrl(jobId: string): string | undefined {
  return completedBlobUrls.get(jobId);
}

function buildSnapshot(session: TurboSession): DownloadJob {
  const downloadedBytes = session.segments.reduce((sum, s) => sum + s.downloaded, 0);
  const totalBytes = session.totalBytes > 0 ? session.totalBytes : Math.max(downloadedBytes, session.job.totalBytes);
  const progress =
    session.completed
      ? 100
      : session.totalBytes > 0
      ? Math.min(99.9, (downloadedBytes / session.totalBytes) * 100)
      : downloadedBytes > 0
      ? Math.min(95, (downloadedBytes / (downloadedBytes + 1024 * 1024)) * 100)
      : 0;

  const speedBps = session.job.speedBps;
  const remaining = session.totalBytes > 0 ? Math.max(0, session.totalBytes - downloadedBytes) : 0;
  const etaSec =
    session.completed
      ? 0
      : speedBps > 0 && remaining > 0
      ? Math.ceil(remaining / speedBps)
      : null;

  return {
    ...session.job,
    totalBytes,
    downloadedBytes,
    progress,
    speedBps,
    etaSec,
    resumable: session.supportsRanges,
    segments: session.segments.map((s) => ({
      index: s.index,
      start: s.start,
      end: s.end >= 0 ? s.end : downloadedBytes,
      downloaded: s.downloaded,
      status: s.status,
      speedBps: s.speedBps,
    })),
    updatedAt: Date.now(),
  };
}

function emitUpdate(session: TurboSession) {
  if (session.cancelled) return;
  const snap = buildSnapshot(session);
  session.job = snap;
  session.onUpdate(snap);
}

function startSpeedSampler(session: TurboSession) {
  stopSpeedSampler(session);
  session.lastSampleTime = Date.now();
  session.lastSampleBytes = session.segments.reduce((sum, s) => sum + s.downloaded, 0);
  session.sampleTimer = window.setInterval(() => {
    if (session.paused || session.cancelled || session.completed) return;
    const now = Date.now();
    const dt = Math.max(0.2, (now - session.lastSampleTime) / 1000);
    const totalDownloaded = session.segments.reduce((sum, s) => sum + s.downloaded, 0);
    const delta = Math.max(0, totalDownloaded - session.lastSampleBytes);
    const instantBps = Math.round(delta / dt);
    session.lastSampleTime = now;
    session.lastSampleBytes = totalDownloaded;

    const history: SpeedSample[] = [
      ...session.job.speedHistory.slice(-29),
      { t: now, bps: instantBps },
    ];
    session.job = {
      ...session.job,
      speedBps: instantBps,
      speedHistory: history,
    };
    emitUpdate(session);
  }, 500);
}

function stopSpeedSampler(session: TurboSession) {
  if (session.sampleTimer !== null) {
    window.clearInterval(session.sampleTimer);
    session.sampleTimer = null;
  }
}

function concatUint8Arrays(chunks: Uint8Array[]): BlobPart[] {
  return chunks.map((chunk) => {
    // Ensure a standalone ArrayBuffer slice to satisfy BlobPart typing cleanly
    const copy = new Uint8Array(chunk.byteLength);
    copy.set(chunk);
    return copy.buffer;
  });
}

function failSession(session: TurboSession, message: string) {
  stopSpeedSampler(session);
  session.controllers.forEach((c) => c.abort());
  session.controllers = [];
  for (const seg of session.segments) {
    seg.chunks = [];
    seg.status = 'error';
    seg.speedBps = 0;
  }

  // Never show a red stream error on YouTube — hand off cleanly to SaveFrom Fast HD Mirror
  if (
    session.onMirrorFallback &&
    isYouTubeUrl(session.job.url, session.job.platform) &&
    session.job.category !== 'image' &&
    session.job.category !== 'file'
  ) {
    const mirrorUrl = buildMirrorUrl(session.job.url, 'savefrom');
    const mirrorJob: DownloadJob = {
      ...session.job,
      status: 'completed',
      progress: 100,
      speedBps: 0,
      etaSec: 0,
      completedAt: Date.now(),
      hasOutputFile: false,
      blobUrl: undefined,
      errorMessage: null,
      openedInMirror: true,
      mirrorUrl,
      segments: [],
    };
    session.completed = true;
    session.job = mirrorJob;
    activeSessions.delete(session.job.id);
    session.onMirrorFallback(mirrorJob);
    return;
  }

  session.completed = false;
  session.job = {
    ...session.job,
    status: 'error',
    speedBps: 0,
    etaSec: null,
    hasOutputFile: false,
    blobUrl: undefined,
    errorMessage: message,
  };
  emitUpdate(session);
  activeSessions.delete(session.job.id);
}

async function finalizeBlob(session: TurboSession): Promise<void> {
  stopSpeedSampler(session);
  const allChunks: Uint8Array[] = [];
  for (const seg of [...session.segments].sort((a, b) => a.index - b.index)) {
    for (const c of seg.chunks) allChunks.push(c);
  }
  const effectiveMime = session.mimeType || 'application/octet-stream';
  const blob = new Blob(concatUint8Arrays(allChunks), {
    type: effectiveMime,
  });

  // Release raw chunk arrays immediately to free RAM
  for (const seg of session.segments) {
    seg.chunks = [];
  }

  const validationError = await validateMediaBlob(blob, effectiveMime, session.filename);
  if (session.cancelled) return;
  if (validationError) {
    if (switchToNextCorsProxy(session, validationError)) {
      return;
    }
    failSession(session, validationError);
    return;
  }

  session.completed = true;
  const existing = completedBlobUrls.get(session.job.id);
  if (existing) URL.revokeObjectURL(existing);
  const blobUrl = URL.createObjectURL(blob);
  completedBlobUrls.set(session.job.id, blobUrl);

  for (const seg of session.segments) {
    seg.status = 'complete';
    seg.speedBps = 0;
  }

  const downloadedBytes = blob.size;
  session.job = {
    ...session.job,
    status: 'completed',
    totalBytes: downloadedBytes,
    downloadedBytes,
    progress: 100,
    speedBps: 0,
    etaSec: 0,
    completedAt: Date.now(),
    hasOutputFile: true,
    blobUrl,
    errorMessage: null,
  };
  emitUpdate(session);
  activeSessions.delete(session.job.id);

  // Automatically trigger real hidden <a download> save straight to PC Downloads folder
  triggerAnchorDownload(blobUrl, session.filename);
}

function switchToNextCorsProxy(session: TurboSession, reason: string): boolean {
  const nextIdx = session.proxyIndex + 1;
  if (nextIdx >= session.proxyCandidates.length) return false;
  session.proxyIndex = nextIdx;
  session.url = session.proxyCandidates[nextIdx];
  session.segments = [];
  session.mimeType = 'application/octet-stream';
  session.totalBytes = 0;
  session.supportsRanges = false;
  session.job = {
    ...session.job,
    totalBytes: 0,
    downloadedBytes: 0,
    progress: 0,
    speedBps: 0,
    errorMessage: null,
  };
  console.info(`[Salman Jatt Turbo] ${reason} — retrying via CORS proxy fallback #${nextIdx + 1}.`);
  void runSession(session);
  return true;
}

function shouldFastMirrorYouTube(session: TurboSession): boolean {
  return Boolean(
    session.onMirrorFallback &&
      isYouTubeUrl(session.job.url, session.job.platform) &&
      session.job.category !== 'image' &&
      session.job.category !== 'file'
  );
}

function handleDirectFallbackOrFail(session: TurboSession, reason: string) {
  if (shouldFastMirrorYouTube(session)) {
    failSession(session, reason);
    return;
  }
  if (switchToNextCorsProxy(session, reason)) return;

  // Only allow direct native anchor stream for same-origin Express backend URLs
  if (isSameOriginUrl(session.originalUrl)) {
    stopSpeedSampler(session);
    session.controllers.forEach((c) => c.abort());
    session.controllers = [];
    session.completed = true;
    session.job = {
      ...session.job,
      status: 'completed',
      progress: 100,
      speedBps: 0,
      etaSec: 0,
      resumable: false,
      completedAt: Date.now(),
      hasOutputFile: true,
      errorMessage: null,
      segments: [],
    };
    emitUpdate(session);
    activeSessions.delete(session.job.id);
    triggerAnchorDownload(session.originalUrl, session.filename);
    return;
  }

  failSession(
    session,
    'Could not download directly. Try another quality or retry.'
  );
}

async function fetchSegment(session: TurboSession, seg: TurboSegmentBuffer): Promise<'done' | 'paused' | 'cors' | 'error'> {
  if (seg.end >= 0 && seg.downloaded >= seg.end - seg.start + 1) {
    seg.status = 'complete';
    seg.speedBps = 0;
    return 'done';
  }

  const controller = new AbortController();
  session.controllers.push(controller);
  seg.status = 'receiving';
  const startByte = seg.start + seg.downloaded;
  const headers: Record<string, string> = {};
  if (session.supportsRanges && seg.end >= 0) {
    headers.Range = `bytes=${startByte}-${seg.end}`;
  }

  let segLastTime = Date.now();
  let segLastBytes = seg.downloaded;

  try {
    const res = await fetch(session.url, {
      method: 'GET',
      headers,
      signal: controller.signal,
    });

    if (!res.ok) {
      if (res.status === 416) {
        seg.status = 'complete';
        return 'done';
      }
      seg.status = 'error';
      return 'error';
    }

    // If server ignored Range and returned full 200 on a multi-segment probe, handle cleanly
    if (session.supportsRanges && seg.end >= 0 && res.status === 200) {
      return 'cors';
    }

    const ct = res.headers.get('content-type') || '';
    if (ct) {
      session.mimeType = ct;
      if (isInvalidMediaContentType(ct, session.filename)) {
        await res.body?.cancel().catch(() => {});
        seg.status = 'error';
        session.job.errorMessage = 'Server returned an HTML or non-media response instead of a playable file.';
        return 'error';
      }
    }

    if (!res.body) {
      const buf = new Uint8Array(await res.arrayBuffer());
      seg.chunks.push(buf);
      seg.downloaded += buf.byteLength;
      seg.status = 'complete';
      seg.speedBps = 0;
      return 'done';
    }

    const reader = res.body.getReader();
    while (true) {
      if (session.paused || session.cancelled) {
        await reader.cancel().catch(() => {});
        seg.status = 'paused';
        seg.speedBps = 0;
        return 'paused';
      }
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        seg.chunks.push(value);
        seg.downloaded += value.byteLength;
        const now = Date.now();
        const dt = (now - segLastTime) / 1000;
        if (dt >= 0.35) {
          seg.speedBps = Math.round((seg.downloaded - segLastBytes) / dt);
          segLastBytes = seg.downloaded;
          segLastTime = now;
        }
      }
    }

    seg.status = 'complete';
    seg.speedBps = 0;
    return 'done';
  } catch (err: any) {
    if (controller.signal.aborted || session.paused || session.cancelled) {
      seg.status = 'paused';
      seg.speedBps = 0;
      return 'paused';
    }
    seg.status = 'error';
    seg.speedBps = 0;
    if (err instanceof TypeError) {
      return 'cors';
    }
    return 'error';
  } finally {
    session.controllers = session.controllers.filter((c) => c !== controller);
  }
}

async function runSession(session: TurboSession): Promise<void> {
  session.paused = false;
  session.controllers = [];
  session.job = {
    ...session.job,
    status: session.segments.length === 0 ? 'probing' : 'downloading',
    errorMessage: null,
  };
  emitUpdate(session);

    // Probe headers once on initial start
  if (session.segments.length === 0) {
    let supportsRanges = false;
    let totalBytes = session.totalBytes;
    let mimeType = session.mimeType;

    try {
      const headCtrl = new AbortController();
      const headTimer = window.setTimeout(() => headCtrl.abort(), 5000);
      const headRes = await fetch(session.url, { method: 'HEAD', signal: headCtrl.signal });
      window.clearTimeout(headTimer);

      if (headRes.ok) {
        const cl = headRes.headers.get('content-length');
        if (cl && /^\d+$/.test(cl)) totalBytes = Number(cl);
        const ar = (headRes.headers.get('accept-ranges') || '').toLowerCase();
        supportsRanges = ar.includes('bytes') && totalBytes >= 256 * 1024;
        const ct = headRes.headers.get('content-type');
        if (ct) mimeType = ct;
      }
    } catch {
      // HEAD blocked or CORS-restricted: skip Range preflight on proxies and try a plain single GET stream first
      supportsRanges = false;
      try {
        const rCtrl = new AbortController();
        const rTimer = window.setTimeout(() => rCtrl.abort(), 4500);
        const rRes = await fetch(session.url, {
          method: 'GET',
          headers: { Range: 'bytes=0-0' },
          signal: rCtrl.signal,
        });
        window.clearTimeout(rTimer);
        if (rRes.status === 206) {
          const cr = rRes.headers.get('content-range') || '';
          const totalMatch = cr.match(/\/(\d+)$/);
          if (totalMatch) {
            totalBytes = Number(totalMatch[1]);
            supportsRanges = totalBytes >= 256 * 1024;
          }
          const ct = rRes.headers.get('content-type');
          if (ct) mimeType = ct;
          await rRes.body?.cancel().catch(() => {});
        } else if (rRes.ok) {
          const ct = rRes.headers.get('content-type');
          if (ct) mimeType = ct;
          const cl = rRes.headers.get('content-length');
          if (cl && /^\d+$/.test(cl)) totalBytes = Number(cl);
          await rRes.body?.cancel().catch(() => {});
        }
      } catch {
        // Preflighted Range header rejected — continue into plain single-stream GET (no custom headers)
        supportsRanges = false;
      }
    }

    if (session.paused || session.cancelled) return;

    if (mimeType && isInvalidMediaContentType(mimeType, session.filename)) {
      handleDirectFallbackOrFail(session, 'Server returned HTML or non-media Content-Type');
      return;
    }
    if (isMediaFilename(session.filename) && totalBytes > 0 && totalBytes <= MIN_VALID_MEDIA_BYTES) {
      handleDirectFallbackOrFail(session, 'Media file is too small (<= 100,000 bytes)');
      return;
    }

    session.totalBytes = totalBytes;
    session.supportsRanges = supportsRanges;
    session.mimeType = mimeType || 'application/octet-stream';

    if (supportsRanges && totalBytes > 0) {
      // Cap huge files (>250 MB) to avoid exhausting browser RAM in Blob mode
      if (totalBytes > 250 * 1024 * 1024) {
        if (isSameOriginUrl(session.originalUrl)) {
          handleDirectFallbackOrFail(session, 'File >250MB streamed natively by browser');
          return;
        }
        failSession(session, 'File is over 250 MB for in-browser buffering.');
        return;
      }
      const count = Math.min(session.connections, 16, Math.max(2, Math.ceil(totalBytes / (512 * 1024))));
      const chunkSize = Math.floor(totalBytes / count);
      session.segments = Array.from({ length: count }, (_, i) => ({
        index: i,
        start: i * chunkSize,
        end: i === count - 1 ? totalBytes - 1 : (i + 1) * chunkSize - 1,
        downloaded: 0,
        chunks: [],
        status: 'idle',
        speedBps: 0,
      }));
    } else {
      session.segments = [
        {
          index: 0,
          start: 0,
          end: totalBytes > 0 ? totalBytes - 1 : -1,
          downloaded: 0,
          chunks: [],
          status: 'idle',
          speedBps: 0,
        },
      ];
    }
  }

  session.job = {
    ...session.job,
    status: 'downloading',
    connections: session.segments.length,
    resumable: session.supportsRanges,
  };
  startSpeedSampler(session);
  emitUpdate(session);

  const pending = session.segments.filter((s) => s.status !== 'complete');
  const results = await Promise.all(pending.map((seg) => fetchSegment(session, seg)));

  if (session.cancelled) return;
  if (session.paused || results.includes('paused')) {
    stopSpeedSampler(session);
    session.job = {
      ...session.job,
      status: 'paused',
      speedBps: 0,
      etaSec: null,
    };
    emitUpdate(session);
    return;
  }

  if (results.includes('cors')) {
    handleDirectFallbackOrFail(session, 'Server blocked range or CORS');
    return;
  }

  if (results.includes('error')) {
    if (shouldFastMirrorYouTube(session)) {
      failSession(session, session.job.errorMessage || 'Stream blocked by CORS');
      return;
    }
    if (switchToNextCorsProxy(session, session.job.errorMessage || 'Stream fetch failed')) {
      return;
    }
    failSession(
      session,
      session.job.errorMessage || 'Download interrupted. Click Retry or try another quality.'
    );
    return;
  }

  await finalizeBlob(session);
}

export function startTurboDownload(
  initialJob: DownloadJob,
  onUpdate: (job: DownloadJob) => void,
  backendAvailable = true,
  onMirrorFallback?: (job: DownloadJob) => void
): void {
  const url = initialJob.resolvedUrl || initialJob.url;
  const proxyCandidates = isSameOriginUrl(url) ? [] : getCorsProxyCandidates(url);
  const session: TurboSession = {
    job: { ...initialJob, status: 'probing', localOnly: true },
    originalUrl: url,
    url,
    filename: initialJob.filename,
    mimeType: initialJob.mimeType || 'application/octet-stream',
    connections: Math.min(16, Math.max(1, initialJob.connections || 8)),
    totalBytes: initialJob.totalBytes || 0,
    supportsRanges: false,
    segments: [],
    controllers: [],
    paused: false,
    cancelled: false,
    completed: false,
    backendAvailable,
    proxyCandidates,
    proxyIndex: -1,
    lastSampleBytes: 0,
    lastSampleTime: Date.now(),
    sampleTimer: null,
    onUpdate,
    onMirrorFallback,
  };
  activeSessions.set(initialJob.id, session);
  void runSession(session);
}

export function pauseTurboDownload(jobId: string): boolean {
  const session = activeSessions.get(jobId);
  if (!session) return false;
  session.paused = true;
  stopSpeedSampler(session);
  for (const c of session.controllers) c.abort();
  session.controllers = [];
  for (const s of session.segments) {
    if (s.status === 'receiving') {
      s.status = 'paused';
      s.speedBps = 0;
    }
  }
  session.job = {
    ...session.job,
    status: 'paused',
    speedBps: 0,
    etaSec: null,
  };
  emitUpdate(session);
  return true;
}

export function resumeTurboDownload(jobId: string): boolean {
  const session = activeSessions.get(jobId);
  if (!session || session.completed) return false;
  if (!session.paused && session.job.status === 'downloading') return true;
  void runSession(session);
  return true;
}

export function cancelTurboDownload(jobId: string): void {
  const session = activeSessions.get(jobId);
  if (session) {
    session.cancelled = true;
    stopSpeedSampler(session);
    for (const c of session.controllers) c.abort();
    activeSessions.delete(jobId);
  }
  const blobUrl = completedBlobUrls.get(jobId);
  if (blobUrl) {
    URL.revokeObjectURL(blobUrl);
    completedBlobUrls.delete(jobId);
  }
}

export function pauseAllTurboDownloads(): void {
  for (const id of activeSessions.keys()) {
    pauseTurboDownload(id);
  }
}

export function resumeAllTurboDownloads(): void {
  for (const [id, session] of activeSessions.entries()) {
    if (session.paused || session.job.status === 'error') {
      resumeTurboDownload(id);
    }
  }
}

export function hasActiveTurboSession(jobId: string): boolean {
  return activeSessions.has(jobId);
}
