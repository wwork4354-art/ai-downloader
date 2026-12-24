/**
 * Shared Manifest V3 Chrome Extension (v3.1.0) source generators for Salman Jatt (SJ).
 * Pure string builders with zero browser/Node globals so both the web app ZIP builder
 * and the Express /api/integration/* routes emit identical, up-to-date extension code.
 *
 * Strictly:
 * - Zero localhost / 127.0.0.1:8765 / Python script calls
 * - Zero SaveFrom / ad-heavy pop-up sites
 * - Zero broken /api/mux or .txt downloads
 * - YouTube 1080p / 4K opens open-source ad-free https://cobalt.tools/ directly
 * - Other qualities & sites open the live Salman Jatt web app (e.g., https://*.workers.dev)
 */

export const EXTENSION_VERSION = '3.1.0';
export const COBALT_URL = 'https://cobalt.tools/';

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
    name: 'Salman Jatt (SJ) — Video & Audio Downloader',
    version: EXTENSION_VERSION,
    description:
      'Header-docked YouTube button and 1-click downloader. Opens your live Salman Jatt web app (or ad-free cobalt.tools for YouTube 1080p/4K) with zero local scripts or pop-up ads.',
    permissions: ['downloads', 'contextMenus', 'activeTab', 'storage', 'tabs'],
    host_permissions: [
      'https://*.ytimg.com/*',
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
  return `const DEFAULT_APP_ORIGIN = ${JSON.stringify(safeOrigin)};
const COBALT_URL = ${JSON.stringify(COBALT_URL)};
const EXT_VERSION = ${JSON.stringify(EXTENSION_VERSION)};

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
  return cleaned || fallback || 'Salman-Jatt-Media';
}

function isYouTubeUrl(rawUrl) {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return host === 'youtu.be' || host.endsWith('.youtu.be') || host.includes('youtube.com');
  } catch {
    return /youtube\\.com|youtu\\.be/i.test(String(rawUrl || ''));
  }
}

function buildTargetTabUrl(appOrigin, rawUrl, mode, quality, lang) {
  const q = String(quality || '').toLowerCase();
  if (
    mode === 'cobalt' ||
    (isYouTubeUrl(rawUrl) && mode === 'video' && (q === '2160p' || q === '1080p' || q === '4k'))
  ) {
    return COBALT_URL;
  }
  if (!/^https?:\\/\\//i.test(String(rawUrl || ''))) {
    return appOrigin;
  }
  const params = new URLSearchParams();
  params.set('url', rawUrl);
  params.set('auto', '1');
  if (mode) params.set('mode', mode);
  if (quality) params.set('quality', quality);
  if (lang) params.set('lang', lang);
  return appOrigin + '/?' + params.toString();
}

function openTab(url) {
  return new Promise((resolve) => {
    try {
      chrome.tabs.create({ url }, (tab) => {
        if (chrome.runtime.lastError) {
          resolve({ ok: false, message: chrome.runtime.lastError.message || 'Could not open tab.' });
        } else {
          resolve({ ok: true, tabId: tab && tab.id, url });
        }
      });
    } catch (err) {
      resolve({ ok: false, message: (err && err.message) || 'Could not open tab.' });
    }
  });
}

function startSafeDownload(url, filename) {
  return new Promise((resolve) => {
    if (!/^https?:\\/\\//i.test(String(url || ''))) {
      resolve({ ok: false, message: 'Invalid download URL.' });
      return;
    }
    const opts = { url, conflictAction: 'uniquify', saveAs: false };
    if (filename) opts.filename = filename;
    chrome.downloads.download(opts, (downloadId) => {
      if (chrome.runtime.lastError || typeof downloadId !== 'number') {
        resolve({
          ok: false,
          message: (chrome.runtime.lastError && chrome.runtime.lastError.message) || 'Download unavailable.',
        });
      } else {
        resolve({ ok: true, downloadId });
      }
    });
  });
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || typeof msg !== 'object') return false;

  if (msg.type === 'SJ_PING') {
    getConfiguredAppOrigin().then((appOrigin) => {
      sendResponse({ ok: true, version: EXT_VERSION, appOrigin });
    });
    return true;
  }

  if (msg.type === 'SJ_OPEN_TARGET') {
    getConfiguredAppOrigin().then((appOrigin) => {
      const target = buildTargetTabUrl(
        appOrigin,
        String(msg.url || '').trim(),
        String(msg.mode || 'video'),
        String(msg.quality || ''),
        String(msg.lang || '')
      );
      openTab(target).then(sendResponse);
    });
    return true;
  }

  if (msg.type === 'SJ_DOWNLOAD_THUMB') {
    const imgUrl = String(msg.url || '').trim();
    const title = sanitizeName(msg.title, 'Salman-Jatt-Thumbnail');
    if (!/^https?:\\/\\//i.test(imgUrl)) {
      sendResponse({ ok: false, message: 'Invalid image URL.' });
      return false;
    }
    startSafeDownload(imgUrl, title + '.jpg').then((res) => {
      if (res.ok) {
        sendResponse(res);
      } else {
        // Never leave a broken .txt error — open the real image directly in a new tab
        openTab(imgUrl).then(() => sendResponse({ ok: true, openedTab: true }));
      }
    });
    return true;
  }

  if (msg.type === 'SJ_DIRECT_DOWNLOAD') {
    const rawUrl = String(msg.url || '').trim();
    if (!/^https?:\\/\\//i.test(rawUrl)) {
      sendResponse({ ok: false, message: 'Invalid URL.' });
      return false;
    }
    // Only direct-download genuine binary/media extensions, never error/HTML/txt pages
    let pathLower = '';
    try {
      pathLower = new URL(rawUrl).pathname.toLowerCase();
    } catch {}
    const allowedExt = /\\.(exe|msi|apk|xapk|zip|rar|7z|iso|dmg|pkg|deb|rpm|appimage|tar|gz|bz2|xz|pdf|docx?|xlsx?|pptx?|epub|torrent|mp4|mkv|webm|mov|avi|mp3|m4a|flac|wav|jpg|jpeg|png|webp|gif)$/i;
    if (!allowedExt.test(pathLower) && msg.mode !== 'image') {
      getConfiguredAppOrigin().then((appOrigin) => {
        openTab(buildTargetTabUrl(appOrigin, rawUrl, 'video', '', '')).then(sendResponse);
      });
      return true;
    }
    const title = sanitizeName(msg.title, 'Salman-Jatt-File');
    const extMatch = pathLower.match(/\\.([a-z0-9]{2,6})$/i);
    const ext = msg.mode === 'image' ? 'jpg' : (extMatch ? extMatch[1] : '');
    startSafeDownload(rawUrl, ext ? title + '.' + ext : undefined).then(sendResponse);
    return true;
  }

  return false;
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'salman-jatt-app',
      title: 'Download with Salman Jatt Web App',
      contexts: ['page', 'link', 'video', 'audio', 'image'],
    });
    chrome.contextMenus.create({
      id: 'salman-jatt-cobalt',
      title: 'Download 1080p/4K via Cobalt.tools (No Ads)',
      contexts: ['page', 'link', 'video'],
    });
    chrome.contextMenus.create({
      id: 'salman-jatt-audio',
      title: 'Extract MP3 Audio in Salman Jatt',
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
  const raw = info.srcUrl || info.linkUrl || info.pageUrl || (tab && tab.url) || '';
  if (!/^https?:\\/\\//i.test(raw)) return;
  if (info.menuItemId === 'salman-jatt-cobalt') {
    await openTab(COBALT_URL);
    return;
  }
  const appOrigin = await getConfiguredAppOrigin();
  if (info.menuItemId === 'salman-jatt-dub') {
    await openTab(buildTargetTabUrl(appOrigin, raw, 'dub', '', 'en-US'));
    return;
  }
  if (info.menuItemId === 'salman-jatt-audio') {
    await openTab(buildTargetTabUrl(appOrigin, raw, 'audio', 'audio_320', ''));
    return;
  }
  await openTab(buildTargetTabUrl(appOrigin, raw, 'video', '720p', ''));
});
`;
}

