import type { FormatOption, MediaCategory, PlatformId, ProbeResult } from '../types';
import { fetchWithTimeout, safeReadJson } from './http';

export const DEFAULT_COBALT_INSTANCES = [
  'https://api.cobalt.tools/',
  'https://cobalt-backend.canine.tools/',
  'https://capi.3kh0.net/',
];

const PIPED_INSTANCES = [
  'https://api.piped.private.coffee',
  'https://pipedapi.leptons.xyz',
  'https://pipedapi.kavin.rocks',
];

const FALLBACK_INVIDIOUS_INSTANCES = [
  'https://invidious.nerdvpn.de',
  'https://invidious.tiekoetter.com',
  'https://yt.chocolatemoo53.com',
];

const CORS_PROXIES: Array<{ name: string; build: (url: string) => string }> = [
  { name: 'allorigins.win', build: (u) => `https://api.allorigins.win/raw?url=${encodeURIComponent(u)}` },
  { name: 'codetabs.com', build: (u) => `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(u)}` },
  { name: 'corsproxy.io', build: (u) => `https://corsproxy.io/?url=${encodeURIComponent(u)}` },
];

const INVIDIOUS_CACHE_KEY = 'sj_invidious_instances_v1';
const INVIDIOUS_CACHE_TTL_MS = 10 * 60 * 1000;
let memoryInvidiousCache: { ts: number; hosts: string[] } | null = null;

export interface CobaltTestResult {
  ok: boolean;
  endpoint: string;
  host: string;
  latencyMs: number;
  version: string | null;
  servicesCount: number | null;
  authStatus: 'open' | 'auth-required' | 'unknown';
  errorCode?: string;
  message: string;
  testedCount?: number;
  onlineCount?: number;
}

interface PlatformDef {
  id: PlatformId;
  name: string;
  domains: string[];
}

const CLIENT_PLATFORMS: PlatformDef[] = [
  { id: 'youtube', name: 'YouTube', domains: ['youtube.com', 'youtu.be', 'm.youtube.com', 'music.youtube.com'] },
  { id: 'instagram', name: 'Instagram', domains: ['instagram.com', 'instagr.am'] },
  { id: 'facebook', name: 'Facebook', domains: ['facebook.com', 'fb.watch', 'm.facebook.com', 'fb.com'] },
  { id: 'snapchat', name: 'Snapchat', domains: ['snapchat.com', 'story.snapchat.com', 't.snapchat.com'] },
  { id: 'tiktok', name: 'TikTok', domains: ['tiktok.com', 'vm.tiktok.com', 'vt.tiktok.com'] },
  { id: 'reddit', name: 'Reddit', domains: ['reddit.com', 'redd.it', 'v.redd.it', 'i.redd.it'] },
  { id: 'twitter', name: 'X / Twitter', domains: ['twitter.com', 'x.com', 't.co', 'mobile.twitter.com'] },
  { id: 'linkedin', name: 'LinkedIn', domains: ['linkedin.com', 'lnkd.in'] },
];

export function detectPlatformClient(urlStr: string): { id: PlatformId; name: string } {
  try {
    const host = new URL(urlStr).hostname.toLowerCase().replace(/^www\./, '');
    for (const p of CLIENT_PLATFORMS) {
      if (p.domains.some((d) => host === d || host.endsWith('.' + d))) {
        return { id: p.id, name: p.name };
      }
    }
  } catch {
    // Fall through
  }
  return { id: 'direct', name: 'Direct Link' };
}

function cleanFilename(input: string): string {
  const cleaned = input
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  return cleaned || 'Media Download';
}

function guessMediaExt(urlStr: string): { category: MediaCategory; ext: string } | null {
  try {
    const pathname = new URL(urlStr).pathname.toLowerCase();
    const match = pathname.match(
      /\.(mp4|webm|mov|m4v|mkv|avi|mp3|m4a|wav|ogg|flac|aac|opus|jpg|jpeg|png|webp|gif|avif|exe|msi|apk|xapk|zip|rar|7z|iso|dmg|pkg|deb|rpm|appimage|tar|gz|bz2|xz|bin|img|pdf|doc|docx|xls|xlsx|ppt|pptx|csv|txt|epub|torrent)$/
    );
    if (!match) return null;
    const ext = match[1];
    if (['mp3', 'm4a', 'wav', 'ogg', 'flac', 'aac', 'opus'].includes(ext)) {
      return { category: 'audio', ext };
    }
    if (['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif'].includes(ext)) {
      return { category: 'image', ext };
    }
    if (['mp4', 'webm', 'mov', 'm4v', 'mkv', 'avi'].includes(ext)) {
      return { category: 'video', ext };
    }
    return { category: 'file', ext };
  } catch {
    return null;
  }
}

export function extractYouTubeId(urlStr: string): string | null {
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

function extractTweetId(urlStr: string): string | null {
  const m = urlStr.match(/(?:twitter\.com|x\.com)\/[^/]+\/status(?:es)?\/(\d+)/i);
  return m ? m[1] : null;
}

const CANONICAL_VIDEO_PRESETS: Array<{
  id: string;
  height: number;
  label: string;
  shortLabel: string;
  resolution: string;
}> = [
  { id: '2160p', height: 2160, label: '4K (2160p MP4)', shortLabel: '4K MP4', resolution: '3840×2160' },
  { id: '1440p', height: 1440, label: '2K (1440p MP4)', shortLabel: '2K MP4', resolution: '2560×1440' },
  { id: '1080p', height: 1080, label: 'Full HD (1080p MP4)', shortLabel: '1080p MP4', resolution: '1920×1080' },
  { id: '720p', height: 720, label: 'HD (720p MP4)', shortLabel: '720p MP4', resolution: '1280×720' },
  { id: '480p', height: 480, label: 'Standard (480p MP4)', shortLabel: '480p MP4', resolution: '854×480' },
  { id: '360p', height: 360, label: 'Data Saver (360p MP4)', shortLabel: '360p MP4', resolution: '640×360' },
  { id: '240p', height: 240, label: 'Low (240p MP4)', shortLabel: '240p MP4', resolution: '426×240' },
  { id: '144p', height: 144, label: '144p MP4', shortLabel: '144p MP4', resolution: '256×144' },
];

function parseHeightFromLabel(raw: unknown): number {
  const m = String(raw || '').match(/(\d{3,4})p/i);
  return m ? Number(m[1]) : 0;
}

function buildFallbackFormats(
  category: MediaCategory,
  directUrl: string | null,
  container: string,
  sizeBytes: number | null,
  thumbnailUrl: string | null,
  audioUrl?: string | null
): FormatOption[] {
  const hasDirect = Boolean(directUrl);
  const videoDirectUrl = hasDirect && category === 'video' ? directUrl! : undefined;
  const videoFormats: FormatOption[] = CANONICAL_VIDEO_PRESETS.map((p, idx) => ({
    id: p.id,
    label: p.label,
    shortLabel: p.shortLabel,
    category: 'video' as const,
    container: 'mp4',
    resolution: p.resolution,
    sourceUrl: videoDirectUrl,
    sizeBytes: idx === 0 && category === 'video' ? sizeBytes : null,
    directMatch: Boolean(videoDirectUrl) && idx === 0,
    needsTool: !hasDirect,
  }));

  if (videoDirectUrl) {
    videoFormats.unshift({
      id: 'source_orig',
      label: `Direct Stream (${container.toUpperCase()})`,
      shortLabel: 'Direct MP4',
      category: 'video',
      container,
      resolution: 'Native',
      sourceUrl: videoDirectUrl,
      sizeBytes,
      directMatch: true,
      needsTool: false,
    });
  }

  const audioSource = audioUrl || (category === 'audio' ? directUrl : null);
  const audioFormats: FormatOption[] = [
    {
      id: 'audio_320',
      label: 'High Audio (320kbps MP3)',
      shortLabel: 'MP3 320k',
      category: 'audio',
      container: 'mp3',
      bitrate: '320 kbps',
      sourceUrl: audioSource || undefined,
      sizeBytes: category === 'audio' ? sizeBytes : null,
      directMatch: Boolean(audioSource),
      needsTool: !audioSource,
    },
    {
      id: 'audio_128',
      label: 'Standard Audio (128kbps MP3)',
      shortLabel: 'MP3 128k',
      category: 'audio',
      container: 'mp3',
      bitrate: '128 kbps',
      sourceUrl: audioSource || undefined,
      sizeBytes: null,
      directMatch: false,
      needsTool: !audioSource,
    },
    {
      id: 'audio_m4a',
      label: 'M4A AAC Audio',
      shortLabel: 'M4A',
      category: 'audio',
      container: 'm4a',
      bitrate: '256 kbps',
      sourceUrl: audioSource || undefined,
      directMatch: false,
      needsTool: !audioSource,
    },
  ];

  const imgSource = category === 'image' ? directUrl || thumbnailUrl : thumbnailUrl;
  const imageFormats: FormatOption[] = [
    {
      id: 'image_orig',
      label: category === 'image' ? 'Original Full Image' : 'Cover Thumbnail (Original)',
      shortLabel: 'Original IMG',
      category: 'image',
      container: category === 'image' ? container : 'jpg',
      resolution: 'Original',
      sourceUrl: imgSource || undefined,
      sizeBytes: category === 'image' ? sizeBytes : null,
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
      sourceUrl: imgSource || undefined,
      directMatch: Boolean(imgSource),
      needsTool: !imgSource,
    },
  ];

  if (category === 'file' && hasDirect) {
    return [
      {
        id: 'file_orig',
        label: `Direct File / App (${container.toUpperCase()})`,
        shortLabel: `${container.toUpperCase()} File`,
        category: 'file',
        container,
        resolution: 'Original',
        sourceUrl: directUrl!,
        sizeBytes,
        directMatch: true,
        needsTool: false,
      },
    ];
  }

  return [...videoFormats, ...audioFormats, ...imageFormats];
}

function normalizeCobaltEndpoint(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    if (!u.pathname.endsWith('/')) u.pathname += '/';
    return u.toString();
  } catch {
    return null;
  }
}

