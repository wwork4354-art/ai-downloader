import type { PlatformId } from '../types';

export const FAST_HD_MIRROR_BADGE = 'Opened in Cobalt';
export const COBALT_WEB_URL = 'https://cobalt.tools/';
export const SSYOUTUBE_WEB_URL = 'https://ssyoutube.com/';
export const Y2MATE_WEB_URL = 'https://y2mate.nu/';
export const MIRROR_COPY_TOAST = 'Link copied! Paste in the new tab to download MP4/MP3';

export type MirrorProvider = 'cobalt' | 'ssyoutube' | 'y2mate';

const DIRECT_FILE_EXT_RE =
  /\.(mp4|mp3|pdf|zip|m4a|webm|mov|wav|ogg|flac|aac|mkv|rar|7z|iso|dmg|apk|exe|msi|tar|gz|csv|json|xml|txt|doc|docx|xls|xlsx|ppt|pptx|png|jpe?g|webp|gif|svg)(\?|#|$)/i;

export function isYouTubeUrl(url: string, platform?: PlatformId): boolean {
  if (platform === 'youtube') return true;
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host === 'youtu.be' || host.endsWith('.youtu.be') || host.includes('youtube.com');
  } catch {
    return /youtube\.com|youtu\.be/i.test(url || '');
  }
}

/**
 * Returns true when the URL is already a direct downloadable file
 * (.mp4, .mp3, .pdf, .zip, etc.) or an Internet Archive (archive.org) direct download URL.
 */
export function isDirectDownloadUrl(rawUrl: string): boolean {
  const trimmed = (rawUrl || '').trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    const path = parsed.pathname;
    if (DIRECT_FILE_EXT_RE.test(path)) return true;
    if (
      (host === 'archive.org' || host.endsWith('.archive.org')) &&
      (/^\/(download|serve|compress)\//i.test(path) || DIRECT_FILE_EXT_RE.test(path))
    ) {
      return true;
    }
    return false;
  } catch {
    return DIRECT_FILE_EXT_RE.test(trimmed);
  }
}

export function deriveFilenameFromUrl(rawUrl: string, fallback = 'download.mp4'): string {
  try {
    const parsed = new URL(rawUrl);
    const lastSeg = decodeURIComponent(parsed.pathname.split('/').filter(Boolean).pop() || '');
    const cleaned = lastSeg
      .replace(/[<>:"/\\|?*\x00-\x1f]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (cleaned && /\.[a-z0-9]{2,5}$/i.test(cleaned)) {
      return cleaned.slice(0, 180);
    }
  } catch {
    // Ignore malformed URLs
  }
  return fallback;
}

export function buildSsYouTubeUrl(rawUrl: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!/^https?:\/\//i.test(trimmed)) return SSYOUTUBE_WEB_URL;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (host === 'youtu.be' || host.endsWith('.youtu.be')) {
      const videoId = parsed.pathname.replace(/^\/+/, '').split('/')[0];
      if (videoId) {
        return `https://ssyoutube.com/watch?v=${encodeURIComponent(videoId)}`;
      }
      return SSYOUTUBE_WEB_URL;
    }
    if (host.includes('youtube.com')) {
      return `https://ssyoutube.com${parsed.pathname}${parsed.search}`;
    }
  } catch {
    // Fallback below
  }
  return SSYOUTUBE_WEB_URL;
}

export function buildMirrorUrl(rawUrl: string, provider: MirrorProvider = 'cobalt'): string {
  if (provider === 'ssyoutube') {
    return buildSsYouTubeUrl(rawUrl);
  }
  if (provider === 'y2mate') {
    return Y2MATE_WEB_URL;
  }
  return COBALT_WEB_URL;
}

/**
 * Copies the user's video URL to clipboard (best-effort) and opens the selected
 * reliable download mirror in a new tab with rel="noopener noreferrer".
 */
export function openFastHdMirror(
  rawUrl: string,
  provider: MirrorProvider = 'cobalt'
): string {
  const target = buildMirrorUrl(rawUrl, provider);
  if (rawUrl && /^https?:\/\//i.test(rawUrl)) {
    try {
      void navigator.clipboard?.writeText(rawUrl).catch(() => {});
    } catch {
      // Clipboard may be blocked in embedded frames
    }
  }
  try {
    const a = document.createElement('a');
    a.href = target;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    window.setTimeout(() => a.remove(), 1000);
  } catch {
    try {
      window.open(target, '_blank', 'noopener,noreferrer');
    } catch {
      // Blocked in restricted frame; link remains clickable inside UI
    }
  }
  return target;
}
