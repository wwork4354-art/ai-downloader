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

  const match = urlStr.split('?')[0].match(/\.([a-z0-9]{2,5})$/i);
  if (match) return match[1].toLowerCase();

  if (category === 'audio') return 'mp3';
  if (category === 'image') return 'jpg';
  return 'mp4';
}

export function buildStandardFormats(
  category: MediaCategory,
  directUrl?: string | null,
  directContainer?: string | null,
  directSize?: number | null,
  needsTool = false,
  thumbnailUrl?: string | null
): FormatOption[] {
  const videoFormats: FormatOption[] = [
    {
      id: '2160p',
      label: '4K Ultra HD (2160p)',
      shortLabel: '4K MP4',
      category: 'video',
      container: 'mp4',
      resolution: '3840×2160',
      ytdlpFormat: 'bestvideo[height<=2160][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=2160]+bestaudio/best[height<=2160]',
      sourceUrl: !needsTool && category === 'video' ? directUrl ?? undefined : undefined,
      sizeBytes: category === 'video' ? directSize ?? null : null,
      directMatch: !needsTool && category === 'video',
      needsTool,
    },
    {
      id: '1440p',
      label: '2K Quad HD (1440p)',
      shortLabel: '2K MP4',
      category: 'video',
      container: 'mp4',
      resolution: '2560×1440',
      ytdlpFormat: 'bestvideo[height<=1440][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=1440]+bestaudio/best[height<=1440]',
      sourceUrl: !needsTool && category === 'video' ? directUrl ?? undefined : undefined,
      sizeBytes: category === 'video' && directSize ? Math.round(directSize * 0.65) : null,
      directMatch: false,
      needsTool,
    },
    {
      id: '1080p',
      label: 'Full HD (1080p)',
      shortLabel: '1080p MP4',
      category: 'video',
      container: 'mp4',
      resolution: '1920×1080',
      ytdlpFormat: 'bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=1080]+bestaudio/best[height<=1080]',
      sourceUrl: !needsTool && category === 'video' ? directUrl ?? undefined : undefined,
      sizeBytes: category === 'video' && directSize ? Math.round(directSize * 0.45) : null,
      directMatch: false,
      needsTool,
    },
    {
      id: '720p',
      label: 'HD Ready (720p)',
      shortLabel: '720p MP4',
      category: 'video',
      container: 'mp4',
      resolution: '1280×720',
      ytdlpFormat: 'bestvideo[height<=720][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=720]+bestaudio/best[height<=720]',
      sourceUrl: !needsTool && category === 'video' ? directUrl ?? undefined : undefined,
      sizeBytes: category === 'video' && directSize ? Math.round(directSize * 0.28) : null,
      directMatch: false,
      needsTool,
    },
    {
      id: '480p',
      label: 'Standard (480p)',
      shortLabel: '480p MP4',
      category: 'video',
      container: 'mp4',
      resolution: '854×480',
      ytdlpFormat: 'bestvideo[height<=480][ext=mp4]+bestaudio[ext=m4a]/best[height<=480]',
      sourceUrl: !needsTool && category === 'video' ? directUrl ?? undefined : undefined,
      sizeBytes: category === 'video' && directSize ? Math.round(directSize * 0.16) : null,
      directMatch: false,
      needsTool,
    },
  ];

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
      label: 'MP3 High Quality',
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
    .replace(/&#x27;/g, "'")
    .replace(/&#x2F;/g, '/');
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
    { height: 2160, id: '2160p', label: '4K Ultra HD (2160p)', shortLabel: '4K MP4', resolution: '3840×2160' },
    { height: 1440, id: '1440p', label: '2K Quad HD (1440p)', shortLabel: '2K MP4', resolution: '2560×1440' },
    { height: 1080, id: '1080p', label: 'Full HD (1080p)', shortLabel: '1080p MP4', resolution: '1920×1080' },
    { height: 720, id: '720p', label: 'HD Ready (720p)', shortLabel: '720p MP4', resolution: '1280×720' },
    { height: 480, id: '480p', label: 'Standard (480p)', shortLabel: '480p MP4', resolution: '854×480' },
  ];

  const maxH = seenHeights.size > 0 ? Math.max(...seenHeights) : 1080;

  for (const t of targets) {
    if (t.height <= maxH || targets.indexOf(t) >= 2) {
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
  }

  formats.push(
    {
      id: 'audio_320',
      label: 'MP3 High Quality',
      shortLabel: 'MP3 320k',
      category: 'audio',
      container: 'mp3',
      bitrate: '320 kbps',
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
    const data: any = await response.json();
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
    const json: any = await response.json();
    return {
      title: typeof json.title === 'string' ? json.title : undefined,
      author: typeof json.author_name === 'string' ? json.author_name : undefined,
      thumbnailUrl: typeof json.thumbnail_url === 'string' ? json.thumbnail_url : undefined,
    };
  } catch {
    return null;
  }
}

export async function probeMediaUrl(rawUrl: string): Promise<ProbeResult> {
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
      /^(video|audio|image)\/|application\/octet-stream/i.test(directHeadInfo.contentType)
    ) {
      const cat = guessCategoryFromContentTypeOrUrl(directHeadInfo.contentType, directHeadInfo.finalUrl);
      const ext = guessContainerFromUrlOrType(directHeadInfo.contentType, directHeadInfo.finalUrl, cat);
      const rawName = decodeURIComponent(new URL(directHeadInfo.finalUrl).pathname.split('/').pop() || 'media');
      const baseTitle = sanitizeFilename(rawName.replace(/\.[a-z0-9]{2,5}$/i, '') || 'Direct Media');
      return {
        url: urlStr,
        platform: 'direct',
        platformName: 'Direct Link',
        title: baseTitle,
        author: new URL(directHeadInfo.finalUrl).hostname,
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
        canDownloadDirectly: true,
      };
    }
  }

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
        canDownloadDirectly: true,
      };
    }
  }

  // 3. Reddit public JSON extraction (real direct video/image links without yt-dlp)
  if (platform.id === 'reddit') {
    const redditResult = await tryRedditJson(urlStr);
    if (redditResult) return redditResult;
  }

  // 4. Official oEmbed metadata for YouTube / TikTok / X
  const oembed = await tryOEmbed(platform.id, urlStr);

  // 5. OpenGraph inspection (captures direct og:video / og:image when exposed)
  let ogTitle: string | null = null;
  let ogImage: string | null = null;
  let ogVideo: string | null = null;
  try {
    const { response } = await safeFetch(urlStr, { method: 'GET', headers: { Accept: 'text/html' } }, 4, 8000);
    const ct = response.headers.get('content-type') || '';
    if (response.ok && ct.includes('text/html')) {
      const reader = response.body?.getReader();
      let html = '';
      if (reader) {
        const decoder = new TextDecoder();
        while (html.length < 180_000) {
          const { done, value } = await reader.read();
          if (done) break;
          html += decoder.decode(value, { stream: true });
          if (html.includes('</head>')) break;
        }
        await reader.cancel().catch(() => {});
      }
      ogTitle = extractMetaTag(html, 'og:title') || extractMetaTag(html, 'twitter:title') || extractTitleTag(html);
      ogImage = extractMetaTag(html, 'og:image') || extractMetaTag(html, 'twitter:image');
      ogVideo =
        extractMetaTag(html, 'og:video:secure_url') ||
        extractMetaTag(html, 'og:video:url') ||
        extractMetaTag(html, 'og:video');
    } else {
      await response.body?.cancel().catch(() => {});
    }
  } catch {
    // Graceful fallback below
  }

  const finalTitle = sanitizeFilename(
    oembed?.title || ogTitle || `${platform.name} Media Link`
  );
  const finalThumb = oembed?.thumbnailUrl || ogImage || null;
  const hasDirectVideo = Boolean(ogVideo && /^https?:\/\//i.test(ogVideo) && /\.(mp4|webm|mov)(\?|$)/i.test(ogVideo));
  const category: MediaCategory = hasDirectVideo ? 'video' : finalThumb && !ogVideo && platform.id === 'direct' ? 'image' : 'video';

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
    formats: buildStandardFormats(
      category,
      hasDirectVideo ? ogVideo : null,
      'mp4',
      null,
      !hasDirectVideo && !ytdlp.path,
      finalThumb
    ),
    engineUsed: hasDirectVideo ? 'opengraph' : oembed ? 'oembed' : ogTitle ? 'opengraph' : 'fallback',
    canDownloadDirectly: hasDirectVideo,
    note: hasDirectVideo
      ? 'Direct video stream discovered in page metadata and ready for multi-connection download.'
      : ytdlp.path
      ? `${platform.name} protected this link from automated inspection. Confirm it is public and retry.`
      : `Metadata loaded. To download ${platform.name} 4K/HD streams directly from this server, install yt-dlp on the host (direct MP4/MP3/image links and cover thumbnails download immediately).`,
  };
}