export function buildContentScript(appOrigin: string): string {
  const safeOriginJson = JSON.stringify(normalizeExtensionOrigin(appOrigin));
  return `(() => {
  'use strict';
  const DEFAULT_APP_ORIGIN = ${safeOriginJson};
  const COBALT_URL = ${JSON.stringify(COBALT_URL)};
  const WRAP_CLASS = 'sj-idm-wrap';
  const STYLE_ID = 'sj-idm-style';

  let configuredAppOrigin = DEFAULT_APP_ORIGIN;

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
          if (changes.sjAppOrigin) {
            configuredAppOrigin = normalizeOrigin(changes.sjAppOrigin.newValue);
          }
        });
      }
    }
  } catch {}

  // Never render floating UI on the Salman Jatt web app itself
  if (location.origin === DEFAULT_APP_ORIGIN || location.origin === configuredAppOrigin) {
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
      .\${WRAP_CLASS} .sj-menu {
        margin-top: 6px;
        min-width: 264px;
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

  function isYouTubePage() {
    return /youtube\\.com|youtu\\.be/i.test(location.hostname);
  }

  function copyLinkSilently(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).catch(() => {});
      }
    } catch {}
  }

  let statusEl = null;
  let statusTimer = null;

  function showStatus(text) {
    if (!statusEl) return;
    if (statusTimer) clearTimeout(statusTimer);
    statusEl.className = 'sj-status show';
    const msg = statusEl.querySelector('.msg');
    if (msg) msg.textContent = text;
    statusTimer = setTimeout(() => {
      if (statusEl) statusEl.classList.remove('show');
    }, 3000);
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
      if (/\\/(reel|reels|p|tv)\\//i.test(location.pathname)) return location.href;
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

  function openTarget(url, mode, quality, lang) {
    const useCobalt =
      mode === 'cobalt' ||
      (isYouTubePage() && mode === 'video' && (quality === '2160p' || quality === '1080p'));
    if (useCobalt) {
      copyLinkSilently(url);
      showStatus('Opening Cobalt.tools (link copied)…');
    } else {
      showStatus('Opening Salman Jatt Web App…');
    }

    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
      chrome.runtime.sendMessage(
        { type: 'SJ_OPEN_TARGET', url, mode, quality, lang },
        () => {
          if (chrome.runtime.lastError) {
            const fallback = useCobalt
              ? COBALT_URL
              : configuredAppOrigin + '/?url=' + encodeURIComponent(url) + '&auto=1' + (mode ? '&mode=' + encodeURIComponent(mode) : '') + (quality ? '&quality=' + encodeURIComponent(quality) : '') + (lang ? '&lang=' + encodeURIComponent(lang) : '');
            window.open(fallback, '_blank', 'noopener,noreferrer');
          }
        }
      );
      return;
    }
    const target = useCobalt
      ? COBALT_URL
      : configuredAppOrigin + '/?url=' + encodeURIComponent(url) + '&auto=1' + (mode ? '&mode=' + encodeURIComponent(mode) : '') + (quality ? '&quality=' + encodeURIComponent(quality) : '') + (lang ? '&lang=' + encodeURIComponent(lang) : '');
    window.open(target, '_blank', 'noopener,noreferrer');
  }

  function saveThumbnail(url) {
    const ytId = extractYouTubeId(url);
    const imgUrl = ytId ? 'https://i.ytimg.com/vi/' + ytId + '/maxresdefault.jpg' : url;
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
      showStatus('Saving HD thumbnail…');
      chrome.runtime.sendMessage(
        { type: 'SJ_DOWNLOAD_THUMB', url: imgUrl, title: cleanTitle() },
        (res) => {
          if (res && res.openedTab) showStatus('Opened thumbnail image');
          else if (res && res.ok) showStatus('Thumbnail saved to Downloads!');
          else window.open(imgUrl, '_blank', 'noopener,noreferrer');
        }
      );
    } else {
      window.open(imgUrl, '_blank', 'noopener,noreferrer');
    }
  }

  const MENU_GROUPS = [
    {
      title: 'Video Download',
      items: [
        { label: '4K Ultra HD', meta: 'Cobalt · No Ads', mode: 'video', quality: '2160p' },
        { label: 'Full HD 1080p', meta: 'Cobalt · No Ads', mode: 'video', quality: '1080p' },
        { label: 'HD 720p', meta: 'Salman Jatt App', mode: 'video', quality: '720p' },
        { label: 'Standard 480p', meta: 'Salman Jatt App', mode: 'video', quality: '480p' },
        { label: 'Data Saver 360p', meta: 'Salman Jatt App', mode: 'video', quality: '360p' },
      ],
    },
    {
      title: 'Audio Download',
      items: [
        { label: 'High Audio MP3', meta: '320kbps', mode: 'audio', quality: 'audio_320' },
        { label: 'Standard Audio MP3', meta: '128kbps', mode: 'audio', quality: 'audio_128' },
      ],
    },
    {
      title: 'More',
      items: [
        { label: 'Cover Thumbnail', meta: 'HD JPG', mode: 'image', quality: 'image_orig' },
        { label: 'Listen in English', meta: 'Dub Studio', mode: 'dub', quality: '', lang: 'en-US' },
        { label: 'Listen in Any Language', meta: '18+ Langs', mode: 'dub', quality: '', lang: 'ur-PK' },
      ],
    },
  ];

  let activeVideo = null;
  let wrap = null;
  let hideTimer = null;

  const IS_YOUTUBE = isYouTubePage();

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

    const menu = document.createElement('div');
    menu.className = 'sj-menu';

    MENU_GROUPS.forEach((group, gIdx) => {
      if (gIdx > 0) {
        const sep = document.createElement('div');
        sep.className = 'sj-menu-sep';
        menu.appendChild(sep);
      }
      const heading = document.createElement('div');
      heading.className = 'sj-menu-title';
      heading.textContent = group.title;
      menu.appendChild(heading);

      for (const opt of group.items) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'sj-item';
        const lSpan = document.createElement('span');
        lSpan.textContent = opt.label;
        const mSpan = document.createElement('span');
        mSpan.className = 'meta';
        mSpan.textContent = opt.meta;
        btn.appendChild(lSpan);
        btn.appendChild(mSpan);
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          const url = activeVideo ? resolveTargetUrl(activeVideo) : location.href;
          wrap.classList.remove('open');
          if (opt.mode === 'image') {
            saveThumbnail(url);
          } else {
            openTarget(url, opt.mode, opt.quality, opt.lang || '');
          }
        });
        menu.appendChild(btn);
      }
    });

    bar.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (hideTimer) clearTimeout(hideTimer);
      wrap.classList.toggle('open');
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
    wrap.appendChild(menu);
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
    label.field { display: block; font-size: 10.5px; color: #94a3b8; margin-bottom: 4px; }
    select, input[type="url"] {
      width: 100%;
      box-sizing: border-box;
      margin-bottom: 9px;
      padding: 7px 8px;
      border-radius: 7px;
      border: 1px solid #334155;
      background: #111827;
      color: #f1f5f9;
      font-size: 12px;
    }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 7px; }
    button {
      border: 0;
      border-radius: 8px;
      padding: 9px 10px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    button:disabled { opacity: 0.45; cursor: not-allowed; }
    button.primary { background: #2563eb; color: #fff; grid-column: span 2; }
    button.primary:hover:not(:disabled) { background: #1d4ed8; }
    button.cobalt { background: #0f172a; color: #93c5fd; border: 1px solid #2563eb; grid-column: span 2; }
    button.cobalt:hover:not(:disabled) { background: #1e3a8a; color: #fff; }
    button.sec { background: #1e293b; color: #f1f5f9; border: 1px solid #334155; }
    button.sec:hover:not(:disabled) { background: #334155; }
    .status {
      font-size: 11px;
      color: #86efac;
      margin-top: 8px;
      min-height: 14px;
    }
  </style>
</head>
<body>
  <h1><span class="badge">SJ</span>Salman Jatt</h1>
  <p>Zero local scripts &amp; zero pop-up ads. Opens your live web app or ad-free cobalt.tools.</p>
  <div id="urlBox" class="url">Detecting current tab…</div>

  <label class="field" for="qualitySelect">Quality</label>
  <select id="qualitySelect">
    <option value="video|2160p">4K Ultra HD (Cobalt.tools — No Ads)</option>
    <option value="video|1080p" selected>Full HD 1080p (Cobalt.tools — No Ads)</option>
    <option value="video|720p">HD 720p MP4 (Salman Jatt App)</option>
    <option value="video|480p">Standard 480p MP4 (Salman Jatt App)</option>
    <option value="video|360p">Data Saver 360p MP4 (Salman Jatt App)</option>
    <option value="audio|audio_320">High Audio 320kbps MP3</option>
    <option value="audio|audio_128">Standard Audio 128kbps MP3</option>
  </select>

  <div class="grid">
    <button id="btnDownload" class="primary" type="button">Open &amp; Download</button>
    <button id="btnCobalt" class="cobalt" type="button">Open Cobalt.tools (1080p / 4K)</button>
    <button id="btnMp3" class="sec" type="button">MP3 Audio</button>
    <button id="btnThumb" class="sec" type="button">HD Thumbnail</button>
    <button id="btnDub" class="sec" type="button" style="grid-column: span 2;">Listen in English / Any Language</button>
  </div>

  <div style="margin-top:10px;padding-top:9px;border-top:1px solid #1f2937;">
    <label class="field" for="appOriginInput">Live Web App URL (e.g., https://your-app.workers.dev)</label>
    <input id="appOriginInput" type="url" placeholder="https://your-app.workers.dev" />
  </div>
  <div id="statusBox" class="status"></div>
  <script src="popup.js"></script>
</body>
</html>
`;
}

