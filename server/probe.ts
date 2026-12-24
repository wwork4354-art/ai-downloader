import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FormatOption, MediaCategory, PlatformId, ProbeResult } from '../src/types.ts';
import { safeFetch, sanitizeFilename, validatePublicHttpUrl } from './security.ts';

export const SUPPORTED_PLATFORMS = [
  {
    id: 'youtube' as PlatformId,
    name: 'YouTube',
    domains: ['youtube.com', 'youtu.be', 'm.youtube.com', 'music.youtube.com'],
    supports: ['video', 'audio', 'image'] as MediaCategory[],
    directApiMode: 'oEmbed + yt-dlp (4K/1080p/MP3)',
  },
  {
    id: 'instagram' as PlatformId,
    name: 'Instagram',
    domains: ['instagram.com', 'instagr.am'],
    supports: ['video', 'audio', 'image'] as MediaCategory[],
    directApiMode: 'OpenGraph + yt-dlp (Reels/Posts)',
  },
  {
    id: 'facebook' as PlatformId,
    name: 'Facebook',
    domains: ['facebook.com', 'fb.watch', 'm.facebook.com', 'fb.com'],
    supports: ['video', 'audio', 'image'] as MediaCategory[],
    directApiMode: 'OpenGraph + yt-dlp (HD/SD)',
  },
  {
    id: 'snapchat' as PlatformId,
    name: 'Snapchat',
    domains: ['snapchat.com', 'story.snapchat.com', 't.snapchat.com'],
    supports: ['video', 'image'] as MediaCategory[],
    directApiMode: 'OpenGraph + yt-dlp (Spotlight)',
  },
  {
    id: 'tiktok' as PlatformId,
    name: 'TikTok',
    domains: ['tiktok.com', 'vm.tiktok.com', 'vt.tiktok.com'],
    supports: ['video', 'audio', 'image'] as MediaCategory[],
    directApiMode: 'oEmbed + yt-dlp (HD/Audio)',
  },
  {
    id: 'reddit' as PlatformId,
    name: 'Reddit',
    domains: ['reddit.com', 'redd.it', 'v.redd.it', 'i.redd.it'],
    supports: ['video', 'audio', 'image'] as MediaCategory[],
    directApiMode: 'Public JSON + Direct Stream',
  },
  {
    id: 'twitter' as PlatformId,
    name: 'X / Twitter',
    domains: ['twitter.com', 'x.com', 't.co', 'mobile.twitter.com'],
    supports: ['video', 'audio', 'image'] as MediaCategory[],
    directApiMode: 'oEmbed + yt-dlp (HD/Images)',
  },
  {
    id: 'linkedin' as PlatformId,
    name: 'LinkedIn',
    domains: ['linkedin.com', 'lnkd.in'],
    supports: ['video', 'image'] as MediaCategory[],
    directApiMode: 'OpenGraph + yt-dlp (Posts/Video)',
  },
];

let cachedYtdlpPath: string | null | undefined;
let cachedYtdlpVersion: string | null = null;
let cachedFfmpegVersion: string | null | undefined;

function runBinaryVersion(bin: string, args: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    try {
      const child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '';
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        resolve(null);
      }, 4000);
      child.stdout.on('data', (chunk) => {
        out += String(chunk);
        if (out.length > 2048) out = out.slice(0, 2048);
      });
      child.on('error', () => {
        clearTimeout(timer);
        resolve(null);
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code === 0) {
          resolve(out.trim().split('\n')[0] || 'available');
        } else {
          resolve(null);
        }
      });
    } catch {
      resolve(null);
    }
  });
}

export async function findYtdlp(): Promise<{ path: string | null; version: string | null }> {
  if (cachedYtdlpPath !== undefined) {
    return { path: cachedYtdlpPath, version: cachedYtdlpVersion };
  }
  const candidates = [
    'yt-dlp',
    path.join(os.homedir(), '.local', 'bin', 'yt-dlp'),
    '/usr/local/bin/yt-dlp',
    '/opt/homebrew/bin/yt-dlp',
  ];
  for (const candidate of candidates) {
    if (candidate.startsWith('/') && !fs.existsSync(candidate)) continue;
    const version = await runBinaryVersion(candidate, ['--version']);
    if (version) {
      cachedYtdlpPath = candidate;
      cachedYtdlpVersion = version;
      return { path: candidate, version };
    }
  }
  cachedYtdlpPath = null;
  cachedYtdlpVersion = null;
  return { path: null, version: null };
}

export async function findFfmpegVersion(): Promise<string | null> {
  if (cachedFfmpegVersion !== undefined) return cachedFfmpegVersion;
  const raw = await runBinaryVersion('ffmpeg', ['-version']);
  cachedFfmpegVersion = raw ? raw.replace(/^ffmpeg version\s+/i, '').split(' ')[0] : null;
  return cachedFfmpegVersion;
}

export function detectPlatform(urlStr: string): { id: PlatformId; name: string } {
  let host = '';
  try {
    host = new URL(urlStr).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return { id: 'direct', name: 'Direct Link' };
  }
  for (const p of SUPPORTED_PLATFORMS) {
    if (p.domains.some((d) => host === d || host.endsWith('.' + d))) {
      return { id: p.id, name: p.name };
    }
  }
  return { id: 'direct', name: 'Direct Link' };
}

function guessCategoryFromContentTypeOrUrl(contentType: string | null, urlStr: string): MediaCategory {
  const ct = (contentType || '').toLowerCase();
  if (ct.startsWith('audio/')) return 'audio';
  if (ct.startsWith('image/')) return 'image';
  if (ct.startsWith('video/')) return 'video';

  const clean = urlStr.split('?')[0].toLowerCase();
  if (/\.(mp3|m4a|wav|flac|aac|ogg|opus)$/.test(clean)) return 'audio';
  if (/\.(jpg|jpeg|png|webp|gif|bmp|avif|svg)$/.test(clean)) return 'image';
  if (/\.(mp4|webm|mov|m4v|mkv|avi)$/.test(clean)) return 'video';
  if (
    /\.(exe|msi|apk|xapk|zip|rar|7z|iso|dmg|pkg|deb|rpm|appimage|tar|gz|bz2|xz|bin|img|pdf|doc|docx|xls|xlsx|ppt|pptx|csv|txt|epub|torrent)$/.test(
      clean
    )
  ) {
    return 'file';
  }
  if (ct.startsWith('application/') && !ct.includes('json') && !ct.includes('html') && !ct.includes('javascript')) {
    return 'file';
  }
  return 'video';
}

function guessContainerFromUrlOrType(contentType: string | null, urlStr: string, category: MediaCategory): string {
  const ct = (contentType || '').toLowerCase();
  if (ct.includes('mp4')) return 'mp4';
  if (ct.includes('webm')) return 'webm';
  if (ct.includes('mpeg') || ct.includes('mp3')) return 'mp3';
  if (ct.includes('wav')) return 'wav';
  if (ct.includes('ogg')) return 'ogg';
  if (ct.includes('aac') || ct.includes('x-m4a')) return 'm4a';
  if (ct.includes('png')) return 'png';
  if (ct.includes('webp')) return 'webp';
  if (ct.includes('jpeg') || ct.includes('jpg')) return 'jpg';
  if (ct.includes('gif')) return 'gif';
  if (ct.includes('android.package-archive')) return 'apk';
  if (ct.includes('x-msdownload')) return 'exe';
  if (ct.includes('x-apple-diskimage')) return 'dmg';
  if (ct.includes('x-rar')) return 'rar';
  if (ct.includes('x-7z')) return '7z';
  if (ct.includes('zip')) return 'zip';
  if (ct.includes('pdf')) return 'pdf';

  const match = urlStr.split('?')[0].match(/\.([a-z0-9]{2,8})$/i);
  if (match) return match[1].toLowerCase();

  if (category === 'audio') return 'mp3';
  if (category === 'image') return 'jpg';
  if (category === 'file') return 'bin';
  return 'mp4';
}

const SERVER_VIDEO_PRESETS: Array<{
  id: string;
  height: number;
  label: string;
  shortLabel: string;
  resolution: string;
  ratio: number;
}> = [
  { id: '2160p', height: 2160, label: '4K (2160p MP4)', shortLabel: '4K MP4', resolution: '3840×2160', ratio: 1 },
  { id: '1440p', height: 1440, label: '2K (1440p MP4)', shortLabel: '2K MP4', resolution: '2560×1440', ratio: 0.7 },
  { id: '1080p', height: 1080, label: 'Full HD (1080p MP4)', shortLabel: '1080p MP4', resolution: '1920×1080', ratio: 0.45 },
  { id: '720p', height: 720, label: 'HD (720p MP4)', shortLabel: '720p MP4', resolution: '1280×720', ratio: 0.28 },
  { id: '480p', height: 480, label: 'Standard (480p MP4)', shortLabel: '480p MP4', resolution: '854×480', ratio: 0.16 },
  { id: '360p', height: 360, label: 'Data Saver (360p MP4)', shortLabel: '360p MP4', resolution: '640×360', ratio: 0.11 },
  { id: '240p', height: 240, label: 'Low (240p MP4)', shortLabel: '240p MP4', resolution: '426×240', ratio: 0.07 },
  { id: '144p', height: 144, label: '144p MP4', shortLabel: '144p MP4', resolution: '256×144', ratio: 0.04 },
];

function parseServerHeight(raw: unknown): number {
  const m = String(raw || '').match(/(\d{3,4})p/i);
  return m ? Number(m[1]) : 0;
}

