/**
 * Shared Manifest V3 Chrome Extension (v3.0.0) source generators for Salman Jatt (SJ).
 * Pure string builders with zero browser/Node globals so both the web app ZIP builder
 * and the Express /api/integration/* routes emit identical, up-to-date IDM extension code.
 */

export const EXTENSION_VERSION = '3.0.0';

export function normalizeExtensionOrigin(rawOrigin?: string): string {
  const candidate =
    rawOrigin || (typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000');
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return 'http://localhost:3000';
    }
    return parsed.origin;
  } catch {
    return 'http://localhost:3000';
  }
}

export function buildManifestJson(appOrigin: string, hasIcon: boolean): string {
  const safeOrigin = normalizeExtensionOrigin(appOrigin);
  const manifest: Record<string, unknown> = {
    manifest_version: 3,
    name: 'Salman Jatt (SJ) — IDM Video & Audio Downloader',
    version: EXTENSION_VERSION,
    description:
      'True IDM-style 1-click downloader right inside YouTube, TikTok, Instagram, Facebook, X/Twitter, Reddit & LinkedIn. Header-docked button downloads directly to PC with no external websites or Python setup.',
    permissions: [
      'downloads',
      'contextMenus',
      'activeTab',
      'scripting',
      'storage',
      'webRequest',
      'tabs',
    ],
    host_permissions: [
      'https://*.youtube.com/*',
      'https://*.googlevideo.com/*',
      'https://*.ytimg.com/*',
      'https://*.tiktok.com/*',
      'https://*.tiktokcdn.com/*',
      'https://*.tiktokcdn-us.com/*',
      'https://*.tiktokcdn-eu.com/*',
      'https://*.cdninstagram.com/*',
      'https://*.fbcdn.net/*',
      'https://*.twimg.com/*',
      'https://*.redd.it/*',
      'https://*.v.redd.it/*',
      'https://*.licdn.com/*',
      `${safeOrigin}/*`,
    ],
    background: {
      service_worker: 'background.js',
    },
    action: {
      default_title: 'Salman Jatt (SJ)',
      default_popup: 'popup.html',
    },
    content_scripts: [
      {
        matches: ['http://*/*', 'https://*/*'],
        js: ['content.js'],
        run_at: 'document_idle',
        all_frames: false,
      },
    ],
  };
  if (hasIcon) {
    manifest.icons = { 192: 'icon-192.png' };
  }
  return JSON.stringify(manifest, null, 2);
}

