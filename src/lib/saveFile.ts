import type { DownloadJob } from '../types';

const MAX_BLOB_BYTES = 300 * 1024 * 1024; // 300 MB cap to avoid exhausting browser RAM
export const MIN_VALID_MEDIA_BYTES = 100000; // > 100,000 bytes required for valid video/audio

const MEDIA_EXT_RE = /\.(mp4|mkv|webm|mov|avi|m4v|mp3|m4a|wav|ogg|flac|aac)$/i;
const BMFF_EXT_RE = /\.(mp4|m4a|mov|m4v)$/i;
const VALID_BMFF_BOXES = new Set(['ftyp', 'moov', 'mdat', 'free', 'wide', 'skip', 'styp']);
const INVALID_MEDIA_CT_RE =
  /^(text\/html|text\/plain|application\/json|application\/xml|text\/xml|application\/xhtml\+xml|application\/vnd\.apple\.mpegurl|application\/x-mpegurl|application\/dash\+xml)/i;

const savedBlobCache = new Map<string, string>();

/**
 * Public CORS proxy fallbacks used directly from the browser ONLY if a direct
 * cross-origin stream fetch is blocked by CORS headers (works on static Cloudflare sites
 * with zero backend /api/download route required).
 */
export function getCorsProxyCandidates(url: string): string[] {
  return [
    `https://corsproxy.io/?url=${encodeURIComponent(url)}`,
    `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(url)}`,
    `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`,
  ];
}

export function sanitizeDownloadFilename(name: string, fallback = 'video.mp4'): string {
  const cleaned = (name || '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\.+$/, '');
  return (cleaned || fallback).slice(0, 180);
}

export function ensureExtension(
  filename: string,
  category?: DownloadJob['category'],
  container?: string
): string {
  const safe = sanitizeDownloadFilename(filename);
  if (/\.[a-z0-9]{2,5}$/i.test(safe)) return safe;
  const fallbackExt =
    (container || '').replace(/[^a-z0-9]/gi, '').toLowerCase() ||
    (category === 'audio' ? 'mp3' : category === 'image' ? 'jpg' : category === 'file' ? 'bin' : 'mp4');
  return `${safe}.${fallbackExt}`;
}

export function revokeCachedBlobUrl(jobId: string): void {
  const url = savedBlobCache.get(jobId);
  if (url) {
    URL.revokeObjectURL(url);
    savedBlobCache.delete(jobId);
  }
}

export function clearCachedBlobUrls(jobIds: string[]): void {
  for (const id of jobIds) {
    revokeCachedBlobUrl(id);
  }
}

/**
 * Triggers a genuine hidden <a download="filename.ext"> file save.
 * NEVER sets target="_blank" so it never opens a new tab or inline media player.
 */
export function triggerAnchorDownload(href: string, filename: string): void {
  const safeName = sanitizeDownloadFilename(filename, 'video.mp4');
  const a = document.createElement('a');
  a.href = href;
  a.download = safeName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  window.setTimeout(() => a.remove(), 2500);
}

export function isSameOriginUrl(url: string): boolean {
  if (url.startsWith('/') || url.startsWith('blob:') || url.startsWith('data:')) {
    return true;
  }
  try {
    return new URL(url, window.location.origin).origin === window.location.origin;
  } catch {
    return false;
  }
}

export function isPcEngineDownloadUrl(url: string): boolean {
  return url.startsWith('http://127.0.0.1:8765/stream');
}

export function isMediaFilename(filename: string): boolean {
  return MEDIA_EXT_RE.test(filename || '');
}

export function isInvalidMediaContentType(contentType: string, filename: string): boolean {
  const ct = (contentType || '').toLowerCase().trim();
  if (!ct) return false;
  if (ct.includes('text/html') && !/\.html?$/i.test(filename)) return true;
  if (isMediaFilename(filename) && INVALID_MEDIA_CT_RE.test(ct)) return true;
  return false;
}

/**
 * Verifies that a fetched Blob is genuinely playable media (not text/html, JSON error text,
 * an HLS/DASH manifest, empty/tiny <= 100,000 bytes, or a corrupt MP4 container).
 * Returns null if valid, or a clear error message if invalid.
 */
export async function validateMediaBlob(
  blob: Blob,
  contentType: string,
  filename: string
): Promise<string | null> {
  if (blob.size === 0) {
    return 'Downloaded file is empty.';
  }

  const ct = (contentType || blob.type || '').toLowerCase().trim();
  const isMedia = isMediaFilename(filename);
  const isHtmlExt = /\.html?$/i.test(filename);
  const isJsonExt = /\.json$/i.test(filename);

  if (ct.includes('text/html') && !isHtmlExt) {
    return 'Server returned an HTML page instead of a playable media file.';
  }
  if (
    isMedia &&
    (ct.includes('application/vnd.apple.mpegurl') ||
      ct.includes('application/x-mpegurl') ||
      ct.includes('application/dash+xml'))
  ) {
    return 'Server returned a streaming playlist instead of a complete MP4/MP3 file.';
  }
  if (ct.includes('application/json') && !isJsonExt && (isMedia || blob.size < 8192)) {
    return 'Server returned a JSON error response instead of a media file.';
  }
  if (
    isMedia &&
    (ct.includes('text/plain') ||
      ct.includes('application/xml') ||
      ct.includes('text/xml') ||
      ct.includes('application/xhtml+xml'))
  ) {
    return 'Server returned a text/XML response instead of a playable media file.';
  }

  if (isMedia && blob.size <= MIN_VALID_MEDIA_BYTES) {
    return 'Downloaded media is too small (100,000 bytes or less) and would play blank in VLC. Try another quality or use the PC Local Engine (yt-dlp).';
  }

  // Sniff leading 64 bytes to catch disguised HTML/XML/JSON error pages and corrupt MP4 headers
  try {
    const slice = await blob.slice(0, 64).arrayBuffer();
    const bytes = new Uint8Array(slice);
    const headText = new TextDecoder('utf-8', { fatal: false }).decode(bytes).trimStart().toLowerCase();

    if (
      !isHtmlExt &&
      (headText.startsWith('<!doctype') ||
        headText.startsWith('<html') ||
        headText.startsWith('<?xml') ||
        headText.startsWith('<error'))
    ) {
      return 'Downloaded file contains an HTML/XML error page instead of playable media.';
    }
    if (isMedia && (headText.startsWith('{') || headText.startsWith('[') || headText.startsWith('#extm3u'))) {
      return 'Downloaded file contains error text or a playlist instead of playable media.';
    }

    if (BMFF_EXT_RE.test(filename) && bytes.length >= 8) {
      const box = String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7]);
      if (!VALID_BMFF_BOXES.has(box)) {
        return 'Downloaded file is not a valid MP4/M4A video container. Try another quality or use the PC Local Engine (yt-dlp).';
      }
    }
  } catch {
    // Ignore slice read failures; Content-Type & size checks already passed
  }

  return null;
}