export function buildPopupJs(appOrigin: string): string {
  const safeOrigin = normalizeExtensionOrigin(appOrigin);
  return `const DEFAULT_APP_ORIGIN = ${JSON.stringify(safeOrigin)};
const COBALT_URL = ${JSON.stringify(COBALT_URL)};

const urlBox = document.getElementById('urlBox');
const qualitySelect = document.getElementById('qualitySelect');
const btnDownload = document.getElementById('btnDownload');
const btnCobalt = document.getElementById('btnCobalt');
const btnMp3 = document.getElementById('btnMp3');
const btnThumb = document.getElementById('btnThumb');
const btnDub = document.getElementById('btnDub');
const appOriginInput = document.getElementById('appOriginInput');
const statusBox = document.getElementById('statusBox');

let currentUrl = '';
let currentTitle = 'Salman-Jatt-Media';

function setStatus(text) {
  if (statusBox) statusBox.textContent = text || '';
}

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

if (appOriginInput) {
  chrome.storage.local.get(['sjAppOrigin'], (res) => {
    appOriginInput.value = normalizeOrigin(res && res.sjAppOrigin);
  });
  appOriginInput.addEventListener('change', () => {
    const clean = normalizeOrigin(appOriginInput.value);
    appOriginInput.value = clean;
    chrome.storage.local.set({ sjAppOrigin: clean }, () => {
      setStatus('Saved web app URL: ' + clean);
    });
  });
}

function copySilently(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
  } catch {}
}

function openTarget(mode, quality, lang) {
  if (!/^https?:\\/\\//i.test(currentUrl)) return;
  const isYt = Boolean(extractYouTubeId(currentUrl));
  if (mode === 'cobalt' || (isYt && mode === 'video' && (quality === '2160p' || quality === '1080p'))) {
    copySilently(currentUrl);
    setStatus('Opened cobalt.tools (link copied to clipboard).');
  } else {
    setStatus('Opened Salman Jatt web app.');
  }
  chrome.runtime.sendMessage({
    type: 'SJ_OPEN_TARGET',
    url: currentUrl,
    mode,
    quality: quality || '',
    lang: lang || '',
  });
}

chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
  const tab = tabs && tabs[0];
  currentUrl = (tab && tab.url) || '';
  currentTitle = ((tab && tab.title) || 'Salman-Jatt-Media').replace(/\\s*-\\s*YouTube$/i, '').trim();
  const valid = /^https?:\\/\\//i.test(currentUrl);
  urlBox.textContent = valid ? currentUrl : 'Open a YouTube, video, or song webpage first.';
  btnDownload.disabled = !valid;
  btnCobalt.disabled = !valid;
  btnMp3.disabled = !valid;
  btnThumb.disabled = !valid;
  btnDub.disabled = !valid;
  qualitySelect.disabled = !valid;
});

btnDownload.addEventListener('click', () => {
  const parts = String(qualitySelect.value || 'video|1080p').split('|');
  openTarget(parts[0] || 'video', parts[1] || '1080p', '');
});
btnCobalt.addEventListener('click', () => openTarget('cobalt', '1080p', ''));
btnMp3.addEventListener('click', () => openTarget('audio', 'audio_320', ''));
btnDub.addEventListener('click', () => openTarget('dub', '', 'en-US'));
btnThumb.addEventListener('click', () => {
  if (!/^https?:\\/\\//i.test(currentUrl)) return;
  const ytId = extractYouTubeId(currentUrl);
  const imgUrl = ytId ? 'https://i.ytimg.com/vi/' + ytId + '/maxresdefault.jpg' : currentUrl;
  chrome.runtime.sendMessage(
    { type: 'SJ_DOWNLOAD_THUMB', url: imgUrl, title: currentTitle },
    (res) => setStatus(res && res.openedTab ? 'Opened HD thumbnail.' : res && res.ok ? 'Thumbnail saved!' : 'Opened image tab.')
  );
});
`;
}