export function buildBackgroundJs(appOrigin: string): string {
  const safeOrigin = normalizeExtensionOrigin(appOrigin);
  return `const APP_ORIGIN = ${JSON.stringify(safeOrigin)};
const EXT_VERSION = ${JSON.stringify(EXTENSION_VERSION)};

const MEDIA_EXT_RE = /\\.(mp4|webm|m4v|mov|mkv|mp3|m4a|ogg|opus|wav|flac|aac)(\\?|$)/i;
const IGNORE_URL_RE = /(\\.m3u8|\\.mpd|\\/api\\/manifest\\/|\\/init\\.|segment|range=0-)/i;

// Per-tab passive IDM network stream sniffer cache
const tabStreams = new Map();

function sanitizeName(raw, fallback) {
  const cleaned = String(raw || '')
    .replace(/[<>:"/\\\\|?*\\x00-\\x1f]+/g, ' ')
    .replace(/\\s+/g, ' ')
    .trim()
    .replace(/\\.+$/, '')
    .slice(0, 120);
  return cleaned || fallback || 'Salman-Jatt-Media';
}

function extractYouTubeId(urlStr) {
  try {
    const u = new URL(urlStr);
    const host = u.hostname.toLowerCase().replace(/^www\\./, '').replace(/^m\\./, '');
    if (host === 'youtu.be') {
      const id = u.pathname.replace(/^\\//, '').split('/')[0];
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'music.youtube.com') {
      const v = u.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const m = u.pathname.match(/\\/(?:shorts|embed|live|v)\\/([a-zA-Z0-9_-]{11})/);
      if (m) return m[1];
    }
  } catch {}
  return null;
}

function formatBytes(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n >= 1024 * 1024 * 1024) return (n / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
  if (n >= 1024 * 1024) return (n / (1024 * 1024)).toFixed(1) + ' MB';
  if (n >= 1024) return Math.round(n / 1024) + ' KB';
  return n + ' B';
}

function stripGoogleVideoRange(rawUrl) {
  try {
    const u = new URL(rawUrl);
    u.searchParams.delete('range');
    u.searchParams.delete('rn');
    u.searchParams.delete('rbuf');
    u.searchParams.delete('ump');
    u.searchParams.delete('srfvp');
    return u.toString();
  } catch {
    return rawUrl;
  }
}

function recordSniffedStream(tabId, rawUrl, contentType) {
  if (typeof tabId !== 'number' || tabId < 0 || !/^https?:\\/\\//i.test(rawUrl)) return;
  if (/\\.m3u8|\\.mpd|\\/api\\/manifest\\//i.test(rawUrl)) return;
  let host = '';
  try {
    host = new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return;
  }

  let entry = null;
  if (host.endsWith('googlevideo.com') && rawUrl.includes('/videoplayback')) {
    const cleaned = stripGoogleVideoRange(rawUrl);
    try {
      const u = new URL(cleaned);
      const itag = Number(u.searchParams.get('itag') || 0);
      const mime = String(u.searchParams.get('mime') || contentType || '').toLowerCase();
      const clen = Number(u.searchParams.get('clen') || 0);
      const isAudio = mime.startsWith('audio/') || [139, 140, 141, 249, 250, 251, 599, 600].includes(itag);
      const isProgressive = [18, 22, 37, 38, 59, 78].includes(itag);
      const heightMap = {
        18: 360, 22: 720, 37: 1080, 38: 3072,
        133: 240, 134: 360, 135: 480, 136: 720, 137: 1080, 160: 144,
        242: 240, 243: 360, 244: 480, 247: 720, 248: 1080, 271: 1440, 278: 144, 313: 2160,
        298: 720, 299: 1080, 302: 720, 303: 1080, 308: 1440, 315: 2160,
        394: 144, 395: 240, 396: 360, 397: 480, 398: 720, 399: 1080, 400: 1440, 401: 2160,
      };
      const height = heightMap[itag] || 0;
      const ext = mime.includes('webm') ? 'webm' : mime.includes('mp4') || mime.includes('m4a') ? (isAudio ? 'm4a' : 'mp4') : (isAudio ? 'm4a' : 'mp4');
      entry = {
        key: 'gv:' + (itag || cleaned.slice(0, 60)),
        url: cleaned,
        itag,
        mimeType: mime,
        container: ext,
        isAudio,
        isProgressive,
        height,
        sizeBytes: clen > 0 ? clen : null,
        ts: Date.now(),
        source: 'sniffer',
      };
    } catch {}
  } else if (
    host.includes('tiktokcdn') ||
    host.includes('cdninstagram.com') ||
    host.includes('fbcdn.net') ||
    host.includes('video.twimg.com') ||
    host.includes('v.redd.it') ||
    host.includes('dms.licdn.com') ||
    MEDIA_EXT_RE.test(rawUrl)
  ) {
    if (IGNORE_URL_RE.test(rawUrl) && !rawUrl.includes('tiktokcdn')) return;
    if (/\\.(jpg|jpeg|png|webp|gif|svg|css|js|woff2?|json)(\\?|$)/i.test(rawUrl)) return;
    const isAudio = /\\.(mp3|m4a|ogg|opus|wav|flac|aac)(\\?|$)/i.test(rawUrl) || (contentType || '').startsWith('audio/');
    const extMatch = rawUrl.match(/\\.(mp4|webm|m4v|mov|mkv|mp3|m4a|ogg|opus|wav|flac|aac)(\\?|$)/i);
    entry = {
      key: 'media:' + rawUrl.split('?')[0].slice(-90),
      url: rawUrl,
      itag: 0,
      mimeType: contentType || (isAudio ? 'audio/mp4' : 'video/mp4'),
      container: (extMatch && extMatch[1].toLowerCase()) || (isAudio ? 'm4a' : 'mp4'),
      isAudio,
      isProgressive: !isAudio,
      height: 0,
      sizeBytes: null,
      ts: Date.now(),
      source: 'sniffer',
    };
  }

  if (!entry) return;
  let map = tabStreams.get(tabId);
  if (!map) {
    map = new Map();
    tabStreams.set(tabId, map);
  }
  map.set(entry.key, entry);
  // Keep latest 60 streams per tab
  if (map.size > 60) {
    const oldest = map.keys().next().value;
    if (oldest) map.delete(oldest);
  }
}

try {
  chrome.webRequest.onBeforeRequest.addListener(
    (details) => {
      if (details.tabId >= 0 && details.url) {
        if (details.url.includes('googlevideo.com/videoplayback') || MEDIA_EXT_RE.test(details.url)) {
          recordSniffedStream(details.tabId, details.url, '');
        }
      }
    },
    { urls: ['<all_urls>'], types: ['media', 'xmlhttprequest', 'other'] }
  );
} catch {}

try {
  chrome.tabs.onUpdated.addListener((tabId, info) => {
    if (info.url) {
      const prev = tabStreams.get(tabId);
      if (prev) {
        const oldYt = info.url.includes('youtube.com/watch') ? extractYouTubeId(info.url) : null;
        if (!oldYt) prev.clear();
      }
    }
  });
  chrome.tabs.onRemoved.addListener((tabId) => {
    tabStreams.delete(tabId);
  });
} catch {}

function parseStreamingData(data, fallbackTitle, fallbackId, sourceName) {
  if (!data || !data.streamingData) return null;
  const details = data.videoDetails || {};
  const title = sanitizeName(details.title || fallbackTitle || 'Salman-Jatt-Video');
  const videoId = details.videoId || fallbackId || '';
  const author = details.author || 'YouTube';
  const durationSec = Number(details.lengthSeconds || 0) || null;
  const thumb = videoId ? 'https://i.ytimg.com/vi/' + videoId + '/maxresdefault.jpg' : null;

  const progRaw = Array.isArray(data.streamingData.formats) ? data.streamingData.formats : [];
  const adapRaw = Array.isArray(data.streamingData.adaptiveFormats) ? data.streamingData.adaptiveFormats : [];

  const progressive = [];
  const adaptiveVideo = [];
  const adaptiveAudio = [];

  for (const f of progRaw) {
    if (!f || typeof f.url !== 'string' || !/^https?:\\/\\//i.test(f.url)) continue;
    const mime = String(f.mimeType || 'video/mp4').toLowerCase();
    const height = Number(f.height || 0) || (String(f.qualityLabel || '').match(/(\\d{3,4})p/i)?.[1] ? Number(RegExp.$1) : 0);
    progressive.push({
      id: 'prog_' + (f.itag || height),
      itag: Number(f.itag || 0),
      url: f.url,
      height,
      qualityLabel: f.qualityLabel || (height ? height + 'p' : 'MP4'),
      fps: Number(f.fps || 0) || null,
      container: mime.includes('webm') ? 'webm' : 'mp4',
      mimeType: mime,
      sizeBytes: Number(f.contentLength || 0) || null,
      hasAudio: true,
      mode: 'video',
    });
  }

  for (const f of adapRaw) {
    if (!f || typeof f.url !== 'string' || !/^https?:\\/\\//i.test(f.url)) continue;
    const mime = String(f.mimeType || '').toLowerCase();
    if (mime.startsWith('audio/')) {
      const bitrate = Number(f.averageBitrate || f.bitrate || 0);
      adaptiveAudio.push({
        id: 'aud_' + (f.itag || bitrate),
        itag: Number(f.itag || 0),
        url: f.url,
        bitrate,
        bitrateLabel: bitrate > 0 ? Math.round(bitrate / 1000) + ' kbps' : 'Best',
        container: mime.includes('webm') ? 'webm' : 'm4a',
        mimeType: mime,
        sizeBytes: Number(f.contentLength || 0) || null,
        hasAudio: true,
        mode: 'audio',
      });
    } else if (mime.startsWith('video/')) {
      const height = Number(f.height || 0) || (String(f.qualityLabel || '').match(/(\\d{3,4})p/i)?.[1] ? Number(RegExp.$1) : 0);
      const isMp4 = mime.includes('mp4') && mime.includes('avc1');
      const isAnyMp4 = mime.includes('mp4');
      adaptiveVideo.push({
        id: 'vid_' + (f.itag || height),
        itag: Number(f.itag || 0),
        url: f.url,
        height,
        qualityLabel: f.qualityLabel || (height ? height + 'p' : 'Video'),
        fps: Number(f.fps || 0) || null,
        container: isAnyMp4 ? 'mp4' : 'webm',
        codecRank: isMp4 ? 3 : isAnyMp4 ? 2 : 1,
        mimeType: mime,
        sizeBytes: Number(f.contentLength || 0) || null,
        hasAudio: false,
        mode: 'video',
      });
    }
  }

  if (progressive.length === 0 && adaptiveVideo.length === 0 && adaptiveAudio.length === 0) {
    return null;
  }

  progressive.sort((a, b) => b.height - a.height || (b.sizeBytes || 0) - (a.sizeBytes || 0));
  adaptiveVideo.sort((a, b) => b.height - a.height || b.codecRank - a.codecRank || (b.fps || 0) - (a.fps || 0));
  adaptiveAudio.sort((a, b) => {
    const aM4a = a.container === 'm4a' ? 1 : 0;
    const bM4a = b.container === 'm4a' ? 1 : 0;
    if (aM4a !== bM4a) return bM4a - aM4a;
    return b.bitrate - a.bitrate;
  });

  const bestAudio = adaptiveAudio[0] || null;
  const bestProg = progressive[0] || null;

  // Build deduplicated height ladder combining progressive (instant!) + best adaptive MP4+audio mux
  const byHeight = new Map();
  for (const p of progressive) {
    const key = p.height || p.itag;
    if (!byHeight.has(key)) {
      byHeight.set(key, {
        id: (p.height ? p.height + 'p' : 'prog_' + p.itag),
        label: p.height >= 2160 ? '4K' : p.height >= 1440 ? '2K' : p.height >= 1080 ? 'Full HD' : p.height >= 720 ? 'HD' : p.height >= 480 ? 'Standard' : p.height >= 360 ? 'Data Saver' : (p.qualityLabel || 'Video'),
        meta: (p.height ? p.height + 'p' : p.qualityLabel) + ' ' + p.container.toUpperCase() + (p.sizeBytes ? ' · ' + formatBytes(p.sizeBytes) : ' · Instant'),
        mode: 'video',
        quality: p.height ? p.height + 'p' : 'best',
        url: p.url,
        audioUrl: null,
        container: p.container,
        needsMux: false,
        height: p.height,
        sizeBytes: p.sizeBytes,
        instant: true,
      });
    }
  }

  for (const v of adaptiveVideo) {
    const key = v.height || v.itag;
    const existing = byHeight.get(key);
    // Prefer progressive instant MP4 if same height already exists, unless adaptive is MP4+audio mux upgrade
    if (existing && existing.instant) continue;
    if (!existing) {
      const estSize = (v.sizeBytes || 0) + (bestAudio && bestAudio.sizeBytes ? bestAudio.sizeBytes : 0);
      byHeight.set(key, {
        id: v.height ? v.height + 'p' : 'vid_' + v.itag,
        label: v.height >= 2160 ? '4K Ultra HD' : v.height >= 1440 ? '2K QHD' : v.height >= 1080 ? 'Full HD' : v.height >= 720 ? 'HD' : v.height >= 480 ? 'Standard' : v.height >= 360 ? 'Data Saver' : (v.qualityLabel || 'Video'),
        meta: (v.height ? v.height + 'p' : v.qualityLabel) + ' MP4' + (estSize > 0 ? ' · ' + formatBytes(estSize) : '') + (bestAudio ? ' + Audio' : ''),
        mode: 'video',
        quality: v.height ? v.height + 'p' : 'best',
        url: v.url,
        audioUrl: bestAudio ? bestAudio.url : null,
        fallbackProgressiveUrl: bestProg ? bestProg.url : null,
        container: 'mp4',
        needsMux: Boolean(bestAudio),
        height: v.height,
        sizeBytes: estSize > 0 ? estSize : null,
        instant: false,
      });
    }
  }

  const videoOptions = Array.from(byHeight.values())
    .sort((a, b) => (b.height || 0) - (a.height || 0))
    .slice(0, 8);

  const audioOptions = [];
  if (bestAudio) {
    audioOptions.push({
      id: 'audio_mp3',
      label: 'High Audio MP3',
      meta: 'MP3' + (bestAudio.sizeBytes ? ' · ~' + formatBytes(bestAudio.sizeBytes) : ''),
      mode: 'audio',
      quality: 'audio_320',
      url: bestAudio.url,
      container: 'mp3',
      needsMux: true,
      sizeBytes: bestAudio.sizeBytes,
      instant: false,
    });
    audioOptions.push({
      id: 'audio_m4a',
      label: 'Original Audio (' + bestAudio.container.toUpperCase() + ')',
      meta: bestAudio.bitrateLabel + (bestAudio.sizeBytes ? ' · ' + formatBytes(bestAudio.sizeBytes) : ' · Instant'),
      mode: 'audio',
      quality: 'audio_128',
      url: bestAudio.url,
      container: bestAudio.container,
      needsMux: false,
      sizeBytes: bestAudio.sizeBytes,
      instant: true,
    });
  } else if (bestProg) {
    audioOptions.push({
      id: 'audio_prog',
      label: 'Audio Track (MP4)',
      meta: 'Instant',
      mode: 'audio',
      quality: 'audio_128',
      url: bestProg.url,
      container: 'mp4',
      needsMux: false,
      sizeBytes: bestProg.sizeBytes,
      instant: true,
    });
  }

  return {
    ok: true,
    videoId,
    title,
    author,
    durationSec,
    thumbnailUrl: thumb,
    source: sourceName,
    videoOptions,
    audioOptions,
  };
}

async function fetchYouTubeInnertube(videoId, fallbackTitle) {
  const clients = [
    {
      name: 'ANDROID_VR',
      context: {
        client: {
          clientName: 'ANDROID_VR',
          clientVersion: '1.62.27',
          deviceMake: 'Oculus',
          deviceModel: 'Quest 3',
          androidSdkVersion: 32,
          osName: 'Android',
          osVersion: '12',
          hl: 'en',
          gl: 'US',
        },
      },
    },
    {
      name: 'IOS',
      context: {
        client: {
          clientName: 'IOS',
          clientVersion: '20.10.4',
          deviceMake: 'Apple',
          deviceModel: 'iPhone16,2',
          osName: 'iPhone',
          osVersion: '18.3.2.22D82',
          hl: 'en',
          gl: 'US',
        },
      },
    },
    {
      name: 'ANDROID',
      context: {
        client: {
          clientName: 'ANDROID',
          clientVersion: '20.10.38',
          androidSdkVersion: 34,
          osName: 'Android',
          osVersion: '14',
          hl: 'en',
          gl: 'US',
        },
      },
    },
    {
      name: 'MWEB',
      context: {
        client: {
          clientName: 'MWEB',
          clientVersion: '2.20250101.00.00',
          hl: 'en',
          gl: 'US',
        },
      },
    },
  ];

  for (const c of clients) {
    try {
      const res = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          context: c.context,
          videoId,
          contentCheckOk: true,
          racyCheckOk: true,
        }),
      });
      if (!res.ok) continue;
      const json = await res.json();
      const parsed = parseStreamingData(json, fallbackTitle, videoId, 'innertube:' + c.name);
      if (parsed && (parsed.videoOptions.length > 0 || parsed.audioOptions.length > 0)) {
        return parsed;
      }
    } catch {}
  }
  return null;
}

async function extractFromYouTubeMainWorld(tabId, expectedVideoId) {
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      args: [expectedVideoId || ''],
      func: async (vidArg) => {
        try {
          const getVid = () => {
            if (vidArg) return vidArg;
            try {
              const u = new URL(location.href);
              const v = u.searchParams.get('v');
              if (v) return v;
              const m = u.pathname.match(/\\/(?:shorts|embed|live|v)\\/([a-zA-Z0-9_-]{11})/);
              if (m) return m[1];
            } catch {}
            return '';
          };
          const vid = getVid();
          const hasDirectUrls = (resp) => {
            if (!resp || !resp.streamingData) return false;
            const fmts = (resp.streamingData.formats || []).concat(resp.streamingData.adaptiveFormats || []);
            return fmts.some((f) => f && typeof f.url === 'string' && f.url.startsWith('http'));
          };

          // 1) Try live same-origin Innertube API from the YouTube page context (fresh residential IP + session!)
          if (vid) {
            const clientDefs = [
              { name: 'ANDROID_VR', client: { clientName: 'ANDROID_VR', clientVersion: '1.62.27', deviceMake: 'Oculus', deviceModel: 'Quest 3', androidSdkVersion: 32, osName: 'Android', osVersion: '12', hl: 'en', gl: 'US' } },
              { name: 'IOS', client: { clientName: 'IOS', clientVersion: '20.10.4', deviceMake: 'Apple', deviceModel: 'iPhone16,2', osName: 'iPhone', osVersion: '18.3.2.22D82', hl: 'en', gl: 'US' } },
              { name: 'ANDROID', client: { clientName: 'ANDROID', clientVersion: '20.10.38', androidSdkVersion: 34, osName: 'Android', osVersion: '14', hl: 'en', gl: 'US' } },
            ];
            for (const c of clientDefs) {
              try {
                const r = await fetch('/youtubei/v1/player?prettyPrint=false', {
                  method: 'POST',
                  credentials: 'include',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    context: { client: c.client },
                    videoId: vid,
                    contentCheckOk: true,
                    racyCheckOk: true,
                  }),
                });
                if (r.ok) {
                  const j = await r.json();
                  if (hasDirectUrls(j)) {
                    return { source: 'page:' + c.name, data: j };
                  }
                }
              } catch {}
            }
          }

          // 2) Live player instance response
          try {
            const player = document.getElementById('movie_player');
            const pr = player && typeof player.getPlayerResponse === 'function' ? player.getPlayerResponse() : null;
            if (pr && (!vid || pr.videoDetails?.videoId === vid) && hasDirectUrls(pr)) {
              return { source: 'movie_player', data: pr };
            }
          } catch {}

          // 3) Initial player response
          try {
            const init = window.ytInitialPlayerResponse;
            if (init && (!vid || init.videoDetails?.videoId === vid) && hasDirectUrls(init)) {
              return { source: 'ytInitialPlayerResponse', data: init };
            }
          } catch {}

          return null;
        } catch {
          return null;
        }
      },
    });
    const out = results && results[0] && results[0].result;
    if (out && out.data) {
      return parseStreamingData(out.data, '', expectedVideoId, out.source || 'page');
    }
  } catch {}
  return null;
}

function buildSniffedResult(tabId, fallbackTitle, fallbackVideoId) {
  const map = tabStreams.get(tabId);
  if (!map || map.size === 0) return null;
  const items = Array.from(map.values()).sort((a, b) => b.ts - a.ts);
  const videoItems = items.filter((i) => !i.isAudio);
  const audioItems = items.filter((i) => i.isAudio);
  if (videoItems.length === 0 && audioItems.length === 0) return null;

  videoItems.sort((a, b) => (b.isProgressive ? 1 : 0) - (a.isProgressive ? 1 : 0) || (b.height || 0) - (a.height || 0));
  audioItems.sort((a, b) => (b.container === 'm4a' ? 1 : 0) - (a.container === 'm4a' ? 1 : 0) || (b.sizeBytes || 0) - (a.sizeBytes || 0));
  const bestAudio = audioItems[0] || null;
  const bestProg = videoItems.find((v) => v.isProgressive) || null;

  const seen = new Set();
  const videoOptions = [];
  for (const v of videoItems) {
    const key = v.height ? 'h' + v.height : v.url.slice(-40);
    if (seen.has(key)) continue;
    seen.add(key);
    const needsMux = !v.isProgressive && Boolean(bestAudio);
    const sizeBytes = (v.sizeBytes || 0) + (needsMux && bestAudio && bestAudio.sizeBytes ? bestAudio.sizeBytes : 0);
    videoOptions.push({
      id: v.height ? v.height + 'p' : 'sniff_' + videoOptions.length,
      label: v.height >= 2160 ? '4K Ultra HD' : v.height >= 1440 ? '2K QHD' : v.height >= 1080 ? 'Full HD' : v.height >= 720 ? 'HD' : v.height ? v.height + 'p' : 'Detected Video',
      meta: (v.height ? v.height + 'p ' : '') + v.container.toUpperCase() + (sizeBytes > 0 ? ' · ' + formatBytes(sizeBytes) : (v.isProgressive ? ' · Instant' : '')),
      mode: 'video',
      quality: v.height ? v.height + 'p' : 'best',
      url: v.url,
      audioUrl: needsMux && bestAudio ? bestAudio.url : null,
      fallbackProgressiveUrl: bestProg ? bestProg.url : null,
      container: 'mp4',
      needsMux,
      height: v.height || 0,
      sizeBytes: sizeBytes > 0 ? sizeBytes : null,
      instant: v.isProgressive,
    });
    if (videoOptions.length >= 6) break;
  }

  const audioOptions = [];
  if (bestAudio) {
    audioOptions.push({
      id: 'audio_mp3',
      label: 'Audio MP3',
      meta: 'MP3',
      mode: 'audio',
      quality: 'audio_320',
      url: bestAudio.url,
      container: 'mp3',
      needsMux: true,
      sizeBytes: bestAudio.sizeBytes,
      instant: false,
    });
    audioOptions.push({
      id: 'audio_orig',
      label: 'Original Audio (' + bestAudio.container.toUpperCase() + ')',
      meta: bestAudio.sizeBytes ? formatBytes(bestAudio.sizeBytes) : 'Instant',
      mode: 'audio',
      quality: 'audio_128',
      url: bestAudio.url,
      container: bestAudio.container,
      needsMux: false,
      sizeBytes: bestAudio.sizeBytes,
      instant: true,
    });
  }

  return {
    ok: true,
    videoId: fallbackVideoId || '',
    title: sanitizeName(fallbackTitle || 'Salman-Jatt-Video'),
    author: '',
    durationSec: null,
    thumbnailUrl: fallbackVideoId ? 'https://i.ytimg.com/vi/' + fallbackVideoId + '/maxresdefault.jpg' : null,
    source: 'sniffer',
    videoOptions,
    audioOptions,
  };
}

async function resolveStreamsForTab(tabId, pageUrl, title) {
  const ytId = extractYouTubeId(pageUrl || '');
  if (ytId) {
    if (typeof tabId === 'number' && tabId >= 0) {
      const fromPage = await extractFromYouTubeMainWorld(tabId, ytId);
      if (fromPage) return fromPage;
    }
    const fromApi = await fetchYouTubeInnertube(ytId, title);
    if (fromApi) return fromApi;
    if (typeof tabId === 'number' && tabId >= 0) {
      const fromSniff = buildSniffedResult(tabId, title, ytId);
      if (fromSniff) return fromSniff;
    }
    return {
      ok: false,
      videoId: ytId,
      title: sanitizeName(title || 'YouTube Video'),
      thumbnailUrl: 'https://i.ytimg.com/vi/' + ytId + '/maxresdefault.jpg',
      error: 'Play the video for 1 second and click Salman Jatt again to capture streams.',
    };
  }

  // Non-YouTube sites: try sniffed streams first
  if (typeof tabId === 'number' && tabId >= 0) {
    const fromSniff = buildSniffedResult(tabId, title, '');
    if (fromSniff) return fromSniff;
  }

  // Try TikWM direct JSON for TikTok
  if (/tiktok\\.com/i.test(pageUrl || '')) {
    try {
      const res = await fetch('https://www.tikwm.com/api/?url=' + encodeURIComponent(pageUrl) + '&hd=1');
      const json = await res.json();
      const d = json && json.code === 0 ? json.data : null;
      if (d && (d.hdplay || d.play)) {
        const videoOptions = [];
        if (d.hdplay) videoOptions.push({ id: '1080p', label: 'HD No Watermark', meta: 'MP4' + (d.hd_size ? ' · ' + formatBytes(d.hd_size) : ' · Instant'), mode: 'video', quality: '1080p', url: d.hdplay, container: 'mp4', needsMux: false, instant: true });
        if (d.play) videoOptions.push({ id: '720p', label: 'No Watermark', meta: 'MP4' + (d.size ? ' · ' + formatBytes(d.size) : ' · Instant'), mode: 'video', quality: '720p', url: d.play, container: 'mp4', needsMux: false, instant: true });
        const audioOptions = d.music ? [{ id: 'audio_mp3', label: 'TikTok Sound', meta: 'MP3 · Instant', mode: 'audio', quality: 'audio_320', url: d.music, container: 'mp3', needsMux: false, instant: true }] : [];
        return {
          ok: true,
          title: sanitizeName(d.title || title || 'TikTok Video'),
          author: d.author?.nickname || 'TikTok',
          thumbnailUrl: d.origin_cover || d.cover || null,
          source: 'tikwm',
          videoOptions,
          audioOptions,
        };
      }
    } catch {}
  }

  // Try FxTwitter direct JSON for X / Twitter
  const tweetMatch = String(pageUrl || '').match(/(?:twitter\\.com|x\\.com)\\/[^/]+\\/status(?:es)?\\/(\\d+)/i);
  if (tweetMatch) {
    try {
      const res = await fetch('https://api.fxtwitter.com/i/status/' + tweetMatch[1]);
      const json = await res.json();
      const videos = json?.tweet?.media?.videos || [];
      if (videos.length > 0) {
        const variants = (videos[0].variants || [])
          .filter((v) => v && typeof v.url === 'string' && String(v.content_type || '').includes('mp4'))
          .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
        const videoOptions = variants.slice(0, 4).map((v, i) => ({
          id: i === 0 ? '1080p' : 'v_' + i,
          label: i === 0 ? 'Best Quality MP4' : 'MP4 Variant ' + (i + 1),
          meta: v.bitrate ? Math.round(v.bitrate / 1000) + ' kbps · Instant' : 'Instant',
          mode: 'video',
          quality: i === 0 ? '1080p' : '720p',
          url: v.url,
          container: 'mp4',
          needsMux: false,
          instant: true,
        }));
        if (videoOptions.length > 0) {
          return {
            ok: true,
            title: sanitizeName((json.tweet.text || '').replace(/https?:\\/\\/\\S+/g, '').trim() || title || 'X Video'),
            author: json.tweet.author?.name || 'X / Twitter',
            thumbnailUrl: videos[0].thumbnail_url || null,
            source: 'fxtwitter',
            videoOptions,
            audioOptions: [],
          };
        }
      }
    } catch {}
  }

  return {
    ok: false,
    title: sanitizeName(title || 'Media'),
    error: 'Play the video briefly so Salman Jatt can capture the direct stream.',
  };
}

function startDirectDownload(url, filename) {
  return new Promise((resolve) => {
    const opts = { url, conflictAction: 'uniquify', saveAs: false };
    if (filename) opts.filename = filename;
    chrome.downloads.download(opts, (downloadId) => {
      if (chrome.runtime.lastError || typeof downloadId !== 'number') {
        resolve({
          ok: false,
          message: (chrome.runtime.lastError && chrome.runtime.lastError.message) || 'Download failed.',
        });
      } else {
        resolve({ ok: true, downloadId, filename: filename || '' });
      }
    });
  });
}

function sendProgressToTab(tabId, text, state) {
  if (typeof tabId !== 'number' || tabId < 0) return;
  try {
    chrome.tabs.sendMessage(tabId, { type: 'SJ_STATUS', text, state: state || 'info' }, () => {
      void chrome.runtime.lastError;
    });
  } catch {}
}

async function muxAndDownload(tabId, opt, title) {
  const safeBase = sanitizeName(title, 'Salman-Jatt-Video');
  const mode = opt.mode === 'audio' ? 'mp3' : 'mp4';

  try {
    sendProgressToTab(tabId, 'Creating HD merge session…', 'busy');
    const sessRes = await fetch(APP_ORIGIN + '/api/mux/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: safeBase, mode }),
    });
    if (!sessRes.ok) throw new Error('Mux server returned HTTP ' + sessRes.status);
    const sess = await sessRes.json();
    const sid = sess.id;

    if (mode === 'mp3') {
      sendProgressToTab(tabId, 'Fetching audio track…', 'busy');
      const aRes = await fetch(opt.url);
      if (!aRes.ok) throw new Error('Audio stream HTTP ' + aRes.status);
      const aBlob = await aRes.blob();
      sendProgressToTab(tabId, 'Converting to MP3…', 'busy');
      const upA = await fetch(APP_ORIGIN + '/api/mux/' + sid + '/audio', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: aBlob,
      });
      if (!upA.ok) throw new Error('Audio upload HTTP ' + upA.status);
    } else {
      sendProgressToTab(tabId, 'Fetching video stream (1/2)…', 'busy');
      const vRes = await fetch(opt.url);
      if (!vRes.ok) throw new Error('Video stream HTTP ' + vRes.status);
      const vBlob = await vRes.blob();
      sendProgressToTab(tabId, 'Uploading video for HD merge (1/2)…', 'busy');
      const upV = await fetch(APP_ORIGIN + '/api/mux/' + sid + '/video', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: vBlob,
      });
      if (!upV.ok) throw new Error('Video upload HTTP ' + upV.status);

      sendProgressToTab(tabId, 'Fetching audio stream (2/2)…', 'busy');
      const aRes = await fetch(opt.audioUrl);
      if (!aRes.ok) throw new Error('Audio stream HTTP ' + aRes.status);
      const aBlob = await aRes.blob();
      sendProgressToTab(tabId, 'Uploading audio for HD merge (2/2)…', 'busy');
      const upA = await fetch(APP_ORIGIN + '/api/mux/' + sid + '/audio', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: aBlob,
      });
      if (!upA.ok) throw new Error('Audio upload HTTP ' + upA.status);
    }

    sendProgressToTab(tabId, 'Merging HD ' + mode.toUpperCase() + ' with FFmpeg…', 'busy');
    const mergeRes = await fetch(APP_ORIGIN + '/api/mux/' + sid + '/merge', { method: 'POST' });
    const mergeJson = await mergeRes.json();
    if (!mergeRes.ok || !mergeJson.ok || !mergeJson.downloadUrl) {
      throw new Error(mergeJson.error || 'FFmpeg merge failed.');
    }

    const fileUrl = APP_ORIGIN + mergeJson.downloadUrl;
    const outName = sanitizeName(mergeJson.filename, safeBase + '.' + mode);
    const dl = await startDirectDownload(fileUrl, outName);
    if (dl.ok) {
      sendProgressToTab(tabId, 'Downloading ' + outName + '!', 'done');
      return dl;
    }
    throw new Error(dl.message || 'Chrome download failed.');
  } catch (err) {
    // Graceful silent fallback directly in Chrome — NEVER opens an external website!
    if (opt.fallbackProgressiveUrl) {
      sendProgressToTab(tabId, 'Saving best combined MP4 directly…', 'busy');
      const fb = await startDirectDownload(opt.fallbackProgressiveUrl, safeBase + '.mp4');
      if (fb.ok) {
        sendProgressToTab(tabId, 'Saved ' + safeBase + '.mp4 directly!', 'done');
        return fb;
      }
    }
    const directExt = opt.container || (mode === 'mp3' ? 'm4a' : 'mp4');
    const direct = await startDirectDownload(opt.url, safeBase + '.' + directExt);
    if (direct.ok) {
      sendProgressToTab(tabId, 'Saved ' + safeBase + '.' + directExt + ' directly!', 'done');
      return direct;
    }
    sendProgressToTab(tabId, (err && err.message) || 'Download failed.', 'error');
    return { ok: false, message: (err && err.message) || 'Download failed.' };
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg !== 'object') return false;
  const tabId = typeof msg.tabId === 'number' ? msg.tabId : sender && sender.tab ? sender.tab.id : -1;

  if (msg.type === 'SJ_PING') {
    sendResponse({ ok: true, version: EXT_VERSION, appOrigin: APP_ORIGIN });
    return false;
  }

  if (msg.type === 'SJ_PROBE_MEDIA') {
    const pageUrl = String(msg.url || (sender && sender.tab && sender.tab.url) || '').trim();
    const title = String(msg.title || (sender && sender.tab && sender.tab.title) || '').trim();
    resolveStreamsForTab(tabId, pageUrl, title)
      .then(sendResponse)
      .catch((err) => sendResponse({ ok: false, error: (err && err.message) || 'Failed to detect streams.' }));
    return true;
  }

  if (msg.type === 'SJ_EXECUTE_DOWNLOAD') {
    const opt = msg.option || {};
    const title = sanitizeName(msg.title, 'Salman-Jatt-Video');
    if (opt.mode === 'image') {
      const imgUrl = String(opt.url || '').trim();
      startDirectDownload(imgUrl, title + '.jpg').then((res) => {
        if (res.ok) sendProgressToTab(tabId, 'Saved thumbnail to Downloads!', 'done');
        sendResponse(res);
      });
      return true;
    }
    if (opt.url && opt.needsMux && (opt.mode === 'audio' || opt.audioUrl)) {
      muxAndDownload(tabId, opt, title).then(sendResponse);
      return true;
    }
    if (opt.url && /^https?:\\/\\//i.test(opt.url)) {
      const ext = opt.container || (opt.mode === 'audio' ? 'm4a' : 'mp4');
      const outName = title + '.' + ext;
      startDirectDownload(opt.url, outName).then((res) => {
        if (res.ok) sendProgressToTab(tabId, 'Downloading ' + outName + '!', 'done');
        else sendProgressToTab(tabId, res.message || 'Download failed.', 'error');
        sendResponse(res);
      });
      return true;
    }
    sendResponse({ ok: false, message: 'No playable stream URL available yet.' });
    return false;
  }

  if (msg.type === 'SJ_DIRECT_DOWNLOAD') {
    const rawUrl = String(msg.url || '').trim();
    if (!/^https?:\\/\\//i.test(rawUrl)) {
      sendResponse({ ok: false, message: 'Invalid URL' });
      return false;
    }
    const title = sanitizeName(msg.title, 'Salman-Jatt-Media');
    let ext = msg.mode === 'image' ? 'jpg' : '';
    if (!ext) {
      try {
        const m = new URL(rawUrl).pathname.match(/\\.([a-z0-9]{2,6})$/i);
        if (m) ext = m[1].toLowerCase();
      } catch {}
    }
    startDirectDownload(rawUrl, ext ? title + '.' + ext : undefined).then(sendResponse);
    return true;
  }

  return false;
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'salman-jatt-download',
      title: 'Download with Salman Jatt (IDM Direct)',
      contexts: ['page', 'link', 'video', 'audio', 'image'],
    });
    chrome.contextMenus.create({
      id: 'salman-jatt-audio',
      title: 'Download Audio with Salman Jatt',
      contexts: ['page', 'video', 'audio'],
    });
    chrome.contextMenus.create({
      id: 'salman-jatt-dub',
      title: 'Listen in English / Any Language (Salman Jatt)',
      contexts: ['page', 'link', 'video', 'audio'],
    });
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const tabId = tab && typeof tab.id === 'number' ? tab.id : -1;
  const raw = info.srcUrl || info.linkUrl || info.pageUrl || (tab && tab.url) || '';
  if (!/^https?:\\/\\//i.test(raw)) return;
  if (info.menuItemId === 'salman-jatt-dub') {
    chrome.tabs.create({
      url: APP_ORIGIN + '/?url=' + encodeURIComponent(raw) + '&mode=dub&lang=en-US&auto=1',
    });
    return;
  }
  if (info.srcUrl && /\\.(mp4|webm|m4a|mp3|jpg|jpeg|png|webp)(\\?|$)/i.test(info.srcUrl)) {
    await startDirectDownload(info.srcUrl, undefined);
    return;
  }
  if (info.linkUrl && /\\.(exe|msi|apk|xapk|zip|rar|7z|iso|dmg|pkg|pdf|mp4|mp3)(\\?|$)/i.test(info.linkUrl)) {
    await startDirectDownload(info.linkUrl, undefined);
    return;
  }
  const probed = await resolveStreamsForTab(tabId, raw, (tab && tab.title) || '');
  if (!probed || !probed.ok) return;
  const choice = info.menuItemId === 'salman-jatt-audio'
    ? (probed.audioOptions && probed.audioOptions[0])
    : (probed.videoOptions && probed.videoOptions[0]);
  if (!choice) return;
  if (choice.needsMux && (choice.mode === 'audio' || choice.audioUrl)) {
    await muxAndDownload(tabId, choice, probed.title);
  } else {
    await startDirectDownload(choice.url, sanitizeName(probed.title, 'Salman-Jatt') + '.' + (choice.container || 'mp4'));
  }
});
`;
}

