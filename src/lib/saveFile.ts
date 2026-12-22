import type { DownloadJob } from '../types';

export function sanitizeDownloadFilename(name: string, fallback = 'salman-jatt-download'): string {
  const cleaned = (name || '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\.+$/, '');
  return (cleaned || fallback).slice(0, 180);
}

/**
 * Triggers a genuine browser file save using a hidden <a download="filename.ext"> element.
 * Keeps `target="_blank"` off by default so browsers save to the PC Downloads folder
 * instead of merely opening the media in a new tab.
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
  window.setTimeout(() => a.remove(), 1500);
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

/**
 * Forces a real browser file download for any completed DownloadJob so the file
 * lands in the user's PC Downloads folder.
 */
export async function saveJobToDevice(
  job: DownloadJob,
  blobUrlOverride?: string
): Promise<'blob' | 'server' | 'stream' | 'opened'> {
  const safeName = sanitizeDownloadFilename(job.filename);
  const activeBlobUrl = blobUrlOverride || job.blobUrl;

  // 1. Live in-memory Blob URL (Turbo downloader / converted files)
  if (activeBlobUrl) {
    triggerAnchorDownload(activeBlobUrl, safeName, false);
    return 'blob';
  }

  // 2. Backend-stored file (same-origin Express res.download with Content-Disposition: attachment)
  if (!job.localOnly) {
    const serverFileUrl = `/api/downloads/${encodeURIComponent(job.id)}/file`;
    triggerAnchorDownload(serverFileUrl, safeName, false);
    return 'server';
  }

  // 3. Direct PC Local Engine stream (sets Content-Disposition: attachment) or same-origin URL
  const targetUrl = job.resolvedUrl || job.url;
  if (!targetUrl) {
    throw new Error('No downloadable file URL is available for this item.');
  }

  if (isPcEngineDownloadUrl(targetUrl) || isSameOriginUrl(targetUrl)) {
    triggerAnchorDownload(targetUrl, safeName, false);
    return 'stream';
  }

  // 4. Cross-origin stream URL: fetch as Blob first so <a download> is honored by Chrome/Edge
  try {
    const res = await fetch(targetUrl, { method: 'GET' });
    if (res.ok) {
      const blob = await res.blob();
      const tempUrl = URL.createObjectURL(blob);
      triggerAnchorDownload(tempUrl, safeName, false);
      window.setTimeout(() => URL.revokeObjectURL(tempUrl), 60_000);
      return 'blob';
    }
  } catch {
    // CORS blocked reading the cross-origin response body — fall back to direct navigation
  }

  triggerAnchorDownload(targetUrl, safeName, true);
  return 'opened';
}