type FetchOutcome =
  | { status: 'blob' | 'stream' }
  | { status: 'invalid'; error: string }
  | { status: 'retry' };

async function fetchAsBlobAndDownload(
  url: string,
  cacheKey: string,
  safeName: string
): Promise<FetchOutcome> {
  const res = await fetch(url, { method: 'GET', cache: 'no-store' });
  if (!res.ok && res.status !== 206) {
    if (isPcEngineDownloadUrl(url)) {
      try {
        const errJson = await res.json();
        if (errJson && typeof errJson.error === 'string' && errJson.error.trim()) {
          return { status: 'invalid', error: errJson.error.trim() };
        }
      } catch {
        return { status: 'invalid', error: `PC Local Engine returned HTTP ${res.status}.` };
      }
    }
    return { status: 'retry' };
  }

  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (isInvalidMediaContentType(ct, safeName)) {
    await res.body?.cancel().catch(() => {});
    return {
      status: 'invalid',
      error: 'Server returned an HTML or non-media response instead of a playable file.',
    };
  }

  const cl = Number(res.headers.get('content-length') || 0);
  if (isMediaFilename(safeName) && res.status === 200 && cl > 0 && cl <= MIN_VALID_MEDIA_BYTES) {
    await res.body?.cancel().catch(() => {});
    return {
      status: 'invalid',
      error: 'Downloaded media is too small (100,000 bytes or less) and would play blank in VLC. Try another quality or use the PC Local Engine (yt-dlp).',
    };
  }

  // If the file is very large (>300 MB) on localhost PC Engine / Express backend, stream directly
  if (cl > MAX_BLOB_BYTES && (isSameOriginUrl(url) || isPcEngineDownloadUrl(url))) {
    await res.body?.cancel().catch(() => {});
    triggerAnchorDownload(url, safeName);
    return { status: 'stream' };
  }

  const blob = await res.blob();
  const validationError = await validateMediaBlob(blob, ct, safeName);
  if (validationError) {
    return { status: 'invalid', error: validationError };
  }

  const prev = savedBlobCache.get(cacheKey);
  if (prev) URL.revokeObjectURL(prev);

  const blobUrl = URL.createObjectURL(blob);
  savedBlobCache.set(cacheKey, blobUrl);
  triggerAnchorDownload(blobUrl, safeName);
  return { status: 'blob' };
}

