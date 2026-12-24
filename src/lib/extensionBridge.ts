import type { FormatOption, ProbeResult } from '../types';
import { detectPlatformClient, extractYouTubeId } from './clientExtractor';

interface ExtOption {
  id: string;
  label: string;
  meta?: string;
  mode: 'video' | 'audio' | 'image';
  quality?: string;
  url: string;
  audioUrl?: string | null;
  fallbackProgressiveUrl?: string | null;
  container?: string;
  needsMux?: boolean;
  height?: number;
  sizeBytes?: number | null;
  instant?: boolean;
}

interface ExtProbeResponse {
  ok: boolean;
  videoId?: string;
  title?: string;
  author?: string;
  durationSec?: number | null;
  thumbnailUrl?: string | null;
  source?: string;
  videoOptions?: ExtOption[];
  audioOptions?: ExtOption[];
  error?: string;
}

let pendingSeq = 0;
const pendingCallbacks = new Map<string, (data: any) => void>();
let listenerAttached = false;
let extensionDetected = false;

function ensureListener() {
  if (listenerAttached || typeof window === 'undefined') return;
  listenerAttached = true;
  window.addEventListener('message', (event: MessageEvent) => {
    if (event.source !== window || event.origin !== window.location.origin) return;
    const msg = event.data;
    if (!msg || msg.source !== 'salman-jatt-ext') return;
    if (msg.type === 'READY') {
      extensionDetected = true;
      return;
    }
    if (msg.requestId && pendingCallbacks.has(msg.requestId)) {
      extensionDetected = true;
      const cb = pendingCallbacks.get(msg.requestId)!;
      pendingCallbacks.delete(msg.requestId);
      cb(msg);
    }
  });
}

function sendToExtension<T = any>(
  type: 'PING' | 'PROBE_MEDIA' | 'EXECUTE_DOWNLOAD',
  payload: Record<string, unknown>,
  timeoutMs = 8000
): Promise<T | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  ensureListener();
  const requestId = `sj-${Date.now()}-${++pendingSeq}`;
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => {
      pendingCallbacks.delete(requestId);
      resolve(null);
    }, timeoutMs);
    pendingCallbacks.set(requestId, (data) => {
      window.clearTimeout(timer);
      resolve(data as T);
    });
    try {
      window.postMessage(
        { source: 'salman-jatt-app', requestId, type, ...payload },
        window.location.origin
      );
    } catch {
      window.clearTimeout(timer);
      pendingCallbacks.delete(requestId);
      resolve(null);
    }
  });
}

export async function pingSalmanJattExtension(): Promise<boolean> {
  const res = await sendToExtension<{ ok?: boolean }>('PING', {}, 700);
  const ok = Boolean(res && res.ok);
  if (ok) extensionDetected = true;
  return ok;
}

export function isExtensionKnownReady(): boolean {
  return extensionDetected;
}

export async function probeViaExtension(rawUrl: string): Promise<ProbeResult | null> {
  const res = await sendToExtension<ExtProbeResponse>(
    'PROBE_MEDIA',
    { url: rawUrl, title: '' },
    10000
  );
  if (!res || !res.ok) return null;

  const platform = detectPlatformClient(rawUrl);
  const ytId = res.videoId || extractYouTubeId(rawUrl);
  const vOpts = Array.isArray(res.videoOptions) ? res.videoOptions : [];
  const aOpts = Array.isArray(res.audioOptions) ? res.audioOptions : [];
  if (vOpts.length === 0 && aOpts.length === 0) return null;

  const formats: FormatOption[] = [];
  for (const v of vOpts) {
    formats.push({
      id: v.id || (v.height ? `${v.height}p` : '1080p'),
      label: `${v.label}${v.needsMux ? ' + Audio' : ' (Instant)'}`,
      shortLabel: v.height ? `${v.height}p MP4` : v.label,
      category: 'video',
      container: v.container || 'mp4',
      resolution: v.height ? `${v.height}p` : undefined,
      sizeBytes: v.sizeBytes ?? null,
      sourceUrl: v.url,
      audioUrl: v.audioUrl || undefined,
      directMatch: true,
      needsTool: false,
    });
  }
  for (const a of aOpts) {
    formats.push({
      id: a.id === 'audio_mp3' ? 'audio_320' : a.id === 'audio_m4a' ? 'audio_128' : a.id,
      label: a.label,
      shortLabel: a.container === 'mp3' ? 'MP3' : (a.container || 'M4A').toUpperCase(),
      category: 'audio',
      container: a.container || 'm4a',
      sizeBytes: a.sizeBytes ?? null,
      sourceUrl: a.url,
      directMatch: true,
      needsTool: false,
    });
  }
  if (ytId) {
    formats.push({
      id: 'image_orig',
      label: 'HD Thumbnail (JPG)',
      shortLabel: 'Cover IMG',
      category: 'image',
      container: 'jpg',
      resolution: '1280×720',
      sourceUrl: `https://i.ytimg.com/vi/${ytId}/maxresdefault.jpg`,
      directMatch: true,
      needsTool: false,
    });
  }

  const title = res.title || `${platform.name} Video`;
  return {
    url: rawUrl,
    platform: platform.id,
    platformName: platform.name,
    title,
    author: res.author || platform.name,
    durationSec: res.durationSec ?? null,
    thumbnailUrl:
      res.thumbnailUrl || (ytId ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg` : null),
    category: 'video',
    isDirectMedia: true,
    supportsRanges: true,
    contentType: 'video/mp4',
    contentLength: vOpts[0]?.sizeBytes ?? null,
    suggestedFilename: `${title}.mp4`,
    formats,
    engineUsed: 'client',
    serverUsed: `IDM Extension (${res.source || 'direct'})`,
    extractionTrace: [`Salman Jatt Extension (${res.source || 'direct'}): connected`],
    canDownloadDirectly: true,
    note: 'Direct streams captured from your browser — downloads straight to PC with no extra tabs.',
  };
}

export async function downloadViaExtension(payload: {
  url: string;
  audioUrl?: string | null;
  title: string;
  category: 'video' | 'audio' | 'image' | 'file';
  container: string;
  formatId: string;
  needsMux?: boolean;
}): Promise<{ ok: boolean; message?: string } | null> {
  if (!extensionDetected) {
    const alive = await pingSalmanJattExtension();
    if (!alive) return null;
  }
  const res = await sendToExtension<{ ok?: boolean; message?: string }>(
    'EXECUTE_DOWNLOAD',
    {
      title: payload.title,
      option: {
        id: payload.formatId,
        label: payload.formatId,
        mode: payload.category === 'file' ? 'video' : payload.category,
        url: payload.url,
        audioUrl: payload.audioUrl || null,
        container: payload.container,
        needsMux: Boolean(
          payload.needsMux ||
            (payload.category === 'video' && payload.audioUrl) ||
            (payload.category === 'audio' && payload.container === 'mp3')
        ),
      },
    },
    180_000
  );
  if (!res) return null;
  return { ok: Boolean(res.ok), message: res.message };
}
