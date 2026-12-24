import type { PlatformId } from '../types';

export const FAST_HD_MIRROR_BADGE = 'Opened in CnvMP3';
export const CNVMP3_WEB_URL = 'https://cnvmp3.com/';

export type MirrorProvider = 'cnvmp3';

export function isYouTubeUrl(url: string, platform?: PlatformId): boolean {
  if (platform === 'youtube') return true;
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host === 'youtu.be' || host.endsWith('.youtu.be') || host.includes('youtube.com');
  } catch {
    return /youtube\.com|youtu\.be/i.test(url || '');
  }
}

export function buildMirrorUrl(_rawUrl: string, _provider: MirrorProvider = 'cnvmp3'): string {
  return CNVMP3_WEB_URL;
}

/**
 * Copies the source YouTube URL (best-effort) and opens https://cnvmp3.com/
 * (MP3/MP4 downloader fallback) in a new tab using a safe rel="noopener noreferrer" link.
 */
export function openFastHdMirror(
  rawUrl: string,
  provider: MirrorProvider = 'cnvmp3'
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
