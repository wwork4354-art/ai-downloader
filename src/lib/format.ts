import type { PlatformId } from '../types';

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes <= 0) {
    return '—';
  }
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val >= 100 || idx === 0 ? val.toFixed(0) : val.toFixed(val >= 10 ? 1 : 2)} ${units[idx]}`;
}

export function formatSpeed(bps: number | null | undefined): string {
  if (!bps || bps <= 0 || !Number.isFinite(bps)) return '0 KB/s';
  if (bps >= 1024 * 1024) return `${(bps / (1024 * 1024)).toFixed(2)} MB/s`;
  return `${(bps / 1024).toFixed(bps >= 100 * 1024 ? 0 : 1)} KB/s`;
}

export function formatEta(sec: number | null | undefined): string {
  if (sec === null || sec === undefined || !Number.isFinite(sec) || sec < 0) return '—';
  if (sec === 0) return 'Done';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${String(s).padStart(2, '0')}s`;
  return `${s}s`;
}

export function formatDuration(sec: number | null | undefined): string {
  if (sec === null || sec === undefined || !Number.isFinite(sec) || sec <= 0) return '';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function isSafeExternalUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

export function getPlatformMeta(id: PlatformId): { name: string; colorClass: string } {
  switch (id) {
    case 'youtube':
      return { name: 'YouTube', colorClass: 'text-red-500' };
    case 'instagram':
      return { name: 'Instagram', colorClass: 'text-pink-500' };
    case 'facebook':
      return { name: 'Facebook', colorClass: 'text-blue-500' };
    case 'snapchat':
      return { name: 'Snapchat', colorClass: 'text-amber-400' };
    case 'tiktok':
      return { name: 'TikTok', colorClass: 'text-slate-700 dark:text-slate-200' };
    case 'reddit':
      return { name: 'Reddit', colorClass: 'text-orange-500' };
    case 'twitter':
      return { name: 'X / Twitter', colorClass: 'text-slate-700 dark:text-slate-200' };
    case 'linkedin':
      return { name: 'LinkedIn', colorClass: 'text-sky-500' };
    default:
      return { name: 'Direct Link', colorClass: 'text-blue-500' };
  }
}

export const PLATFORM_LIST: Array<{ id: PlatformId; name: string; exampleHint: string }> = [
  { id: 'youtube', name: 'YouTube', exampleHint: 'https://youtube.com/watch?v=...' },
  { id: 'instagram', name: 'Instagram', exampleHint: 'https://instagram.com/reel/...' },
  { id: 'facebook', name: 'Facebook', exampleHint: 'https://facebook.com/watch/?v=...' },
  { id: 'snapchat', name: 'Snapchat', exampleHint: 'https://snapchat.com/spotlight/...' },
  { id: 'tiktok', name: 'TikTok', exampleHint: 'https://tiktok.com/@user/video/...' },
  { id: 'reddit', name: 'Reddit', exampleHint: 'https://reddit.com/r/.../comments/...' },
  { id: 'twitter', name: 'X / Twitter', exampleHint: 'https://x.com/user/status/...' },
  { id: 'linkedin', name: 'LinkedIn', exampleHint: 'https://linkedin.com/posts/...' },
];

export function thumbProxyUrl(raw: string | null | undefined): string | null {
  if (!raw || !isSafeExternalUrl(raw)) return null;
  return `/api/thumb?url=${encodeURIComponent(raw)}`;
}
