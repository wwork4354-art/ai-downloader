import type { PlatformId } from '../types';

export const FAST_HD_MIRROR_BADGE = 'Opened in Cobalt (No Ads)';
export const COBALT_WEB_URL = 'https://cobalt.tools/';

export type MirrorProvider = 'cobalt';

export function isYouTubeUrl(url: string, platform?: PlatformId): boolean {
  if (platform === 'youtube') return true;
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host === 'youtu.be' || host.endsWith('.youtu.be') || host.includes('youtube.com');
  } catch {
    return /youtube\.com|youtu\.be/i.test(url || '');
  }
}

export function buildMirrorUrl(_rawUrl: string, _provider: MirrorProvider = 'cobalt'): string {
  return COBALT_WEB_URL;
}

/**
 * Opens https://cobalt.tools (open-source, zero pop-up ads) in a new tab
 * using a safe rel="noopener noreferrer" anchor click (with window.open fallback).
 */
export function openFastHdMirror(
  rawUrl: string,
  provider: MirrorProvider = 'cobalt'
): string {
  const target = buildMirrorUrl(rawUrl, provider);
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
