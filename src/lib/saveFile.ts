import type { DownloadJob } from '../types';

const MAX_BLOB_BYTES = 300 * 1024 * 1024; // 300 MB cap to avoid exhausting browser RAM
const savedBlobCache = new Map<string, string>();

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
 * Same-origin forced-download proxy URL (served by Express OR Cloudflare Pages Function).
 * Always responds with Content-Disposition: attachment and Content-Type: application/octet-stream
 * so Chrome/Edge save straight to the user's PC Downloads folder without opening a media player.
 */
export function buildForcedDownloadUrl(url: string, filename: string): string {
  const safeName = sanitizeDownloadFilename(filename, 'video.mp4');
  return `/api/download?url=${encodeURIComponent(url)}&filename=${encodeURIComponent(safeName)}`;
}

// Backwards-compatible alias
export const buildProxyDownloadUrl = buildForcedDownloadUrl;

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

function isSameOriginUrl(url: string): boolean {
  if (url.startsWith('/') || url.startsWith('blob:') || url.startsWith('data:')) {
    return true;
  }
  try {
    return new URL(url, window.location.origin).origin === window.location.origin;
  } catch {
    return false;
  }
}

function isPcEngineDownloadUrl(url: string): boolean {
  return url.startsWith('http://127.0.0.1:8765/stream');
}

function isHtmlFallback(contentType: string, filename: string): boolean {
  return contentType.includes('text/html') && !/\.html?$/i.test(filename);
}

async function fetchAsBlobAndDownload(
  url: string,
  jobId: string,
  safeName: string
): Promise<'blob' | 'stream' | null> {
  const res = await fetch(url, { method: 'GET', cache: 'no-store' });
  if (!res.ok && res.status !== 206) {
    return null;
  }

  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (isHtmlFallback(ct, safeName)) {
    return null;
  }

  // If the file is very large (>300 MB), stream straight via attachment URL instead of buffering RAM
  const cl = Number(res.headers.get('content-length') || 0);
  if (cl > MAX_BLOB_BYTES && (isSameOriginUrl(url) || isPcEngineDownloadUrl(url))) {
    await res.body?.cancel().catch(() => {});
    triggerAnchorDownload(url, safeName);
    return 'stream';
  }

  const blob = await res.blob();
  if (blob.size === 0) {
    return null;
  }

  if (ct.includes('application/json') && blob.size < 4096 && !/\.json$/i.test(safeName)) {
    return null;
  }

  const prev = savedBlobCache.get(jobId);
  if (prev) URL.revokeObjectURL(prev);

  const blobUrl = URL.createObjectURL(blob);
  savedBlobCache.set(jobId, blobUrl);
  triggerAnchorDownload(blobUrl, safeName);
  return 'blob';
}

export interface SaveJobOptions {
  blobUrlOverride?: string;
  backendAvailable?: boolean;
}

/**
 * IDM-style file saver: ALWAYS downloads directly to the user's PC Downloads folder
 * via Blob + URL.createObjectURL + hidden <a download> OR forced-attachment /api/download proxy.
 * NEVER opens a new tab or in-browser media player.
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

  // 2. Server-managed completed job: fetch /api/downloads/:id/file directly into a Blob
  if (!job.localOnly) {
    candidates.push(`/api/downloads/${encodeURIComponent(job.id)}/file`);
  }

  // 3. Same-origin / PC Local Engine stream first, then forced-attachment /api/download proxy
  if (directTarget) {
    if (isPcEngineDownloadUrl(directTarget) || isSameOriginUrl(directTarget)) {
      candidates.push(directTarget);
    } else {
      // Try /api/download (Express or Cloudflare Worker) FIRST so Content-Disposition: attachment
      // and Content-Type: application/octet-stream are guaranteed with zero CORS/player issues.
      candidates.push(buildForcedDownloadUrl(directTarget, safeName));
      candidates.push(directTarget);
    }
  }

  for (const candidate of candidates) {
    try {
      const outcome = await fetchAsBlobAndDownload(candidate, job.id, safeName);
      if (outcome === 'blob' || outcome === 'stream') {
        return outcome;
      }
    } catch {
      // Try next candidate
    }
  }

  // 4. Same-origin / PC Local Engine forced-attachment fallback (never opens a new tab)
  if (!job.localOnly) {
    triggerAnchorDownload(`/api/downloads/${encodeURIComponent(job.id)}/file`, safeName);
    return 'server';
  }

  if (directTarget && (isPcEngineDownloadUrl(directTarget) || isSameOriginUrl(directTarget))) {
    triggerAnchorDownload(directTarget, safeName);
    return 'stream';
  }

  if (directTarget) {
    // Still route through /api/download with hidden <a download> — NEVER target="_blank"
    triggerAnchorDownload(buildForcedDownloadUrl(directTarget, safeName), safeName);
    return 'stream';
  }

  throw new Error('No downloadable file URL is available for this item.');
}