export function buildStandardFormats(
  category: MediaCategory,
  directUrl?: string | null,
  directContainer?: string | null,
  directSize?: number | null,
  needsTool = false,
  thumbnailUrl?: string | null
): FormatOption[] {
  if (category === 'file' && directUrl) {
    const ext = (directContainer || 'bin').toUpperCase();
    return [
      {
        id: 'file_orig',
        label: `Direct File / App (${ext})`,
        shortLabel: `${ext} File`,
        category: 'file',
        container: directContainer || 'bin',
        resolution: 'Original',
        sourceUrl: directUrl,
        sizeBytes: directSize ?? null,
        directMatch: true,
        needsTool: false,
      },
    ];
  }

  const videoFormats: FormatOption[] = SERVER_VIDEO_PRESETS.map((p, idx) => ({
    id: p.id,
    label: p.label,
    shortLabel: p.shortLabel,
    category: 'video',
    container: 'mp4',
    resolution: p.resolution,
    ytdlpFormat: `bestvideo[height<=${p.height}][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=${p.height}]+bestaudio/best[height<=${p.height}]`,
    sourceUrl: !needsTool && category === 'video' ? directUrl ?? undefined : undefined,
    sizeBytes:
      category === 'video' && directSize ? Math.round(directSize * p.ratio) : null,
    directMatch: !needsTool && category === 'video' && idx === 0,
    needsTool,
  }));

  if (directUrl && !needsTool && category === 'video') {
    videoFormats.unshift({
      id: 'source_orig',
      label: `Original Source (${(directContainer || 'mp4').toUpperCase()})`,
      shortLabel: 'Original',
      category: 'video',
      container: directContainer || 'mp4',
      resolution: 'Native',
      sourceUrl: directUrl,
      sizeBytes: directSize ?? null,
      directMatch: true,
      needsTool: false,
    });
  }

  const audioFormats: FormatOption[] = [
    {
      id: 'audio_320',
      label: 'High Audio (320kbps MP3)',
      shortLabel: 'MP3 320k',
      category: 'audio',
      container: 'mp3',
      bitrate: '320 kbps',
      sourceUrl: !needsTool && (category === 'audio' || category === 'video') ? directUrl ?? undefined : undefined,
      sizeBytes: directSize && category === 'audio' ? directSize : null,
      directMatch: !needsTool && category === 'audio',
      needsTool: needsTool && !directUrl,
    },
    {
      id: 'audio_128',
      label: 'Standard Audio (128kbps MP3)',
      shortLabel: 'MP3 128k',
      category: 'audio',
      container: 'mp3',
      bitrate: '128 kbps',
      sourceUrl: !needsTool && (category === 'audio' || category === 'video') ? directUrl ?? undefined : undefined,
      needsTool: needsTool && !directUrl,
    },
    {
      id: 'audio_192',
      label: 'MP3 Balanced',
      shortLabel: 'MP3 192k',
      category: 'audio',
      container: 'mp3',
      bitrate: '192 kbps',
      sourceUrl: !needsTool && (category === 'audio' || category === 'video') ? directUrl ?? undefined : undefined,
      needsTool: needsTool && !directUrl,
    },
    {
      id: 'audio_m4a',
      label: 'M4A AAC Audio',
      shortLabel: 'M4A',
      category: 'audio',
      container: 'm4a',
      bitrate: '256 kbps',
      sourceUrl: !needsTool && (category === 'audio' || category === 'video') ? directUrl ?? undefined : undefined,
      needsTool: needsTool && !directUrl,
    },
    {
      id: 'audio_wav',
      label: 'WAV Uncompressed',
      shortLabel: 'WAV',
      category: 'audio',
      container: 'wav',
      bitrate: '1411 kbps',
      sourceUrl: !needsTool && (category === 'audio' || category === 'video') ? directUrl ?? undefined : undefined,
      needsTool: needsTool && !directUrl,
    },
  ];

  const imgSource = category === 'image' ? directUrl ?? thumbnailUrl : thumbnailUrl;
  const imageFormats: FormatOption[] = [
    {
      id: 'image_orig',
      label: category === 'image' ? 'Original Full Image' : 'Cover Thumbnail (Original)',
      shortLabel: 'Original IMG',
      category: 'image',
      container: category === 'image' && directContainer ? directContainer : 'jpg',
      resolution: 'Original',
      sourceUrl: imgSource ?? undefined,
      sizeBytes: category === 'image' ? directSize ?? null : null,
      directMatch: Boolean(imgSource),
      needsTool: !imgSource,
    },
    {
      id: 'image_png',
      label: 'Lossless PNG',
      shortLabel: 'PNG',
      category: 'image',
      container: 'png',
      resolution: 'Max Quality',
      sourceUrl: imgSource ?? undefined,
      directMatch: Boolean(imgSource),
      needsTool: !imgSource,
    },
    {
      id: 'image_webp',
      label: 'WebP Optimized',
      shortLabel: 'WebP',
      category: 'image',
      container: 'webp',
      resolution: 'Balanced',
      sourceUrl: imgSource ?? undefined,
      directMatch: Boolean(imgSource),
      needsTool: !imgSource,
    },
    {
      id: 'image_jpg',
      label: 'JPG High Quality',
      shortLabel: 'JPG',
      category: 'image',
      container: 'jpg',
      resolution: '95% Quality',
      sourceUrl: imgSource ?? undefined,
      directMatch: Boolean(imgSource),
      needsTool: !imgSource,
    },
  ];

  return [...videoFormats, ...audioFormats, ...imageFormats];
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&#x2F;/gi, '/')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      try {
        return String.fromCodePoint(parseInt(hex, 16));
      } catch {
        return '';
      }
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      try {
        return String.fromCodePoint(parseInt(dec, 10));
      } catch {
        return '';
      }
    });
}

function extractMetaTag(html: string, key: string): string | null {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re1 = new RegExp(
    `<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content=["']([^"']+)["']`,
    'i'
  );
  const re2 = new RegExp(
    `<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${escaped}["']`,
    'i'
  );
  const match = html.match(re1) || html.match(re2);
  return match ? decodeHtmlEntities(match[1].trim()) : null;
}

function extractTitleTag(html: string): string | null {
  const match = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  return match ? decodeHtmlEntities(match[1].trim()) : null;
}

async function probeWithYtdlp(ytdlpPath: string, targetUrl: string): Promise<any | null> {
  return new Promise((resolve) => {
    const args = [
      '--dump-single-json',
      '--no-playlist',
      '--no-warnings',
      '--skip-download',
      '--socket-timeout',
      '12',
      '--',
      targetUrl,
    ];
    let stdout = '';
    const child = spawn(ytdlpPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      resolve(null);
    }, 22000);

    child.stdout.on('data', (chunk) => {
      stdout += String(chunk);
      if (stdout.length > 8 * 1024 * 1024) {
        child.kill('SIGKILL');
        resolve(null);
      }
    });
    child.on('error', () => {
      clearTimeout(timer);
      resolve(null);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 || !stdout.trim()) return resolve(null);
      try {
        resolve(JSON.parse(stdout));
      } catch {
        resolve(null);
      }
    });
  });
}

function mapYtdlpFormats(info: any): FormatOption[] {
  const formats: FormatOption[] = [];
  const rawFormats: any[] = Array.isArray(info.formats) ? info.formats : [];
  const seenHeights = new Set<number>();

  for (const f of rawFormats) {
    if (f.vcodec && f.vcodec !== 'none' && typeof f.height === 'number' && f.height >= 240) {
      seenHeights.add(f.height);
    }
  }

  const targets = [
    { height: 2160, id: '2160p', label: '4K (2160p MP4)', shortLabel: '4K MP4', resolution: '3840×2160' },
    { height: 1080, id: '1080p', label: 'Full HD (1080p MP4)', shortLabel: '1080p MP4', resolution: '1920×1080' },
    { height: 720, id: '720p', label: 'HD (720p MP4)', shortLabel: '720p MP4', resolution: '1280×720' },
    { height: 480, id: '480p', label: 'Standard (480p MP4)', shortLabel: '480p MP4', resolution: '854×480' },
    { height: 360, id: '360p', label: 'Data Saver (360p MP4)', shortLabel: '360p MP4', resolution: '640×360' },
    { height: 240, id: '240p', label: 'Low (240p MP4)', shortLabel: '240p MP4', resolution: '426×240' },
    { height: 144, id: '144p', label: '144p MP4', shortLabel: '144p MP4', resolution: '256×144' },
  ];

  for (const t of targets) {
    const candidate = rawFormats
      .filter((f) => f.vcodec && f.vcodec !== 'none' && (f.height || 0) <= t.height)
      .sort((a, b) => (b.height || 0) - (a.height || 0) || (b.tbr || 0) - (a.tbr || 0))[0];
    formats.push({
      id: t.id,
      label: t.label,
      shortLabel: t.shortLabel,
      category: 'video',
      container: 'mp4',
      resolution: candidate?.width && candidate?.height ? `${candidate.width}×${candidate.height}` : t.resolution,
      fps: candidate?.fps ? Math.round(candidate.fps) : undefined,
      sizeBytes: candidate?.filesize || candidate?.filesize_approx || null,
      ytdlpFormat: `bestvideo[height<=${t.height}][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=${t.height}]+bestaudio/best[height<=${t.height}]`,
      directMatch: true,
      needsTool: false,
    });
  }

  formats.push(
    {
      id: 'audio_320',
      label: 'High Audio (320kbps MP3)',
      shortLabel: 'MP3 320k',
      category: 'audio',
      container: 'mp3',
      bitrate: '320 kbps',
      ytdlpFormat: 'bestaudio/best',
      directMatch: true,
      needsTool: false,
    },
    {
      id: 'audio_128',
      label: 'Standard Audio (128kbps MP3)',
      shortLabel: 'MP3 128k',
      category: 'audio',
      container: 'mp3',
      bitrate: '128 kbps',
      ytdlpFormat: 'bestaudio/best',
      directMatch: true,
      needsTool: false,
    },
    {
      id: 'audio_192',
      label: 'MP3 Balanced',
      shortLabel: 'MP3 192k',
      category: 'audio',
      container: 'mp3',
      bitrate: '192 kbps',
      ytdlpFormat: 'bestaudio/best',
      directMatch: true,
      needsTool: false,
    },
    {
      id: 'audio_m4a',
      label: 'M4A AAC Audio',
      shortLabel: 'M4A',
      category: 'audio',
      container: 'm4a',
      bitrate: '256 kbps',
      ytdlpFormat: 'bestaudio[ext=m4a]/bestaudio',
      directMatch: true,
      needsTool: false,
    },
    {
      id: 'audio_wav',
      label: 'WAV Uncompressed',
      shortLabel: 'WAV',
      category: 'audio',
      container: 'wav',
      bitrate: '1411 kbps',
      ytdlpFormat: 'bestaudio/best',
      directMatch: true,
      needsTool: false,
    },
    {
      id: 'image_orig',
      label: 'Cover Thumbnail (Original)',
      shortLabel: 'Original IMG',
      category: 'image',
      container: 'jpg',
      resolution: 'Original',
      sourceUrl: info.thumbnail || undefined,
      directMatch: Boolean(info.thumbnail),
      needsTool: !info.thumbnail,
    },
    {
      id: 'image_png',
      label: 'Lossless PNG',
      shortLabel: 'PNG',
      category: 'image',
      container: 'png',
      sourceUrl: info.thumbnail || undefined,
      directMatch: Boolean(info.thumbnail),
      needsTool: !info.thumbnail,
    },
    {
      id: 'image_webp',
      label: 'WebP Optimized',
      shortLabel: 'WebP',
      category: 'image',
      container: 'webp',
      sourceUrl: info.thumbnail || undefined,
      directMatch: Boolean(info.thumbnail),
      needsTool: !info.thumbnail,
    }
  );

  return formats;
}