function safeHost(endpoint: string): string {
  try {
    return new URL(endpoint).hostname;
  } catch {
    return endpoint;
  }
}

function buildCobaltResultFromJson(
  d: any,
  targetUrl: string,
  platform: { id: PlatformId; name: string },
  host: string,
  attempts: string[]
): ProbeResult | null {
  if (!d || typeof d !== 'object' || d.status === 'error') return null;

  if (
    (d.status === 'tunnel' || d.status === 'redirect' || d.status === 'stream') &&
    typeof d.url === 'string' &&
    /^https?:\/\//i.test(d.url)
  ) {
    const title = cleanFilename(
      typeof d.filename === 'string'
        ? d.filename.replace(/\.[a-z0-9]{2,5}$/i, '')
        : `${platform.name} Media`
    );
    const extGuess =
      typeof d.filename === 'string'
        ? d.filename.match(/\.([a-z0-9]{2,5})$/i)?.[1]?.toLowerCase()
        : null;
    const container = extGuess || 'mp4';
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
      url: targetUrl,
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
      formats: buildFallbackFormats(
        category,
        d.url,
        container,
        null,
        null,
        category === 'audio' ? d.url : null
      ),
      engineUsed: 'cobalt',
      serverUsed: host,
      extractionTrace: [...attempts],
      canDownloadDirectly: true,
      note: `Direct stream extracted via ${host}.`,
    };
  }

  if (d.status === 'picker' && Array.isArray(d.picker) && d.picker.length > 0) {
    const firstVideo = d.picker.find((p: any) => p.type === 'video' && typeof p.url === 'string');
    const firstPhoto = d.picker.find((p: any) => p.type === 'photo' && typeof p.url === 'string');
    const chosen = firstVideo || firstPhoto || d.picker[0];
    if (!chosen || typeof chosen.url !== 'string') return null;

    const isPhoto = chosen.type === 'photo';
    if (platform.id === 'youtube' && isPhoto) return null;
    const category: MediaCategory = isPhoto ? 'image' : 'video';
    const container = isPhoto ? 'jpg' : 'mp4';
    const thumb = typeof chosen.thumb === 'string' ? chosen.thumb : isPhoto ? chosen.url : null;
    const audioUrl = typeof d.audio === 'string' ? d.audio : null;
    const title = cleanFilename(`${platform.name} ${isPhoto ? 'Photo' : 'Video'}`);

    const pickerFormats: FormatOption[] = d.picker
      .filter((item: any) => typeof item?.url === 'string')
      .slice(0, 8)
      .map((item: any, idx: number) => ({
        id: `picker_${idx}`,
        label: `${item.type === 'photo' ? 'Photo' : 'Video'} #${idx + 1}`,
        shortLabel: `${item.type === 'photo' ? 'Photo' : 'Video'} ${idx + 1}`,
        category: item.type === 'photo' ? 'image' : 'video',
        container: item.type === 'photo' ? 'jpg' : 'mp4',
        sourceUrl: item.url,
        directMatch: idx === 0,
        needsTool: false,
      }));

    if (audioUrl) {
      pickerFormats.push({
        id: 'audio_320',
        label: 'Audio Track (MP3)',
        shortLabel: 'MP3 Audio',
        category: 'audio',
        container: 'mp3',
        bitrate: '320 kbps',
        sourceUrl: audioUrl,
        directMatch: true,
        needsTool: false,
      });
    }

    return {
      url: targetUrl,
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
      formats:
        pickerFormats.length > 0
          ? pickerFormats
          : buildFallbackFormats(category, chosen.url, container, null, thumb, audioUrl),
      engineUsed: 'cobalt',
      serverUsed: host,
      extractionTrace: [...attempts],
      canDownloadDirectly: true,
      note: `Extracted ${d.picker.length} media item${d.picker.length === 1 ? '' : 's'} via ${host}.`,
    };
  }

  return null;
}

async function trySingleCobaltEndpoint(
  endpoint: string,
  targetUrl: string,
  platform: { id: PlatformId; name: string },
  attempts: string[],
  allowLegacyV7: boolean
): Promise<ProbeResult | null> {
  const host = safeHost(endpoint);
  try {
    const res = await fetchWithTimeout(
      endpoint,
      {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          url: targetUrl,
          videoQuality: '1080',
          audioFormat: 'mp3',
          filenameStyle: 'pretty',
        }),
      },
      6500
    );

    const parsed = await safeReadJson<any>(res);
    if (parsed.isJson && parsed.data) {
      const code = typeof parsed.data.error?.code === 'string' ? parsed.data.error.code : '';
      if (parsed.data.status === 'error') {
        if (/auth|jwt|turnstile|api_key/i.test(code)) {
          attempts.push(`${host}: auth required`);
        } else {
          attempts.push(`${host}: ${code || 'error'}`);
        }
      } else {
        const hit = buildCobaltResultFromJson(parsed.data, targetUrl, platform, host, [
          ...attempts,
          `${host}: connected`,
        ]);
        if (hit) {
          attempts.push(`${host}: connected`);
          return hit;
        }
      }
    } else if (allowLegacyV7 && (res.status === 404 || res.status === 405)) {
      // Legacy Cobalt v7 fallback (/api/json)
      const legacyUrl = new URL('/api/json', endpoint).toString();
      const legacyRes = await fetchWithTimeout(
        legacyUrl,
        {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            url: targetUrl,
            vQuality: '1080',
            aFormat: 'mp3',
            filenamePattern: 'pretty',
          }),
        },
        6000
      );
      const legacyParsed = await safeReadJson<any>(legacyRes);
      if (legacyParsed.isJson && legacyParsed.data) {
        const hit = buildCobaltResultFromJson(legacyParsed.data, targetUrl, platform, `${host} (v7)`, [
          ...attempts,
          `${host} (v7): connected`,
        ]);
        if (hit) {
          attempts.push(`${host} (v7): connected`);
          return hit;
        }
      }
      attempts.push(`${host}: HTTP ${res.status}`);
    } else {
      attempts.push(`${host}: HTTP ${res.status}`);
    }
  } catch {
    attempts.push(`${host}: unreachable`);
  }
  return null;
}

