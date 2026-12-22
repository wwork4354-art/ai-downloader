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

export function buildProxyDownloadUrl(url: string, filename: string): string {
  const safeName = sanitizeDownloadFilename(filename);
  return `/api/proxy-download?url=${encodeURIComponent(url)}&filename=${encodeURIComponent(safeName)}`;
}

/**
 * Triggers a genuine browser file save using a hidden <a download="filename.ext"> element.
 * Keeps `target="_blank"` off by default so Windows/Chrome/Edge save straight to the
 * Downloads folder instead of opening a new tab.
 */
export function triggerAnchorDownload(
  href: string,
  filename: string,
  openInNewTab = false
): void {
  const safeName = sanitizeDownloadFilename(filename);
  const a = document.createElement('a');
  a.href = href;
  a.download = safeName;
  if (openInNewTab) {
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
  }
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

  // If the file is very large (>300 MB), stream straight to Downloads instead of buffering RAM
  const cl = Number(res.headers.get('content-length') || 0);
  if (cl > MAX_BLOB_BYTES && (isSameOriginUrl(url) || isPcEngineDownloadUrl(url))) {
    await res.body?.cancel().catch(() => {});
    triggerAnchorDownload(url, safeName, false);
    return 'stream';
  }

  const blob = await res.blob();
  if (blob.size === 0) {
    return null;
  }

  // Double-check we didn't receive a tiny JSON error body disguised as a download
  if (ct.includes('application/json') && blob.size < 4096 && !/\.json$/i.test(safeName)) {
    return null;
  }

  const prev = savedBlobCache.get(jobId);
  if (prev) URL.revokeObjectURL(prev);

  const blobUrl = URL.createObjectURL(blob);
  savedBlobCache.set(jobId, blobUrl);
  triggerAnchorDownload(blobUrl, safeName, false);
  return 'blob';
}

export interface SaveJobOptions {
  blobUrlOverride?: string;
  backendAvailable?: boolean;
  /** When false (auto-completion), never pop open a fallback browser tab. */
  allowTabFallback?: boolean;
}

/**
 * Forces a real browser file download using Blob + URL.createObjectURL + <a download="filename.ext">
 * so every completed video, audio, image, or file actually downloads into the user's
 * PC Downloads folder.
 */
export async function saveJobToDevice(
  job: DownloadJob,
  options: SaveJobOptions = {}
): Promise<'blob' | 'server' | 'stream' | 'opened'> {
  const safeName = sanitizeDownloadFilename(job.filename, `${job.title || 'video'}.${job.container || 'mp4'}`);
  const cachedOrLiveBlob = options.blobUrlOverride || job.blobUrl || savedBlobCache.get(job.id);
  const backendAvailable = options.backendAvailable ?? true;
  const allowTabFallback = options.allowTabFallback ?? true;

  // 1. Instant save from live in-memory Blob URL (Turbo downloader / previous click)
  if (cachedOrLiveBlob) {
    triggerAnchorDownload(cachedOrLiveBlob, safeName, false);
    return 'blob';
  }

  const directTarget = job.resolvedUrl || job.url || '';
  const candidates: string[] = [];

  // 2. Server-managed completed job: fetch /api/downloads/:id/file directly into a Blob
  if (!job.localOnly) {
    candidates.push(`/api/downloads/${encodeURIComponent(job.id)}/file`);
  }

  // 3. Direct URL / PC Local Engine stream
  if (directTarget) {
    candidates.push(directTarget);
    // 4. Same-origin download proxy fallback (bypasses CORS blocks on social media CDNs)
    if (
      backendAvailable &&
      !isSameOriginUrl(directTarget) &&
      !isPcEngineDownloadUrl(directTarget)
    ) {
      candidates.push(buildProxyDownloadUrl(directTarget, safeName));
    }
  }

  for (const candidate of candidates) {
    try {
      const outcome = await fetchAsBlobAndDownload(candidate, job.id, safeName);
      if (outcome === 'blob' || outcome === 'stream') {
        return outcome;
      }
    } catch {
      // Try next candidate URL (e.g., CORS blocked direct CDN -> fall back to /api/proxy-download)
    }
  }

  // 5. Same-origin / PC Local Engine attachment fallback (when fetch failed transiently)
  if (!job.localOnly) {
    const serverFileUrl = `/api/downloads/${encodeURIComponent(job.id)}/file`;
    triggerAnchorDownload(serverFileUrl, safeName, false);
    return 'server';
  }

  if (directTarget && (isPcEngineDownloadUrl(directTarget) || isSameOriginUrl(directTarget))) {
    triggerAnchorDownload(directTarget, safeName, false);
    return 'stream';
  }

  if (directTarget && backendAvailable) {
    triggerAnchorDownload(buildProxyDownloadUrl(directTarget, safeName), safeName, false);
    return 'stream';
  }

  if (directTarget && allowTabFallback) {
    triggerAnchorDownload(directTarget, safeName, true);
    return 'opened';
  }

  throw new Error('Could not fetch file bytes to save to your Downloads folder.');
}