async function tryRedditJson(urlStr: string): Promise<ProbeResult | null> {
  try {
    const u = new URL(urlStr);
    if (!u.hostname.includes('reddit.com')) return null;
    const jsonUrl = `https://www.reddit.com${u.pathname.replace(/\/$/, '')}.json?raw_json=1`;
    const { response } = await safeFetch(jsonUrl, {
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return null;
    const data: any = await serverSafeJson(response);
    if (!data) return null;
    const post = data?.[0]?.data?.children?.[0]?.data;
    if (!post) return null;

    const title = sanitizeFilename(post.title || 'Reddit Media');
    const author = post.author ? `u/${post.author}` : 'Reddit';
    const thumb =
      post.preview?.images?.[0]?.source?.url ||
      (typeof post.thumbnail === 'string' && post.thumbnail.startsWith('http') ? post.thumbnail : null);

    const redditVideo = post.secure_media?.reddit_video?.fallback_url || post.media?.reddit_video?.fallback_url;
    if (redditVideo) {
      return {
        url: urlStr,
        platform: 'reddit',
        platformName: 'Reddit',
        title,
        author,
        durationSec: post.secure_media?.reddit_video?.duration ?? null,
        thumbnailUrl: thumb,
        category: 'video',
        isDirectMedia: true,
        supportsRanges: true,
        contentType: 'video/mp4',
        contentLength: null,
        suggestedFilename: `${title}.mp4`,
        formats: buildStandardFormats('video', redditVideo, 'mp4', null, false, thumb),
        engineUsed: 'reddit-json',
        serverUsed: 'www.reddit.com',
        extractionTrace: ['www.reddit.com: connected'],
        canDownloadDirectly: true,
        note: 'Direct MP4 stream extracted from Reddit post JSON.',
      };
    }

    if (typeof post.url_overridden_by_dest === 'string' && /\.(jpg|jpeg|png|webp|gif)(\?|$)/i.test(post.url_overridden_by_dest)) {
      const imgUrl = post.url_overridden_by_dest;
      const ext = guessContainerFromUrlOrType(null, imgUrl, 'image');
      return {
        url: urlStr,
        platform: 'reddit',
        platformName: 'Reddit',
        title,
        author,
        durationSec: null,
        thumbnailUrl: imgUrl,
        category: 'image',
        isDirectMedia: true,
        supportsRanges: true,
        contentType: `image/${ext === 'jpg' ? 'jpeg' : ext}`,
        contentLength: null,
        suggestedFilename: `${title}.${ext}`,
        formats: buildStandardFormats('image', imgUrl, ext, null, false, imgUrl),
        engineUsed: 'reddit-json',
        serverUsed: 'www.reddit.com',
        extractionTrace: ['www.reddit.com: connected'],
        canDownloadDirectly: true,
      };
    }
  } catch {
    return null;
  }
  return null;
}

async function tryOEmbed(platform: PlatformId, targetUrl: string): Promise<{ title?: string; author?: string; thumbnailUrl?: string } | null> {
  let endpoint: string | null = null;
  if (platform === 'youtube') {
    endpoint = `https://www.youtube.com/oembed?url=${encodeURIComponent(targetUrl)}&format=json`;
  } else if (platform === 'tiktok') {
    endpoint = `https://www.tiktok.com/oembed?url=${encodeURIComponent(targetUrl)}`;
  } else if (platform === 'twitter') {
    endpoint = `https://publish.twitter.com/oembed?url=${encodeURIComponent(targetUrl)}`;
  }
  if (!endpoint) return null;

  try {
    const { response } = await safeFetch(endpoint, { headers: { Accept: 'application/json' } }, 3, 7000);
    if (!response.ok) return null;
    const json: any = await serverSafeJson(response);
    if (!json) return null;
    return {
      title: typeof json.title === 'string' ? json.title : undefined,
      author: typeof json.author_name === 'string' ? json.author_name : undefined,
      thumbnailUrl: typeof json.thumbnail_url === 'string' ? json.thumbnail_url : undefined,
    };
  } catch {
    return null;
  }
}

async function serverSafeJson(response: Response): Promise<any | null> {
  try {
    const text = (await response.text()).trim();
    if (!text || /^<!doctype html|^<html[\s>]/i.test(text)) return null;
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function extractYouTubeVideoId(urlStr: string): string | null {
  try {
    const u = new URL(urlStr);
    const host = u.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
    if (host === 'youtu.be') {
      const id = u.pathname.replace(/^\//, '').split('/')[0];
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'music.youtube.com') {
      const v = u.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const m = u.pathname.match(/\/(?:shorts|embed|live|v)\/([a-zA-Z0-9_-]{11})/);
      if (m) return m[1];
    }
  } catch {
    // Ignore
  }
  return null;
}

async function tryServerTikWm(urlStr: string): Promise<ProbeResult | null> {
  try {
    const apiUrl = `https://www.tikwm.com/api/?url=${encodeURIComponent(urlStr)}&hd=1`;
    const { response } = await safeFetch(apiUrl, { headers: { Accept: 'application/json' } }, 3, 9000);
    if (!response.ok) return null;
    const json = await serverSafeJson(response);
    if (!json || json.code !== 0 || !json.data) return null;
    const item = json.data;
    const videoUrl = item.hdplay || item.play || item.wmplay;
    const audioUrl = item.music || item.music_info?.play || null;
    const images: string[] = Array.isArray(item.images) ? item.images.filter((s: any) => typeof s === 'string') : [];
    if (!videoUrl && images.length === 0) return null;

    const title = sanitizeFilename(item.title || 'TikTok Video');
    const author = item.author?.nickname || item.author?.unique_id || 'TikTok';
    const thumb = item.origin_cover || item.cover || images[0] || null;
    const formats: FormatOption[] = [];

    if (item.hdplay) {
      formats.push({
        id: '1080p',
        label: 'HD No Watermark (MP4)',
        shortLabel: 'HD MP4',
        category: 'video',
        container: 'mp4',
        resolution: 'HD',
        sourceUrl: item.hdplay,
        sizeBytes: typeof item.hd_size === 'number' && item.hd_size > 0 ? item.hd_size : null,
        directMatch: true,
        needsTool: false,
      });
    }
    if (item.play) {
      formats.push({
        id: '720p',
        label: 'No Watermark (MP4)',
        shortLabel: 'No-WM MP4',
        category: 'video',
        container: 'mp4',
        sourceUrl: item.play,
        sizeBytes: typeof item.size === 'number' && item.size > 0 ? item.size : null,
        directMatch: !item.hdplay,
        needsTool: false,
      });
    }
    if (audioUrl) {
      formats.push({
        id: 'audio_320',
        label: 'TikTok Sound (MP3)',
        shortLabel: 'MP3 Audio',
        category: 'audio',
        container: 'mp3',
        bitrate: '128 kbps',
        sourceUrl: audioUrl,
        directMatch: true,
        needsTool: false,
      });
    }
    if (thumb) {
      formats.push({
        id: 'image_orig',
        label: 'Cover Thumbnail (Original)',
        shortLabel: 'Cover IMG',
        category: 'image',
        container: 'jpg',
        sourceUrl: thumb,
        directMatch: true,
        needsTool: false,
      });
    }
    const isSlideshow = images.length > 0 && !videoUrl;
    return {
      url: urlStr,
      platform: 'tiktok',
      platformName: 'TikTok',
      title,
      author,
      durationSec: typeof item.duration === 'number' ? item.duration : null,
      thumbnailUrl: thumb,
      category: isSlideshow ? 'image' : 'video',
      isDirectMedia: true,
      supportsRanges: true,
      contentType: isSlideshow ? 'image/jpeg' : 'video/mp4',
      contentLength: formats[0]?.sizeBytes ?? null,
      suggestedFilename: `${title}.${isSlideshow ? 'jpg' : 'mp4'}`,
      formats,
      engineUsed: 'tikwm',
      serverUsed: 'www.tikwm.com',
      extractionTrace: ['www.tikwm.com: connected'],
      canDownloadDirectly: true,
      note: 'Watermark-free TikTok video and audio extracted.',
    };
  } catch {
    return null;
  }
}

async function tryServerFxTwitter(urlStr: string): Promise<ProbeResult | null> {
  const m = urlStr.match(/(?:twitter\.com|x\.com)\/[^/]+\/status(?:es)?\/(\d+)/i);
  if (!m) return null;
  try {
    const { response } = await safeFetch(
      `https://api.fxtwitter.com/i/status/${m[1]}`,
      { headers: { Accept: 'application/json' } },
      3,
      8000
    );
    if (!response.ok) return null;
    const json = await serverSafeJson(response);
    const tweet = json?.tweet;
    if (!tweet) return null;
    const videos: any[] = Array.isArray(tweet.media?.videos) ? tweet.media.videos : [];
    const photos: any[] = Array.isArray(tweet.media?.photos) ? tweet.media.photos : [];
    const rawText = typeof tweet.text === 'string' ? tweet.text.replace(/https?:\/\/\S+/g, '').trim() : '';
    const title = sanitizeFilename(rawText || `X Post ${m[1]}`);
    const author = tweet.author?.name ? `${tweet.author.name} (@${tweet.author.screen_name})` : 'X / Twitter';

    if (videos.length > 0) {
      const first = videos[0];
      const thumb = first.thumbnail_url || photos[0]?.url || null;
      const variants: any[] = Array.isArray(first.variants) ? first.variants : [];
      const mp4s = variants
        .filter((v) => typeof v?.url === 'string' && String(v?.content_type || '').includes('mp4'))
        .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
      const formats: FormatOption[] = mp4s.slice(0, 4).map((v, idx) => ({
        id: idx === 0 ? '1080p' : idx === 1 ? '720p' : `480p_${idx}`,
        label: idx === 0 ? 'Best Quality MP4' : `MP4 Variant ${idx + 1}`,
        shortLabel: idx === 0 ? 'Best MP4' : v.bitrate ? `${Math.round(v.bitrate / 1000)} kbps` : `MP4 ${idx + 1}`,
        category: 'video',
        container: 'mp4',
        bitrate: v.bitrate ? `${Math.round(v.bitrate / 1000)} kbps` : undefined,
        sourceUrl: v.url,
        directMatch: idx === 0,
        needsTool: false,
      }));
      if (formats.length === 0 && typeof first.url === 'string') {
        formats.push({
          id: '1080p',
          label: 'Direct Video (MP4)',
          shortLabel: 'HD MP4',
          category: 'video',
          container: 'mp4',
          sourceUrl: first.url,
          directMatch: true,
          needsTool: false,
        });
      }
      if (thumb) {
        formats.push({
          id: 'image_orig',
          label: 'Video Thumbnail (JPG)',
          shortLabel: 'Cover IMG',
          category: 'image',
          container: 'jpg',
          sourceUrl: thumb,
          directMatch: true,
          needsTool: false,
        });
      }
      if (formats.length === 0) return null;
      return {
        url: urlStr,
        platform: 'twitter',
        platformName: 'X / Twitter',
        title,
        author,
        durationSec: typeof first.duration === 'number' ? first.duration : null,
        thumbnailUrl: thumb,
        category: 'video',
        isDirectMedia: true,
        supportsRanges: true,
        contentType: 'video/mp4',
        contentLength: null,
        suggestedFilename: `${title}.mp4`,
        formats,
        engineUsed: 'fxtwitter',
        serverUsed: 'api.fxtwitter.com',
        extractionTrace: ['api.fxtwitter.com: connected'],
        canDownloadDirectly: true,
        note: 'Direct MP4 video extracted from X / Twitter.',
      };
    }

    if (photos.length > 0) {
      return {
        url: urlStr,
        platform: 'twitter',
        platformName: 'X / Twitter',
        title,
        author,
        durationSec: null,
        thumbnailUrl: photos[0].url,
        category: 'image',
        isDirectMedia: true,
        supportsRanges: true,
        contentType: 'image/jpeg',
        contentLength: null,
        suggestedFilename: `${title}.jpg`,
        formats: photos.slice(0, 6).map((p, idx) => ({
          id: `image_${idx}`,
          label: `Post Photo #${idx + 1}`,
          shortLabel: `Photo ${idx + 1}`,
          category: 'image',
          container: 'jpg',
          sourceUrl: p.url,
          directMatch: idx === 0,
          needsTool: false,
        })),
        engineUsed: 'fxtwitter',
        serverUsed: 'api.fxtwitter.com',
        extractionTrace: ['api.fxtwitter.com: connected'],
        canDownloadDirectly: true,
      };
    }
  } catch {
    return null;
  }
  return null;
}

const SERVER_PIPED_INSTANCES = [
  'https://api.piped.private.coffee',
  'https://pipedapi.leptons.xyz',
  'https://pipedapi.kavin.rocks',
];

const SERVER_FALLBACK_INVIDIOUS = [
  'https://invidious.nerdvpn.de',
  'https://invidious.tiekoetter.com',
  'https://yt.chocolatemoo53.com',
];

let serverInvidiousCache: { ts: number; hosts: string[] } | null = null;

async function discoverServerInvidiousHosts(): Promise<string[]> {
  const now = Date.now();
  if (serverInvidiousCache && now - serverInvidiousCache.ts < 10 * 60 * 1000) {
    return serverInvidiousCache.hosts;
  }
  const hosts: string[] = [];
  try {
    const { response } = await safeFetch(
      'https://api.invidious.io/instances.json?sort_by=type,health',
      { headers: { Accept: 'application/json' } },
      2,
      5000
    );
    if (response.ok) {
      const list = await serverSafeJson(response);
      if (Array.isArray(list)) {
        for (const entry of list) {
          const meta = Array.isArray(entry) ? entry[1] : null;
          if (
            meta &&
            meta.type === 'https' &&
            meta.api === true &&
            typeof meta.uri === 'string' &&
            meta.uri.startsWith('https://')
          ) {
            hosts.push(meta.uri.replace(/\/$/, ''));
            if (hosts.length >= 4) break;
          }
        }
      }
    }
  } catch {
    // Use fallback list
  }
  for (const fb of SERVER_FALLBACK_INVIDIOUS) {
    if (!hosts.includes(fb)) hosts.push(fb);
  }
  const capped = hosts.slice(0, 5);
  serverInvidiousCache = { ts: now, hosts: capped };
  return capped;
}

function unescapeSocialUrl(raw: string): string {
  return decodeHtmlEntities(
    raw
      .replace(/\\u0026/gi, '&')
      .replace(/\\u0025/gi, '%')
      .replace(/\\u003D/gi, '=')
      .replace(/\\u002F/gi, '/')
      .replace(/\\\//g, '/')
      .trim()
  );
}

function extractSocialMediaFromHtml(html: string): {
  videoUrl: string | null;
  sdVideoUrl: string | null;
  imageUrl: string | null;
  title: string | null;
} {
  const hdPatterns = [
    /"browser_native_hd_url"\s*:\s*"(https?:[^"]+)"/i,
    /"playable_url_quality_hd"\s*:\s*"(https?:[^"]+)"/i,
    /"hd_src(?:_no_ratelimit)?"\s*:\s*"(https?:[^"]+)"/i,
    /"video_url"\s*:\s*"(https?:[^"]+)"/i,
  ];
  const sdPatterns = [
    /"browser_native_sd_url"\s*:\s*"(https?:[^"]+)"/i,
    /"playable_url"\s*:\s*"(https?:[^"]+)"/i,
    /"sd_src(?:_no_ratelimit)?"\s*:\s*"(https?:[^"]+)"/i,
  ];

  let videoUrl: string | null = null;
  let sdVideoUrl: string | null = null;

  for (const re of hdPatterns) {
    const m = html.match(re);
    if (m?.[1]) {
      const candidate = unescapeSocialUrl(m[1]);
      if (/^https?:\/\//i.test(candidate) && !/\.js(\?|$)|\/login/i.test(candidate)) {
        videoUrl = candidate;
        break;
      }
    }
  }
  for (const re of sdPatterns) {
    const m = html.match(re);
    if (m?.[1]) {
      const candidate = unescapeSocialUrl(m[1]);
      if (/^https?:\/\//i.test(candidate) && !/\.js(\?|$)|\/login/i.test(candidate)) {
        sdVideoUrl = candidate;
        break;
      }
    }
  }
  if (!videoUrl) {
    const ogVideo =
      extractMetaTag(html, 'og:video:secure_url') ||
      extractMetaTag(html, 'og:video:url') ||
      extractMetaTag(html, 'og:video');
    if (ogVideo && /^https?:\/\//i.test(ogVideo)) {
      videoUrl = unescapeSocialUrl(ogVideo);
    }
  }
  if (!videoUrl) {
    const tagMatch = html.match(/<(?:video|source)[^>]+src=["'](https?:\/\/[^"']+)["']/i);
    if (tagMatch?.[1]) {
      const candidate = unescapeSocialUrl(tagMatch[1]);
      if (!/\.js(\?|$)|blob:/i.test(candidate)) {
        videoUrl = candidate;
      }
    }
  }
  if (!videoUrl && sdVideoUrl) {
    videoUrl = sdVideoUrl;
    sdVideoUrl = null;
  }

  let imageUrl =
    extractMetaTag(html, 'og:image') ||
    extractMetaTag(html, 'twitter:image') ||
    null;
  if (!imageUrl) {
    const imgMatch =
      html.match(/"display_url"\s*:\s*"(https?:[^"]+)"/i) ||
      html.match(/"thumbnail_src"\s*:\s*"(https?:[^"]+)"/i);
    if (imgMatch?.[1]) imageUrl = unescapeSocialUrl(imgMatch[1]);
  }
  const title =
    extractMetaTag(html, 'og:title') ||
    extractMetaTag(html, 'twitter:title') ||
    extractTitleTag(html);

  return { videoUrl, sdVideoUrl, imageUrl, title };
}