async function tryCobaltClient(
  targetUrl: string,
  platform: { id: PlatformId; name: string },
  customCobaltUrl: string | undefined,
  attempts: string[]
): Promise<ProbeResult | null> {
  const customNorm = customCobaltUrl ? normalizeCobaltEndpoint(customCobaltUrl) : null;
  const candidates: Array<{ url: string; allowV7: boolean }> = [];
  if (customNorm) {
    candidates.push({ url: customNorm, allowV7: true });
  }
  for (const inst of DEFAULT_COBALT_INSTANCES) {
    if (!candidates.some((c) => c.url === inst)) {
      candidates.push({ url: inst, allowV7: false });
    }
  }

  for (const candidate of candidates) {
    const hit = await trySingleCobaltEndpoint(
      candidate.url,
      targetUrl,
      platform,
      attempts,
      candidate.allowV7
    );
    if (hit) return hit;
  }
  return null;
}

async function probeSingleCobaltServer(endpoint: string): Promise<CobaltTestResult> {
  const host = safeHost(endpoint);
  const started = performance.now();
  let version: string | null = null;
  let servicesCount: number | null = null;
  let hasTurnstile = false;

  try {
    const infoRes = await fetchWithTimeout(endpoint, { method: 'GET' }, 6000);
    const latencyMs = Math.max(1, Math.round(performance.now() - started));
    const infoParsed = await safeReadJson<any>(infoRes);

    if (!infoParsed.isJson || !infoParsed.data) {
      return {
        ok: false,
        endpoint,
        host,
        latencyMs,
        version: null,
        servicesCount: null,
        authStatus: 'unknown',
        message: `Reached ${host}, but it returned HTTP ${infoRes.status} (non-JSON response).`,
      };
    }

    const info = infoParsed.data;
    version = typeof info.cobalt?.version === 'string' ? info.cobalt.version : typeof info.version === 'string' ? info.version : null;
    servicesCount = Array.isArray(info.cobalt?.services)
      ? info.cobalt.services.length
      : Array.isArray(info.services)
      ? info.services.length
      : null;
    hasTurnstile = Boolean(info.cobalt?.turnstileSitekey || info.turnstileSitekey);

    // Lightweight POST probe to confirm whether unauthenticated downloads work
    let authStatus: CobaltTestResult['authStatus'] = hasTurnstile ? 'auth-required' : 'unknown';
    let errorCode: string | undefined;

    if (!hasTurnstile) {
      try {
        const postRes = await fetchWithTimeout(
          endpoint,
          {
            method: 'POST',
            headers: {
              Accept: 'application/json',
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
              videoQuality: '720',
            }),
          },
          6000
        );
        const postParsed = await safeReadJson<any>(postRes);
        if (postParsed.isJson && postParsed.data) {
          const st = postParsed.data.status;
          const code = typeof postParsed.data.error?.code === 'string' ? postParsed.data.error.code : '';
          if (st === 'tunnel' || st === 'redirect' || st === 'stream' || st === 'picker') {
            authStatus = 'open';
          } else if (/auth|jwt|turnstile|api_key/i.test(code)) {
            authStatus = 'auth-required';
            errorCode = code;
          } else if (postRes.ok) {
            authStatus = 'open';
          }
        }
      } catch {
        // Keep info-based authStatus
      }
    } else {
      errorCode = 'turnstile.enabled';
    }

    const details = [
      `${latencyMs} ms`,
      version ? `v${version}` : null,
      servicesCount ? `${servicesCount} services` : null,
    ]
      .filter(Boolean)
      .join(' · ');

    if (authStatus === 'auth-required') {
      return {
        ok: true,
        endpoint,
        host,
        latencyMs,
        version,
        servicesCount,
        authStatus,
        errorCode,
        message: `Online (${details}) — Turnstile/API key required for anonymous requests. A self-hosted Cobalt instance without auth works best.`,
      };
    }

    return {
      ok: true,
      endpoint,
      host,
      latencyMs,
      version,
      servicesCount,
      authStatus: authStatus === 'open' ? 'open' : 'unknown',
      message:
        authStatus === 'open'
          ? `Connected to ${host} (${details}) — Ready for instant downloads.`
          : `Reached ${host} (${details}) — Server responded normally.`,
    };
  } catch (err: any) {
    const latencyMs = Math.max(1, Math.round(performance.now() - started));
    const timedOut = err?.name === 'AbortError';
    return {
      ok: false,
      endpoint,
      host,
      latencyMs,
      version: null,
      servicesCount: null,
      authStatus: 'unknown',
      message: timedOut
        ? `${host} timed out after 6 seconds. Try another instance.`
        : `Could not reach ${host} (network unavailable).`,
    };
  }
}

export async function testCobaltConnection(rawUrl: string): Promise<CobaltTestResult> {
  const trimmed = rawUrl.trim();
  if (trimmed) {
    const normalized = normalizeCobaltEndpoint(trimmed);
    if (!normalized) {
      return {
        ok: false,
        endpoint: trimmed,
        host: trimmed,
        latencyMs: 0,
        version: null,
        servicesCount: null,
        authStatus: 'unknown',
        message: 'Enter a valid http:// or https:// Cobalt API URL.',
      };
    }
    return probeSingleCobaltServer(normalized);
  }

  // Empty URL -> test built-in public Cobalt pool in parallel
  const results = await Promise.all(DEFAULT_COBALT_INSTANCES.map((u) => probeSingleCobaltServer(u)));
  const online = results.filter((r) => r.ok);
  const open = online.find((r) => r.authStatus === 'open');
  const fastest = (open || online.sort((a, b) => a.latencyMs - b.latencyMs)[0] || results[0]);
  const summaryPrefix = `Public pool: ${online.length}/${results.length} online`;

  if (open) {
    return {
      ...open,
      testedCount: results.length,
      onlineCount: online.length,
      message: `${summaryPrefix} — ${open.host} (${open.latencyMs} ms) is open for direct downloads.`,
    };
  }
  if (online.length > 0) {
    return {
      ...fastest,
      testedCount: results.length,
      onlineCount: online.length,
      message: `${summaryPrefix} (fastest: ${fastest.host}, ${fastest.latencyMs} ms) — Public instances require Turnstile/API auth; Piped, Invidious, TikWM & CORS proxy fallbacks remain active automatically.`,
    };
  }
  return {
    ...fastest,
    ok: false,
    testedCount: results.length,
    onlineCount: 0,
    message: `${summaryPrefix} — No public Cobalt instances responded. Built-in Piped, Invidious, TikWM & proxy extractors remain active.`,
  };
}

