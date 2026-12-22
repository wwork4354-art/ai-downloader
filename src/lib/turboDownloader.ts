import type { DownloadJob, SegmentState, SpeedSample } from '../types';
import { buildProxyDownloadUrl, triggerAnchorDownload } from './saveFile';
import { isPcEngineStreamUrl } from './pcEngine';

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
  usedProxy: boolean;
  lastSampleBytes: number;
  lastSampleTime: number;
  sampleTimer: number | null;
  onUpdate: (job: DownloadJob) => void;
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

function finalizeBlob(session: TurboSession) {
  session.completed = true;
  stopSpeedSampler(session);
  const allChunks: Uint8Array[] = [];
  for (const seg of [...session.segments].sort((a, b) => a.index - b.index)) {
    for (const c of seg.chunks) allChunks.push(c);
  }
  const blob = new Blob(concatUint8Arrays(allChunks), {
    type: session.mimeType || 'application/octet-stream',
  });
  const existing = completedBlobUrls.get(session.job.id);
  if (existing) URL.revokeObjectURL(existing);
  const blobUrl = URL.createObjectURL(blob);
  completedBlobUrls.set(session.job.id, blobUrl);

  // Release raw chunk arrays to free RAM
  for (const seg of session.segments) {
    seg.chunks = [];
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

  // Automatically trigger real browser file save straight to PC Downloads folder
  triggerAnchorDownload(blobUrl, session.filename, false);
}

function canSwitchToProxy(session: TurboSession): boolean {
  if (!session.backendAvailable || session.usedProxy) return false;
  if (session.url.startsWith('/') || session.url.startsWith('blob:') || isPcEngineStreamUrl(session.url)) {
    return false;
  }
  try {
    return new URL(session.url, window.location.origin).origin !== window.location.origin;
  } catch {
    return false;
  }
}

function fallbackDirectBrowserDownload(session: TurboSession, reason: string) {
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
  // Surface non-blocking fallback note in UI toast via caller if needed
  console.info(`[Salman Jatt Turbo] ${reason} — falling back to direct browser download.`);
  emitUpdate(session);
  activeSessions.delete(session.job.id);
  // PC Local Engine & same-origin URLs include Content-Disposition: attachment so
  // direct anchor click saves straight to Downloads without opening a blank tab.
  let sameOrigin = session.url.startsWith('/');
  if (!sameOrigin) {
    try {
      sameOrigin = new URL(session.url, window.location.origin).origin === window.location.origin;
    } catch {
      sameOrigin = false;
    }
  }
  const canDirectAttach = sameOrigin || isPcEngineStreamUrl(session.url);
  triggerAnchorDownload(session.url, session.filename, !canDirectAttach);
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

    const ct = res.headers.get('content-type');
    if (ct && !session.mimeType) session.mimeType = ct;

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
      // Try a tiny byte-range probe to detect Range support even when HEAD is blocked
      try {
        const rCtrl = new AbortController();
        const rTimer = window.setTimeout(() => rCtrl.abort(), 5000);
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
        } else if (!rRes.ok) {
          if (canSwitchToProxy(session)) {
            session.usedProxy = true;
            session.url = buildProxyDownloadUrl(session.url, session.filename);
            session.segments = [];
            void runSession(session);
            return;
          }
          fallbackDirectBrowserDownload(session, `Probe status ${rRes.status}`);
          return;
        }
      } catch {
        // Cross-origin CORS blocked range/fetch -> retry same-origin proxy first so Blob download succeeds
        if (canSwitchToProxy(session)) {
          session.usedProxy = true;
          session.url = buildProxyDownloadUrl(session.url, session.filename);
          session.segments = [];
          void runSession(session);
          return;
        }
        fallbackDirectBrowserDownload(session, 'CORS blocked parallel fetch');
        return;
      }
    }

    if (session.paused || session.cancelled) return;

    session.totalBytes = totalBytes;
    session.supportsRanges = supportsRanges;
    session.mimeType = mimeType || 'application/octet-stream';

    if (supportsRanges && totalBytes > 0) {
      // Cap huge files (>150 MB) to avoid exhausting browser RAM in Blob mode
      if (totalBytes > 250 * 1024 * 1024) {
        fallbackDirectBrowserDownload(session, 'File >250MB streamed natively by browser');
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
    if (canSwitchToProxy(session)) {
      session.usedProxy = true;
      session.url = buildProxyDownloadUrl(session.url, session.filename);
      session.segments = [];
      session.job = { ...session.job, totalBytes: 0, downloadedBytes: 0, progress: 0 };
      void runSession(session);
      return;
    }
    fallbackDirectBrowserDownload(session, 'Server blocked range or CORS');
    return;
  }

  if (results.includes('error')) {
    stopSpeedSampler(session);
    session.job = {
      ...session.job,
      status: 'error',
      speedBps: 0,
      etaSec: null,
      errorMessage: 'Download interrupted. Click Retry to resume or open directly.',
    };
    emitUpdate(session);
    return;
  }

  finalizeBlob(session);
}

export function startTurboDownload(
  initialJob: DownloadJob,
  onUpdate: (job: DownloadJob) => void,
  backendAvailable = true
): void {
  const url = initialJob.resolvedUrl || initialJob.url;
  const session: TurboSession = {
    job: { ...initialJob, status: 'probing', localOnly: true },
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
    usedProxy: false,
    lastSampleBytes: 0,
    lastSampleTime: Date.now(),
    sampleTimer: null,
    onUpdate,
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