export function buildReadme(appOrigin: string): string {
  const safeOrigin = normalizeExtensionOrigin(appOrigin);
  const header = `Salman Jatt (SJ) — Chrome Extension v${EXTENSION_VERSION}`;
  return `${header}
${'='.repeat(header.length)}

Default Salman Jatt Web App URL: ${safeOrigin}
(You can change it anytime inside the extension popup to your live https://*.workers.dev URL.)

HOW TO INSTALL / UPDATE:
1. Extract this ZIP folder anywhere on your PC (right-click -> Extract All).
2. Open chrome://extensions (or edge://extensions / brave://extensions).
3. Turn ON "Developer mode" (top right).
4. Remove any old Salman Jatt extension, then click "Load unpacked" and select THIS extracted folder.
5. Refresh YouTube — click the "SJ Salman Jatt" button cleanly docked in the top header bar (#masthead #end).

What happens when you click a quality:
- YouTube 4K / 1080p: opens open-source, ad-free https://cobalt.tools directly (link copied to clipboard).
- 720p, 480p, 360p, MP3, TikTok, Instagram, Facebook, X/Twitter, Reddit & LinkedIn:
  opens your live Salman Jatt web app with the URL pre-loaded.
- Zero localhost scripts, zero missing .txt errors, zero pop-up ads.

Designed, launched, and published by Salman Jatt.
`;
}

export function buildUserscriptSource(appOrigin: string): string {
  const safeOrigin = normalizeExtensionOrigin(appOrigin);
  return `// ==UserScript==
// @name         Salman Jatt (SJ) — Video & Audio Downloader
// @namespace    ${safeOrigin}
// @version      ${EXTENSION_VERSION}
// @description  Header-docked YouTube button that opens your live Salman Jatt web app (or ad-free cobalt.tools for YouTube 1080p/4K) with zero local scripts or pop-up ads.
// @author       Salman Jatt
// @match        *://*/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

${buildContentScript(safeOrigin)}
`;
}