async function tryTikWmClient(targetUrl: string): Promise<ProbeResult | null> {
  try {
    const apiUrl = `https://www.tikwm.com/api/?url=${encodeURIComponent(targetUrl)}&hd=1`;
    const res = await fetchWithTimeout(apiUrl, {}, 9000);
    const parsed = await safeReadJson<any>(res);
    if (!parsed.isJson || !parsed.data || parsed.data.code !== 0 || !parsed.data.data) return null;

    const item = parsed.data.data;
    const videoUrl = item.hdplay || item.play || item.wmplay;
    const audioUrl = item.music || item.music_info?.play || null;
    const images: string[] = Array.isArray(item.images) ? item.images.filter((s: any) => typeof s === 'string') : [];
    if (!videoUrl && images.length === 0) return null;

    const title = cleanFilename(item.title || 'TikTok Video');
    const author = item.author?.nickname || item.author?.unique_id || 'TikTok';
    const thumb = item.origin_cover || item.cover || images[0] || null;
    const durationSec = typeof item.duration === 'number' ? item.duration : null;
    const sizeBytes = typeof item.hd_size === 'number' && item.hd_size > 0 ? item.hd_size : typeof item.size === 'number' && item.size > 0 ? item.size : null;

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
        resolution: 'Standard',
        sourceUrl: item.play,
        sizeBytes: typeof item.size === 'number' && item.size > 0 ? item.size : null,
        directMatch: !item.hdplay,
        needsTool: false,
      });
    }
    if (item.wmplay) {
      formats.push({
        id: '480p',
        label: 'Original With Watermark',
        shortLabel: 'WM MP4',
        category: 'video',
        container: 'mp4',
        sourceUrl: item.wmplay,
        sizeBytes: typeof item.wm_size === 'number' && item.wm_size > 0 ? item.wm_size : null,
        directMatch: false,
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
    if (images.length > 0) {
      images.slice(0, 6).forEach((imgUrl, idx) => {
        formats.push({
          id: `image_${idx}`,
          label: `Slide Photo #${idx + 1}`,
          shortLabel: `Photo ${idx + 1}`,
          category: 'image',
          container: 'jpg',
          sourceUrl: imgUrl,
          directMatch: idx === 0,
          needsTool: false,
        });
      });
    } else if (thumb) {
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
      url: targetUrl,
      platform: 'tiktok',
      platformName: 'TikTok',
      title,
      author,
      durationSec,
      thumbnailUrl: thumb,
      category: isSlideshow ? 'image' : 'video',
      isDirectMedia: true,
      supportsRanges: true,
      contentType: isSlideshow ? 'image/jpeg' : 'video/mp4',
      contentLength: sizeBytes,
      suggestedFilename: `${title}.${isSlideshow ? 'jpg' : 'mp4'}`,
      formats,
      engineUsed: 'tikwm',
      serverUsed: 'www.tikwm.com',
      extractionTrace: ['www.tikwm.com: connected'],
      canDownloadDirectly: true,
      note: 'Watermark-free TikTok video and audio streams ready to download.',
    };
  } catch {
    return null;
  }
}

async function tryFxTwitterClient(targetUrl: string): Promise<ProbeResult | null> {
  const tweetId = extractTweetId(targetUrl);
  if (!tweetId) return null;
  try {
    const res = await fetchWithTimeout(
      `https://api.fxtwitter.com/i/status/${tweetId}`,
      {},
      8000
    );
    const parsed = await safeReadJson<any>(res);
    if (!parsed.isJson || !parsed.data?.tweet) return null;
    const tweet = parsed.data.tweet;
    const videos: any[] = Array.isArray(tweet.media?.videos) ? tweet.media.videos : [];
    const photos: any[] = Array.isArray(tweet.media?.photos) ? tweet.media.photos : [];
    const rawText = typeof tweet.text === 'string' ? tweet.text.replace(/https?:\/\/\S+/g, '').trim() : '';
    const title = cleanFilename(rawText || `X Post ${tweetId}`);
    const author = tweet.author?.name ? `${tweet.author.name} (@${tweet.author.screen_name})` : 'X / Twitter';

    if (videos.length > 0) {
      const first = videos[0];
      const thumb = first.thumbnail_url || photos[0]?.url || null;
      const variants: any[] = Array.isArray(first.variants) ? first.variants : [];
      const mp4Variants = variants
        .filter((v) => typeof v?.url === 'string' && String(v?.content_type || '').includes('mp4'))
        .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));

      const formats: FormatOption[] = [];
      if (mp4Variants.length > 0) {
        mp4Variants.slice(0, 4).forEach((v, idx) => {
          const kbps = v.bitrate ? `${Math.round(v.bitrate / 1000)} kbps` : undefined;
          formats.push({
            id: idx === 0 ? '1080p' : idx === 1 ? '720p' : `480p_${idx}`,
            label: idx === 0 ? 'Best Quality MP4' : `MP4 Variant ${idx + 1}`,
            shortLabel: idx === 0 ? 'Best MP4' : kbps || `MP4 ${idx + 1}`,
            category: 'video',
            container: 'mp4',
            bitrate: kbps,
            sourceUrl: v.url,
            directMatch: idx === 0,
            needsTool: false,
          });
        });
      } else if (typeof first.url === 'string') {
        formats.push({
          id: '1080p',
          label: 'Direct Video (MP4)',
          shortLabel: 'HD MP4',
          category: 'video',
          container: 'mp4',
          resolution: first.width && first.height ? `${first.width}×${first.height}` : 'HD',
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
        url: targetUrl,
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
      const thumb = photos[0].url;
      const formats: FormatOption[] = photos.slice(0, 6).map((p, idx) => ({
        id: `image_${idx}`,
        label: `Post Photo #${idx + 1}`,
        shortLabel: `Photo ${idx + 1}`,
        category: 'image',
        container: 'jpg',
        resolution: p.width && p.height ? `${p.width}×${p.height}` : 'Original',
        sourceUrl: p.url,
        directMatch: idx === 0,
        needsTool: false,
      }));
      return {
        url: targetUrl,
        platform: 'twitter',
        platformName: 'X / Twitter',
        title,
        author,
        durationSec: null,
        thumbnailUrl: thumb,
        category: 'image',
        isDirectMedia: true,
        supportsRanges: true,
        contentType: 'image/jpeg',
        contentLength: null,
        suggestedFilename: `${title}.jpg`,
        formats,
        engineUsed: 'fxtwitter',
        serverUsed: 'api.fxtwitter.com',
        extractionTrace: ['api.fxtwitter.com: connected'],
        canDownloadDirectly: true,
        note: 'Full-resolution image(s) extracted from X / Twitter.',
      };
    }
  } catch {
    return null;
  }
  return null;
}

const PROGRESSIVE_MP4_ITAGS = new Set(['38', '37', '22', '59', '78', '18']);

function extractItag(urlStr: string): string | null {
  try {
    const u = new URL(urlStr);
    const itag = u.searchParams.get('itag');
    return itag && /^\d+$/.test(itag) ? itag : null;
  } catch {
    const m = String(urlStr || '').match(/[?&]itag=(\d+)/);
    return m ? m[1] : null;
  }
}

function isManifestUrl(urlStr: string): boolean {
  const lower = String(urlStr || '').toLowerCase();
  return lower.includes('.m3u8') || lower.includes('.mpd') || lower.includes('/api/manifest/');
}

function heightForItag(itag: string | null): number {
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

function buildYouTubeFormatLadder(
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
    bitrateNum: number;
    sizeBytes?: number | null;
  }>,
  videoId: string
): FormatOption[] {
  const itagPriority = (itag?: string | null) =>
    itag === '22' ? 3 : itag === '18' ? 2 : itag && PROGRESSIVE_MP4_ITAGS.has(itag) ? 1 : 0;
  const sortedMuxed = [...muxedStreams].sort(
    (a, b) => b.height - a.height || itagPriority(b.itag) - itagPriority(a.itag)
  );
  const bestMuxed = sortedMuxed[0] || null;
  const bestAudio = audioStreams[0] || null;
  const lowAudio = audioStreams[audioStreams.length - 1] || bestAudio;
  // Strictly NEVER assign an audio-only URL to MP4 Video presets
  const bestCombinedVideoUrl = bestMuxed?.url || undefined;

  const videoFormats: FormatOption[] = CANONICAL_VIDEO_PRESETS.map((preset) => {
    const exact = sortedMuxed.find((m) => m.height === preset.height);
    if (exact) {
      return {
        id: preset.id,
        label: preset.label,
        shortLabel: preset.shortLabel,
        category: 'video',
        container: 'mp4',
        resolution: exact.qualityLabel || preset.resolution,
        fps: exact.fps,
        sizeBytes: exact.sizeBytes ?? null,
        sourceUrl: exact.url,
        directMatch: true,
        needsTool: false,
      };
    }
    return {
      id: preset.id,
      label: preset.label,
      shortLabel: preset.shortLabel,
      category: 'video',
      container: 'mp4',
      resolution: preset.resolution,
      sizeBytes: null,
      sourceUrl: bestCombinedVideoUrl,
      directMatch: false,
      needsTool: !bestMuxed,
    };
  });

  // Preserve any direct muxed stream whose label has no standard height (e.g., LBRY MP4)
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

  const imageFormats: FormatOption[] = [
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

  return [...videoFormats, ...audioFormats, ...imageFormats];
}

async function tryPipedYouTubeClient(
  targetUrl: string,
  attempts: string[]
): Promise<{ result: ProbeResult | null; hasVideo: boolean }> {
  const videoId = extractYouTubeId(targetUrl);
  if (!videoId) return { result: null, hasVideo: false };
  let audioOnlyBackup: ProbeResult | null = null;

  for (const base of PIPED_INSTANCES) {
    const host = safeHost(base);
    try {
      const res = await fetchWithTimeout(`${base}/streams/${videoId}`, {}, 6500);
      const parsed = await safeReadJson<any>(res);
      if (!parsed.isJson || !parsed.data || parsed.data.error) {
        attempts.push(`${host}: unavailable`);
        continue;
      }
      const d = parsed.data;
      const videoStreams: any[] = Array.isArray(d.videoStreams) ? d.videoStreams : [];
      const audioStreams: any[] = Array.isArray(d.audioStreams) ? d.audioStreams : [];
      const muxed = videoStreams
        .filter((v) => {
          if (v?.videoOnly !== false) return false;
          if (typeof v?.url !== 'string' || !/^https?:\/\//i.test(v.url)) return false;
          if (isManifestUrl(v.url)) return false;
          const mime = String(v.mimeType || v.format || '').toLowerCase();
          if (mime.startsWith('audio/')) return false;
          const itag = extractItag(v.url);
          const isMp4 = mime.includes('mp4') || (itag !== null && PROGRESSIVE_MP4_ITAGS.has(itag));
          if (!isMp4) return false;
          return itag === null || PROGRESSIVE_MP4_ITAGS.has(itag);
        })
        .map((v) => {
          const url = String(v.url);
          const itag = extractItag(url);
          const height =
            (typeof v.height === 'number' && v.height > 0 ? v.height : 0) ||
            parseHeightFromLabel(v.quality) ||
            heightForItag(itag);
          return {
            url,
            height,
            itag,
            qualityLabel: v.quality ? String(v.quality) : height > 0 ? `${height}p` : undefined,
            fps: typeof v.fps === 'number' ? v.fps : undefined,
            sizeBytes: typeof v.contentLength === 'number' && v.contentLength > 0 ? v.contentLength : null,
          };
        });
      const audioSorted = audioStreams
        .filter((a) => typeof a?.url === 'string' && /^https?:\/\//i.test(a.url) && !isManifestUrl(a.url))
        .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))
        .map((a) => ({
          url: String(a.url),
          container: String(a.format || 'm4a').toLowerCase().includes('webm') ? 'webm' : 'm4a',
          bitrate: a.quality ? String(a.quality) : undefined,
          bitrateNum: Number(a.bitrate || 0),
          sizeBytes: typeof a.contentLength === 'number' && a.contentLength > 0 ? a.contentLength : null,
        }));

      if (muxed.length === 0 && audioSorted.length === 0) {
        attempts.push(`${host}: no streams`);
        continue;
      }

      const title = cleanFilename(d.title || 'YouTube Video');
      const author = d.uploader || 'YouTube';
      const thumb = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
      const durationSec = typeof d.duration === 'number' && d.duration > 0 ? d.duration : null;
      const formats = buildYouTubeFormatLadder(muxed, audioSorted, videoId);
      const hasMuxedVideo = muxed.length > 0;
      const bestSize =
        muxed.sort((a, b) => b.height - a.height)[0]?.sizeBytes ??
        audioSorted[0]?.sizeBytes ??
        null;

      const probe: ProbeResult = {
        url: targetUrl,
        platform: 'youtube',
        platformName: 'YouTube',
        title,
        author,
        durationSec,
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
        extractionTrace: [...attempts, hasMuxedVideo ? `${host}: connected` : `${host}: audio-only`],
        canDownloadDirectly: hasMuxedVideo || audioSorted.length > 0,
        note: hasMuxedVideo
          ? `Combined progressive MP4 (video + audio) extracted via ${host}.`
          : `Audio-only stream returned by ${host}. Add a personal Cobalt API URL in Settings for 1080p/4K MP4.`,
      };

      if (hasMuxedVideo) {
        attempts.push(`${host}: connected`);
        probe.extractionTrace = [...attempts];
        return { result: probe, hasVideo: true };
      }

      attempts.push(`${host}: audio-only (checking backups)`);
      if (!audioOnlyBackup) audioOnlyBackup = probe;
    } catch {
      attempts.push(`${host}: unreachable`);
    }
  }
  return { result: audioOnlyBackup, hasVideo: false };
}

async function discoverInvidiousInstances(): Promise<string[]> {
  const now = Date.now();
  if (memoryInvidiousCache && now - memoryInvidiousCache.ts < INVIDIOUS_CACHE_TTL_MS) {
    return memoryInvidiousCache.hosts;
  }
  try {
    const raw = window.localStorage.getItem(INVIDIOUS_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.ts === 'number' && Array.isArray(parsed.hosts) && now - parsed.ts < INVIDIOUS_CACHE_TTL_MS) {
        memoryInvidiousCache = parsed;
        return parsed.hosts;
      }
    }
  } catch {
    // Ignore storage errors
  }

  const hosts: string[] = [];
  try {
    const res = await fetchWithTimeout(
      'https://api.invidious.io/instances.json?sort_by=type,health',
      {},
      5000
    );
    const parsed = await safeReadJson<any[]>(res);
    if (parsed.isJson && Array.isArray(parsed.data)) {
      for (const entry of parsed.data) {
        const meta = Array.isArray(entry) ? entry[1] : null;
        if (
          meta &&
          meta.type === 'https' &&
          meta.api === true &&
          meta.cors === true &&
          typeof meta.uri === 'string' &&
          meta.uri.startsWith('https://')
        ) {
          hosts.push(meta.uri.replace(/\/$/, ''));
          if (hosts.length >= 4) break;
        }
      }
    }
  } catch {
    // Fall back to curated hosts
  }

  for (const fallback of FALLBACK_INVIDIOUS_INSTANCES) {
    if (!hosts.includes(fallback)) hosts.push(fallback);
  }

  const payload = { ts: now, hosts: hosts.slice(0, 5) };
  memoryInvidiousCache = payload;
  try {
    window.localStorage.setItem(INVIDIOUS_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore quota errors
  }
  return payload.hosts;
}

async function tryInvidiousYouTubeClient(
  targetUrl: string,
  attempts: string[]
): Promise<{ result: ProbeResult | null; hasVideo: boolean }> {
  const videoId = extractYouTubeId(targetUrl);
  if (!videoId) return { result: null, hasVideo: false };
  let audioOnlyBackup: ProbeResult | null = null;

  const hosts = await discoverInvidiousInstances();
  for (const base of hosts) {
    const host = safeHost(base);
    try {
      const res = await fetchWithTimeout(`${base}/api/v1/videos/${videoId}`, {}, 6000);
      const parsed = await safeReadJson<any>(res);
      if (!parsed.isJson || !parsed.data || parsed.data.error) {
        attempts.push(`${host}: HTTP ${res.status}`);
        continue;
      }
      const d = parsed.data;
      const formatStreams: any[] = Array.isArray(d.formatStreams) ? d.formatStreams : [];
      const adaptiveFormats: any[] = Array.isArray(d.adaptiveFormats) ? d.adaptiveFormats : [];
      const muxed = formatStreams
        .filter((v) => {
          if (typeof v?.url !== 'string' || !/^https?:\/\//i.test(v.url)) return false;
          if (isManifestUrl(v.url)) return false;
          const typeStr = String(v?.container || v?.type || '').toLowerCase();
          const itag = v?.itag ? String(v.itag) : extractItag(v.url);
          const isProgressive = itag !== null && PROGRESSIVE_MP4_ITAGS.has(itag);
          if (!typeStr.includes('mp4') && !isProgressive) return false;
          // Exclude audio-only or video-only adaptive entries that might slip into formatStreams
          if (typeStr.startsWith('audio/')) return false;
          if (typeStr.includes('codecs=') && !typeStr.includes('mp4a') && !isProgressive) return false;
          return true;
        })
        .map((v) => {
          const url = String(v.url);
          const itag = v?.itag ? String(v.itag) : extractItag(url);
          const height =
            parseHeightFromLabel(v.qualityLabel || v.quality) || heightForItag(itag);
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
      const audioStreams = adaptiveFormats
        .filter(
          (a) =>
            typeof a?.url === 'string' &&
            /^https?:\/\//i.test(a.url) &&
            !isManifestUrl(a.url) &&
            String(a?.type || '').startsWith('audio/')
        )
        .sort((a, b) => Number(b.bitrate || 0) - Number(a.bitrate || 0))
        .map((a) => {
          const isWebm = String(a.container || a.type || '').toLowerCase().includes('webm');
          return {
            url: String(a.url),
            container: isWebm ? 'webm' : 'm4a',
            bitrate: a.bitrate ? `${Math.round(Number(a.bitrate) / 1000)}k` : undefined,
            bitrateNum: Number(a.bitrate || 0),
            sizeBytes: a.clen && /^\d+$/.test(String(a.clen)) ? Number(a.clen) : null,
          };
        });

      if (muxed.length === 0 && audioStreams.length === 0) {
        attempts.push(`${host}: no streams`);
        continue;
      }

      const title = cleanFilename(d.title || 'YouTube Video');
      const author = d.author || 'YouTube';
      const thumb = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
      const durationSec = typeof d.lengthSeconds === 'number' && d.lengthSeconds > 0 ? d.lengthSeconds : null;
      const formats = buildYouTubeFormatLadder(muxed, audioStreams, videoId);
      const hasMuxedVideo = muxed.length > 0;
      const bestSize =
        muxed.sort((a, b) => b.height - a.height)[0]?.sizeBytes ??
        audioStreams[0]?.sizeBytes ??
        null;

      const probe: ProbeResult = {
        url: targetUrl,
        platform: 'youtube',
        platformName: 'YouTube',
        title,
        author,
        durationSec,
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
        extractionTrace: [...attempts, hasMuxedVideo ? `${host}: connected` : `${host}: audio-only`],
        canDownloadDirectly: hasMuxedVideo || audioStreams.length > 0,
        note: hasMuxedVideo
          ? `Combined progressive MP4 (video + audio) extracted via Invidious (${host}).`
          : `Audio-only stream returned by Invidious (${host}). Add a personal Cobalt API URL in Settings for 1080p/4K MP4.`,
      };

      if (hasMuxedVideo) {
        attempts.push(`${host}: connected`);
        probe.extractionTrace = [...attempts];
        return { result: probe, hasVideo: true };
      }

      attempts.push(`${host}: audio-only (checking backups)`);
      if (!audioOnlyBackup) audioOnlyBackup = probe;
    } catch {
      attempts.push(`${host}: unreachable`);
    }
  }
  return { result: audioOnlyBackup, hasVideo: false };
}

function unescapeExtractedUrl(raw: string): string {
  return raw
    .replace(/\\u0026/gi, '&')
    .replace(/\\u0025/gi, '%')
    .replace(/\\u003D/gi, '=')
    .replace(/\\u002F/gi, '/')
    .replace(/\\\//g, '/')
    .replace(/&amp;/gi, '&')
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
    })
    .trim();
}

function extractHtmlMeta(html: string, key: string): string | null {
  const esc = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m1 = html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${esc}["'][^>]+content=["']([^"']+)["']`, 'i'));
  const m2 = html.match(new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${esc}["']`, 'i'));
  const hit = m1?.[1] || m2?.[1];
  return hit ? unescapeExtractedUrl(hit) : null;
}

function extractDirectMediaFromHtml(html: string): {
  videoUrl: string | null;
  sdVideoUrl: string | null;
  imageUrl: string | null;
  title: string | null;
} {
  const videoPatterns = [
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

  for (const re of videoPatterns) {
    const m = html.match(re);
    if (m?.[1]) {
      const candidate = unescapeExtractedUrl(m[1]);
      if (/^https?:\/\//i.test(candidate) && !/\.js(\?|$)|\/login/i.test(candidate)) {
        videoUrl = candidate;
        break;
      }
    }
  }

  for (const re of sdPatterns) {
    const m = html.match(re);
    if (m?.[1]) {
      const candidate = unescapeExtractedUrl(m[1]);
      if (/^https?:\/\//i.test(candidate) && !/\.js(\?|$)|\/login/i.test(candidate)) {
        sdVideoUrl = candidate;
        break;
      }
    }
  }

  if (!videoUrl) {
    const ogVid =
      extractHtmlMeta(html, 'og:video:secure_url') ||
      extractHtmlMeta(html, 'og:video:url') ||
      extractHtmlMeta(html, 'og:video');
    if (ogVid && /^https?:\/\//i.test(ogVid)) {
      videoUrl = ogVid;
    }
  }

  if (!videoUrl) {
    const tagMatch = html.match(/<(?:video|source)[^>]+src=["'](https?:\/\/[^"']+)["']/i);
    if (tagMatch?.[1]) {
      const candidate = unescapeExtractedUrl(tagMatch[1]);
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
    extractHtmlMeta(html, 'og:image') ||
    extractHtmlMeta(html, 'twitter:image') ||
    null;
  if (!imageUrl) {
    const imgMatch =
      html.match(/"display_url"\s*:\s*"(https?:[^"]+)"/i) ||
      html.match(/"thumbnail_src"\s*:\s*"(https?:[^"]+)"/i);
    if (imgMatch?.[1]) imageUrl = unescapeExtractedUrl(imgMatch[1]);
  }

  const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  const title =
    extractHtmlMeta(html, 'og:title') ||
    extractHtmlMeta(html, 'twitter:title') ||
    (titleMatch?.[1] ? unescapeExtractedUrl(titleMatch[1]) : null);

  return { videoUrl, sdVideoUrl, imageUrl, title };
}

function buildSocialCandidateUrls(targetUrl: string, platformId: PlatformId): string[] {
  const urls: string[] = [];
  if (platformId === 'instagram') {
    const m = targetUrl.match(/instagram\.com\/(p|reel|reels|tv)\/([A-Za-z0-9_-]+)/i);
    if (m) {
      const kind = m[1].toLowerCase() === 'reels' ? 'reel' : m[1].toLowerCase();
      urls.push(`https://www.instagram.com/${kind}/${m[2]}/embed/captioned/`);
    }
  }
  if (platformId === 'facebook') {
    const m = targetUrl.replace(/^https?:\/\/(?:www\.)?facebook\.com/i, 'https://m.facebook.com');
    if (m !== targetUrl) urls.push(m);
  }
  urls.push(targetUrl);
  return urls;
}

async function tryCorsProxyExtractClient(
  targetUrl: string,
  platform: { id: PlatformId; name: string },
  attempts: string[]
): Promise<ProbeResult | null> {
  const urlsToInspect = buildSocialCandidateUrls(targetUrl, platform.id);
  let bestMeta: { title: string | null; imageUrl: string | null; proxyName: string } | null = null;

  for (const inspectUrl of urlsToInspect) {
    for (const proxy of CORS_PROXIES) {
      try {
        const res = await fetchWithTimeout(proxy.build(inspectUrl), {}, 6500);
        if (!res.ok) {
          attempts.push(`${proxy.name}: HTTP ${res.status}`);
          continue;
        }
        const html = await res.text();
        if (!html || html.length < 200) {
          attempts.push(`${proxy.name}: empty`);
          continue;
        }
        const extracted = extractDirectMediaFromHtml(html);
        if (extracted.videoUrl) {
          const title = cleanFilename(extracted.title || `${platform.name} Video`);
          const formats: FormatOption[] = [
            {
              id: '1080p',
              label: extracted.sdVideoUrl ? 'HD Stream (MP4)' : 'Direct Stream (MP4)',
              shortLabel: extracted.sdVideoUrl ? 'HD MP4' : 'Direct MP4',
              category: 'video',
              container: 'mp4',
              resolution: extracted.sdVideoUrl ? 'HD' : 'Native',
              sourceUrl: extracted.videoUrl,
              directMatch: true,
              needsTool: false,
            },
          ];
          if (extracted.sdVideoUrl) {
            formats.push({
              id: '720p',
              label: 'Standard Stream (MP4)',
              shortLabel: 'SD MP4',
              category: 'video',
              container: 'mp4',
              resolution: 'SD',
              sourceUrl: extracted.sdVideoUrl,
              directMatch: false,
              needsTool: false,
            });
          }
          if (extracted.imageUrl) {
            formats.push({
              id: 'image_orig',
              label: 'Cover Thumbnail (Original)',
              shortLabel: 'Cover IMG',
              category: 'image',
              container: 'jpg',
              sourceUrl: extracted.imageUrl,
              directMatch: true,
              needsTool: false,
            });
          }
          attempts.push(`${proxy.name}: connected`);
          return {
            url: targetUrl,
            platform: platform.id,
            platformName: platform.name,
            title,
            author: platform.name,
            durationSec: null,
            thumbnailUrl: extracted.imageUrl,
            category: 'video',
            isDirectMedia: true,
            supportsRanges: true,
            contentType: 'video/mp4',
            contentLength: null,
            suggestedFilename: `${title}.mp4`,
            formats,
            engineUsed: 'cors-proxy',
            serverUsed: `${proxy.name} (direct)`,
            extractionTrace: [...attempts],
            canDownloadDirectly: true,
            note: `Direct ${platform.name} video stream extracted via ${proxy.name}.`,
          };
        }
        if ((extracted.title || extracted.imageUrl) && !bestMeta) {
          bestMeta = {
            title: extracted.title,
            imageUrl: extracted.imageUrl,
            proxyName: proxy.name,
          };
        }
        attempts.push(`${proxy.name}: no direct video`);
      } catch {
        attempts.push(`${proxy.name}: unreachable`);
      }
    }
  }

  if (bestMeta?.imageUrl && platform.id === 'instagram' && /\/p\//i.test(targetUrl)) {
    const title = cleanFilename(bestMeta.title || 'Instagram Post');
    return {
      url: targetUrl,
      platform: platform.id,
      platformName: platform.name,
      title,
      author: platform.name,
      durationSec: null,
      thumbnailUrl: bestMeta.imageUrl,
      category: 'image',
      isDirectMedia: true,
      supportsRanges: true,
      contentType: 'image/jpeg',
      contentLength: null,
      suggestedFilename: `${title}.jpg`,
      formats: buildFallbackFormats('image', bestMeta.imageUrl, 'jpg', null, bestMeta.imageUrl),
      engineUsed: 'cors-proxy',
      serverUsed: `${bestMeta.proxyName} (image)`,
      extractionTrace: [...attempts],
      canDownloadDirectly: true,
      note: `High-resolution photo extracted via ${bestMeta.proxyName}.`,
    };
  }

  return null;
}

async function tryRedditClient(targetUrl: string): Promise<ProbeResult | null> {
  try {
    const u = new URL(targetUrl);
    if (!u.hostname.includes('reddit.com')) return null;
    const jsonUrl = `https://www.reddit.com${u.pathname.replace(/\/$/, '')}.json?raw_json=1`;
    const res = await fetchWithTimeout(jsonUrl, {}, 8000);
    const parsed = await safeReadJson<any>(res);
    if (!parsed.isJson) return null;
    const post = parsed.data?.[0]?.data?.children?.[0]?.data;
    if (!post) return null;

    const title = cleanFilename(post.title || 'Reddit Media');
    const author = post.author ? `u/${post.author}` : 'Reddit';
    const thumb =
      post.preview?.images?.[0]?.source?.url ||
      (typeof post.thumbnail === 'string' && post.thumbnail.startsWith('http') ? post.thumbnail : null);
    const redditVideo =
      post.secure_media?.reddit_video?.fallback_url || post.media?.reddit_video?.fallback_url;

    if (redditVideo) {
      return {
        url: targetUrl,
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
        formats: buildFallbackFormats('video', redditVideo, 'mp4', null, thumb),
        engineUsed: 'reddit-json',
        serverUsed: 'www.reddit.com',
        extractionTrace: ['www.reddit.com: connected'],
        canDownloadDirectly: true,
        note: 'Direct MP4 stream extracted from Reddit post JSON.',
      };
    }

    if (
      typeof post.url_overridden_by_dest === 'string' &&
      /\.(jpg|jpeg|png|webp|gif)(\?|$)/i.test(post.url_overridden_by_dest)
    ) {
      const imgUrl = post.url_overridden_by_dest;
      const ext = guessMediaExt(imgUrl)?.ext || 'jpg';
      return {
        url: targetUrl,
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
        formats: buildFallbackFormats('image', imgUrl, ext, null, imgUrl),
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

async function tryNoEmbedMetadata(
  targetUrl: string
): Promise<{ title?: string; author?: string; thumbnailUrl?: string } | null> {
  try {
    const res = await fetchWithTimeout(
      `https://noembed.com/embed?url=${encodeURIComponent(targetUrl)}`,
      {},
      6500
    );
    const parsed = await safeReadJson<any>(res);
    if (!parsed.isJson || !parsed.data || parsed.data.error) return null;
    return {
      title: typeof parsed.data.title === 'string' ? parsed.data.title : undefined,
      author: typeof parsed.data.author_name === 'string' ? parsed.data.author_name : undefined,
      thumbnailUrl: typeof parsed.data.thumbnail_url === 'string' ? parsed.data.thumbnail_url : undefined,
    };
  } catch {
    return null;
  }
}

/**
 * Full client-side extraction pipeline used on static hosting (Cloudflare Workers/Pages)
 * or whenever `/api/probe` returns empty/non-JSON output.
 */
export async function extractMediaClient(
  rawUrl: string,
  customCobaltUrl?: string
): Promise<ProbeResult> {
  const targetUrl = rawUrl.trim();
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(targetUrl);
  } catch {
    throw new Error('Please enter a valid http:// or https:// media URL.');
  }
  if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
    throw new Error('Only http:// and https:// URLs are supported.');
  }

  const platform = detectPlatformClient(targetUrl);

  // 1. Direct media or File / Game / App URL
  const extInfo = guessMediaExt(targetUrl);
  if (platform.id === 'direct' && extInfo) {
    const rawName = decodeURIComponent(parsedUrl.pathname.split('/').pop() || 'download');
    const title = cleanFilename(rawName.replace(/\.[a-z0-9]{2,8}$/i, '') || 'Direct Download');
    let contentLength: number | null = null;
    let supportsRanges = true;
    let contentType =
      extInfo.category === 'audio'
        ? `audio/${extInfo.ext}`
        : extInfo.category === 'image'
        ? `image/${extInfo.ext === 'jpg' ? 'jpeg' : extInfo.ext}`
        : extInfo.category === 'file'
        ? 'application/octet-stream'
        : `video/${extInfo.ext}`;

    // Best-effort quick HEAD check to display real file size & Range support
    try {
      const headRes = await fetchWithTimeout(targetUrl, { method: 'HEAD' }, 3500);
      if (headRes.ok) {
        const cl = headRes.headers.get('content-length');
        if (cl && /^\d+$/.test(cl)) contentLength = Number(cl);
        const ar = (headRes.headers.get('accept-ranges') || '').toLowerCase();
        supportsRanges = ar.includes('bytes');
        const ct = headRes.headers.get('content-type');
        if (ct) contentType = ct;
      }
    } catch {
      // CORS may block HEAD — Turbo downloader handles direct browser fallback automatically
    }

    return {
      url: targetUrl,
      platform: 'direct',
      platformName: 'Direct Link',
      title,
      author: parsedUrl.hostname,
      durationSec: null,
      thumbnailUrl: extInfo.category === 'image' ? targetUrl : null,
      category: extInfo.category,
      isDirectMedia: true,
      supportsRanges,
      contentType,
      contentLength,
      suggestedFilename: `${title}.${extInfo.ext}`,
      formats: buildFallbackFormats(
        extInfo.category,
        targetUrl,
        extInfo.ext,
        contentLength,
        extInfo.category === 'image' ? targetUrl : null
      ),
      engineUsed: 'direct-http',
      serverUsed: parsedUrl.hostname,
      extractionTrace: [`${parsedUrl.hostname}: direct HTTP`],
      canDownloadDirectly: true,
      note:
        extInfo.category === 'file'
          ? `Direct ${extInfo.ext.toUpperCase()} download ready for multi-connection Turbo transfer (with automatic browser fallback if CORS restricts ranges).`
          : undefined,
    };
  }

  // 1b. Non-social URL without obvious extension — quick HEAD check for direct binary/archive/PDF downloads
  if (platform.id === 'direct') {
    try {
      const headRes = await fetchWithTimeout(targetUrl, { method: 'HEAD' }, 4000);
      const ct = (headRes.headers.get('content-type') || '').toLowerCase();
      if (
        headRes.ok &&
        ct &&
        /^(video|audio|image)\/|application\/(octet-stream|zip|x-rar|x-7z|pdf|vnd\.android|x-msdownload|x-apple-diskimage|gzip|x-tar)/i.test(
          ct
        )
      ) {
        const cl = headRes.headers.get('content-length');
        const contentLength = cl && /^\d+$/.test(cl) ? Number(cl) : null;
        const ar = (headRes.headers.get('accept-ranges') || '').toLowerCase();
        const rawName = decodeURIComponent(parsedUrl.pathname.split('/').pop() || 'file');
        const ext = ct.includes('pdf')
          ? 'pdf'
          : ct.includes('android')
          ? 'apk'
          : ct.includes('zip')
          ? 'zip'
          : ct.includes('rar')
          ? 'rar'
          : ct.includes('msdownload')
          ? 'exe'
          : ct.includes('mp4')
          ? 'mp4'
          : ct.includes('mpeg')
          ? 'mp3'
          : 'bin';
        const category: MediaCategory = ct.startsWith('audio/')
          ? 'audio'
          : ct.startsWith('image/')
          ? 'image'
          : ct.startsWith('video/')
          ? 'video'
          : 'file';
        const title = cleanFilename(rawName.replace(/\.[a-z0-9]{2,8}$/i, '') || 'Direct Download');
        return {
          url: targetUrl,
          platform: 'direct',
          platformName: 'Direct Link',
          title,
          author: parsedUrl.hostname,
          durationSec: null,
          thumbnailUrl: category === 'image' ? targetUrl : null,
          category,
          isDirectMedia: true,
          supportsRanges: ar.includes('bytes'),
          contentType: ct,
          contentLength,
          suggestedFilename: `${title}.${ext}`,
          formats: buildFallbackFormats(category, targetUrl, ext, contentLength, category === 'image' ? targetUrl : null),
          engineUsed: 'direct-http',
          serverUsed: parsedUrl.hostname,
          extractionTrace: [`${parsedUrl.hostname}: direct HTTP`],
          canDownloadDirectly: true,
        };
      }
    } catch {
      // Fall through to metadata probe
    }
  }

  const attempts: string[] = [];

  // 2. If user set a custom Cobalt URL, try it first across any social platform
  if (customCobaltUrl && customCobaltUrl.trim() && platform.id !== 'direct') {
    const customNorm = normalizeCobaltEndpoint(customCobaltUrl);
    if (customNorm) {
      const customHit = await trySingleCobaltEndpoint(customNorm, targetUrl, platform, attempts, true);
      if (customHit) return customHit;
    }
  }

  // 3. Fast platform-specific CORS-friendly extractors
  if (platform.id === 'tiktok') {
    const tik = await tryTikWmClient(targetUrl);
    if (tik) return tik;
    attempts.push('www.tikwm.com: no stream');
  }
  if (platform.id === 'twitter') {
    const fx = await tryFxTwitterClient(targetUrl);
    if (fx) return fx;
    attempts.push('api.fxtwitter.com: no stream');
  }
  if (platform.id === 'reddit') {
    const red = await tryRedditClient(targetUrl);
    if (red) return red;
    attempts.push('www.reddit.com: no stream');
  }
  let youtubeAudioBackup: ProbeResult | null = null;
  if (platform.id === 'youtube') {
    const piped = await tryPipedYouTubeClient(targetUrl, attempts);
    if (piped.hasVideo && piped.result) return piped.result;
    if (piped.result) youtubeAudioBackup = piped.result;

    const invidious = await tryInvidiousYouTubeClient(targetUrl, attempts);
    if (invidious.hasVideo && invidious.result) return invidious.result;
    if (invidious.result && !youtubeAudioBackup) youtubeAudioBackup = invidious.result;
  }

  // 4. Multi-server public Cobalt v10/v11 waterfall
  if (platform.id !== 'direct') {
    const cobalt = await tryCobaltClient(targetUrl, platform, undefined, attempts);
    if (cobalt) return cobalt;
  }

  // 4b. If all combined-video backups failed for YouTube, return audio-only backup with full quality ladder
  if (youtubeAudioBackup) {
    youtubeAudioBackup.extractionTrace = [...attempts];
    return youtubeAudioBackup;
  }

  // 5. CORS-proxied direct page/embed extraction (Instagram, Facebook, Snapchat, LinkedIn)
  if (
    platform.id === 'instagram' ||
    platform.id === 'facebook' ||
    platform.id === 'snapchat' ||
    platform.id === 'linkedin'
  ) {
    const proxied = await tryCorsProxyExtractClient(targetUrl, platform, attempts);
    if (proxied) return proxied;
  }

  // 6. Metadata fallback (noembed + YouTube thumbnail) so we never fail with JSON errors
  const meta = await tryNoEmbedMetadata(targetUrl);
  if (meta) attempts.push('noembed.com: metadata');
  const ytId = platform.id === 'youtube' ? extractYouTubeId(targetUrl) : null;
  const fallbackThumb =
    meta?.thumbnailUrl || (ytId ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg` : null);
  const finalTitle = cleanFilename(meta?.title || `${platform.name} Media Link`);

  return {
    url: targetUrl,
    platform: platform.id,
    platformName: platform.name,
    title: finalTitle,
    author: meta?.author || platform.name,
    durationSec: null,
    thumbnailUrl: fallbackThumb,
    category: 'video',
    isDirectMedia: false,
    supportsRanges: false,
    contentType: null,
    contentLength: null,
    suggestedFilename: `${finalTitle}.mp4`,
    formats: buildFallbackFormats('video', null, 'mp4', null, fallbackThumb),
    engineUsed: meta ? 'oembed' : 'client',
    serverUsed: meta ? 'noembed.com (metadata)' : 'Browser Fallback',
    extractionTrace: attempts,
    canDownloadDirectly: false,
    note:
      platform.id === 'instagram' ||
      platform.id === 'facebook' ||
      platform.id === 'snapchat' ||
      platform.id === 'linkedin'
        ? `Tried ${attempts.length} fallback servers for ${platform.name}. Direct extraction is currently rate-limited or login-gated — add an open self-hosted Cobalt API URL in Settings or use Salman Jatt PC Setup (yt-dlp).`
        : `Metadata loaded cleanly after checking ${attempts.length} fallback server(s). To download full 4K/HD streams, add an open Cobalt API URL in Settings or use the PC Setup (yt-dlp).`,
  };
}

/**
 * Triggers a safe browser download via anchor click (avoids window.open).
 */
export function triggerClientDownload(url: string, filename: string): void {
  const safeName = (filename || 'video.mp4')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\.+$/, '') || 'video.mp4';
  const a = document.createElement('a');
  a.href = url;
  a.download = safeName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  window.setTimeout(() => a.remove(), 2000);
}