const SERVER_PROGRESSIVE_MP4_ITAGS = new Set(['38', '37', '22', '59', '78', '18']);

function extractServerItag(urlStr: string): string | null {
  try {
    const u = new URL(urlStr);
    const itag = u.searchParams.get('itag');
    return itag && /^\d+$/.test(itag) ? itag : null;
  } catch {
    const m = String(urlStr || '').match(/[?&]itag=(\d+)/);
    return m ? m[1] : null;
  }
}

function isServerManifestUrl(urlStr: string): boolean {
  const lower = String(urlStr || '').toLowerCase();
  return lower.includes('.m3u8') || lower.includes('.mpd') || lower.includes('/api/manifest/');
}

function serverHeightForItag(itag: string | null): number {
  switch (itag) {
    case '38': return 3072;
    case '37': return 1080;
    case '22': return 720;
    case '59':
    case '78': return 480;
    case '18': return 360;
    default: return 0;
  }
}

function buildServerYouTubeLadder(
  muxedStreams: Array<{
    url: string;
    height: number;
    itag?: string | null;
    qualityLabel?: string;
    fps?: number;
    sizeBytes?: number | null;
  }>,
  audioStreams: Array<{
    url: string;
    container: string;
    bitrate?: string;
    sizeBytes?: number | null;
  }>,
  videoId: string,
  adaptiveStreams: Array<{
    url: string;
    height: number;
    container?: string;
    qualityLabel?: string;
    fps?: number;
    sizeBytes?: number | null;
  }> = []
): FormatOption[] {
  const itagPriority = (itag?: string | null) =>
    itag === '22' ? 3 : itag === '18' ? 2 : itag && SERVER_PROGRESSIVE_MP4_ITAGS.has(itag) ? 1 : 0;
  const sortedMuxed = [...muxedStreams].sort(
    (a, b) => b.height - a.height || itagPriority(b.itag) - itagPriority(a.itag)
  );
  const bestMuxed = sortedMuxed[0] || null;
  const bestAudio = audioStreams.find((a) => a.container === 'm4a') || audioStreams[0] || null;
  const lowAudio = audioStreams[audioStreams.length - 1] || bestAudio;
  // Strictly NEVER assign an audio-only URL to MP4 Video presets
  const bestCombinedVideoUrl = bestMuxed?.url || undefined;

  const videoFormats: FormatOption[] = [
    { id: '2160p', height: 2160, label: '4K (2160p MP4)', shortLabel: '4K MP4', resolution: '3840×2160' },
    { id: '1440p', height: 1440, label: '2K (1440p MP4)', shortLabel: '2K MP4', resolution: '2560×1440' },
    { id: '1080p', height: 1080, label: 'Full HD (1080p MP4)', shortLabel: '1080p MP4', resolution: '1920×1080' },
    { id: '720p', height: 720, label: 'HD (720p MP4)', shortLabel: '720p MP4', resolution: '1280×720' },
    { id: '480p', height: 480, label: 'Standard (480p MP4)', shortLabel: '480p MP4', resolution: '854×480' },
    { id: '360p', height: 360, label: 'Data Saver (360p MP4)', shortLabel: '360p MP4', resolution: '640×360' },
    { id: '240p', height: 240, label: 'Low (240p MP4)', shortLabel: '240p MP4', resolution: '426×240' },
    { id: '144p', height: 144, label: '144p MP4', shortLabel: '144p MP4', resolution: '256×144' },
  ].map((p) => {
    const exact = sortedMuxed.find((m) => m.height === p.height);
    if (exact) {
      return {
        id: p.id,
        label: p.label,
        shortLabel: p.shortLabel,
        category: 'video' as const,
        container: 'mp4',
        resolution: exact.qualityLabel || p.resolution,
        fps: exact.fps,
        sizeBytes: exact.sizeBytes ?? null,
        sourceUrl: exact.url,
        directMatch: true,
        needsTool: false,
      };
    }
    const adaptiveMatch = adaptiveStreams
      .filter((a) => a.height === p.height)
      .sort((a, b) => (a.container === 'mp4' ? -1 : 1) - (b.container === 'mp4' ? -1 : 1))[0];
    if (adaptiveMatch && bestAudio) {
      const estSize =
        adaptiveMatch.sizeBytes && bestAudio.sizeBytes
          ? adaptiveMatch.sizeBytes + bestAudio.sizeBytes
          : adaptiveMatch.sizeBytes ?? null;
      return {
        id: p.id,
        label: `${p.label} (HD Mux)`,
        shortLabel: p.shortLabel,
        category: 'video' as const,
        container: 'mp4',
        resolution: adaptiveMatch.qualityLabel || p.resolution,
        fps: adaptiveMatch.fps,
        sizeBytes: estSize,
        sourceUrl: adaptiveMatch.url,
        audioUrl: bestAudio.url,
        directMatch: true,
        needsTool: false,
      };
    }
    return {
      id: p.id,
      label: p.label,
      shortLabel: p.shortLabel,
      category: 'video' as const,
      container: 'mp4',
      resolution: p.resolution,
      sizeBytes: null,
      sourceUrl: bestCombinedVideoUrl,
      directMatch: false,
      needsTool: !bestMuxed && adaptiveStreams.length === 0,
    };
  });

  if (bestMuxed && !videoFormats.some((f) => f.directMatch)) {
    videoFormats.unshift({
      id: 'source_orig',
      label: `Combined Stream (${bestMuxed.qualityLabel || 'MP4'})`,
      shortLabel: bestMuxed.qualityLabel ? `${bestMuxed.qualityLabel} MP4` : 'Direct MP4',
      category: 'video',
      container: 'mp4',
      resolution: bestMuxed.qualityLabel || 'Native',
      fps: bestMuxed.fps,
      sizeBytes: bestMuxed.sizeBytes ?? null,
      sourceUrl: bestMuxed.url,
      directMatch: true,
      needsTool: false,
    });
  }

  const audioFormats: FormatOption[] = [
    {
      id: 'audio_320',
      label: 'High Audio (320kbps MP3)',
      shortLabel: 'MP3 320k',
      category: 'audio',
      container: 'mp3',
      bitrate: '320 kbps',
      sizeBytes: bestAudio?.sizeBytes ?? null,
      sourceUrl: bestAudio?.url || bestMuxed?.url || undefined,
      directMatch: Boolean(bestAudio?.url),
      needsTool: !bestAudio?.url && !bestMuxed?.url,
    },
    {
      id: 'audio_128',
      label: 'Standard Audio (128kbps MP3)',
      shortLabel: 'MP3 128k',
      category: 'audio',
      container: 'mp3',
      bitrate: '128 kbps',
      sizeBytes: lowAudio?.sizeBytes ?? null,
      sourceUrl: lowAudio?.url || bestAudio?.url || bestMuxed?.url || undefined,
      directMatch: Boolean(lowAudio?.url),
      needsTool: !lowAudio?.url && !bestMuxed?.url,
    },
  ];
  if (bestAudio) {
    audioFormats.push({
      id: 'audio_m4a',
      label: `Direct Audio (${bestAudio.bitrate || 'Best'})`,
      shortLabel: `${bestAudio.container.toUpperCase()} Best`,
      category: 'audio',
      container: bestAudio.container,
      bitrate: bestAudio.bitrate,
      sizeBytes: bestAudio.sizeBytes ?? null,
      sourceUrl: bestAudio.url,
      directMatch: true,
      needsTool: false,
    });
  }

  return [
    ...videoFormats,
    ...audioFormats,
    {
      id: 'image_orig',
      label: 'HD Thumbnail (JPG)',
      shortLabel: 'Cover IMG',
      category: 'image',
      container: 'jpg',
      resolution: '1280×720',
      sourceUrl: `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`,
      directMatch: true,
      needsTool: false,
    },
  ];
}