export function buildContentScript(appOrigin: string): string {
  const safeOriginJson = JSON.stringify(normalizeExtensionOrigin(appOrigin));
  return `(() => {
  'use strict';
  const APP_ORIGIN = ${safeOriginJson};
  const WRAP_CLASS = 'sj-idm-wrap';
  const STYLE_ID = 'sj-idm-style';

  // Bridge mode when running inside the Salman Jatt web app itself:
  // allows the web app to detect the extension, extract real streams from user's browser,
  // and trigger silent direct Chrome downloads without opening any external website.
  if (location.origin === APP_ORIGIN) {
    window.addEventListener('message', (event) => {
      if (event.source !== window || event.origin !== APP_ORIGIN) return;
      const msg = event.data;
      if (!msg || msg.source !== 'salman-jatt-app' || !msg.requestId) return;
      const reply = (payload) => {
        window.postMessage(
          { source: 'salman-jatt-ext', requestId: msg.requestId, ...payload },
          APP_ORIGIN
        );
      };
      if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.sendMessage) {
        reply({ ok: false, error: 'Extension runtime unavailable.' });
        return;
      }
      if (msg.type === 'PING') {
        chrome.runtime.sendMessage({ type: 'SJ_PING' }, (res) => reply(res || { ok: false }));
      } else if (msg.type === 'PROBE_MEDIA') {
        chrome.runtime.sendMessage(
          { type: 'SJ_PROBE_MEDIA', url: msg.url, title: msg.title || '' },
          (res) => reply(res || { ok: false, error: 'No response from extension.' })
        );
      } else if (msg.type === 'EXECUTE_DOWNLOAD') {
        chrome.runtime.sendMessage(
          { type: 'SJ_EXECUTE_DOWNLOAD', option: msg.option, title: msg.title || '' },
          (res) => reply(res || { ok: false, error: 'Download failed.' })
        );
      }
    });
    // Announce bridge presence cleanly to the Salman Jatt web app
    try {
      window.postMessage({ source: 'salman-jatt-ext', type: 'READY', version: ${JSON.stringify(EXTENSION_VERSION)} }, APP_ORIGIN);
    } catch {}
    return;
  }

  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = \`
      .\${WRAP_CLASS} {
        position: fixed;
        z-index: 2147483646;
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        transition: opacity 150ms ease, transform 150ms ease;
        user-select: none;
      }
      .\${WRAP_CLASS}.sj-docked {
        position: relative !important;
        top: auto !important;
        right: auto !important;
        left: auto !important;
        display: inline-flex !important;
        flex-direction: row;
        align-items: center;
        margin-right: 8px;
        flex-shrink: 0;
        opacity: 1 !important;
        pointer-events: auto !important;
      }
      .\${WRAP_CLASS} .sj-bar {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        padding: 7px 12px;
        border-radius: 8px;
        border: 1px solid rgba(59, 130, 246, 0.78);
        background: rgba(11, 15, 23, 0.95);
        color: #f8fafc;
        font-size: 12px;
        font-weight: 600;
        line-height: 1;
        cursor: pointer;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
        backdrop-filter: blur(8px);
        transition: background 140ms ease, border-color 140ms ease, transform 140ms ease;
      }
      .\${WRAP_CLASS} .sj-bar:hover {
        background: #2563eb;
        border-color: #93c5fd;
        transform: translateY(-1px);
      }
      .\${WRAP_CLASS} .sj-badge {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 17px;
        height: 17px;
        border-radius: 4px;
        background: #2563eb;
        color: #ffffff;
        font-size: 9px;
        font-weight: 800;
        letter-spacing: -0.02em;
        flex-shrink: 0;
      }
      .\${WRAP_CLASS} .sj-status {
        position: absolute;
        top: calc(100% + 6px);
        right: 0;
        display: none;
        align-items: center;
        gap: 7px;
        white-space: nowrap;
        border-radius: 8px;
        border: 1px solid rgba(51, 65, 85, 0.95);
        background: rgba(15, 23, 42, 0.97);
        color: #f8fafc;
        font-size: 11px;
        font-weight: 500;
        padding: 7px 11px;
        box-shadow: 0 10px 26px rgba(0, 0, 0, 0.5);
        z-index: 2147483647;
        pointer-events: none;
      }
      .\${WRAP_CLASS} .sj-status.show {
        display: inline-flex;
      }
      .\${WRAP_CLASS} .sj-status .dot {
        width: 7px;
        height: 7px;
        border-radius: 9999px;
        background: #22c55e;
        flex-shrink: 0;
      }
      .\${WRAP_CLASS} .sj-status.busy .dot {
        background: #3b82f6;
      }
      .\${WRAP_CLASS} .sj-status.error .dot {
        background: #ef4444;
      }
      .\${WRAP_CLASS} .sj-menu {
        margin-top: 6px;
        min-width: 278px;
        max-height: 76vh;
        overflow-y: auto;
        border-radius: 10px;
        border: 1px solid rgba(51, 65, 85, 0.92);
        background: rgba(15, 23, 42, 0.98);
        padding: 6px;
        box-shadow: 0 16px 40px rgba(0, 0, 0, 0.6);
        backdrop-filter: blur(12px);
        display: none;
      }
      .\${WRAP_CLASS}.sj-docked .sj-menu {
        position: absolute;
        top: calc(100% + 6px);
        right: 0;
        margin-top: 0;
        z-index: 2147483647;
      }
      .\${WRAP_CLASS}.open .sj-menu {
        display: block;
      }
      .\${WRAP_CLASS} .sj-menu-title {
        padding: 6px 9px 3px;
        font-size: 10px;
        font-weight: 700;
        letter-spacing: 0.05em;
        color: #94a3b8;
        text-transform: uppercase;
      }
      .\${WRAP_CLASS} .sj-menu-note {
        padding: 8px 10px;
        font-size: 11px;
        color: #cbd5e1;
        line-height: 1.4;
      }
      .\${WRAP_CLASS} .sj-menu-sep {
        height: 1px;
        margin: 4px 6px;
        background: rgba(51, 65, 85, 0.72);
      }
      .\${WRAP_CLASS} .sj-item {
        width: 100%;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        border: 0;
        border-radius: 6px;
        background: transparent;
        color: #f1f5f9;
        font-size: 12px;
        font-weight: 500;
        padding: 7px 9px;
        text-align: left;
        cursor: pointer;
        transition: background 120ms ease;
      }
      .\${WRAP_CLASS} .sj-item:hover {
        background: rgba(37, 99, 235, 0.9);
        color: #ffffff;
      }
      .\${WRAP_CLASS} .sj-item span.meta {
        font-family: ui-monospace, SFMono-Regular, monospace;
        font-size: 10px;
        color: #93c5fd;
        white-space: nowrap;
      }
      .\${WRAP_CLASS} .sj-item:hover span.meta {
        color: #dbeafe;
      }
    \`;
    (document.head || document.documentElement).appendChild(style);
  }

  function cleanTitle() {
    const raw = (document.title || 'Salman-Jatt-Video')
      .replace(/^\\(\\d+\\)\\s*/, '')
      .replace(/\\s*-\\s*YouTube$/i, '')
      .replace(/[<>:"/\\\\|?*\\x00-\\x1f]+/g, ' ')
      .replace(/\\s+/g, ' ')
      .trim()
      .slice(0, 100);
    return raw || 'Salman-Jatt-Video';
  }

  function extractYouTubeId(urlStr) {
    try {
      const u = new URL(urlStr);
      const host = u.hostname.toLowerCase().replace(/^www\\./, '').replace(/^m\\./, '');
      if (host === 'youtu.be') {
        const id = u.pathname.replace(/^\\//, '').split('/')[0];
        return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
      }
      if (host === 'youtube.com' || host === 'music.youtube.com') {
        const v = u.searchParams.get('v');
        if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
        const m = u.pathname.match(/\\/(?:shorts|embed|live|v)\\/([a-zA-Z0-9_-]{11})/);
        if (m) return m[1];
      }
    } catch {}
    return null;
  }

  let statusEl = null;
  let statusTimer = null;

  function showStatus(text, state) {
    if (!statusEl) return;
    if (statusTimer) clearTimeout(statusTimer);
    statusEl.className = 'sj-status show' + (state === 'busy' ? ' busy' : state === 'error' ? ' error' : '');
    const msg = statusEl.querySelector('.msg');
    if (msg) msg.textContent = text;
    if (state !== 'busy') {
      statusTimer = setTimeout(() => {
        if (statusEl) statusEl.classList.remove('show');
      }, state === 'error' ? 4500 : 3200);
    }
  }

  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((msg) => {
      if (msg && msg.type === 'SJ_STATUS' && msg.text) {
        showStatus(msg.text, msg.state || 'info');
      }
    });
  }

  function hiddenDownloadLink(href, filename) {
    const a = document.createElement('a');
    a.href = href;
    if (filename) a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => a.remove(), 1500);
  }

  function findClosestLink(el, re) {
    let cur = el;
    let depth = 0;
    while (cur && cur !== document.body && depth < 14) {
      if (cur.querySelectorAll) {
        const links = cur.querySelectorAll('a[href]');
        for (const a of links) {
          const href = a.getAttribute('href') || '';
          if (re.test(href)) {
            try { return new URL(href, location.href).toString(); } catch {}
          }
        }
      }
      cur = cur.parentElement;
      depth++;
    }
    return null;
  }

  function resolveTargetUrl(video) {
    const host = location.hostname.toLowerCase();
    if (/youtube\\.com|youtu\\.be/i.test(host)) return location.href;
    if (/tiktok\\.com/i.test(host)) {
      const hit = video && findClosestLink(video, /\\/@[^/]+\\/video\\/\\d+/i);
      if (hit) return hit;
      if (/\\/video\\/\\d+/i.test(location.pathname)) return location.href;
    }
    if (/instagram\\.com/i.test(host)) {
      const hit = video && findClosestLink(video, /\\/(reel|reels|p|tv)\\/[A-Za-z0-9_-]+/i);
      if (hit) return hit;
    }
    if (/(twitter|x)\\.com/i.test(host)) {
      const article = video && video.closest ? video.closest('article') : null;
      const hit = article && findClosestLink(article, /\\/status\\/\\d+/i);
      if (hit) return hit;
      if (/\\/status\\/\\d+/i.test(location.pathname)) return location.href;
    }
    const src = (video && (video.currentSrc || video.getAttribute('src'))) || '';
    if (/^https?:\\/\\//i.test(src) && !src.startsWith('blob:')) return src;
    return location.href;
  }

  function executeOption(opt, title) {
    wrap.classList.remove('open');
    if (opt.mode === 'dub') {
      const target =
        APP_ORIGIN +
        '/?url=' + encodeURIComponent(location.href) +
        '&auto=1&mode=dub&lang=' + encodeURIComponent(opt.lang || 'en-US');
      window.open(target, '_blank', 'noopener,noreferrer');
      return;
    }
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
      showStatus(opt.needsMux ? 'Preparing ' + opt.label + '…' : 'Starting download…', 'busy');
      chrome.runtime.sendMessage(
        { type: 'SJ_EXECUTE_DOWNLOAD', option: opt, title: title || cleanTitle() },
        (res) => {
          if (chrome.runtime.lastError) {
            showStatus('Extension reloaded — refresh this tab.', 'error');
            return;
          }
          if (res && res.ok) {
            showStatus('Downloading to PC Downloads!', 'done');
          } else {
            showStatus((res && res.message) || 'Could not start download.', 'error');
          }
        }
      );
    } else if (opt.url) {
      hiddenDownloadLink(opt.url, (title || cleanTitle()) + '.' + (opt.container || 'mp4'));
      showStatus('Downloading directly…', 'done');
    }
  }

  let activeVideo = null;
  let wrap = null;
  let menuEl = null;
  let hideTimer = null;
  let probeSeq = 0;

  function addSectionTitle(text) {
    const h = document.createElement('div');
    h.className = 'sj-menu-title';
    h.textContent = text;
    menuEl.appendChild(h);
  }

  function addSeparator() {
    const s = document.createElement('div');
    s.className = 'sj-menu-sep';
    menuEl.appendChild(s);
  }

  function addMenuItem(opt, title) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'sj-item';
    const labelSpan = document.createElement('span');
    labelSpan.textContent = opt.label;
    const metaSpan = document.createElement('span');
    metaSpan.className = 'meta';
    metaSpan.textContent = opt.meta || '';
    btn.appendChild(labelSpan);
    btn.appendChild(metaSpan);
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      executeOption(opt, title);
    });
    menuEl.appendChild(btn);
  }

  function clearMenu() {
    if (!menuEl) return;
    while (menuEl.firstChild) menuEl.removeChild(menuEl.firstChild);
  }

  function renderMenuLoading() {
    clearMenu();
    addSectionTitle('Salman Jatt · Direct IDM');
    const note = document.createElement('div');
    note.className = 'sj-menu-note';
    note.textContent = 'Detecting real video & audio streams…';
    menuEl.appendChild(note);
  }

  function renderMenuFromProbe(res, pageUrl) {
    clearMenu();
    const title = (res && res.title) || cleanTitle();
    const ytId = extractYouTubeId(pageUrl);

    if (res && res.ok) {
      const vOpts = Array.isArray(res.videoOptions) ? res.videoOptions : [];
      const aOpts = Array.isArray(res.audioOptions) ? res.audioOptions : [];

      if (vOpts.length > 0) {
        addSectionTitle('Direct Video Download');
        for (const opt of vOpts) addMenuItem(opt, title);
      }
      if (aOpts.length > 0) {
        if (vOpts.length > 0) addSeparator();
        addSectionTitle('Audio Download');
        for (const opt of aOpts) addMenuItem(opt, title);
      }
    } else {
      addSectionTitle('Direct Video Download');
      const note = document.createElement('div');
      note.className = 'sj-menu-note';
      note.textContent =
        (res && res.error) || 'Play the video for 1 second, then click Salman Jatt again to download directly.';
      menuEl.appendChild(note);
    }

    // If current <video> has a direct non-blob src on non-YouTube pages
    if (!ytId && activeVideo) {
      const src = activeVideo.currentSrc || activeVideo.getAttribute('src') || '';
      if (/^https?:\\/\\//i.test(src) && !src.startsWith('blob:') && (!res || !res.ok)) {
        addMenuItem({
          id: 'dom_video',
          label: 'Direct Video Stream',
          meta: 'Instant MP4',
          mode: 'video',
          url: src,
          container: 'mp4',
          needsMux: false,
        }, title);
      }
    }

    addSeparator();
    addSectionTitle('More');
    if (ytId) {
      addMenuItem({
        id: 'thumb',
        label: 'Cover Thumbnail',
        meta: 'HD JPG',
        mode: 'image',
        url: 'https://i.ytimg.com/vi/' + ytId + '/maxresdefault.jpg',
        container: 'jpg',
      }, title);
    }
    addMenuItem({
      id: 'dub_en',
      label: 'Listen in English',
      meta: 'Dub Studio',
      mode: 'dub',
      lang: 'en-US',
    }, title);
    addMenuItem({
      id: 'dub_ur',
      label: 'Listen in Any Language',
      meta: '18+ Langs',
      mode: 'dub',
      lang: 'ur-PK',
    }, title);
  }

  function refreshMenu() {
    const seq = ++probeSeq;
    const targetUrl = activeVideo ? resolveTargetUrl(activeVideo) : location.href;
    const title = cleanTitle();
    renderMenuLoading();

    if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.sendMessage) {
      renderMenuFromProbe({ ok: false, error: 'Open via Chrome Extension to download directly.' }, targetUrl);
      return;
    }

    chrome.runtime.sendMessage(
      { type: 'SJ_PROBE_MEDIA', url: targetUrl, title },
      (res) => {
        if (seq !== probeSeq) return;
        if (chrome.runtime.lastError) {
          renderMenuFromProbe({ ok: false, error: 'Extension updated — please refresh this tab.' }, targetUrl);
          return;
        }
        renderMenuFromProbe(res, targetUrl);
      }
    );
  }

  const IS_YOUTUBE = /youtube\\.com|youtu\\.be/i.test(location.hostname);

  function ensureOverlay() {
    if (wrap && document.contains(wrap)) return wrap;
    injectStyle();
    wrap = document.createElement('div');
    wrap.className = WRAP_CLASS;
    wrap.style.opacity = '0';
    wrap.style.pointerEvents = 'none';

    const bar = document.createElement('button');
    bar.type = 'button';
    bar.className = 'sj-bar';
    const badge = document.createElement('span');
    badge.className = 'sj-badge';
    badge.textContent = 'SJ';
    const label = document.createElement('span');
    label.textContent = 'Salman Jatt';
    const chevron = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    chevron.setAttribute('viewBox', '0 0 24 24');
    chevron.setAttribute('fill', 'none');
    chevron.setAttribute('stroke', 'currentColor');
    chevron.setAttribute('stroke-width', '2.4');
    chevron.setAttribute('stroke-linecap', 'round');
    chevron.setAttribute('stroke-linejoin', 'round');
    chevron.style.cssText = 'width:12px;height:12px;opacity:0.8;';
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', 'm6 9 6 6 6-6');
    chevron.appendChild(path);
    bar.appendChild(badge);
    bar.appendChild(label);
    bar.appendChild(chevron);

    statusEl = document.createElement('div');
    statusEl.className = 'sj-status';
    const dotEl = document.createElement('span');
    dotEl.className = 'dot';
    const msgEl = document.createElement('span');
    msgEl.className = 'msg';
    statusEl.appendChild(dotEl);
    statusEl.appendChild(msgEl);

    menuEl = document.createElement('div');
    menuEl.className = 'sj-menu';

    bar.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (hideTimer) clearTimeout(hideTimer);
      const willOpen = !wrap.classList.contains('open');
      wrap.classList.toggle('open', willOpen);
      if (willOpen) {
        refreshMenu();
      }
    });

    wrap.addEventListener('mouseenter', () => {
      if (hideTimer) clearTimeout(hideTimer);
      wrap.style.opacity = '1';
      wrap.style.pointerEvents = 'auto';
    });
    wrap.addEventListener('mouseleave', () => {
      if (wrap.classList.contains('open') || wrap.classList.contains('sj-docked')) return;
      scheduleHide();
    });

    document.addEventListener('click', (e) => {
      if (wrap && !wrap.contains(e.target)) {
        wrap.classList.remove('open');
      }
    });

    wrap.appendChild(bar);
    wrap.appendChild(menuEl);
    wrap.appendChild(statusEl);
    document.body.appendChild(wrap);
    return wrap;
  }

  function isDocked() {
    return Boolean(wrap && wrap.classList.contains('sj-docked'));
  }

  function mountYouTubeHeaderBar() {
    if (!IS_YOUTUBE) return false;
    const headerEnd = document.querySelector('#masthead #end, ytd-masthead #end, #masthead-container #end');
    if (headerEnd) {
      const el = ensureOverlay();
      if (!el.classList.contains('sj-docked') || el.parentElement !== headerEnd) {
        el.classList.add('sj-docked');
        el.style.top = '';
        el.style.right = '';
        el.style.opacity = '1';
        el.style.pointerEvents = 'auto';
        headerEnd.insertBefore(el, headerEnd.firstChild);
      }
      return true;
    }
    return false;
  }

  function positionOutsideVideo(video) {
    // On YouTube, strictly dock inside the header bar (#masthead #end) so the video screen stays 100% unobstructed
    if (IS_YOUTUBE) return mountYouTubeHeaderBar();
    const rect = video.getBoundingClientRect();
    if (rect.width < 180 || rect.height < 110 || rect.bottom < 0 || rect.top > window.innerHeight) {
      return false;
    }
    const el = ensureOverlay();
    if (el.classList.contains('sj-docked')) {
      el.classList.remove('sj-docked');
      document.body.appendChild(el);
    }
    const barHeight = 36;
    const gap = 8;
    let top;
    if (rect.top >= barHeight + gap + 4) {
      top = rect.top - barHeight - gap;
    } else if (window.innerHeight - rect.bottom >= barHeight + gap + 4) {
      top = rect.bottom + gap;
    } else {
      top = 8;
    }
    const right = Math.max(12, window.innerWidth - rect.right);
    el.style.top = top + 'px';
    el.style.right = right + 'px';
    el.style.opacity = '1';
    el.style.pointerEvents = 'auto';
    return true;
  }

  function scheduleHide() {
    if (isDocked()) return;
    if (hideTimer) clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (wrap && !wrap.classList.contains('open') && !wrap.classList.contains('sj-docked')) {
        wrap.style.opacity = '0';
        wrap.style.pointerEvents = 'none';
      }
    }, 1100);
  }

  function attachVideoListeners(video) {
    if (video.__sjAttached) return;
    video.__sjAttached = true;
    const show = () => {
      activeVideo = video;
      if (hideTimer) clearTimeout(hideTimer);
      positionOutsideVideo(video);
    };
    video.addEventListener('mouseenter', show);
    video.addEventListener('mousemove', show, { passive: true });
    video.addEventListener('play', show);
    video.addEventListener('mouseleave', scheduleHide);
  }

  function scan() {
    if (IS_YOUTUBE) mountYouTubeHeaderBar();
    const videos = document.querySelectorAll('video');
    for (const v of videos) attachVideoListeners(v);
  }

  function checkYouTubePlayer() {
    if (!IS_YOUTUBE) return;
    mountYouTubeHeaderBar();
    const player = document.querySelector('#movie_player video, ytd-player video');
    if (player) {
      activeVideo = player;
      attachVideoListeners(player);
      if (!isDocked()) positionOutsideVideo(player);
    }
  }

  scan();
  setTimeout(checkYouTubePlayer, 800);
  setTimeout(checkYouTubePlayer, 2000);
  window.addEventListener('yt-navigate-finish', () => {
    if (wrap) wrap.classList.remove('open');
    setTimeout(checkYouTubePlayer, 300);
  });
  const observer = new MutationObserver(() => {
    scan();
    checkYouTubePlayer();
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });

  window.addEventListener('scroll', () => {
    if (activeVideo && wrap && !isDocked() && wrap.style.opacity === '1') {
      positionOutsideVideo(activeVideo);
    }
  }, { passive: true });

  window.addEventListener('resize', () => {
    if (IS_YOUTUBE && mountYouTubeHeaderBar()) return;
    if (activeVideo && wrap && !isDocked() && wrap.style.opacity === '1') {
      positionOutsideVideo(activeVideo);
    }
  }, { passive: true });

  // Automatic direct file, game & app link interception
  const DOWNLOAD_EXT_RE = /\\.(exe|msi|apk|xapk|zip|rar|7z|iso|dmg|pkg|deb|rpm|appimage|tar|gz|bz2|xz|bin|img|pdf|docx?|xlsx?|pptx?|epub|torrent|mp4|mkv|webm|mov|avi|mp3|m4a|flac|wav)$/i;
  let autoGrabFiles = true;

  try {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.get(['sjAutoGrabFiles'], (res) => {
        if (typeof res.sjAutoGrabFiles === 'boolean') autoGrabFiles = res.sjAutoGrabFiles;
      });
      if (chrome.storage.onChanged) {
        chrome.storage.onChanged.addListener((changes) => {
          if (changes.sjAutoGrabFiles) {
            autoGrabFiles = changes.sjAutoGrabFiles.newValue !== false;
          }
        });
      }
    }
  } catch {}

  document.addEventListener('click', (e) => {
    if (!autoGrabFiles || e.defaultPrevented || e.button !== 0) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const target = e.target;
    const anchor = target && target.closest ? target.closest('a[href]') : null;
    if (!anchor) return;
    const rawHref = anchor.getAttribute('href') || '';
    if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('javascript:') || rawHref.startsWith('blob:') || rawHref.startsWith('data:')) return;
    let absUrl;
    try {
      absUrl = new URL(rawHref, location.href);
    } catch {
      return;
    }
    if (absUrl.protocol !== 'http:' && absUrl.protocol !== 'https:') return;
    if (absUrl.origin === APP_ORIGIN) return;
    const pathLower = absUrl.pathname.toLowerCase();
    if (!DOWNLOAD_EXT_RE.test(pathLower) && !anchor.hasAttribute('download')) return;

    e.preventDefault();
    e.stopPropagation();
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
      showStatus('Downloading file directly…', 'busy');
      chrome.runtime.sendMessage(
        { type: 'SJ_DIRECT_DOWNLOAD', url: absUrl.toString(), mode: 'file', title: cleanTitle() },
        (res) => {
          if (res && res.ok) showStatus('Saved straight to Downloads!', 'done');
          else hiddenDownloadLink(absUrl.toString(), '');
        }
      );
    } else {
      hiddenDownloadLink(absUrl.toString(), '');
    }
  }, true);
})();
`;
}

