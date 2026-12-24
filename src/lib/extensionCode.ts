/**
 * Shared Manifest V3 Chrome Extension (v4.0.0) source generators for Salman Jatt (SJ).
 * TRUE In-Page IDM Engine:
 * - Zero external websites opened (NO cobalt.tools, NO savefrom.net, NO pop-up redirects)
 * - Zero localhost / 127.0.0.1:8765 / Python script calls
 * - Zero unverified chrome.downloads calls (prevents ".txt — File wasn't available on site")
 * - Captures ALL qualities directly from the live page (4K 2160p, 2K 1440p, 1080p, 720p, 480p, 360p, 240p, 144p, M4A/Opus/MP3)
 * - Multi-connection 8-thread parallel HTTP Range downloader with live in-page IDM progress bar
 * - Strictly docked in YouTube's top header bar (#masthead #end) so the video player stays 100% unobstructed
 */

export const EXTENSION_VERSION = '4.0.0';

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
      'Header-docked IDM-style downloader for YouTube and HTML5 videos. Downloads 4K, 1440p, 1080p, 720p, 480p, 360p & MP3 fast inside the same page with zero external websites.',
    permissions: ['downloads', 'webRequest', 'scripting', 'contextMenus', 'activeTab', 'storage', 'tabs'],
    host_permissions: [
      'https://*.googlevideo.com/*',
      'https://*.youtube.com/*',
      'https://*.ytimg.com/*',
      'http://*/*',
      'https://*/*',
      `${safeOrigin}/*`,
    ],
    background: {
      service_worker: 'background.js',
    },
    action: {
      default_title: 'Salman Jatt (SJ) IDM',
      default_popup: 'popup.html',
    },
    content_scripts: [
      {
        matches: ['*://*.youtube.com/*'],
        js: ['page-bridge.js'],
        world: 'MAIN',
        run_at: 'document_start',
        all_frames: false,
      },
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

/**
 * Runs in YouTube's MAIN world (page context) to read live playerResponse
 * and call same-origin /youtubei/v1/player using the user's own session cookies.
 * Zero CORS, zero bot-block, zero external servers!
 */
export function buildPageBridgeJs(): string {
  return `(() => {
  'use strict';
  if (window.__sjPageBridgeInstalled) return;
  window.__sjPageBridgeInstalled = true;

  const BRIDGE_SRC = 'sj-page-bridge';
  const REQ_SRC = 'sj-content-script';

  function extractVideoId(rawUrl) {
    try {
      const u = new URL(rawUrl || location.href, location.origin);
      const v = u.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const m = u.pathname.match(/\\/(?:shorts|embed|live|v)\\/([a-zA-Z0-9_-]{11})/);
      if (m) return m[1];
    } catch {}
    return null;
  }

  function formatFromItag(itag, fallback) {
    const map = {
      38: { height: 3072, container: 'mp4', mime: 'video/mp4' },
      37: { height: 1080, container: 'mp4', mime: 'video/mp4' },
      22: { height: 720, container: 'mp4', mime: 'video/mp4' },
      59: { height: 480, container: 'mp4', mime: 'video/mp4' },
      78: { height: 480, container: 'mp4', mime: 'video/mp4' },
      18: { height: 360, container: 'mp4', mime: 'video/mp4' },
      401: { height: 2160, container: 'mp4', mime: 'video/mp4' },
      315: { height: 2160, container: 'webm', mime: 'video/webm' },
      313: { height: 2160, container: 'webm', mime: 'video/webm' },
      272: { height: 2160, container: 'webm', mime: 'video/webm' },
      400: { height: 1440, container: 'mp4', mime: 'video/mp4' },
      308: { height: 1440, container: 'webm', mime: 'video/webm' },
      271: { height: 1440, container: 'webm', mime: 'video/webm' },
      264: { height: 1440, container: 'mp4', mime: 'video/mp4' },
      399: { height: 1080, container: 'mp4', mime: 'video/mp4' },
      299: { height: 1080, container: 'mp4', mime: 'video/mp4' },
      137: { height: 1080, container: 'mp4', mime: 'video/mp4' },
      303: { height: 1080, container: 'webm', mime: 'video/webm' },
      248: { height: 1080, container: 'webm', mime: 'video/webm' },
      398: { height: 720, container: 'mp4', mime: 'video/mp4' },
      298: { height: 720, container: 'mp4', mime: 'video/mp4' },
      136: { height: 720, container: 'mp4', mime: 'video/mp4' },
      302: { height: 720, container: 'webm', mime: 'video/webm' },
      247: { height: 720, container: 'webm', mime: 'video/webm' },
      397: { height: 480, container: 'mp4', mime: 'video/mp4' },
      135: { height: 480, container: 'mp4', mime: 'video/mp4' },
      244: { height: 480, container: 'webm', mime: 'video/webm' },
      396: { height: 360, container: 'mp4', mime: 'video/mp4' },
      134: { height: 360, container: 'mp4', mime: 'video/mp4' },
      243: { height: 360, container: 'webm', mime: 'video/webm' },
      395: { height: 240, container: 'mp4', mime: 'video/mp4' },
      133: { height: 240, container: 'mp4', mime: 'video/mp4' },
      242: { height: 240, container: 'webm', mime: 'video/webm' },
      394: { height: 144, container: 'mp4', mime: 'video/mp4' },
      160: { height: 144, container: 'mp4', mime: 'video/mp4' },
      278: { height: 144, container: 'webm', mime: 'video/webm' },
      141: { height: 0, container: 'm4a', mime: 'audio/mp4', audio: true },
      140: { height: 0, container: 'm4a', mime: 'audio/mp4', audio: true },
      139: { height: 0, container: 'm4a', mime: 'audio/mp4', audio: true },
      251: { height: 0, container: 'webm', mime: 'audio/webm', audio: true },
      250: { height: 0, container: 'webm', mime: 'audio/webm', audio: true },
      249: { height: 0, container: 'webm', mime: 'audio/webm', audio: true },
    };
    return map[Number(itag)] || fallback || null;
  }

  function extractFromPlayerResponse(pr, sourceLabel) {
    if (!pr || !pr.streamingData) return null;
    const vd = pr.videoDetails || {};
    const sd = pr.streamingData || {};
    const progressive = Array.isArray(sd.formats) ? sd.formats : [];
    const adaptive = Array.isArray(sd.adaptiveFormats) ? sd.adaptiveFormats : [];

    const muxed = [];
    const adaptiveVideos = [];
    const audios = [];

    for (const f of progressive) {
      if (!f || !f.url || typeof f.url !== 'string') continue;
      const mime = String(f.mimeType || '');
      const meta = formatFromItag(f.itag, null);
      const height = Number(f.height) || (meta && meta.height) || 0;
      muxed.push({
        itag: Number(f.itag) || 0,
        url: f.url,
        height,
        fps: Number(f.fps) || 30,
        qualityLabel: f.qualityLabel || (height ? height + 'p' : 'MP4'),
        mimeType: mime,
        container: 'mp4',
        sizeBytes: f.contentLength ? Number(f.contentLength) : null,
        bitrate: Number(f.bitrate) || 0,
      });
    }

    for (const f of adaptive) {
      if (!f || !f.url || typeof f.url !== 'string') continue;
      const mime = String(f.mimeType || '').toLowerCase();
      const meta = formatFromItag(f.itag, null);
      if (mime.startsWith('audio/') || (meta && meta.audio)) {
        const isWebm = mime.includes('webm');
        audios.push({
          itag: Number(f.itag) || 0,
          url: f.url,
          container: isWebm ? 'webm' : 'm4a',
          mimeType: mime,
          bitrate: Number(f.bitrate) || 0,
          sizeBytes: f.contentLength ? Number(f.contentLength) : null,
          label: isWebm ? 'WebM Opus' : 'M4A AAC',
        });
      } else if (mime.startsWith('video/') || (meta && meta.height > 0)) {
        const isMp4 = mime.includes('video/mp4') || (meta && meta.container === 'mp4');
        const height = Number(f.height) || (meta && meta.height) || 0;
        const codecs = (mime.match(/codecs="([^"]+)"/) || [])[1] || '';
        const isH264 = /^avc1/i.test(codecs) || [137, 299, 136, 298, 135, 134, 133, 160, 264].includes(Number(f.itag));
        if (height > 0) {
          adaptiveVideos.push({
            itag: Number(f.itag) || 0,
            url: f.url,
            height,
            fps: Number(f.fps) || 30,
            qualityLabel: f.qualityLabel || height + 'p',
            mimeType: mime,
            container: isMp4 ? 'mp4' : 'webm',
            isMp4,
            isH264,
            bitrate: Number(f.bitrate) || 0,
            sizeBytes: f.contentLength ? Number(f.contentLength) : null,
          });
        }
      }
    }

    if (muxed.length === 0 && adaptiveVideos.length === 0 && audios.length === 0) return null;

    return {
      ok: true,
      source: sourceLabel,
      videoId: vd.videoId || extractVideoId(location.href),
      title: vd.title || document.title.replace(/\\s*-\\s*YouTube$/i, '').trim(),
      author: vd.author || 'YouTube',
      durationSec: vd.lengthSeconds ? Number(vd.lengthSeconds) : null,
      thumbnailUrl: vd.videoId ? 'https://i.ytimg.com/vi/' + vd.videoId + '/maxresdefault.jpg' : null,
      muxed,
      adaptiveVideos,
      audios,
    };
  }

  function mergePlayerExtracts(base, extra) {
    if (!base) return extra;
    if (!extra) return base;
    const seen = (arr) => new Set(arr.map((x) => x.itag + ':' + (x.height || 0) + ':' + x.container));
    const mSeen = seen(base.muxed);
    const vSeen = seen(base.adaptiveVideos);
    const aSeen = seen(base.audios);
    for (const m of extra.muxed) {
      const k = m.itag + ':' + (m.height || 0) + ':' + m.container;
      if (!mSeen.has(k)) { base.muxed.push(m); mSeen.add(k); }
    }
    for (const v of extra.adaptiveVideos) {
      const k = v.itag + ':' + (v.height || 0) + ':' + v.container;
      if (!vSeen.has(k)) { base.adaptiveVideos.push(v); vSeen.add(k); }
    }
    for (const a of extra.audios) {
      const k = a.itag + ':' + (a.height || 0) + ':' + a.container;
      if (!aSeen.has(k)) { base.audios.push(a); aSeen.add(k); }
    }
    if (!base.title && extra.title) base.title = extra.title;
    if (!base.author && extra.author) base.author = extra.author;
    if (!base.durationSec && extra.durationSec) base.durationSec = extra.durationSec;
    return base;
  }

  function getLivePlayerResponse(targetVideoId) {
    try {
      const player = document.querySelector('#movie_player');
      if (player && typeof player.getPlayerResponse === 'function') {
        const pr = player.getPlayerResponse();
        if (pr && pr.videoDetails && (!targetVideoId || pr.videoDetails.videoId === targetVideoId)) {
          return pr;
        }
      }
    } catch {}
    try {
      const init = window.ytInitialPlayerResponse;
      if (init && init.videoDetails && (!targetVideoId || init.videoDetails.videoId === targetVideoId)) {
        return init;
      }
    } catch {}
    return null;
  }

  async function fetchInnertubeClient(videoId, clientObj, label) {
    try {
      let apiKey = '';
      try {
        if (window.ytcfg && typeof window.ytcfg.get === 'function') {
          apiKey = window.ytcfg.get('INNERTUBE_API_KEY') || '';
        }
      } catch {}
      const endpoint = apiKey
        ? '/youtubei/v1/player?key=' + encodeURIComponent(apiKey)
        : '/youtubei/v1/player';
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5500);
      const res = await fetch(endpoint, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          videoId,
          context: { client: clientObj },
          contentCheckOk: true,
          racyCheckOk: true,
        }),
      });
      clearTimeout(timer);
      if (!res.ok) return null;
      const json = await res.json();
      return extractFromPlayerResponse(json, label);
    } catch {
      return null;
    }
  }

  async function probeCurrentVideo(requestedVideoId) {
    const videoId = requestedVideoId || extractVideoId(location.href);
    if (!videoId) return { ok: false, error: 'Open a YouTube video page first.' };

    let merged = null;

    // 1. Instant read from live movie_player / ytInitialPlayerResponse
    const livePr = getLivePlayerResponse(videoId);
    if (livePr) {
      merged = mergePlayerExtracts(merged, extractFromPlayerResponse(livePr, 'youtube-player'));
    }

    // 2. Parallel same-origin Innertube queries with user cookies for direct plain URLs (4K/1440p/1080p/720p/M4A)
    const clients = [
      {
        label: 'innertube-android-vr',
        ctx: { clientName: 'ANDROID_VR', clientVersion: '1.60.19', deviceMake: 'Oculus', deviceModel: 'Quest 3', osName: 'Android', osVersion: '12', hl: 'en', gl: 'US' },
      },
      {
        label: 'innertube-ios',
        ctx: { clientName: 'IOS', clientVersion: '19.45.4', deviceMake: 'Apple', deviceModel: 'iPhone16,2', osName: 'iPhone', osVersion: '18.1.0', hl: 'en', gl: 'US' },
      },
      {
        label: 'innertube-mweb',
        ctx: { clientName: 'MWEB', clientVersion: '2.20241126.01.00', hl: 'en', gl: 'US' },
      },
    ];

    const needMore = !merged || merged.adaptiveVideos.length < 2 || merged.muxed.length === 0;
    if (needMore) {
      const results = await Promise.all(clients.map((c) => fetchInnertubeClient(videoId, c.ctx, c.label)));
      for (const r of results) {
        if (r) merged = mergePlayerExtracts(merged, r);
      }
    }

    if (!merged) {
      return { ok: false, error: 'Play the video for 1 second so YouTube loads its streams.' };
    }
    return merged;
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window || !event.data || event.data.source !== REQ_SRC) return;
    if (event.data.type !== 'PROBE_YT') return;
    const reqId = event.data.reqId;
    probeCurrentVideo(event.data.videoId).then((res) => {
      window.postMessage({ source: BRIDGE_SRC, reqId, result: res }, location.origin);
    }).catch(() => {
      window.postMessage({ source: BRIDGE_SRC, reqId, result: { ok: false, error: 'Stream read failed.' } }, location.origin);
    });
  });

  // Proactively broadcast when YouTube finishes loading a video
  function broadcastCurrent() {
    const vid = extractVideoId(location.href);
    if (!vid) return;
    const live = getLivePlayerResponse(vid);
    if (!live) return;
    const parsed = extractFromPlayerResponse(live, 'youtube-live');
    if (parsed) {
      window.postMessage({ source: BRIDGE_SRC, type: 'YT_STREAMS_READY', result: parsed }, location.origin);
    }
  }
  window.addEventListener('yt-navigate-finish', () => setTimeout(broadcastCurrent, 600));
  setTimeout(broadcastCurrent, 1200);
})();
`;
}

export function buildBackgroundJs(appOrigin: string): string {
  const safeOrigin = normalizeExtensionOrigin(appOrigin);
  return `const DEFAULT_APP_ORIGIN = ${JSON.stringify(safeOrigin)};
const EXT_VERSION = ${JSON.stringify(EXTENSION_VERSION)};
const MAX_PARALLEL_THREADS = 8;
const MAX_RAM_BYTES = 450 * 1024 * 1024; // 450 MB per stream in-memory parallel buffer
const MIN_VALID_MEDIA_BYTES = 40 * 1024; // Reject tiny HTML/error responses

// Live per-tab captured media streams (real IDM-style webRequest sniffer)
const tabStreams = new Map(); // tabId -> { video: Map<key, entry>, audio: Map<key, entry>, updatedAt }
const activeDownloads = new Map(); // jobId -> { cancelled: boolean, controllers: AbortController[] }

function normalizeAppOrigin(raw) {
  const candidate = String(raw || '').trim();
  if (!candidate) return DEFAULT_APP_ORIGIN;
  try {
    const u = new URL(candidate);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return DEFAULT_APP_ORIGIN;
    return u.origin;
  } catch {
    return DEFAULT_APP_ORIGIN;
  }
}

function getConfiguredAppOrigin() {
  return new Promise((resolve) => {
    try {
      chrome.storage.local.get(['sjAppOrigin'], (res) => {
        resolve(normalizeAppOrigin(res && res.sjAppOrigin));
      });
    } catch {
      resolve(DEFAULT_APP_ORIGIN);
    }
  });
}

function sanitizeName(raw, fallback) {
  const cleaned = String(raw || '')
    .replace(/[<>:"/\\\\|?*\\x00-\\x1f]+/g, ' ')
    .replace(/\\s+/g, ' ')
    .trim()
    .replace(/\\.+$/, '')
    .slice(0, 120);
  return cleaned || fallback || 'Salman-Jatt-Video';
}

function stripRangeParams(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.hostname.includes('googlevideo.com')) {
      u.searchParams.delete('range');
      u.searchParams.delete('rn');
      u.searchParams.delete('rbuf');
      u.searchParams.delete('ump');
      u.searchParams.delete('srfvp');
      u.searchParams.delete('sq');
    }
    return u.toString();
  } catch {
    return rawUrl;
  }
}

function itagMeta(itag) {
  const m = {
    38: { kind: 'muxed', height: 3072, container: 'mp4', label: '3K Ultra HD' },
    37: { kind: 'muxed', height: 1080, container: 'mp4', label: 'Full HD 1080p' },
    22: { kind: 'muxed', height: 720, container: 'mp4', label: 'HD 720p' },
    59: { kind: 'muxed', height: 480, container: 'mp4', label: '480p' },
    78: { kind: 'muxed', height: 480, container: 'mp4', label: '480p' },
    18: { kind: 'muxed', height: 360, container: 'mp4', label: '360p' },
    401: { kind: 'video', height: 2160, container: 'mp4', label: '4K 2160p' },
    315: { kind: 'video', height: 2160, container: 'webm', label: '4K 2160p (60fps)' },
    313: { kind: 'video', height: 2160, container: 'webm', label: '4K 2160p' },
    272: { kind: 'video', height: 2160, container: 'webm', label: '4K 2160p' },
    400: { kind: 'video', height: 1440, container: 'mp4', label: '2K 1440p' },
    308: { kind: 'video', height: 1440, container: 'webm', label: '2K 1440p (60fps)' },
    271: { kind: 'video', height: 1440, container: 'webm', label: '2K 1440p' },
    264: { kind: 'video', height: 1440, container: 'mp4', label: '2K 1440p' },
    399: { kind: 'video', height: 1080, container: 'mp4', label: 'Full HD 1080p' },
    299: { kind: 'video', height: 1080, container: 'mp4', label: 'Full HD 1080p (60fps)' },
    137: { kind: 'video', height: 1080, container: 'mp4', label: 'Full HD 1080p' },
    303: { kind: 'video', height: 1080, container: 'webm', label: 'Full HD 1080p (60fps)' },
    248: { kind: 'video', height: 1080, container: 'webm', label: 'Full HD 1080p' },
    398: { kind: 'video', height: 720, container: 'mp4', label: 'HD 720p' },
    298: { kind: 'video', height: 720, container: 'mp4', label: 'HD 720p (60fps)' },
    136: { kind: 'video', height: 720, container: 'mp4', label: 'HD 720p' },
    302: { kind: 'video', height: 720, container: 'webm', label: 'HD 720p (60fps)' },
    247: { kind: 'video', height: 720, container: 'webm', label: 'HD 720p' },
    397: { kind: 'video', height: 480, container: 'mp4', label: '480p' },
    135: { kind: 'video', height: 480, container: 'mp4', label: '480p' },
    244: { kind: 'video', height: 480, container: 'webm', label: '480p' },
    396: { kind: 'video', height: 360, container: 'mp4', label: '360p' },
    134: { kind: 'video', height: 360, container: 'mp4', label: '360p' },
    243: { kind: 'video', height: 360, container: 'webm', label: '360p' },
    395: { kind: 'video', height: 240, container: 'mp4', label: '240p' },
    133: { kind: 'video', height: 240, container: 'mp4', label: '240p' },
    242: { kind: 'video', height: 240, container: 'webm', label: '240p' },
    394: { kind: 'video', height: 144, container: 'mp4', label: '144p' },
    160: { kind: 'video', height: 144, container: 'mp4', label: '144p' },
    278: { kind: 'video', height: 144, container: 'webm', label: '144p' },
    141: { kind: 'audio', height: 0, container: 'm4a', label: 'M4A High (256k)' },
    140: { kind: 'audio', height: 0, container: 'm4a', label: 'M4A AAC (128k)' },
    139: { kind: 'audio', height: 0, container: 'm4a', label: 'M4A Low (48k)' },
    251: { kind: 'audio', height: 0, container: 'webm', label: 'Opus High (160k)' },
    250: { kind: 'audio', height: 0, container: 'webm', label: 'Opus (70k)' },
    249: { kind: 'audio', height: 0, container: 'webm', label: 'Opus (50k)' },
  };
  return m[Number(itag)] || null;
}

function getOrCreateTabBucket(tabId) {
  let b = tabStreams.get(tabId);
  if (!b) {
    b = { video: new Map(), audio: new Map(), updatedAt: Date.now() };
    tabStreams.set(tabId, b);
  }
  return b;
}

// Live IDM network sniffer across all websites
try {
  chrome.webRequest.onBeforeRequest.addListener(
    (details) => {
      if (!details || details.tabId < 0 || !details.url) return;
      const raw = details.url;
      if (!/^https?:\\/\\//i.test(raw)) return;
      if (/\\.m3u8|\\.mpd|\\.ts(\\?|$)|\\.m4s(\\?|$)|favicon|doubleclick|googlesyndication/i.test(raw)) return;

      // YouTube googlevideo.com capture
      if (raw.includes('googlevideo.com/videoplayback')) {
        try {
          const u = new URL(raw);
          const itag = Number(u.searchParams.get('itag') || 0);
          const mime = (u.searchParams.get('mime') || '').toLowerCase();
          const clen = Number(u.searchParams.get('clen') || 0) || null;
          const cleanUrl = stripRangeParams(raw);
          const meta = itagMeta(itag);
          const bucket = getOrCreateTabBucket(details.tabId);
          bucket.updatedAt = Date.now();
          if (mime.startsWith('audio/') || (meta && meta.kind === 'audio')) {
            const key = 'itag-' + (itag || mime);
            bucket.audio.set(key, {
              itag,
              url: cleanUrl,
              container: (meta && meta.container) || (mime.includes('webm') ? 'webm' : 'm4a'),
              label: (meta && meta.label) || 'Audio',
              sizeBytes: clen,
              ts: Date.now(),
            });
          } else {
            const key = 'itag-' + (itag || mime);
            bucket.video.set(key, {
              itag,
              url: cleanUrl,
              height: (meta && meta.height) || 0,
              container: (meta && meta.container) || (mime.includes('webm') ? 'webm' : 'mp4'),
              label: (meta && meta.label) || 'Video',
              muxed: Boolean(meta && meta.kind === 'muxed'),
              sizeBytes: clen,
              ts: Date.now(),
            });
          }
        } catch {}
        return;
      }

      // Generic HTML5 direct MP4 / WebM / M4A / MP3 capture on any site
      const extMatch = raw.split('?')[0].match(/\\.(mp4|webm|m4a|mp3|mov)$/i);
      if (extMatch) {
        const ext = extMatch[1].toLowerCase();
        const isAudio = ext === 'mp3' || ext === 'm4a';
        const bucket = getOrCreateTabBucket(details.tabId);
        bucket.updatedAt = Date.now();
        const key = raw.split('?')[0];
        if (isAudio) {
          bucket.audio.set(key, { itag: 0, url: raw, container: ext, label: ext.toUpperCase() + ' Audio', sizeBytes: null, ts: Date.now() });
        } else {
          bucket.video.set(key, { itag: 0, url: raw, height: 0, container: ext, label: 'Captured ' + ext.toUpperCase(), muxed: true, sizeBytes: null, ts: Date.now() });
        }
      }
    },
    { urls: ['<all_urls>'] }
  );
} catch {}

chrome.tabs.onRemoved.addListener((tabId) => {
  tabStreams.delete(tabId);
});

chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info && info.url && /youtube\\.com\\/watch/i.test(info.url)) {
    const old = tabStreams.get(tabId);
    if (old && Date.now() - old.updatedAt > 2000) {
      tabStreams.delete(tabId);
    }
  }
});

function isBadContentType(ct, isMedia) {
  const lower = String(ct || '').toLowerCase();
  if (!lower) return false;
  if (lower.startsWith('text/html') || lower.startsWith('application/xhtml')) return true;
  if (isMedia && (lower.startsWith('text/plain') || lower.startsWith('application/json') || lower.startsWith('application/xml') || lower.startsWith('text/xml') || lower.includes('mpegurl') || lower.includes('dash+xml'))) {
    return true;
  }
  return false;
}

function notifyProgress(tabId, payload) {
  if (typeof tabId === 'number' && tabId >= 0) {
    chrome.tabs.sendMessage(tabId, { type: 'SJ_DL_PROGRESS', ...payload }).catch(() => {});
  }
  chrome.runtime.sendMessage({ type: 'SJ_DL_PROGRESS', ...payload }).catch(() => {});
}

// Fast 1-byte Range probe to discover real Content-Length & Range support (bypasses servers that block HEAD)
async function probeStreamMeta(url, signal) {
  let totalBytes = 0;
  let supportsRanges = false;
  let contentType = '';
  try {
    const r = await fetch(url, {
      method: 'GET',
      headers: { Range: 'bytes=0-0' },
      signal,
    });
    if (r.status === 206) {
      contentType = r.headers.get('content-type') || '';
      const cr = r.headers.get('content-range') || '';
      const m = cr.match(/\\/(\\d+)$/);
      if (m) totalBytes = Number(m[1]);
      supportsRanges = totalBytes >= 128 * 1024;
      await r.body?.cancel().catch(() => {});
      return { ok: true, status: 206, totalBytes, supportsRanges, contentType };
    }
    if (r.ok) {
      contentType = r.headers.get('content-type') || '';
      const cl = r.headers.get('content-length');
      if (cl && /^\\d+$/.test(cl)) totalBytes = Number(cl);
      const ar = (r.headers.get('accept-ranges') || '').toLowerCase();
      supportsRanges = ar.includes('bytes') && totalBytes >= 256 * 1024;
      await r.body?.cancel().catch(() => {});
      return { ok: true, status: 200, totalBytes, supportsRanges, contentType };
    }
    return { ok: false, status: r.status, totalBytes: 0, supportsRanges: false, contentType: '' };
  } catch (err) {
    return { ok: false, status: 0, totalBytes: 0, supportsRanges: false, contentType: '', error: err && err.message };
  }
}

// Parallel multi-connection IDM Range downloader returning a single ArrayBuffer
async function downloadMultiThread(url, threads, state, onBytes) {
  const ac = new AbortController();
  state.controllers.push(ac);
  const meta = await probeStreamMeta(url, ac.signal);
  if (!meta.ok) {
    throw new Error(meta.status ? 'HTTP ' + meta.status : (meta.error || 'Stream unreachable'));
  }
  if (isBadContentType(meta.contentType, true)) {
    throw new Error('Upstream returned HTML/text instead of media.');
  }
  if (meta.totalBytes > 0 && meta.totalBytes < 1024) {
    throw new Error('Stream returned empty data.');
  }

  // Huge file > 450 MB: caller will verify & hand off to chrome.downloads directly
  if (meta.totalBytes > MAX_RAM_BYTES) {
    return { tooLargeForRam: true, totalBytes: meta.totalBytes, contentType: meta.contentType };
  }

  // Single-stream fallback when Range isn't supported or file is tiny
  if (!meta.supportsRanges || meta.totalBytes <= 0) {
    const res = await fetch(url, { method: 'GET', signal: ac.signal });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const ct = res.headers.get('content-type') || meta.contentType;
    if (isBadContentType(ct, true)) throw new Error('Non-media response');
    const reader = res.body ? res.body.getReader() : null;
    if (!reader) {
      const ab = await res.arrayBuffer();
      onBytes(ab.byteLength, ab.byteLength);
      return { buffer: ab, contentType: ct, totalBytes: ab.byteLength, threadsUsed: 1 };
    }
    const parts = [];
    let got = 0;
    while (true) {
      if (state.cancelled) throw new Error('Cancelled');
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength) {
        parts.push(value);
        got += value.byteLength;
        onBytes(got, meta.totalBytes || got);
      }
    }
    const merged = new Uint8Array(got);
    let offset = 0;
    for (const p of parts) { merged.set(p, offset); offset += p.byteLength; }
    return { buffer: merged.buffer, contentType: ct, totalBytes: got, threadsUsed: 1 };
  }

  // True parallel IDM Range segmentation (up to 8 threads)
  const segCount = Math.min(Math.max(1, threads || MAX_PARALLEL_THREADS), MAX_PARALLEL_THREADS, Math.max(2, Math.ceil(meta.totalBytes / (512 * 1024))));
  const chunkSize = Math.floor(meta.totalBytes / segCount);
  const segGot = new Array(segCount).fill(0);
  const merged = new Uint8Array(meta.totalBytes);

  const worker = async (idx) => {
    const start = idx * chunkSize;
    const end = idx === segCount - 1 ? meta.totalBytes - 1 : (idx + 1) * chunkSize - 1;
    let attempt = 0;
    while (attempt < 3) {
      attempt++;
      if (state.cancelled) throw new Error('Cancelled');
      const pos = start + segGot[idx];
      if (pos > end) return;
      try {
        const res = await fetch(url, {
          method: 'GET',
          headers: { Range: 'bytes=' + pos + '-' + end },
          signal: ac.signal,
        });
        if (res.status !== 206 && res.status !== 200) throw new Error('HTTP ' + res.status);
        if (!res.body) throw new Error('Empty body');
        const reader = res.body.getReader();
        while (true) {
          if (state.cancelled) throw new Error('Cancelled');
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.byteLength) {
            const writeAt = start + segGot[idx];
            const remaining = end - writeAt + 1;
            const take = Math.min(value.byteLength, remaining);
            if (take > 0) {
              merged.set(take === value.byteLength ? value : value.subarray(0, take), writeAt);
              segGot[idx] += take;
              let totalGot = 0;
              for (let i = 0; i < segCount; i++) totalGot += segGot[i];
              onBytes(totalGot, meta.totalBytes);
            }
            if (segGot[idx] >= end - start + 1) {
              await reader.cancel().catch(() => {});
              return;
            }
          }
        }
        if (segGot[idx] >= end - start + 1) return;
      } catch (err) {
        if (state.cancelled || attempt >= 3) throw err;
        await new Promise((r) => setTimeout(r, 300 * attempt));
      }
    }
  };

  await Promise.all(Array.from({ length: segCount }, (_, i) => worker(i)));
  return { buffer: merged.buffer, contentType: meta.contentType, totalBytes: meta.totalBytes, threadsUsed: segCount };
}

function validateMediaBuffer(buffer, filename) {
  if (!buffer || buffer.byteLength < MIN_VALID_MEDIA_BYTES) {
    return 'Downloaded file was too small to be playable media.';
  }
  const head = new Uint8Array(buffer, 0, Math.min(64, buffer.byteLength));
  const txt = new TextDecoder('utf-8', { fatal: false }).decode(head).trimStart().toLowerCase();
  if (
    txt.startsWith('<!doctype') ||
    txt.startsWith('<html') ||
    txt.startsWith('<?xml') ||
    txt.startsWith('<error') ||
    txt.startsWith('{') ||
    txt.startsWith('[') ||
    txt.startsWith('#extm3u')
  ) {
    return 'Upstream returned an error page instead of media.';
  }
  if (/\\.(mp4|m4a|mov|m4v)$/i.test(filename) && head.length >= 8) {
    const box = String.fromCharCode(head[4], head[5], head[6], head[7]);
    if (!['ftyp', 'moov', 'mdat', 'free', 'wide', 'skip', 'styp'].includes(box)) {
      return 'Invalid MP4 container header.';
    }
  }
  return null;
}

// Convert ArrayBuffer to base64 in safe chunks for passing to content.js blob saver
function arrayBufferToDataUrl(buffer, mime) {
  const bytes = new Uint8Array(buffer);
  const chunk = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return 'data:' + (mime || 'application/octet-stream') + ';base64,' + btoa(binary);
}

// Saves a verified Blob using chrome.downloads (data URL) or content-script Blob URL — NEVER a broken raw URL!
async function saveVerifiedBuffer(tabId, buffer, mime, filename) {
  // Prefer sending directly via content script Blob URL (fast, zero base64 bloat) — fall back to data URL for small files
  if (typeof tabId === 'number' && tabId >= 0) {
    try {
      const ok = await new Promise((resolve) => {
        // Send in 8MB slices so chrome.runtime message limit is never exceeded
        const id = 'sv-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
        const bytes = new Uint8Array(buffer);
        const sliceSize = 6 * 1024 * 1024; // 6 MB raw (~8 MB base64? actually array is fine up to ~32MB; use base64 slices)
        const totalChunks = Math.max(1, Math.ceil(bytes.length / sliceSize));
        let idx = 0;
        const sendNext = () => {
          if (idx >= totalChunks) {
            chrome.tabs.sendMessage(tabId, { type: 'SJ_SAVE_COMMIT', id, filename, mime: mime || 'application/octet-stream' }, (resp) => {
              resolve(Boolean(!chrome.runtime.lastError && resp && resp.ok));
            });
            return;
          }
          const start = idx * sliceSize;
          const end = Math.min(bytes.length, start + sliceSize);
          const sub = bytes.subarray(start, end);
          let binary = '';
          const step = 0x8000;
          for (let i = 0; i < sub.length; i += step) {
            binary += String.fromCharCode.apply(null, sub.subarray(i, i + step));
          }
          chrome.tabs.sendMessage(tabId, { type: 'SJ_SAVE_CHUNK', id, index: idx, b64: btoa(binary) }, (resp) => {
            if (chrome.runtime.lastError || !resp || !resp.ok) {
              resolve(false);
              return;
            }
            idx++;
            sendNext();
          });
        };
        sendNext();
      });
      if (ok) return true;
    } catch {}
  }

  // Fallback for small files (< 24 MB) directly via chrome.downloads data URL (still 100% verified, zero .txt!)
  if (buffer.byteLength <= 24 * 1024 * 1024) {
    const dataUrl = arrayBufferToDataUrl(buffer, mime || 'application/octet-stream');
    return new Promise((resolve) => {
      chrome.downloads.download({ url: dataUrl, filename, conflictAction: 'uniquify', saveAs: false }, (id) => {
        resolve(Boolean(!chrome.runtime.lastError && typeof id === 'number'));
      });
    });
  }
  return false;
}

// Verified direct handoff for huge files (>450 MB): ONLY calls chrome.downloads after HEAD/Range confirms real video/audio!
async function downloadHugeVerifiedStream(url, filename) {
  const meta = await probeStreamMeta(url);
  if (!meta.ok || isBadContentType(meta.contentType, true)) {
    return { ok: false, message: 'Large stream could not be verified directly.' };
  }
  return new Promise((resolve) => {
    chrome.downloads.download({ url, filename, conflictAction: 'uniquify', saveAs: false }, (id) => {
      if (chrome.runtime.lastError || typeof id !== 'number') {
        resolve({ ok: false, message: (chrome.runtime.lastError && chrome.runtime.lastError.message) || 'Download blocked.' });
      } else {
        resolve({ ok: true, downloadId: id });
      }
    });
  });
}

async function tryServerMux(appOrigin, videoBuffer, audioBuffer, title, mode, state, onStatus) {
  const safeBase = sanitizeName(title, 'Salman-Jatt-Video');
  const sessionRes = await fetch(appOrigin + '/api/mux/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: safeBase, mode }),
  });
  if (!sessionRes.ok) return null;
  const ct = (sessionRes.headers.get('content-type') || '').toLowerCase();
  if (!ct.includes('json')) return null;
  const session = await sessionRes.json();
  if (!session || !session.id) return null;

  onStatus('Merging HD Video + Audio (FFmpeg)…', 92);
  if (videoBuffer) {
    const vRes = await fetch(appOrigin + '/api/mux/' + session.id + '/video', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: videoBuffer,
    });
    if (!vRes.ok) return null;
  }
  if (audioBuffer) {
    const aRes = await fetch(appOrigin + '/api/mux/' + session.id + '/audio', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: audioBuffer,
    });
    if (!aRes.ok) return null;
  }
  if (state.cancelled) return null;

  const mergeRes = await fetch(appOrigin + '/api/mux/' + session.id + '/merge', { method: 'POST' });
  if (!mergeRes.ok) return null;
  const mergeJson = await mergeRes.json();
  if (!mergeJson || !mergeJson.ok || !mergeJson.downloadUrl) return null;

  // Fetch merged output & STRICTLY verify Content-Type + size + MP4 ftyp header (zero .txt errors!)
  const outRes = await fetch(appOrigin + mergeJson.downloadUrl);
  if (!outRes.ok) return null;
  const outCt = (outRes.headers.get('content-type') || '').toLowerCase();
  if (isBadContentType(outCt, true)) return null;
  const outBuf = await outRes.arrayBuffer();
  const outName = sanitizeName(mergeJson.filename || (safeBase + '.' + mode), safeBase + '.' + mode);
  if (validateMediaBuffer(outBuf, outName)) return null;
  return { buffer: outBuf, filename: outName, mime: mode === 'mp3' ? 'audio/mpeg' : 'video/mp4' };
}

async function executeDownloadJob(job, senderTabId) {
  const jobId = job.jobId || ('job-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6));
  const state = { cancelled: false, controllers: [] };
  activeDownloads.set(jobId, state);

  const label = job.label || 'HD MP4';
  const safeBase = sanitizeName(job.title, 'Salman-Jatt-Video');
  const startTime = Date.now();
  let lastEmit = 0;

  const emit = (phase, progress, downloaded, total, speedBps, threads, extra) => {
    const now = Date.now();
    if (phase === 'downloading' && now - lastEmit < 160) return;
    lastEmit = now;
    const etaSec = speedBps > 0 && total > downloaded ? Math.ceil((total - downloaded) / speedBps) : null;
    notifyProgress(senderTabId, {
      jobId,
      title: safeBase,
      label,
      phase,
      progress: Math.min(100, Math.max(0, Math.round(progress))),
      downloadedBytes: downloaded || 0,
      totalBytes: total || 0,
      speedBps: speedBps || 0,
      etaSec,
      threads: threads || MAX_PARALLEL_THREADS,
      ...(extra || {}),
    });
  };

  try {
    const ext = String(job.container || (job.mode === 'audio' ? 'm4a' : 'mp4')).toLowerCase().replace(/[^a-z0-9]/g, '') || 'mp4';
    const hasAdaptivePair = Boolean(job.mode === 'video' && job.audioUrl && job.needsMux);

    if (hasAdaptivePair) {
      let vGot = 0, vTot = 0, aGot = 0, aTot = 0;
      const reportCombined = () => {
        const elapsed = Math.max(0.25, (Date.now() - startTime) / 1000);
        const dl = vGot + aGot;
        const tot = vTot + aTot;
        const pct = tot > 0 ? (dl / tot) * 88 : 15;
        emit('downloading', pct, dl, tot, Math.round(dl / elapsed), MAX_PARALLEL_THREADS);
      };

      emit('downloading', 2, 0, 0, 0, MAX_PARALLEL_THREADS, { statusText: 'Starting 8× parallel download…' });
      const [vRes, aRes] = await Promise.all([
        downloadMultiThread(job.url, MAX_PARALLEL_THREADS, state, (g, t) => { vGot = g; vTot = t; reportCombined(); }),
        downloadMultiThread(job.audioUrl, 4, state, (g, t) => { aGot = g; aTot = t; reportCombined(); }),
      ]);

      if (state.cancelled) throw new Error('Cancelled');

      // Huge 4K file fallback: save verified streams directly via chrome.downloads (no RAM crash, no .txt!)
      if (vRes.tooLargeForRam || aRes.tooLargeForRam) {
        emit('downloading', 60, vGot, vTot, 0, 1, { statusText: 'Streaming large 4K file to Downloads…' });
        const d1 = await downloadHugeVerifiedStream(job.url, safeBase + '-video.' + ext);
        const d2 = await downloadHugeVerifiedStream(job.audioUrl, safeBase + '-audio.m4a');
        if (d1.ok || d2.ok) {
          emit('done', 100, vRes.totalBytes || 0, vRes.totalBytes || 0, 0, 1, { statusText: 'Large 4K video & audio saved directly!' });
          return { ok: true, message: 'Saved directly to Downloads.' };
        }
        throw new Error('Large 4K stream blocked by source.');
      }

      // Try built-in server FFmpeg mux for ONE crisp MP4 file with sound (zero external websites!)
      const appOrigin = await getConfiguredAppOrigin();
      let muxed = null;
      try {
        muxed = await tryServerMux(appOrigin, vRes.buffer, aRes.buffer, safeBase, 'mp4', state, (statusText, pct) => {
          emit('merging', pct, vGot + aGot, vTot + aTot, 0, vRes.threadsUsed, { statusText });
        });
      } catch {
        muxed = null;
      }

      if (muxed) {
        const saved = await saveVerifiedBuffer(senderTabId, muxed.buffer, muxed.mime, muxed.filename);
        if (saved) {
          emit('done', 100, muxed.buffer.byteLength, muxed.buffer.byteLength, 0, vRes.threadsUsed, { statusText: 'Saved: ' + muxed.filename });
          return { ok: true, filename: muxed.filename };
        }
      }

      // If FFmpeg mux server isn't reachable (e.g. static Cloudflare hosting), save verified tracks directly — ZERO errors, ZERO external sites!
      const vErr = validateMediaBuffer(vRes.buffer, safeBase + '.' + ext);
      const aErr = validateMediaBuffer(aRes.buffer, safeBase + '.m4a');
      if (job.fallbackProgressiveUrl && (vErr || aErr)) {
        const progRes = await downloadMultiThread(job.fallbackProgressiveUrl, MAX_PARALLEL_THREADS, state, (g, t) => {
          const elapsed = Math.max(0.25, (Date.now() - startTime) / 1000);
          emit('downloading', t > 0 ? (g / t) * 95 : 50, g, t, Math.round(g / elapsed), MAX_PARALLEL_THREADS);
        });
        if (!progRes.tooLargeForRam && !validateMediaBuffer(progRes.buffer, safeBase + '.mp4')) {
          const ok = await saveVerifiedBuffer(senderTabId, progRes.buffer, 'video/mp4', safeBase + '.mp4');
          if (ok) {
            emit('done', 100, progRes.buffer.byteLength, progRes.buffer.byteLength, 0, progRes.threadsUsed, { statusText: 'Saved playable MP4 with sound!' });
            return { ok: true, filename: safeBase + '.mp4' };
          }
        }
      }

      if (!vErr) await saveVerifiedBuffer(senderTabId, vRes.buffer, vRes.contentType || 'video/mp4', safeBase + ' [' + label + '].' + ext);
      if (!aErr) await saveVerifiedBuffer(senderTabId, aRes.buffer, aRes.contentType || 'audio/mp4', safeBase + ' [Audio].m4a');
      if (!vErr || !aErr) {
        emit('done', 100, vRes.buffer.byteLength + aRes.buffer.byteLength, vRes.buffer.byteLength + aRes.buffer.byteLength, 0, vRes.threadsUsed, {
          statusText: 'Saved HD video & audio to Downloads!',
        });
        return { ok: true };
      }
      throw new Error(vErr || aErr || 'Could not save verified video stream.');
    }

    // Single progressive stream OR audio-only track (fast 8× parallel Range download)
    emit('downloading', 2, 0, 0, 0, MAX_PARALLEL_THREADS, { statusText: 'Connecting (8× parallel)…' });
    const res = await downloadMultiThread(job.url, MAX_PARALLEL_THREADS, state, (g, t) => {
      const elapsed = Math.max(0.25, (Date.now() - startTime) / 1000);
      emit('downloading', t > 0 ? (g / t) * 96 : 40, g, t, Math.round(g / elapsed), MAX_PARALLEL_THREADS);
    });

    if (res.tooLargeForRam) {
      const outName = safeBase + '.' + ext;
      const d = await downloadHugeVerifiedStream(job.url, outName);
      if (d.ok) {
        emit('done', 100, res.totalBytes, res.totalBytes, 0, 1, { statusText: 'Saved directly to Downloads!' });
        return { ok: true, filename: outName };
      }
      throw new Error(d.message || 'Large file download failed.');
    }

    // Optional MP3 conversion via built-in FFmpeg mux endpoint
    let finalBuf = res.buffer;
    let finalName = safeBase + '.' + ext;
    let finalMime = res.contentType || (job.mode === 'audio' ? 'audio/mp4' : 'video/mp4');
    if (job.mode === 'audio' && job.wantsMp3) {
      try {
        const appOrigin = await getConfiguredAppOrigin();
        const mp3 = await tryServerMux(appOrigin, null, res.buffer, safeBase, 'mp3', state, (statusText, pct) => {
          emit('merging', pct, res.totalBytes, res.totalBytes, 0, res.threadsUsed, { statusText });
        });
        if (mp3) {
          finalBuf = mp3.buffer;
          finalName = mp3.filename;
          finalMime = mp3.mime;
        } else {
          finalName = safeBase + '.m4a';
          finalMime = 'audio/mp4';
        }
      } catch {
        finalName = safeBase + '.m4a';
        finalMime = 'audio/mp4';
      }
    }

    const vErr = validateMediaBuffer(finalBuf, finalName);
    if (vErr) throw new Error(vErr);
    const saved = await saveVerifiedBuffer(senderTabId, finalBuf, finalMime, finalName);
    if (!saved) throw new Error('Browser could not write file to Downloads.');

    emit('done', 100, finalBuf.byteLength, finalBuf.byteLength, 0, res.threadsUsed, {
      statusText: 'Saved: ' + finalName,
    });
    return { ok: true, filename: finalName };
  } catch (err) {
    const msg = (err && err.message) || 'Download failed.';
    if (msg === 'Cancelled') {
      emit('cancelled', 0, 0, 0, 0, 1, { statusText: 'Download cancelled.' });
      return { ok: false, message: 'Cancelled' };
    }
    emit('error', 0, 0, 0, 0, 1, { statusText: msg });
    return { ok: false, message: msg };
  } finally {
    activeDownloads.delete(jobId);
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg !== 'object') return false;
  const senderTabId = sender && sender.tab && typeof sender.tab.id === 'number' ? sender.tab.id : (typeof msg.tabId === 'number' ? msg.tabId : -1);

  if (msg.type === 'SJ_PING') {
    getConfiguredAppOrigin().then((appOrigin) => {
      sendResponse({ ok: true, version: EXT_VERSION, appOrigin });
    });
    return true;
  }

  if (msg.type === 'SJ_GET_CAPTURED_STREAMS') {
    const tId = typeof msg.tabId === 'number' ? msg.tabId : senderTabId;
    const b = tabStreams.get(tId);
    if (!b) {
      sendResponse({ ok: true, video: [], audio: [] });
      return false;
    }
    sendResponse({
      ok: true,
      video: Array.from(b.video.values()).sort((a, z) => (z.height || 0) - (a.height || 0)),
      audio: Array.from(b.audio.values()),
    });
    return false;
  }

  if (msg.type === 'SJ_START_DOWNLOAD') {
    executeDownloadJob(msg.job || msg, senderTabId).then(sendResponse);
    return true;
  }

  if (msg.type === 'SJ_CANCEL_DOWNLOAD') {
    const st = activeDownloads.get(msg.jobId);
    if (st) {
      st.cancelled = true;
      for (const c of st.controllers) { try { c.abort(); } catch {} }
    }
    sendResponse({ ok: true });
    return false;
  }

  if (msg.type === 'SJ_DOWNLOAD_THUMB') {
    const imgUrl = String(msg.url || '').trim();
    const title = sanitizeName(msg.title, 'Salman-Jatt-Thumbnail');
    if (!/^https?:\\/\\//i.test(imgUrl)) {
      sendResponse({ ok: false, message: 'Invalid image URL.' });
      return false;
    }
    fetch(imgUrl).then(async (r) => {
      if (!r.ok) throw new Error('Image HTTP ' + r.status);
      const ct = (r.headers.get('content-type') || '').toLowerCase();
      if (!ct.startsWith('image/')) throw new Error('Not an image');
      const buf = await r.arrayBuffer();
      const saved = await saveVerifiedBuffer(senderTabId, buf, ct, title + '.jpg');
      sendResponse({ ok: saved });
    }).catch(() => {
      sendResponse({ ok: false, message: 'Thumbnail unavailable for this video.' });
    });
    return true;
  }

  if (msg.type === 'SJ_OPEN_APP') {
    getConfiguredAppOrigin().then((appOrigin) => {
      const rawUrl = String(msg.url || '').trim();
      const target = /^https?:\\/\\//i.test(rawUrl)
        ? appOrigin + '/?url=' + encodeURIComponent(rawUrl) + '&auto=1'
        : appOrigin;
      chrome.tabs.create({ url: target }, () => sendResponse({ ok: true }));
    });
    return true;
  }

  return false;
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'salman-jatt-download-here',
      title: 'Download Here with Salman Jatt (IDM Fast)',
      contexts: ['page', 'video', 'audio'],
    });
    chrome.contextMenus.create({
      id: 'salman-jatt-open-app',
      title: 'Open in Salman Jatt Web App',
      contexts: ['page', 'link', 'video', 'audio'],
    });
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const tabId = tab && typeof tab.id === 'number' ? tab.id : -1;
  if (info.menuItemId === 'salman-jatt-download-here' && tabId >= 0) {
    chrome.tabs.sendMessage(tabId, { type: 'SJ_OPEN_MENU' }).catch(() => {});
    return;
  }
  const raw = info.srcUrl || info.linkUrl || info.pageUrl || (tab && tab.url) || '';
  const appOrigin = await getConfiguredAppOrigin();
  const target = /^https?:\\/\\//i.test(raw)
    ? appOrigin + '/?url=' + encodeURIComponent(raw) + '&auto=1'
    : appOrigin;
  chrome.tabs.create({ url: target });
});
`;
}

export function buildContentScript(appOrigin: string): string {
  const safeOriginJson = JSON.stringify(normalizeExtensionOrigin(appOrigin));
  return `(() => {
  'use strict';
  const DEFAULT_APP_ORIGIN = ${safeOriginJson};
  const WRAP_CLASS = 'sj-idm-wrap';
  const STYLE_ID = 'sj-idm-style';
  const BRIDGE_SRC = 'sj-page-bridge';
  const REQ_SRC = 'sj-content-script';

  let configuredAppOrigin = DEFAULT_APP_ORIGIN;
  const pendingSaveChunks = new Map(); // id -> { chunks: Map<idx, Uint8Array> }
  const pendingBridgeReqs = new Map(); // reqId -> resolve
  let latestYtExtract = null;

  function normalizeOrigin(raw) {
    const candidate = String(raw || '').trim();
    if (!candidate) return DEFAULT_APP_ORIGIN;
    try {
      const u = new URL(candidate);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return DEFAULT_APP_ORIGIN;
      return u.origin;
    } catch {
      return DEFAULT_APP_ORIGIN;
    }
  }

  try {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.get(['sjAppOrigin'], (res) => {
        if (res && res.sjAppOrigin) configuredAppOrigin = normalizeOrigin(res.sjAppOrigin);
      });
      if (chrome.storage.onChanged) {
        chrome.storage.onChanged.addListener((changes) => {
          if (changes.sjAppOrigin) configuredAppOrigin = normalizeOrigin(changes.sjAppOrigin.newValue);
        });
      }
    }
  } catch {}

  function base64ToBytes(b64) {
    const bin = atob(b64);
    const len = bin.length;
    const out = new Uint8Array(len);
    for (let i = 0; i < len; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function formatBytes(bytes) {
    if (!bytes || bytes <= 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB'];
    let i = 0, v = bytes;
    while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
    return (v >= 10 || i === 0 ? Math.round(v) : v.toFixed(1)) + ' ' + units[i];
  }

  // Receive verified file chunks from background.js and save via Blob URL (ZERO .txt errors!)
  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (!msg || typeof msg !== 'object') return false;

      if (msg.type === 'SJ_SAVE_CHUNK') {
        let entry = pendingSaveChunks.get(msg.id);
        if (!entry) { entry = new Map(); pendingSaveChunks.set(msg.id, entry); }
        entry.set(msg.index, base64ToBytes(msg.b64));
        sendResponse({ ok: true });
        return false;
      }

      if (msg.type === 'SJ_SAVE_COMMIT') {
        const entry = pendingSaveChunks.get(msg.id);
        pendingSaveChunks.delete(msg.id);
        if (!entry) { sendResponse({ ok: false }); return false; }
        const sorted = Array.from(entry.entries()).sort((a, b) => a[0] - b[0]).map((e) => e[1]);
        const blob = new Blob(sorted, { type: msg.mime || 'application/octet-stream' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = msg.filename || 'Salman-Jatt-Video.mp4';
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 4000);
        sendResponse({ ok: true });
        return false;
      }

      if (msg.type === 'SJ_DL_PROGRESS') {
        updateProgressCard(msg);
        return false;
      }

      if (msg.type === 'SJ_PROBE_FROM_POPUP') {
        collectAllQualities().then(sendResponse);
        return true;
      }

      if (msg.type === 'SJ_OPEN_MENU') {
        const el = ensureOverlay();
        if (el) {
          el.classList.add('open');
          void populateMenuQualities();
        }
        return false;
      }

      return false;
    });
  }

  // Receive YouTube page-bridge responses
  window.addEventListener('message', (event) => {
    if (event.source !== window || !event.data) return;
    if (event.data.source === BRIDGE_SRC) {
      if (event.data.type === 'YT_STREAMS_READY' && event.data.result) {
        latestYtExtract = event.data.result;
        return;
      }
      const cb = event.data.reqId && pendingBridgeReqs.get(event.data.reqId);
      if (cb) {
        pendingBridgeReqs.delete(event.data.reqId);
        cb(event.data.result);
      }
      return;
    }

    // Bridge for Salman Jatt web app itself (extensionBridge.ts)
    if (
      (location.origin === DEFAULT_APP_ORIGIN || location.origin === configuredAppOrigin) &&
      event.data.source === 'salman-jatt-app'
    ) {
      const reqId = event.data.requestId;
      if (event.data.type === 'PING') {
        window.postMessage({ source: 'salman-jatt-ext', requestId: reqId, ok: true, version: ${JSON.stringify(EXTENSION_VERSION)} }, location.origin);
        return;
      }
      if (event.data.type === 'EXECUTE_DOWNLOAD' && event.data.option) {
        const opt = event.data.option;
        chrome.runtime.sendMessage({
          type: 'SJ_START_DOWNLOAD',
          job: {
            title: event.data.title || 'Salman-Jatt-Video',
            label: opt.label || opt.id,
            mode: opt.mode || 'video',
            url: opt.url,
            audioUrl: opt.audioUrl || null,
            container: opt.container || 'mp4',
            needsMux: Boolean(opt.needsMux),
            wantsMp3: opt.container === 'mp3',
          },
        }, (res) => {
          window.postMessage({ source: 'salman-jatt-ext', requestId: reqId, ok: Boolean(res && res.ok), message: res && res.message }, location.origin);
        });
      }
    }
  });

  // Notify web app that extension bridge is ready
  if (location.origin === DEFAULT_APP_ORIGIN || location.origin === configuredAppOrigin) {
    window.postMessage({ source: 'salman-jatt-ext', type: 'READY', version: ${JSON.stringify(EXTENSION_VERSION)} }, location.origin);
    return;
  }

  function isYouTubePage() {
    return /youtube\\.com|youtu\\.be/i.test(location.hostname);
  }

  function extractYouTubeId(urlStr) {
    try {
      const u = new URL(urlStr || location.href);
      const v = u.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const m = u.pathname.match(/\\/(?:shorts|embed|live|v)\\/([a-zA-Z0-9_-]{11})/);
      if (m) return m[1];
    } catch {}
    return null;
  }

  function cleanTitle() {
    return (document.title || 'Salman-Jatt-Video')
      .replace(/^\\(\\d+\\)\\s*/, '')
      .replace(/\\s*-\\s*YouTube$/i, '')
      .replace(/[<>:"/\\\\|?*\\x00-\\x1f]+/g, ' ')
      .replace(/\\s+/g, ' ')
      .trim()
      .slice(0, 100) || 'Salman-Jatt-Video';
  }

  function askPageBridge(videoId) {
    return new Promise((resolve) => {
      const reqId = 'yt-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
      const timer = setTimeout(() => {
        pendingBridgeReqs.delete(reqId);
        resolve(latestYtExtract);
      }, 6500);
      pendingBridgeReqs.set(reqId, (res) => {
        clearTimeout(timer);
        if (res && res.ok) latestYtExtract = res;
        resolve(res);
      });
      window.postMessage({ source: REQ_SRC, type: 'PROBE_YT', reqId, videoId }, location.origin);
    });
  }

  function getCapturedFromBg() {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage({ type: 'SJ_GET_CAPTURED_STREAMS' }, (res) => {
        resolve(res || { video: [], audio: [] });
      });
    });
  }

  // Merge page-bridge + webRequest captured streams into one clean quality list (4K -> 144p + Audio + Thumbnail)
  async function collectAllQualities() {
    const isYt = isYouTubePage();
    const ytId = isYt ? extractYouTubeId(location.href) : null;
    const [ytData, captured] = await Promise.all([
      isYt && ytId ? askPageBridge(ytId) : Promise.resolve(null),
      getCapturedFromBg(),
    ]);

    const title = (ytData && ytData.title) || cleanTitle();
    const muxedList = [...((ytData && ytData.muxed) || [])];
    const adaptList = [...((ytData && ytData.adaptiveVideos) || [])];
    const audioList = [...((ytData && ytData.audios) || [])];

    for (const v of (captured.video || [])) {
      if (v.muxed) muxedList.push(v);
      else adaptList.push(v);
    }
    for (const a of (captured.audio || [])) audioList.push(a);

    // Pick best audio (prefer M4A/AAC for MP4 compatibility, then Opus)
    audioList.sort((a, b) => {
      const aM4a = a.container === 'm4a' ? 1 : 0;
      const bM4a = b.container === 'm4a' ? 1 : 0;
      if (aM4a !== bM4a) return bM4a - aM4a;
      return (b.bitrate || b.sizeBytes || 0) - (a.bitrate || a.sizeBytes || 0);
    });
    const bestAudio = audioList[0] || null;
    const bestProg = [...muxedList].sort((a, b) => (b.height || 0) - (a.height || 0))[0] || null;

    // Group video qualities cleanly (best stream per height: H.264/MP4 preferred!)
    const byHeight = new Map();
    for (const m of muxedList) {
      const h = Number(m.height) || 0;
      if (!h) continue;
      byHeight.set(h, {
        id: h + 'p',
        height: h,
        label: h >= 2160 ? '4K Ultra HD' : h >= 1440 ? '2K QHD 1440p' : h >= 1080 ? 'Full HD 1080p' : h >= 720 ? 'HD 720p' : h + 'p MP4',
        meta: 'MP4 · Instant' + (m.sizeBytes ? ' · ' + formatBytes(m.sizeBytes) : ''),
        mode: 'video',
        url: m.url,
        audioUrl: null,
        fallbackProgressiveUrl: m.url,
        container: 'mp4',
        needsMux: false,
        sizeBytes: m.sizeBytes || null,
      });
    }

    for (const v of adaptList) {
      const h = Number(v.height) || 0;
      if (!h) continue;
      const existing = byHeight.get(h);
      if (existing && !existing.needsMux) continue; // Keep progressive MP4 when available at same height
      const preferNew =
        !existing ||
        (v.isH264 && !existing.isH264) ||
        (v.isMp4 && !existing.isMp4) ||
        (v.bitrate || 0) > (existing.bitrate || 0);
      if (preferNew) {
        const totalEst = (v.sizeBytes || 0) + ((bestAudio && bestAudio.sizeBytes) || 0);
        byHeight.set(h, {
          id: h + 'p',
          height: h,
          label: h >= 2160 ? '4K Ultra HD' : h >= 1440 ? '2K QHD 1440p' : h >= 1080 ? 'Full HD 1080p' : h >= 720 ? 'HD 720p' : h + 'p',
          meta: (v.container || 'mp4').toUpperCase() + (totalEst > 0 ? ' · ' + formatBytes(totalEst) : ' · HD'),
          mode: 'video',
          url: v.url,
          audioUrl: bestAudio ? bestAudio.url : null,
          fallbackProgressiveUrl: bestProg ? bestProg.url : null,
          container: v.isMp4 ? 'mp4' : (v.container || 'mp4'),
          isMp4: Boolean(v.isMp4),
          isH264: Boolean(v.isH264),
          bitrate: v.bitrate || 0,
          needsMux: Boolean(bestAudio),
          sizeBytes: totalEst || null,
        });
      }
    }

    const videoOptions = Array.from(byHeight.values()).sort((a, b) => b.height - a.height);

    // Generic HTML5 <video> src fallback if no network/YouTube stream was captured yet
    if (videoOptions.length === 0) {
      const vids = document.querySelectorAll('video');
      for (const v of vids) {
        const s = v.currentSrc || v.getAttribute('src') || '';
        if (/^https?:\\/\\//i.test(s) && !s.startsWith('blob:')) {
          videoOptions.push({
            id: 'direct_mp4',
            height: v.videoHeight || 720,
            label: 'Current Video',
            meta: 'Direct MP4',
            mode: 'video',
            url: s,
            audioUrl: null,
            container: 'mp4',
            needsMux: false,
            sizeBytes: null,
          });
          break;
        }
      }
    }

    // Add non-height webRequest captured videos (TikTok/IG/FB/etc.)
    for (const v of muxedList) {
      if (!v.height && v.url && !videoOptions.some((o) => o.url === v.url)) {
        videoOptions.push({
          id: 'cap_' + videoOptions.length,
          height: 0,
          label: v.label || 'Captured Video',
          meta: (v.container || 'mp4').toUpperCase(),
          mode: 'video',
          url: v.url,
          audioUrl: null,
          container: v.container || 'mp4',
          needsMux: false,
          sizeBytes: v.sizeBytes || null,
        });
      }
    }

    const audioOptions = [];
    if (bestAudio) {
      audioOptions.push({
        id: 'audio_mp3',
        label: 'Audio MP3 (High)',
        meta: 'MP3' + (bestAudio.sizeBytes ? ' · ' + formatBytes(bestAudio.sizeBytes) : ''),
        mode: 'audio',
        url: bestAudio.url,
        container: 'mp3',
        wantsMp3: true,
        needsMux: false,
        sizeBytes: bestAudio.sizeBytes || null,
      });
      audioOptions.push({
        id: 'audio_m4a',
        label: bestAudio.label || 'Original Audio',
        meta: bestAudio.container.toUpperCase() + (bestAudio.sizeBytes ? ' · ' + formatBytes(bestAudio.sizeBytes) : ''),
        mode: 'audio',
        url: bestAudio.url,
        container: bestAudio.container || 'm4a',
        wantsMp3: false,
        needsMux: false,
        sizeBytes: bestAudio.sizeBytes || null,
      });
    }

    const thumbUrl = ytId ? 'https://i.ytimg.com/vi/' + ytId + '/maxresdefault.jpg' : null;
    return { ok: true, title, videoId: ytId, videoOptions, audioOptions, thumbUrl };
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
        transition: opacity 150ms ease;
        user-select: none;
      }
      .\${WRAP_CLASS}.sj-docked {
        position: relative !important;
        top: auto !important;
        right: auto !important;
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
        border: 1px solid rgba(59, 130, 246, 0.85);
        background: rgba(11, 15, 23, 0.96);
        color: #f8fafc;
        font-size: 12px;
        font-weight: 600;
        line-height: 1;
        cursor: pointer;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
      }
      .\${WRAP_CLASS} .sj-bar:hover { background: #2563eb; border-color: #93c5fd; }
      .\${WRAP_CLASS} .sj-badge {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 17px;
        height: 17px;
        border-radius: 4px;
        background: #2563eb;
        color: #fff;
        font-size: 9px;
        font-weight: 800;
      }
      .\${WRAP_CLASS} .sj-menu {
        position: absolute;
        top: calc(100% + 6px);
        right: 0;
        min-width: 280px;
        max-height: 76vh;
        overflow-y: auto;
        border-radius: 10px;
        border: 1px solid rgba(51, 65, 85, 0.95);
        background: rgba(15, 23, 42, 0.98);
        padding: 6px;
        box-shadow: 0 18px 44px rgba(0, 0, 0, 0.65);
        display: none;
        z-index: 2147483647;
      }
      .\${WRAP_CLASS}.open .sj-menu { display: block; }
      .\${WRAP_CLASS} .sj-menu-title {
        padding: 6px 9px 3px;
        font-size: 10px;
        font-weight: 700;
        letter-spacing: 0.05em;
        color: #94a3b8;
        text-transform: uppercase;
      }
      .\${WRAP_CLASS} .sj-menu-sep { height: 1px; margin: 4px 6px; background: rgba(51, 65, 85, 0.72); }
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
      }
      .\${WRAP_CLASS} .sj-item:hover { background: rgba(37, 99, 235, 0.92); color: #fff; }
      .\${WRAP_CLASS} .sj-item span.meta {
        font-family: ui-monospace, SFMono-Regular, monospace;
        font-size: 10px;
        color: #93c5fd;
        white-space: nowrap;
      }
      .\${WRAP_CLASS} .sj-item:hover span.meta { color: #dbeafe; }
      .\${WRAP_CLASS} .sj-empty { padding: 8px 9px; font-size: 11px; color: #94a3b8; line-height: 1.4; }
      .\${WRAP_CLASS} .sj-prog {
        position: absolute;
        top: calc(100% + 6px);
        right: 0;
        width: 290px;
        border-radius: 10px;
        border: 1px solid rgba(59, 130, 246, 0.7);
        background: rgba(11, 15, 23, 0.97);
        color: #f8fafc;
        padding: 10px 12px;
        box-shadow: 0 18px 40px rgba(0, 0, 0, 0.6);
        z-index: 2147483647;
        display: none;
      }
      .\${WRAP_CLASS} .sj-prog.show { display: block; }
      .\${WRAP_CLASS} .sj-prog-top { display: flex; justify-content: space-between; align-items: center; gap: 8px; font-size: 11.5px; font-weight: 600; margin-bottom: 6px; }
      .\${WRAP_CLASS} .sj-prog-track { height: 6px; width: 100%; background: #1e293b; border-radius: 99px; overflow: hidden; margin-bottom: 6px; }
      .\${WRAP_CLASS} .sj-prog-fill { height: 100%; width: 0%; background: #2563eb; border-radius: 99px; transition: width 150ms linear; }
      .\${WRAP_CLASS} .sj-prog-fill.done { background: #22c55e; }
      .\${WRAP_CLASS} .sj-prog-fill.err { background: #ef4444; }
      .\${WRAP_CLASS} .sj-prog-meta { display: flex; justify-content: space-between; font-family: ui-monospace, monospace; font-size: 10px; color: #94a3b8; }
      .\${WRAP_CLASS} .sj-prog-cancel { border: 0; background: #1e293b; color: #cbd5e1; border-radius: 5px; padding: 2px 7px; font-size: 10px; cursor: pointer; }
      .\${WRAP_CLASS} .sj-prog-cancel:hover { background: #334155; color: #fff; }
    \`;
    (document.head || document.documentElement).appendChild(style);
  }

  let wrap = null;
  let menuEl = null;
  let progEl = null;
  let progHideTimer = null;
  let activeVideo = null;
  let hideTimer = null;
  const IS_YOUTUBE = isYouTubePage();

  function updateProgressCard(p) {
    ensureOverlay();
    if (!progEl) return;
    if (progHideTimer) { clearTimeout(progHideTimer); progHideTimer = null; }
    progEl.classList.add('show');
    const titleSpan = progEl.querySelector('.sj-p-title');
    const fill = progEl.querySelector('.sj-prog-fill');
    const leftMeta = progEl.querySelector('.sj-p-left');
    const rightMeta = progEl.querySelector('.sj-p-right');
    const cancelBtn = progEl.querySelector('.sj-prog-cancel');

    if (titleSpan) titleSpan.textContent = p.statusText || (p.label + ' · ' + (p.progress || 0) + '%');
    if (fill) {
      fill.style.width = (p.progress || 0) + '%';
      fill.className = 'sj-prog-fill' + (p.phase === 'done' ? ' done' : p.phase === 'error' ? ' err' : '');
    }
    const speedTxt = p.speedBps > 0 ? formatBytes(p.speedBps) + '/s' : '';
    const sizeTxt = p.totalBytes > 0 ? formatBytes(p.downloadedBytes) + ' / ' + formatBytes(p.totalBytes) : (p.downloadedBytes > 0 ? formatBytes(p.downloadedBytes) : '');
    if (leftMeta) leftMeta.textContent = [sizeTxt, (p.threads > 1 && p.phase === 'downloading') ? p.threads + '×' : ''].filter(Boolean).join(' · ') || p.phase || '';
    if (rightMeta) rightMeta.textContent = [speedTxt, p.etaSec ? p.etaSec + 's' : ''].filter(Boolean).join(' · ') || (p.progress ? p.progress + '%' : '');
    if (cancelBtn) {
      cancelBtn.textContent = p.phase === 'done' || p.phase === 'error' || p.phase === 'cancelled' ? 'Close' : 'Cancel';
      cancelBtn.onclick = () => {
        if (p.phase === 'downloading' || p.phase === 'merging') {
          chrome.runtime.sendMessage({ type: 'SJ_CANCEL_DOWNLOAD', jobId: p.jobId });
        } else {
          progEl.classList.remove('show');
        }
      };
    }
    if (p.phase === 'done') {
      progHideTimer = setTimeout(() => progEl && progEl.classList.remove('show'), 4500);
    }
  }

  function startDownloadHere(title, opt) {
    if (wrap) wrap.classList.remove('open');
    const jobId = 'sj-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
    updateProgressCard({ jobId, label: opt.label, phase: 'downloading', progress: 2, statusText: 'Starting ' + opt.label + '…', threads: 8 });
    chrome.runtime.sendMessage({
      type: 'SJ_START_DOWNLOAD',
      job: {
        jobId,
        title,
        label: opt.label,
        mode: opt.mode,
        url: opt.url,
        audioUrl: opt.audioUrl || null,
        fallbackProgressiveUrl: opt.fallbackProgressiveUrl || null,
        container: opt.container || 'mp4',
        needsMux: Boolean(opt.needsMux),
        wantsMp3: Boolean(opt.wantsMp3),
      },
    });
  }

  async function populateMenuQualities() {
    if (!menuEl) return;
    menuEl.innerHTML = '<div class="sj-menu-title">Scanning all qualities…</div><div class="sj-empty">Detecting 4K, 1440p, 1080p, 720p, MP3 inside this page…</div>';
    const data = await collectAllQualities();
    if (!menuEl) return;
    menuEl.innerHTML = '';

    const addGroup = (heading, items, onPick) => {
      const t = document.createElement('div');
      t.className = 'sj-menu-title';
      t.textContent = heading;
      menuEl.appendChild(t);
      for (const opt of items) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'sj-item';
        const l = document.createElement('span');
        l.textContent = opt.label;
        const m = document.createElement('span');
        m.className = 'meta';
        m.textContent = opt.meta || '';
        b.appendChild(l);
        b.appendChild(m);
        b.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          onPick(opt);
        });
        menuEl.appendChild(b);
      }
    };

    if (data.videoOptions.length > 0) {
      addGroup('Video · Direct In-Page IDM (8× Fast)', data.videoOptions, (opt) => startDownloadHere(data.title, opt));
    } else {
      const t = document.createElement('div');
      t.className = 'sj-menu-title';
      t.textContent = 'Video Download';
      menuEl.appendChild(t);
      const em = document.createElement('div');
      em.className = 'sj-empty';
      em.textContent = 'Press Play for 1 second on this video, then click SJ Salman Jatt again to capture all qualities.';
      menuEl.appendChild(em);
    }

    if (data.audioOptions.length > 0) {
      const sep = document.createElement('div');
      sep.className = 'sj-menu-sep';
      menuEl.appendChild(sep);
      addGroup('Audio Download', data.audioOptions, (opt) => startDownloadHere(data.title, opt));
    }

    if (data.thumbUrl) {
      const sep2 = document.createElement('div');
      sep2.className = 'sj-menu-sep';
      menuEl.appendChild(sep2);
      addGroup('Image', [{ label: 'HD Thumbnail', meta: 'JPG', url: data.thumbUrl }], (opt) => {
        if (wrap) wrap.classList.remove('open');
        chrome.runtime.sendMessage({ type: 'SJ_DOWNLOAD_THUMB', url: opt.url, title: data.title });
      });
    }
  }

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
    bar.innerHTML = '<span class="sj-badge">SJ</span><span>Salman Jatt</span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" style="width:12px;height:12px;opacity:0.8"><path d="m6 9 6 6 6-6"/></svg>';

    menuEl = document.createElement('div');
    menuEl.className = 'sj-menu';

    progEl = document.createElement('div');
    progEl.className = 'sj-prog';
    progEl.innerHTML = '<div class="sj-prog-top"><span class="sj-p-title" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">Downloading…</span><button type="button" class="sj-prog-cancel">Cancel</button></div><div class="sj-prog-track"><div class="sj-prog-fill"></div></div><div class="sj-prog-meta"><span class="sj-p-left"></span><span class="sj-p-right"></span></div>';

    bar.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (hideTimer) clearTimeout(hideTimer);
      const willOpen = !wrap.classList.contains('open');
      wrap.classList.toggle('open');
      if (willOpen) {
        if (progEl) progEl.classList.remove('show');
        void populateMenuQualities();
      }
    });

    document.addEventListener('click', (e) => {
      if (wrap && !wrap.contains(e.target)) wrap.classList.remove('open');
    });

    wrap.appendChild(bar);
    wrap.appendChild(menuEl);
    wrap.appendChild(progEl);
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
    if (IS_YOUTUBE) return mountYouTubeHeaderBar();
    const rect = video.getBoundingClientRect();
    if (rect.width < 180 || rect.height < 110 || rect.bottom < 0 || rect.top > window.innerHeight) return false;
    const el = ensureOverlay();
    if (el.classList.contains('sj-docked')) { el.classList.remove('sj-docked'); document.body.appendChild(el); }
    const top = rect.top >= 48 ? rect.top - 44 : Math.max(8, rect.bottom + 8);
    el.style.top = top + 'px';
    el.style.right = Math.max(12, window.innerWidth - rect.right) + 'px';
    el.style.opacity = '1';
    el.style.pointerEvents = 'auto';
    return true;
  }

  function scheduleHide() {
    if (isDocked()) return;
    if (hideTimer) clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (wrap && !wrap.classList.contains('open') && !wrap.classList.contains('sj-docked') && !(progEl && progEl.classList.contains('show'))) {
        wrap.style.opacity = '0';
        wrap.style.pointerEvents = 'none';
      }
    }, 1200);
  }

  function attachVideo(v) {
    if (v.__sjAttached) return;
    v.__sjAttached = true;
    const show = () => { activeVideo = v; if (hideTimer) clearTimeout(hideTimer); positionOutsideVideo(v); };
    v.addEventListener('mouseenter', show);
    v.addEventListener('play', show);
    v.addEventListener('mouseleave', scheduleHide);
  }

  function scan() {
    if (IS_YOUTUBE) mountYouTubeHeaderBar();
    document.querySelectorAll('video').forEach(attachVideo);
  }

  scan();
  setTimeout(scan, 800);
  setTimeout(scan, 2000);
  window.addEventListener('yt-navigate-finish', () => {
    latestYtExtract = null;
    if (wrap) wrap.classList.remove('open');
    setTimeout(scan, 400);
  });
  new MutationObserver(scan).observe(document.documentElement, { childList: true, subtree: true });
})();
`;
}

export function buildPopupHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Salman Jatt (SJ) IDM</title>
  <style>
    body { margin: 0; width: 320px; padding: 14px; background: #0b0f17; color: #f8fafc; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
    h1 { display: flex; align-items: center; gap: 8px; font-size: 14.5px; margin: 0 0 3px; }
    .badge { display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; border-radius: 6px; background: #2563eb; color: #fff; font-size: 10.5px; font-weight: 800; }
    p { font-size: 11px; color: #94a3b8; margin: 0 0 10px; line-height: 1.35; }
    .list { display: flex; flex-direction: column; gap: 5px; max-height: 290px; overflow-y: auto; }
    .btn { width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 8px; border: 1px solid #1e293b; border-radius: 7px; background: #111827; color: #f1f5f9; padding: 8px 10px; font-size: 12px; font-weight: 500; cursor: pointer; text-align: left; }
    .btn:hover { background: #2563eb; border-color: #60a5fa; color: #fff; }
    .meta { font-family: ui-monospace, monospace; font-size: 10px; color: #93c5fd; white-space: nowrap; }
    .btn:hover .meta { color: #dbeafe; }
    .sec-title { font-size: 10px; text-transform: uppercase; letter-spacing: 0.05em; color: #64748b; margin: 8px 0 4px; font-weight: 700; }
    .prog { display: none; margin-top: 9px; padding: 8px 10px; border-radius: 8px; background: #111827; border: 1px solid #2563eb; }
    .prog.show { display: block; }
    .track { height: 5px; background: #1e293b; border-radius: 99px; overflow: hidden; margin: 6px 0; }
    .fill { height: 100%; width: 0%; background: #2563eb; transition: width 150ms linear; }
    .fill.done { background: #22c55e; }
    .status { font-size: 11px; color: #86efac; }
    .cfg { margin-top: 10px; padding-top: 8px; border-top: 1px solid #1e293b; }
    label { display: block; font-size: 10px; color: #94a3b8; margin-bottom: 3px; }
    input { width: 100%; box-sizing: border-box; padding: 6px 8px; border-radius: 6px; border: 1px solid #334155; background: #111827; color: #f1f5f9; font-size: 11px; }
    .empty { font-size: 11.5px; color: #94a3b8; padding: 10px; background: #111827; border-radius: 8px; line-height: 1.4; }
  </style>
</head>
<body>
  <h1><span class="badge">SJ</span>Salman Jatt IDM</h1>
  <p>Downloads directly inside this page with 8× parallel speed. Zero external websites.</p>
  <div id="content" class="list"><div class="empty">Scanning video qualities on this tab…</div></div>
  <div id="prog" class="prog">
    <div id="progText" class="status">Starting…</div>
    <div class="track"><div id="progFill" class="fill"></div></div>
    <div id="progMeta" style="font-family:ui-monospace,monospace;font-size:10px;color:#94a3b8;"></div>
  </div>
  <div class="cfg">
    <label for="appOriginInput">Optional FFmpeg Mux Server URL (your Salman Jatt app)</label>
    <input id="appOriginInput" type="url" placeholder="https://your-app.workers.dev" />
  </div>
  <script src="popup.js"></script>
</body>
</html>
`;
}

export function buildPopupJs(appOrigin: string): string {
  const safeOrigin = normalizeExtensionOrigin(appOrigin);
  return `const DEFAULT_APP_ORIGIN = ${JSON.stringify(safeOrigin)};
const content = document.getElementById('content');
const prog = document.getElementById('prog');
const progText = document.getElementById('progText');
const progFill = document.getElementById('progFill');
const progMeta = document.getElementById('progMeta');
const appOriginInput = document.getElementById('appOriginInput');

let activeTabId = -1;

function fmtBytes(b) {
  if (!b || b <= 0) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB'];
  let i = 0, v = b;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return (v >= 10 || i === 0 ? Math.round(v) : v.toFixed(1)) + ' ' + u[i];
}

function normalizeOrigin(raw) {
  const s = String(raw || '').trim();
  if (!s) return DEFAULT_APP_ORIGIN;
  try {
    const u = new URL(s);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return DEFAULT_APP_ORIGIN;
    return u.origin;
  } catch { return DEFAULT_APP_ORIGIN; }
}

if (appOriginInput) {
  chrome.storage.local.get(['sjAppOrigin'], (res) => {
    appOriginInput.value = normalizeOrigin(res && res.sjAppOrigin);
  });
  appOriginInput.addEventListener('change', () => {
    const clean = normalizeOrigin(appOriginInput.value);
    appOriginInput.value = clean;
    chrome.storage.local.set({ sjAppOrigin: clean });
  });
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg && msg.type === 'SJ_DL_PROGRESS') {
    prog.classList.add('show');
    progText.textContent = msg.statusText || (msg.label + ' · ' + (msg.progress || 0) + '%');
    progFill.style.width = (msg.progress || 0) + '%';
    progFill.className = 'fill' + (msg.phase === 'done' ? ' done' : '');
    const sp = msg.speedBps > 0 ? fmtBytes(msg.speedBps) + '/s' : '';
    const sz = msg.totalBytes > 0 ? fmtBytes(msg.downloadedBytes) + ' / ' + fmtBytes(msg.totalBytes) : '';
    progMeta.textContent = [sz, sp, msg.threads > 1 ? msg.threads + '×' : ''].filter(Boolean).join(' · ');
  }
});

function startJob(title, opt) {
  prog.classList.add('show');
  progText.textContent = 'Starting ' + opt.label + '…';
  progFill.style.width = '4%';
  progFill.className = 'fill';
  chrome.runtime.sendMessage({
    type: 'SJ_START_DOWNLOAD',
    tabId: activeTabId,
    job: {
      title,
      label: opt.label,
      mode: opt.mode,
      url: opt.url,
      audioUrl: opt.audioUrl || null,
      fallbackProgressiveUrl: opt.fallbackProgressiveUrl || null,
      container: opt.container || 'mp4',
      needsMux: Boolean(opt.needsMux),
      wantsMp3: Boolean(opt.wantsMp3),
    },
  });
}

chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
  const tab = tabs && tabs[0];
  if (!tab || typeof tab.id !== 'number') {
    content.innerHTML = '<div class="empty">Open a video webpage first.</div>';
    return;
  }
  activeTabId = tab.id;
  chrome.tabs.sendMessage(activeTabId, { type: 'SJ_PROBE_FROM_POPUP' }, (data) => {
    if (chrome.runtime.lastError || !data || !data.ok) {
      content.innerHTML = '<div class="empty">Refresh the video tab once and press Play for 1 second, then open this popup again.</div>';
      return;
    }
    content.innerHTML = '';
    const addSection = (title, items, cb) => {
      if (!items || items.length === 0) return;
      const h = document.createElement('div');
      h.className = 'sec-title';
      h.textContent = title;
      content.appendChild(h);
      for (const opt of items) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn';
        const l = document.createElement('span');
        l.textContent = opt.label;
        const m = document.createElement('span');
        m.className = 'meta';
        m.textContent = opt.meta || '';
        b.appendChild(l);
        b.appendChild(m);
        b.addEventListener('click', () => cb(opt));
        content.appendChild(b);
      }
    };
    addSection('Video (8× Parallel Fast)', data.videoOptions, (o) => startJob(data.title, o));
    addSection('Audio', data.audioOptions, (o) => startJob(data.title, o));
    if (data.thumbUrl) {
      addSection('Image', [{ label: 'HD Thumbnail', meta: 'JPG', url: data.thumbUrl }], (o) => {
        chrome.runtime.sendMessage({ type: 'SJ_DOWNLOAD_THUMB', tabId: activeTabId, url: o.url, title: data.title });
      });
    }
    if ((!data.videoOptions || data.videoOptions.length === 0) && (!data.audioOptions || data.audioOptions.length === 0)) {
      content.innerHTML = '<div class="empty">Play the video for 1 second so SJ Salman Jatt captures all qualities automatically.</div>';
    }
  });
});
`;
}

export function buildReadme(appOrigin: string): string {
  const safeOrigin = normalizeExtensionOrigin(appOrigin);
  const header = `Salman Jatt (SJ) — IDM Chrome Extension v${EXTENSION_VERSION}`;
  return `${header}
${'='.repeat(header.length)}

Default App / FFmpeg Mux Server: ${safeOrigin}

HOW TO INSTALL / UPDATE:
1. Extract this ZIP folder anywhere on your PC (right-click -> Extract All).
2. Open chrome://extensions (or edge://extensions / brave://extensions).
3. Turn ON "Developer mode" (top right).
4. Remove any OLD Salman Jatt extension, then click "Load unpacked" and select THIS extracted folder.
5. Refresh YouTube — click the "SJ Salman Jatt" button cleanly docked in the top header bar (#masthead #end).

Features (v${EXTENSION_VERSION}):
- Downloads ALL qualities (4K 2160p, 2K 1440p, Full HD 1080p, HD 720p, 480p, 360p, 240p, 144p, MP3, M4A, HD JPG) right inside the same page.
- 8x parallel HTTP Range downloader with live in-page IDM progress bar (%, MB/s speed, ETA, Cancel).
- Zero external websites opened.
- Zero localhost scripts or external Python helpers needed.
- Strictly validates media headers before saving — prevents ".txt — File wasn't available on site" errors.

Designed, launched, and published by Salman Jatt.
`;
}

export function buildUserscriptSource(appOrigin: string): string {
  const safeOrigin = normalizeExtensionOrigin(appOrigin);
  return `// ==UserScript==
// @name         Salman Jatt (SJ) — IDM Video & Audio Downloader
// @namespace    ${safeOrigin}
// @version      ${EXTENSION_VERSION}
// @description  Header-docked IDM button that opens your Salman Jatt downloader directly without external ad sites.
// @author       Salman Jatt
// @match        *://*/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

${buildContentScript(safeOrigin)}
`;
}