async function tryServerPipedYouTube(
  urlStr: string,
  attempts: string[]
): Promise<{ result: ProbeResult | null; hasVideo: boolean }> {
  const videoId = extractYouTubeVideoId(urlStr);
  if (!videoId) return { result: null, hasVideo: false };

  const probes = await Promise.all(
    SERVER_PIPED_INSTANCES.map(async (base): Promise<{ probe: ProbeResult | null; hasVideo: boolean; note: string }> => {
      const host = new URL(base).hostname;
      try {
        const { response } = await safeFetch(
          `${base}/streams/${videoId}`,
          { headers: { Accept: 'application/json' } },
          2,
          3500
        );
        if (!response.ok) return { probe: null, hasVideo: false, note: `${host}: HTTP ${response.status}` };
        const d = await serverSafeJson(response);
        if (!d || d.error) return { probe: null, hasVideo: false, note: `${host}: unavailable` };

        const videoStreams: any[] = Array.isArray(d.videoStreams) ? d.videoStreams : [];
        const audioStreams: any[] = Array.isArray(d.audioStreams) ? d.audioStreams : [];
        const muxed = videoStreams
          .filter((v) => {
            if (v?.videoOnly !== false) return false;
            if (typeof v?.url !== 'string' || !/^https?:\/\//i.test(v.url)) return false;
            if (isServerManifestUrl(v.url)) return false;
            const mime = String(v.mimeType || v.format || '').toLowerCase();
            if (mime.startsWith('audio/')) return false;
            const itag = extractServerItag(v.url);
            const isMp4 = mime.includes('mp4') || (itag !== null && SERVER_PROGRESSIVE_MP4_ITAGS.has(itag));
            if (!isMp4) return false;
            return itag === null || SERVER_PROGRESSIVE_MP4_ITAGS.has(itag);
          })
          .map((v) => {
            const url = String(v.url);
            const itag = extractServerItag(url);
            const height =
              (typeof v.height === 'number' && v.height > 0 ? v.height : 0) ||
              parseServerHeight(v.quality) ||
              serverHeightForItag(itag);
            return {
              url,
              height,
              itag,
              qualityLabel: v.quality ? String(v.quality) : height > 0 ? `${height}p` : undefined,
              fps: typeof v.fps === 'number' ? v.fps : undefined,
              sizeBytes: typeof v.contentLength === 'number' && v.contentLength > 0 ? v.contentLength : null,
            };
          });
        const adaptiveVideos = videoStreams
          .filter((v) => {
            if (v?.videoOnly !== true) return false;
            if (typeof v?.url !== 'string' || !/^https?:\/\//i.test(v.url)) return false;
            if (isServerManifestUrl(v.url)) return false;
            const mime = String(v.mimeType || v.format || '').toLowerCase();
            if (mime.startsWith('audio/')) return false;
            return true;
          })
          .map((v) => {
            const url = String(v.url);
            const itag = extractServerItag(url);
            const mime = String(v.mimeType || v.format || '').toLowerCase();
            const height =
              (typeof v.height === 'number' && v.height > 0 ? v.height : 0) ||
              parseServerHeight(v.quality) ||
              serverHeightForItag(itag);
            return {
              url,
              height,
              container: mime.includes('mp4') ? 'mp4' : 'webm',
              qualityLabel: v.quality ? String(v.quality) : height > 0 ? `${height}p` : undefined,
              fps: typeof v.fps === 'number' ? v.fps : undefined,
              sizeBytes: typeof v.contentLength === 'number' && v.contentLength > 0 ? v.contentLength : null,
            };
          })
          .filter((v) => v.height > 0);
        const audioSorted = audioStreams
          .filter((a) => typeof a?.url === 'string' && /^https?:\/\//i.test(a.url) && !isServerManifestUrl(a.url))
          .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))
          .map((a) => ({
            url: String(a.url),
            container: String(a.format || 'm4a').toLowerCase().includes('webm') ? 'webm' : 'm4a',
            bitrate: a.quality ? String(a.quality) : undefined,
            sizeBytes: typeof a.contentLength === 'number' && a.contentLength > 0 ? a.contentLength : null,
          }));
        if (muxed.length === 0 && adaptiveVideos.length === 0 && audioSorted.length === 0) {
          return { probe: null, hasVideo: false, note: `${host}: no streams` };
        }

        const title = sanitizeFilename(d.title || 'YouTube Video');
        const thumb = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
        const formats = buildServerYouTubeLadder(muxed, audioSorted, videoId, adaptiveVideos);
        const hasMuxedVideo = muxed.length > 0 || (adaptiveVideos.length > 0 && audioSorted.length > 0);
        const bestSize =
          [...muxed].sort((a, b) => b.height - a.height)[0]?.sizeBytes ??
          [...adaptiveVideos].sort((a, b) => b.height - a.height)[0]?.sizeBytes ??
          audioSorted[0]?.sizeBytes ??
          null;

        const probe: ProbeResult = {
          url: urlStr,
          platform: 'youtube',
          platformName: 'YouTube',
          title,
          author: d.uploader || 'YouTube',
          durationSec: typeof d.duration === 'number' && d.duration > 0 ? d.duration : null,
          thumbnailUrl: thumb,
          category: 'video',
          isDirectMedia: hasMuxedVideo,
          supportsRanges: true,
          contentType: hasMuxedVideo ? 'video/mp4' : 'audio/mp4',
          contentLength: bestSize,
          suggestedFilename: `${title}.mp4`,
          formats,
          engineUsed: 'piped',
          serverUsed: host,
          extractionTrace: [],
          canDownloadDirectly: true,
          note: hasMuxedVideo
            ? `Combined YouTube MP4 & audio streams extracted via ${host}.`
            : `Audio stream extracted via ${host} (no combined MP4 returned by backups).`,
        };
        return { probe, hasVideo: hasMuxedVideo, note: hasMuxedVideo ? `${host}: connected` : `${host}: audio-only` };
      } catch {
        return { probe: null, hasVideo: false, note: `${host}: unreachable` };
      }
    })
  );

  for (const p of probes) attempts.push(p.note);
  const videoHit = probes.find((p) => p.hasVideo && p.probe);
  if (videoHit?.probe) {
    videoHit.probe.extractionTrace = [...attempts];
    return { result: videoHit.probe, hasVideo: true };
  }
  const audioHit = probes.find((p) => p.probe);
  if (audioHit?.probe) {
    audioHit.probe.extractionTrace = [...attempts];
    return { result: audioHit.probe, hasVideo: false };
  }
  return { result: null, hasVideo: false };
}

async function tryServerInvidiousYouTube(
  urlStr: string,
  attempts: string[]
): Promise<{ result: ProbeResult | null; hasVideo: boolean }> {
  const videoId = extractYouTubeVideoId(urlStr);
  if (!videoId) return { result: null, hasVideo: false };

  const hosts = (await discoverServerInvidiousHosts()).slice(0, 4);
  const probes = await Promise.all(
    hosts.map(async (base): Promise<{ probe: ProbeResult | null; hasVideo: boolean; note: string }> => {
      const host = new URL(base).hostname;
      try {
        const { response } = await safeFetch(
          `${base}/api/v1/videos/${videoId}`,
          { headers: { Accept: 'application/json' } },
          2,
          3500
        );
        if (!response.ok) return { probe: null, hasVideo: false, note: `${host}: HTTP ${response.status}` };
        const d = await serverSafeJson(response);
        if (!d || d.error) return { probe: null, hasVideo: false, note: `${host}: unavailable` };

        const formatStreams: any[] = Array.isArray(d.formatStreams) ? d.formatStreams : [];
        const adaptiveFormats: any[] = Array.isArray(d.adaptiveFormats) ? d.adaptiveFormats : [];
        const muxed = formatStreams
          .filter((v) => {
            if (typeof v?.url !== 'string' || !/^https?:\/\//i.test(v.url)) return false;
            if (isServerManifestUrl(v.url)) return false;
            const typeStr = String(v?.container || v?.type || '').toLowerCase();
            const itag = v?.itag ? String(v.itag) : extractServerItag(v.url);
            const isProgressive = itag !== null && SERVER_PROGRESSIVE_MP4_ITAGS.has(itag);
            if (!typeStr.includes('mp4') && !isProgressive) return false;
            if (typeStr.startsWith('audio/')) return false;
            if (typeStr.includes('codecs=') && !typeStr.includes('mp4a') && !isProgressive) return false;
            return true;
          })
          .map((v) => {
            const url = String(v.url);
            const itag = v?.itag ? String(v.itag) : extractServerItag(url);
            const height =
              parseServerHeight(v.qualityLabel || v.quality) || serverHeightForItag(itag);
            return {
              url,
              height,
              itag,
              qualityLabel:
                v.qualityLabel || v.quality
                  ? String(v.qualityLabel || v.quality)
                  : height > 0
                  ? `${height}p`
                  : undefined,
              fps: typeof v.fps === 'number' ? v.fps : undefined,
              sizeBytes: v.clen && /^\d+$/.test(String(v.clen)) ? Number(v.clen) : null,
            };
          });
        const adaptiveVideos = adaptiveFormats
          .filter(
            (v) =>
              typeof v?.url === 'string' &&
              /^https?:\/\//i.test(v.url) &&
              !isServerManifestUrl(v.url) &&
              String(v?.type || '').startsWith('video/')
          )
          .map((v) => {
            const url = String(v.url);
            const itag = v?.itag ? String(v.itag) : extractServerItag(url);
            const typeStr = String(v?.container || v?.type || '').toLowerCase();
            const height = parseServerHeight(v.qualityLabel || v.quality) || serverHeightForItag(itag);
            return {
              url,
              height,
              container: typeStr.includes('mp4') ? 'mp4' : 'webm',
              qualityLabel: v.qualityLabel || v.quality ? String(v.qualityLabel || v.quality) : height > 0 ? `${height}p` : undefined,
              fps: typeof v.fps === 'number' ? v.fps : undefined,
              sizeBytes: v.clen && /^\d+$/.test(String(v.clen)) ? Number(v.clen) : null,
            };
          })
          .filter((v) => v.height > 0);
        const audioStreams = adaptiveFormats
          .filter(
            (a) =>
              typeof a?.url === 'string' &&
              /^https?:\/\//i.test(a.url) &&
              !isServerManifestUrl(a.url) &&
              String(a?.type || '').startsWith('audio/')
          )
          .sort((a, b) => Number(b.bitrate || 0) - Number(a.bitrate || 0))
          .map((a) => {
            const isWebm = String(a.container || a.type || '').toLowerCase().includes('webm');
            return {
              url: String(a.url),
              container: isWebm ? 'webm' : 'm4a',
              bitrate: a.bitrate ? `${Math.round(Number(a.bitrate) / 1000)}k` : undefined,
              sizeBytes: a.clen && /^\d+$/.test(String(a.clen)) ? Number(a.clen) : null,
            };
          });
        if (muxed.length === 0 && adaptiveVideos.length === 0 && audioStreams.length === 0) {
          return { probe: null, hasVideo: false, note: `${host}: no streams` };
        }

        const title = sanitizeFilename(d.title || 'YouTube Video');
        const thumb = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
        const formats = buildServerYouTubeLadder(muxed, audioStreams, videoId, adaptiveVideos);
        const hasMuxedVideo = muxed.length > 0 || (adaptiveVideos.length > 0 && audioStreams.length > 0);
        const bestSize =
          [...muxed].sort((a, b) => b.height - a.height)[0]?.sizeBytes ??
          [...adaptiveVideos].sort((a, b) => b.height - a.height)[0]?.sizeBytes ??
          audioStreams[0]?.sizeBytes ??
          null;

        const probe: ProbeResult = {
          url: urlStr,
          platform: 'youtube',
          platformName: 'YouTube',
          title,
          author: d.author || 'YouTube',
          durationSec: typeof d.lengthSeconds === 'number' && d.lengthSeconds > 0 ? d.lengthSeconds : null,
          thumbnailUrl: thumb,
          category: 'video',
          isDirectMedia: hasMuxedVideo,
          supportsRanges: true,
          contentType: hasMuxedVideo ? 'video/mp4' : 'audio/mp4',
          contentLength: bestSize,
          suggestedFilename: `${title}.mp4`,
          formats,
          engineUsed: 'invidious',
          serverUsed: host,
          extractionTrace: [],
          canDownloadDirectly: true,
          note: hasMuxedVideo
            ? `Combined YouTube MP4 & audio streams extracted via Invidious (${host}).`
            : `Audio stream extracted via Invidious (${host}) (no combined MP4 returned by backups).`,
        };
        return { probe, hasVideo: hasMuxedVideo, note: hasMuxedVideo ? `${host}: connected` : `${host}: audio-only` };
      } catch {
        return { probe: null, hasVideo: false, note: `${host}: unreachable` };
      }
    })
  );

  for (const p of probes) attempts.push(p.note);
  const videoHit = probes.find((p) => p.hasVideo && p.probe);
  if (videoHit?.probe) {
    videoHit.probe.extractionTrace = [...attempts];
    return { result: videoHit.probe, hasVideo: true };
  }
  const audioHit = probes.find((p) => p.probe);
  if (audioHit?.probe) {
    audioHit.probe.extractionTrace = [...attempts];
    return { result: audioHit.probe, hasVideo: false };
  }
  return { result: null, hasVideo: false };
}

function buildServerCobaltProbe(
  d: any,
  urlStr: string,
  platform: { id: PlatformId; name: string },
  host: string,
  attempts: string[]
): ProbeResult | null {
  if (!d || d.status === 'error') return null;
  if (
    (d.status === 'tunnel' || d.status === 'redirect' || d.status === 'stream') &&
    typeof d.url === 'string' &&
    /^https?:\/\//i.test(d.url)
  ) {
    const title = sanitizeFilename(
      typeof d.filename === 'string'
        ? d.filename.replace(/\.[a-z0-9]{2,5}$/i, '')
        : `${platform.name} Media`
    );
    const container =
      (typeof d.filename === 'string' && d.filename.match(/\.([a-z0-9]{2,5})$/i)?.[1]?.toLowerCase()) ||
      'mp4';
    const detectedCategory: MediaCategory = ['mp3', 'm4a', 'wav', 'ogg', 'opus'].includes(container)
      ? 'audio'
      : ['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(container)
      ? 'image'
      : 'video';
    if (platform.id === 'youtube' && detectedCategory === 'image') {
      return null;
    }
    const category: MediaCategory = detectedCategory;
    return {
      url: urlStr,
      platform: platform.id,
      platformName: platform.name,
      title,
      author: platform.name,
      durationSec: null,
      thumbnailUrl: null,
      category,
      isDirectMedia: true,
      supportsRanges: true,
      contentType:
        category === 'audio' ? 'audio/mpeg' : category === 'image' ? 'image/jpeg' : 'video/mp4',
      contentLength: null,
      suggestedFilename: `${title}.${container}`,
      formats: buildStandardFormats(category, d.url, container, null, false, null),
      engineUsed: 'cobalt',
      serverUsed: host,
      extractionTrace: [...attempts],
      canDownloadDirectly: true,
      note: `Direct stream extracted via ${host}.`,
    };
  }
  if (d.status === 'picker' && Array.isArray(d.picker) && d.picker.length > 0) {
    const firstVideo = d.picker.find((p: any) => p?.type === 'video' && typeof p?.url === 'string');
    const first = firstVideo || d.picker.find((p: any) => typeof p?.url === 'string');
    if (!first) return null;
    const isPhoto = first.type === 'photo';
    if (platform.id === 'youtube' && isPhoto) return null;
    const category: MediaCategory = isPhoto ? 'image' : 'video';
    const container = isPhoto ? 'jpg' : 'mp4';
    const thumb = typeof first.thumb === 'string' ? first.thumb : isPhoto ? first.url : null;
    const title = sanitizeFilename(`${platform.name} ${isPhoto ? 'Photo' : 'Video'}`);
    return {
      url: urlStr,
      platform: platform.id,
      platformName: platform.name,
      title,
      author: platform.name,
      durationSec: null,
      thumbnailUrl: thumb,
      category,
      isDirectMedia: true,
      supportsRanges: true,
      contentType: isPhoto ? 'image/jpeg' : 'video/mp4',
      contentLength: null,
      suggestedFilename: `${title}.${container}`,
      formats: d.picker
        .filter((p: any) => typeof p?.url === 'string')
        .slice(0, 8)
        .map((p: any, idx: number) => ({
          id: `picker_${idx}`,
          label: `${p.type === 'photo' ? 'Photo' : 'Video'} #${idx + 1}`,
          shortLabel: `${p.type === 'photo' ? 'Photo' : 'Video'} ${idx + 1}`,
          category: p.type === 'photo' ? 'image' : 'video',
          container: p.type === 'photo' ? 'jpg' : 'mp4',
          sourceUrl: p.url,
          directMatch: idx === 0,
          needsTool: false,
        })),
      engineUsed: 'cobalt',
      serverUsed: host,
      extractionTrace: [...attempts],
      canDownloadDirectly: true,
      note: `Extracted ${d.picker.length} media item(s) via ${host}.`,
    };
  }
  return null;
}

async function tryServerCobalt(
  urlStr: string,
  platform: { id: PlatformId; name: string },
  customCobaltUrl: string | undefined,
  attempts: string[]
): Promise<ProbeResult | null> {
  const candidates: Array<{ url: string; allowV7: boolean }> = [];
  const rawList: Array<{ raw?: string; allowV7: boolean }> = [
    { raw: customCobaltUrl, allowV7: true },
    { raw: process.env.COBALT_API_URL, allowV7: true },
    { raw: 'https://api.cobalt.tools/', allowV7: false },
    { raw: 'https://cobalt-backend.canine.tools/', allowV7: false },
    { raw: 'https://capi.3kh0.net/', allowV7: false },
  ];
  for (const item of rawList) {
    if (!item.raw || !item.raw.trim()) continue;
    try {
      const valid = await validatePublicHttpUrl(item.raw.trim());
      if (!valid.pathname.endsWith('/')) valid.pathname += '/';
      const s = valid.toString();
      if (!candidates.some((c) => c.url === s)) candidates.push({ url: s, allowV7: item.allowV7 });
    } catch {
      // Skip invalid or private URL
    }
  }

  for (const candidate of candidates) {
    const endpoint = candidate.url;
    const host = new URL(endpoint).hostname;
    try {
      const { response } = await safeFetch(
        endpoint,
        {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            url: urlStr,
            videoQuality: 'max',
            audioFormat: 'mp3',
            filenameStyle: 'pretty',
          }),
        },
        2,
        4000
      );
      const d = await serverSafeJson(response);
      if (d) {
        if (d.status === 'error') {
          const code = typeof d.error?.code === 'string' ? d.error.code : '';
          attempts.push(`${host}: ${/auth|jwt|turnstile|api_key/i.test(code) ? 'auth required' : code || 'error'}`);
          continue;
        }
        const hit = buildServerCobaltProbe(d, urlStr, platform, host, [...attempts, `${host}: connected`]);
        if (hit) {
          attempts.push(`${host}: connected`);
          return hit;
        }
      }
      if (candidate.allowV7 && (response.status === 404 || response.status === 405)) {
        const legacyEndpoint = new URL('/api/json', endpoint).toString();
        const { response: lRes } = await safeFetch(
          legacyEndpoint,
          {
            method: 'POST',
            headers: {
              Accept: 'application/json',
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              url: urlStr,
              vQuality: '1080',
              aFormat: 'mp3',
              filenamePattern: 'pretty',
            }),
          },
          2,
          6000
        );
        const lData = await serverSafeJson(lRes);
        const lHit = buildServerCobaltProbe(lData, urlStr, platform, `${host} (v7)`, [
          ...attempts,
          `${host} (v7): connected`,
        ]);
        if (lHit) {
          attempts.push(`${host} (v7): connected`);
          return lHit;
        }
      }
      attempts.push(`${host}: HTTP ${response.status}`);
    } catch {
      attempts.push(`${host}: unreachable`);
    }
  }
  return null;
}