export function buildPopupHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Salman Jatt (SJ)</title>
  <style>
    body {
      margin: 0;
      width: 300px;
      padding: 15px;
      background: #0b0f17;
      color: #f8fafc;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    h1 {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 15px;
      margin: 0 0 4px;
    }
    .badge {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 22px;
      height: 22px;
      border-radius: 6px;
      background: #2563eb;
      color: #fff;
      font-size: 11px;
      font-weight: 800;
    }
    p { font-size: 11.5px; color: #94a3b8; margin: 0 0 10px; line-height: 1.4; }
    .url {
      font-family: ui-monospace, monospace;
      font-size: 10.5px;
      color: #cbd5e1;
      background: #111827;
      border: 1px solid #1f2937;
      border-radius: 6px;
      padding: 7px 8px;
      word-break: break-all;
      max-height: 40px;
      overflow: hidden;
      margin-bottom: 10px;
    }
    .status {
      font-size: 11px;
      color: #93c5fd;
      background: rgba(37, 99, 235, 0.12);
      border: 1px solid rgba(59, 130, 246, 0.35);
      border-radius: 6px;
      padding: 6px 8px;
      margin-bottom: 8px;
      display: none;
    }
    .status.show { display: block; }
    .status.err { color: #fca5a5; background: rgba(239, 68, 68, 0.12); border-color: rgba(239, 68, 68, 0.35); }
    .status.ok { color: #86efac; background: rgba(34, 197, 94, 0.12); border-color: rgba(34, 197, 94, 0.35); }
    .list { display: flex; flex-direction: column; gap: 6px; margin-bottom: 8px; max-height: 230px; overflow-y: auto; }
    .item {
      width: 100%;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      border: 1px solid #334155;
      border-radius: 7px;
      background: #111827;
      color: #f8fafc;
      padding: 8px 10px;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      text-align: left;
    }
    .item:hover { background: #1d4ed8; border-color: #60a5fa; }
    .item .meta { font-family: ui-monospace, monospace; font-size: 10px; color: #93c5fd; white-space: nowrap; }
    .item:hover .meta { color: #dbeafe; }
    .row { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
    button.sec {
      border: 1px solid #334155;
      border-radius: 7px;
      background: #1e293b;
      color: #f1f5f9;
      padding: 8px;
      font-size: 11.5px;
      font-weight: 600;
      cursor: pointer;
    }
    button.sec:hover:not(:disabled) { background: #334155; }
    button.sec:disabled { opacity: 0.45; cursor: not-allowed; }
    label.toggle {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-top: 10px;
      padding-top: 9px;
      border-top: 1px solid #1f2937;
      font-size: 11px;
      color: #cbd5e1;
      cursor: pointer;
    }
  </style>
</head>
<body>
  <h1><span class="badge">SJ</span>Salman Jatt</h1>
  <p>Direct IDM download straight to PC — no extra websites or Python setup.</p>
  <div id="urlBox" class="url">Detecting current tab…</div>
  <div id="statusBox" class="status"></div>
  <div id="streamList" class="list"></div>
  <div class="row">
    <button id="btnThumb" class="sec" type="button">HD Thumbnail</button>
    <button id="btnOpenApp" class="sec" type="button">Open App</button>
  </div>
  <label class="toggle">
    <input id="autoGrabToggle" type="checkbox" checked style="accent-color:#2563eb;" />
    <span>Auto-grab file links (.exe, .apk, .zip, .iso)</span>
  </label>
  <script src="popup.js"></script>
</body>
</html>
`;
}

export function buildPopupJs(appOrigin: string): string {
  const safeOrigin = normalizeExtensionOrigin(appOrigin);
  return `const APP_ORIGIN = ${JSON.stringify(safeOrigin)};
const urlBox = document.getElementById('urlBox');
const statusBox = document.getElementById('statusBox');
const streamList = document.getElementById('streamList');
const btnThumb = document.getElementById('btnThumb');
const btnOpenApp = document.getElementById('btnOpenApp');
const autoGrabToggle = document.getElementById('autoGrabToggle');

let currentTabId = -1;
let currentUrl = '';
let currentTitle = 'Salman-Jatt-Media';

function setStatus(text, kind) {
  statusBox.textContent = text;
  statusBox.className = 'status show' + (kind === 'err' ? ' err' : kind === 'ok' ? ' ok' : '');
}

function extractYouTubeId(urlStr) {
  try {
    const u = new URL(urlStr);
    const host = u.hostname.toLowerCase().replace(/^www\\./, '').replace(/^m\\./, '');
    if (host === 'youtu.be') {
      const id = u.pathname.replace(/^\\//, '').split('/')[0];
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'music.youtube.com') {
      const v = u.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const m = u.pathname.match(/\\/(?:shorts|embed|live|v)\\/([a-zA-Z0-9_-]{11})/);
      if (m) return m[1];
    }
  } catch {}
  return null;
}

if (autoGrabToggle && chrome.storage && chrome.storage.local) {
  chrome.storage.local.get(['sjAutoGrabFiles'], (res) => {
    autoGrabToggle.checked = res.sjAutoGrabFiles !== false;
  });
  autoGrabToggle.addEventListener('change', () => {
    chrome.storage.local.set({ sjAutoGrabFiles: autoGrabToggle.checked });
  });
}

function renderOptions(res) {
  while (streamList.firstChild) streamList.removeChild(streamList.firstChild);
  if (!res || !res.ok) {
    setStatus((res && res.error) || 'Play the video briefly to detect streams.', 'err');
    return;
  }
  const all = [].concat(res.videoOptions || [], res.audioOptions || []);
  if (all.length === 0) {
    setStatus('No playable stream detected yet. Play video for 1 second.', 'err');
    return;
  }
  setStatus('Found ' + all.length + ' direct download options (' + (res.source || 'IDM') + ').', 'ok');
  for (const opt of all) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'item';
    const lbl = document.createElement('span');
    lbl.textContent = opt.label;
    const meta = document.createElement('span');
    meta.className = 'meta';
    meta.textContent = opt.meta || '';
    btn.appendChild(lbl);
    btn.appendChild(meta);
    btn.addEventListener('click', () => {
      setStatus(opt.needsMux ? 'Merging HD video + audio…' : 'Downloading straight to PC…', '');
      chrome.runtime.sendMessage(
        { type: 'SJ_EXECUTE_DOWNLOAD', tabId: currentTabId, option: opt, title: res.title || currentTitle },
        (dlRes) => {
          if (dlRes && dlRes.ok) {
            setStatus('Saved straight to Downloads!', 'ok');
          } else {
            setStatus((dlRes && dlRes.message) || 'Download failed.', 'err');
          }
        }
      );
    });
    streamList.appendChild(btn);
  }
}

chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
  const tab = tabs && tabs[0];
  currentTabId = tab && typeof tab.id === 'number' ? tab.id : -1;
  currentUrl = (tab && tab.url) || '';
  currentTitle = ((tab && tab.title) || 'Salman-Jatt-Media').replace(/\\s*-\\s*YouTube$/i, '').trim();
  const valid = /^https?:\\/\\//i.test(currentUrl);
  urlBox.textContent = valid ? currentUrl : 'Open a YouTube, video, or song webpage first.';
  btnThumb.disabled = !valid;
  if (!valid) return;
  setStatus('Scanning page for direct streams…', '');
  chrome.runtime.sendMessage(
    { type: 'SJ_PROBE_MEDIA', tabId: currentTabId, url: currentUrl, title: currentTitle },
    renderOptions
  );
});

btnThumb.addEventListener('click', () => {
  if (!/^https?:\\/\\//i.test(currentUrl)) return;
  const ytId = extractYouTubeId(currentUrl);
  const imgUrl = ytId ? 'https://i.ytimg.com/vi/' + ytId + '/maxresdefault.jpg' : currentUrl;
  chrome.runtime.sendMessage(
    { type: 'SJ_DIRECT_DOWNLOAD', url: imgUrl, mode: 'image', title: currentTitle },
    (res) => setStatus(res && res.ok ? 'Thumbnail saved to Downloads!' : 'Could not save thumbnail.', res && res.ok ? 'ok' : 'err')
  );
});

btnOpenApp.addEventListener('click', () => {
  const url = /^https?:\\/\\//i.test(currentUrl)
    ? APP_ORIGIN + '/?url=' + encodeURIComponent(currentUrl) + '&auto=1'
    : APP_ORIGIN;
  chrome.tabs.create({ url });
});
`;
}

export function buildReadme(appOrigin: string): string {
  const safeOrigin = normalizeExtensionOrigin(appOrigin);
  const header = `Salman Jatt (SJ) — IDM Chrome Extension v${EXTENSION_VERSION}`;
  return `${header}
${'='.repeat(header.length)}

Configured Salman Jatt App URL: ${safeOrigin}

HOW TO INSTALL (NO PYTHON OR PC SCRIPT, NO EXTRA WEBSITES):
1. Extract this ZIP folder anywhere on your PC (right-click -> Extract All).
2. Open chrome://extensions (or edge://extensions / brave://extensions).
3. Turn ON "Developer mode" (top right).
4. Click "Load unpacked" and select THIS extracted folder (containing manifest.json).
5. Refresh YouTube — click the "SJ Salman Jatt" button cleanly docked in the top header bar (#masthead #end).
   Pick any quality (4K, 1080p, 720p, 480p, 360p, MP3, or M4A).
   Downloads happen directly inside Chrome straight into your PC Downloads folder — ZERO pop-up ads or extra tabs!

Features:
- Real in-YouTube stream extraction + IDM-style media stream sniffer
- Automatic lossless FFmpeg HD video + audio merging via Salman Jatt app server
- Silent direct downloads for TikTok, Instagram, Facebook, X/Twitter, Reddit, LinkedIn & direct files
- Header-docked button keeps the YouTube video screen 100% unobstructed
- Built-in web app bridge so Salman Jatt itself downloads YouTube videos directly inside the app!

Designed, launched, and published by Salman Jatt.
`;
}

export function buildUserscriptSource(appOrigin: string): string {
  const safeOrigin = normalizeExtensionOrigin(appOrigin);
  return `// ==UserScript==
// @name         Salman Jatt (SJ) — IDM Video & Audio Downloader
// @namespace    ${safeOrigin}
// @version      ${EXTENSION_VERSION}
// @description  Header-docked YouTube button that extracts and downloads streams directly inside the page with no external websites or Python setup.
// @author       Salman Jatt
// @match        *://*/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

${buildContentScript(safeOrigin)}
`;
}
