import type { PlatformId } from '../types';

export const FAST_HD_MIRROR_BADGE = 'Opened in Fast HD Mirror';
export const SAVEFROM_BASE_URL = 'https://savefrom.net/';
export const COBALT_WEB_URL = 'https://cobalt.tools/';

export type MirrorProvider = 'savefrom' | 'cobalt';

export function isYouTubeUrl(url: string, platform?: PlatformId): boolean {
  if (platform === 'youtube') return true;
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host === 'youtu.be' || host.endsWith('.youtu.be') || host.includes('youtube.com');
  } catch {
    return /youtube\.com|youtu\.be/i.test(url || '');
  }
}

export function buildMirrorUrl(rawUrl: string, provider: MirrorProvider = 'savefrom'): string {
  const clean = (rawUrl || '').trim();
  if (provider === 'cobalt') {
    return COBALT_WEB_URL;
  }
  if (/^https?:\/\//i.test(clean)) {
    return `${SAVEFROM_BASE_URL}#url=${encodeURIComponent(clean)}`;
  }
  return SAVEFROM_BASE_URL;
}

/**
 * Opens the selected Fast HD Mirror (savefrom.net or cobalt.tools) in a new tab
 * using a safe rel="noopener noreferrer" anchor click (with window.open fallback).
 */
export function openFastHdMirror(
  rawUrl: string,
  provider: MirrorProvider = 'savefrom'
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
      // Blocked in restricted frame; badge/link still shown in queue
    }
  }
  return target;
}
