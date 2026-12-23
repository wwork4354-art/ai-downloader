import type { PlatformId } from '../types';

export const FAST_MIRROR_TOAST = 'Opening Fast HD Download Mirror...';
export const COBALT_WEB_URL = 'https://cobalt.tools/';

/**
 * Extracts the 11-character YouTube video ID from standard watch, short, shorts,
 * embed, or live URLs. Returns null for non-YouTube URLs.
 */
export function extractYouTubeVideoId(rawUrl: string): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
    if (host === 'youtu.be') {
      const id = parsed.pathname.replace(/^\/+/, '').split('/')[0];
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'youtube-nocookie.com' || host === 'music.youtube.com') {
      const v = parsed.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const m = parsed.pathname.match(/\/(?:shorts|embed|live|v)\/([a-zA-Z0-9_-]{11})/i);
      if (m) return m[1];
    }
  } catch {
    const m = rawUrl.match(/(?:youtu\.be\/|[?&]v=|\/(?:shorts|embed|live)\/)([a-zA-Z0-9_-]{11})/i);
    if (m) return m[1];
  }
  return null;
}

export function isYouTubeUrl(rawUrl: string, platform?: PlatformId): boolean {
  if (platform === 'youtube') return true;
  if (!rawUrl) return false;
  return /(youtube\.com|youtu\.be|youtube-nocookie\.com)/i.test(rawUrl);
}

/**
 * Builds the primary fast web downloader mirror URL for a YouTube link.
 * Uses ssyoutube.com with the video ID pre-filled, or cobalt.tools if no ID is found.
 */
export function buildYouTubeMirrorUrl(rawUrl: string, mirror: 'ssyoutube' | 'cobalt' = 'ssyoutube'): string {
  if (mirror === 'cobalt') {
    return COBALT_WEB_URL;
  }
  const id = extractYouTubeVideoId(rawUrl);
  if (id) {
    return `https://www.ssyoutube.com/watch?v=${encodeURIComponent(id)}`;
  }
  return COBALT_WEB_URL;
}

/**
 * Opens an external HD download mirror in a new tab cleanly and safely.
 * Returns the mirror URL that was opened.
 */
export function openYouTubeMirror(
  rawUrl: string,
  onNotify?: (message: string) => void,
  mirror: 'ssyoutube' | 'cobalt' = 'ssyoutube'
): string {
  const mirrorUrl = buildYouTubeMirrorUrl(rawUrl, mirror);
  // Copy link quietly when opening Cobalt so the user can paste immediately if desired
  if (mirror === 'cobalt' && typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    void navigator.clipboard.writeText(rawUrl).catch(() => {});
  }
  if (typeof document !== 'undefined') {
    const a = document.createElement('a');
    a.href = mirrorUrl;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    window.setTimeout(() => a.remove(), 1500);
  }
  onNotify?.(FAST_MIRROR_TOAST);
  return mirrorUrl;
}