export async function probeMediaUrl(rawUrl: string, customCobaltUrl?: string): Promise<ProbeResult> {
  const validUrl = await validatePublicHttpUrl(rawUrl);
  const urlStr = validUrl.toString();
  const platform = detectPlatform(urlStr);

  // 1. Check direct HTTP media first when URL looks like a direct file or non-social host
  let directHeadInfo: {
    contentType: string | null;
    contentLength: number | null;
    supportsRanges: boolean;
    finalUrl: string;
  } | null = null;

  if (platform.id === 'direct') {
    try {
      const { response, finalUrl } = await safeFetch(urlStr, { method: 'HEAD' }, 5, 9000);
      if (response.ok) {
        const ct = response.headers.get('content-type');
        const clHeader = response.headers.get('content-length');
        const cl = clHeader && /^\d+$/.test(clHeader) ? Number(clHeader) : null;
        const acceptRanges = (response.headers.get('accept-ranges') || '').toLowerCase();
        directHeadInfo = {
          contentType: ct,
          contentLength: cl,
          supportsRanges: acceptRanges.includes('bytes'),
          finalUrl,
        };
      }
    } catch {
      // Fall through to GET/OG
    }

    if (
      directHeadInfo &&
      directHeadInfo.contentType &&
      /^(video|audio|image)\/|application\/(octet-stream|zip|x-rar|x-7z|pdf|vnd\.android|x-msdownload|x-apple-diskimage|x-iso|gzip|x-tar|x-gzip|x-bzip2|x-xz|vnd\.microsoft|x-debian|x-rpm|epub)/i.test(
        directHeadInfo.contentType
      )
    ) {
      const cat = guessCategoryFromContentTypeOrUrl(directHeadInfo.contentType, directHeadInfo.finalUrl);
      const ext = guessContainerFromUrlOrType(directHeadInfo.contentType, directHeadInfo.finalUrl, cat);
      const rawName = decodeURIComponent(new URL(directHeadInfo.finalUrl).pathname.split('/').pop() || 'media');
      const baseTitle = sanitizeFilename(rawName.replace(/\.[a-z0-9]{2,5}$/i, '') || 'Direct Media');
      const directHost = new URL(directHeadInfo.finalUrl).hostname;
      return {
        url: urlStr,
        platform: 'direct',
        platformName: 'Direct Link',
        title: baseTitle,
        author: directHost,
        durationSec: null,
        thumbnailUrl: cat === 'image' ? directHeadInfo.finalUrl : null,
        category: cat,
        isDirectMedia: true,
        supportsRanges: directHeadInfo.supportsRanges,
        contentType: directHeadInfo.contentType,
        contentLength: directHeadInfo.contentLength,
        suggestedFilename: `${baseTitle}.${ext}`,
        formats: buildStandardFormats(cat, directHeadInfo.finalUrl, ext, directHeadInfo.contentLength, false),
        engineUsed: 'direct-http',
        serverUsed: directHost,
        extractionTrace: [`${directHost}: direct HTTP`],
        canDownloadDirectly: true,
      };
    }
  }

  const attempts: string[] = [];

  // 2. If yt-dlp is installed, use it for rich real format discovery on social platforms
  const ytdlp = await findYtdlp();
  if (ytdlp.path && platform.id !== 'direct') {
    const info = await probeWithYtdlp(ytdlp.path, urlStr);
    if (info) {
      const title = sanitizeFilename(info.title || `${platform.name} Media`);
      const formats = mapYtdlpFormats(info);
      return {
        url: urlStr,
        platform: platform.id,
        platformName: platform.name,
        title,
        author: info.uploader || info.channel || platform.name,
        durationSec: typeof info.duration === 'number' ? info.duration : null,
        thumbnailUrl: typeof info.thumbnail === 'string' ? info.thumbnail : null,
        category: 'video',
        isDirectMedia: false,
        supportsRanges: true,
        contentType: 'video/mp4',
        contentLength: formats[0]?.sizeBytes ?? null,
        suggestedFilename: `${title}.mp4`,
        formats,
        engineUsed: 'yt-dlp',
        serverUsed: 'Local Server (yt-dlp)',
        extractionTrace: ['Local yt-dlp: connected'],
        canDownloadDirectly: true,
      };
    }
    attempts.push('Local yt-dlp: no stream');
  }

  // 3. Reddit public JSON extraction (real direct video/image links without yt-dlp)
  if (platform.id === 'reddit') {
    const redditResult = await tryRedditJson(urlStr);
    if (redditResult) return redditResult;
    attempts.push('www.reddit.com: no stream');
  }

  // 3b. Platform-specific public JSON extractors (TikWM, fxtwitter, Piped, Invidious) + Cobalt waterfall
  if (platform.id === 'tiktok') {
    const tikResult = await tryServerTikWm(urlStr);
    if (tikResult) return tikResult;
    attempts.push('www.tikwm.com: no stream');
  }
  if (platform.id === 'twitter') {
    const fxResult = await tryServerFxTwitter(urlStr);
    if (fxResult) return fxResult;
    attempts.push('api.fxtwitter.com: no stream');
  }
  let serverYtAudioBackup: ProbeResult | null = null;
  if (platform.id === 'youtube') {
    // 1. Try user's custom Cobalt URL (or env COBALT_API_URL) first for instant 1080p/4K
    if (customCobaltUrl?.trim() || process.env.COBALT_API_URL?.trim()) {
      const customCobaltResult = await tryServerCobalt(urlStr, platform, customCobaltUrl, attempts);
      if (customCobaltResult) return customCobaltResult;
    }
    // 2. Run Piped and Invidious pools in parallel for much faster probing
    const [pipedResult, invResult] = await Promise.all([
      tryServerPipedYouTube(urlStr, attempts),
      tryServerInvidiousYouTube(urlStr, attempts),
    ]);
    if (pipedResult.hasVideo && pipedResult.result) return pipedResult.result;
    if (invResult.hasVideo && invResult.result) return invResult.result;
    serverYtAudioBackup = pipedResult.result || invResult.result;
  }
  if (platform.id !== 'direct' && !(platform.id === 'youtube' && (customCobaltUrl?.trim() || process.env.COBALT_API_URL?.trim()))) {
    const cobaltResult = await tryServerCobalt(urlStr, platform, customCobaltUrl, attempts);
    if (cobaltResult) return cobaltResult;
  }
  if (serverYtAudioBackup) {
    serverYtAudioBackup.extractionTrace = [...attempts];
    return serverYtAudioBackup;
  }

  // 4. Official oEmbed metadata for YouTube / TikTok / X
  const oembed = await tryOEmbed(platform.id, urlStr);
  if (oembed) attempts.push('oEmbed: metadata');

  // 5. OpenGraph & embedded JSON inspection (includes Instagram /embed/captioned/ and Facebook m.facebook.com)
  const urlsToScan: string[] = [];
  if (platform.id === 'instagram') {
    const m = urlStr.match(/instagram\.com\/(p|reel|reels|tv)\/([A-Za-z0-9_-]+)/i);
    if (m) {
      const kind = m[1].toLowerCase() === 'reels' ? 'reel' : m[1].toLowerCase();
      urlsToScan.push(`https://www.instagram.com/${kind}/${m[2]}/embed/captioned/`);
    }
  }
  if (platform.id === 'facebook') {
    const mob = urlStr.replace(/^https?:\/\/(?:www\.)?facebook\.com/i, 'https://m.facebook.com');
    if (mob !== urlStr) urlsToScan.push(mob);
  }
  urlsToScan.push(urlStr);

  let ogTitle: string | null = null;
  let ogImage: string | null = null;
  let ogVideo: string | null = null;
  let ogSdVideo: string | null = null;
  let ogHost = new URL(urlStr).hostname;

  for (const scanUrl of urlsToScan) {
    try {
      const { response } = await safeFetch(scanUrl, { method: 'GET', headers: { Accept: 'text/html' } }, 4, 8000);
      const ct = response.headers.get('content-type') || '';
      if (response.ok && ct.includes('text/html')) {
        const reader = response.body?.getReader();
        let html = '';
        if (reader) {
          const decoder = new TextDecoder();
          while (html.length < 450_000) {
            const { done, value } = await reader.read();
            if (done) break;
            html += decoder.decode(value, { stream: true });
          }
          await reader.cancel().catch(() => {});
        }
        const extracted = extractSocialMediaFromHtml(html);
        if (!ogTitle && extracted.title) ogTitle = extracted.title;
        if (!ogImage && extracted.imageUrl) ogImage = extracted.imageUrl;
        if (extracted.videoUrl) {
          ogVideo = extracted.videoUrl;
          ogSdVideo = extracted.sdVideoUrl;
          ogHost = new URL(scanUrl).hostname;
          attempts.push(`${ogHost}: connected`);
          break;
        }
        attempts.push(`${new URL(scanUrl).hostname}: no direct video`);
      } else {
        await response.body?.cancel().catch(() => {});
      }
    } catch {
      attempts.push(`${new URL(scanUrl).hostname}: unreachable`);
    }
  }

  const finalTitle = sanitizeFilename(
    oembed?.title || ogTitle || `${platform.name} Media Link`
  );
  const finalThumb = oembed?.thumbnailUrl || ogImage || null;
  const hasDirectVideo = Boolean(ogVideo && /^https?:\/\//i.test(ogVideo));
  const category: MediaCategory = hasDirectVideo
    ? 'video'
    : finalThumb && !ogVideo && platform.id === 'direct'
    ? 'image'
    : 'video';

  const formats = buildStandardFormats(
    category,
    hasDirectVideo ? ogVideo : null,
    'mp4',
    null,
    !hasDirectVideo && !ytdlp.path,
    finalThumb
  );
  if (hasDirectVideo && ogSdVideo) {
    formats.splice(1, 0, {
      id: '720p_sd',
      label: 'Standard Stream (MP4)',
      shortLabel: 'SD MP4',
      category: 'video',
      container: 'mp4',
      resolution: 'SD',
      sourceUrl: ogSdVideo,
      directMatch: false,
      needsTool: false,
    });
  }

  return {
    url: urlStr,
    platform: platform.id,
    platformName: platform.name,
    title: finalTitle,
    author: oembed?.author || platform.name,
    durationSec: null,
    thumbnailUrl: finalThumb,
    category,
    isDirectMedia: hasDirectVideo,
    supportsRanges: hasDirectVideo,
    contentType: hasDirectVideo ? 'video/mp4' : null,
    contentLength: null,
    suggestedFilename: `${finalTitle}.mp4`,
    formats,
    engineUsed: hasDirectVideo ? 'opengraph' : oembed ? 'oembed' : ogTitle ? 'opengraph' : 'fallback',
    serverUsed: hasDirectVideo
      ? `${ogHost} (direct)`
      : oembed
      ? 'oEmbed (metadata)'
      : ogTitle
      ? `${ogHost} (metadata)`
      : 'Fallback',
    extractionTrace: attempts,
    canDownloadDirectly: hasDirectVideo,
    note: hasDirectVideo
      ? `Direct video stream discovered via ${ogHost} and ready for multi-connection download.`
      : ytdlp.path
      ? `${platform.name} protected this link from automated inspection. Confirm it is public and retry.`
      : `Metadata loaded after trying ${attempts.length} fallback source(s). For protected ${platform.name} streams, add an open Cobalt API URL in Settings or install yt-dlp on the host.`,
  };
}