/**
 * Directly fetches a progressive stream URL in the browser (falling back to public
 * CORS proxies only if the CDN blocks browser CORS), verifies blob.size > 100,000 bytes,
 * non-HTML Content-Type, and MP4 container headers, then saves via
 * URL.createObjectURL(blob) + hidden <a download="video.mp4">.
 */
export async function fetchDirectStreamAndSave(
  directUrl: string,
  filename: string,
  cacheKey = `direct-${Date.now()}`
): Promise<'blob' | 'stream'> {
  const safeName = sanitizeDownloadFilename(filename, 'video.mp4');
  const candidates: string[] = [directUrl];
  if (!isSameOriginUrl(directUrl) && !isPcEngineDownloadUrl(directUrl)) {
    candidates.push(...getCorsProxyCandidates(directUrl));
  }

  let lastInvalidError: string | null = null;
  for (const candidate of candidates) {
    try {
      const outcome = await fetchAsBlobAndDownload(candidate, cacheKey, safeName);
      if (outcome.status === 'blob' || outcome.status === 'stream') {
        return outcome.status;
      }
      if (outcome.status === 'invalid') {
        lastInvalidError = outcome.error;
      }
    } catch {
      // Try next CORS proxy candidate
    }
  }

  if (lastInvalidError) {
    throw new Error(lastInvalidError);
  }
  throw new Error(
    'Could not fetch a playable MP4 stream directly (blocked by CORS or expired link). Try another quality or use the PC Local Engine (yt-dlp).'
  );
}

export interface SaveJobOptions {
  blobUrlOverride?: string;
  backendAvailable?: boolean;
}

/**
 * Static-Cloudflare-compatible file saver:
 * 1. Saves instantly from cached/live in-memory Blob URL.
 * 2. Tries local Express backend file route if running with backendAvailable.
 * 3. Fetches the direct progressive stream URL directly in the browser (with public CORS
 *    proxy fallback if needed), verifies blob.size > 100,000 bytes & not text/html & MP4 header,
 *    then triggers URL.createObjectURL + hidden <a download="video.mp4">.
 * NEVER calls /api/download and NEVER opens a new tab or inline media player.
 */
export async function saveJobToDevice(
  job: DownloadJob,
  options: SaveJobOptions = {}
): Promise<'blob' | 'server' | 'stream'> {
  const safeName = ensureExtension(job.filename || job.title || 'video', job.category, job.container);
  const cachedOrLiveBlob = options.blobUrlOverride || job.blobUrl || savedBlobCache.get(job.id);

  // 1. Instant save from live in-memory Blob URL
  if (cachedOrLiveBlob) {
    triggerAnchorDownload(cachedOrLiveBlob, safeName);
    return 'blob';
  }

  const directTarget = job.resolvedUrl || job.url || '';
  const candidates: string[] = [];

  // 2. Server-managed completed job (only when local Express backend is active)
  if (!job.localOnly && options.backendAvailable !== false) {
    candidates.push(`/api/downloads/${encodeURIComponent(job.id)}/file`);
  }

  // 3. Direct browser fetch FIRST, then public CORS proxy fallbacks (no /api/download needed)
  if (directTarget) {
    candidates.push(directTarget);
    if (!isSameOriginUrl(directTarget) && !isPcEngineDownloadUrl(directTarget)) {
      candidates.push(...getCorsProxyCandidates(directTarget));
    }
  }

  let lastInvalidError: string | null = null;
  for (const candidate of candidates) {
    try {
      const outcome = await fetchAsBlobAndDownload(candidate, job.id, safeName);
      if (outcome.status === 'blob' || outcome.status === 'stream') {
        return outcome.status;
      }
      if (outcome.status === 'invalid') {
        lastInvalidError = outcome.error;
      }
    } catch {
      // Try next candidate (e.g., CORS proxy fallback)
    }
  }

  if (lastInvalidError) {
    throw new Error(lastInvalidError);
  }

  // 4. Local Express / PC Local Engine direct attachment fallback only (never /api/download)
  if (!job.localOnly && options.backendAvailable !== false) {
    triggerAnchorDownload(`/api/downloads/${encodeURIComponent(job.id)}/file`, safeName);
    return 'server';
  }

  if (directTarget && (isPcEngineDownloadUrl(directTarget) || isSameOriginUrl(directTarget))) {
    triggerAnchorDownload(directTarget, safeName);
    return 'stream';
  }

  throw new Error(
    'Unable to download this stream in the browser (CORS blocked or stream expired). Try another quality or use the PC Local Engine (yt-dlp).'
  );
}
