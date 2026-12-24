/**
 * Shared Manifest V3 Chrome Extension (v4.1.0) source generators for Salman Jatt (SJ).
 * - Zero HTTP 403 errors: NEVER fetches blocked Piped/Invidious/YouTube APIs inside content.js
 * - Clean header-docked "SJ Salman Jatt" button in YouTube's top header bar (#masthead #end)
 *   so the video player stays 100% unobstructed
 * - Instant dropdown menu with clean quality options:
 *   1080p MP4, 720p MP4, 480p MP4, 360p MP4, 320kbps MP3
 * - Clicking any option immediately opens your live Salman Jatt web app
 *   (defaulting to the origin where you downloaded the ZIP, editable in the popup as *.workers.dev)
 * - Zero external ad sites (NO savefrom.net, NO cobalt.tools) and zero localhost Python helpers
 */

export const EXTENSION_VERSION = '4.1.0';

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
      'Header-docked SJ Salman Jatt button on YouTube with instant 1080p MP4, 720p MP4, 480p MP4, 360p MP4 & 320kbps MP3 options that open directly in your Salman Jatt web app.',
    permissions: ['storage', 'tabs', 'contextMenus'],
    host_permissions: [`${safeOrigin}/*`],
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
const EXT_VERSION = ${JSON.stringify(EXTENSION_VERSION)};

function normalizeAppOrigin(raw) {
  const candidate = String(raw || '').trim();
  if (!candidate) return DEFAULT_APP_ORIGIN;
  const withScheme = /^https?:\\/\\//i.test(candidate) ? candidate : 'https://' + candidate;
  try {
    const u = new URL(withScheme);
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

function buildAppTargetUrl(appOrigin, rawUrl, mode, quality) {
  const cleanUrl = String(rawUrl || '').trim();
  if (!/^https?:\\/\\//i.test(cleanUrl)) {
    return appOrigin;
  }
  const params = new URLSearchParams();
  params.set('url', cleanUrl);
  params.set('auto', '1');
  if (mode === 'video' || mode === 'audio' || mode === 'image' || mode === 'file') {
    params.set('mode', mode);
  }
  if (quality && /^[a-z0-9_]{2,20}$/i.test(String(quality))) {
    params.set('quality', String(quality));
  }
  return appOrigin + '/?' + params.toString();
}

function openInWebApp(rawUrl, mode, quality, done) {
  getConfiguredAppOrigin().then((appOrigin) => {
    const target = buildAppTargetUrl(appOrigin, rawUrl, mode, quality);
    chrome.tabs.create({ url: target }, () => {
      if (typeof done === 'function') done({ ok: true, target });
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

  if (msg.type === 'SJ_OPEN_APP') {
    openInWebApp(msg.url, msg.mode, msg.quality, sendResponse);
    return true;
  }

  return false;
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'salman-jatt-open-app',
      title: 'Download with Salman Jatt',
      contexts: ['page', 'link', 'video', 'audio'],
    });
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const raw = info.srcUrl || info.linkUrl || info.pageUrl || (tab && tab.url) || '';
  openInWebApp(raw, 'video', '1080p');
});
`;
}

export function buildContentScript(appOrigin: string): string {
  const safeOriginJson = JSON.stringify(normalizeExtensionOrigin(appOrigin));
  return `(() => {
  'use strict';
  const DEFAULT_APP_ORIGIN = ${safeOriginJson};
  const EXT_VERSION = ${JSON.stringify(EXTENSION_VERSION)};
  const WRAP_CLASS = 'sj-idm-wrap';
  const STYLE_ID = 'sj-idm-style';

  const QUALITY_OPTIONS = [
    { label: '1080p MP4', meta: 'Full HD', mode: 'video', quality: '1080p' },
    { label: '720p MP4', meta: 'HD', mode: 'video', quality: '720p' },
    { label: '480p MP4', meta: 'SD', mode: 'video', quality: '480p' },
    { label: '360p MP4', meta: 'Data Saver', mode: 'video', quality: '360p' },
    { label: '320kbps MP3', meta: 'Audio', mode: 'audio', quality: 'audio_320' },
  ];

  let configuredAppOrigin = DEFAULT_APP_ORIGIN;

  function normalizeOrigin(raw) {
    const candidate = String(raw || '').trim();
    if (!candidate) return DEFAULT_APP_ORIGIN;
    const withScheme = /^https?:\\/\\//i.test(candidate) ? candidate : 'https://' + candidate;
    try {
      const u = new URL(withScheme);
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

  function buildTargetUrl(pageUrl, mode, quality) {
    const cleanUrl = String(pageUrl || location.href || '').trim();
    if (!/^https?:\\/\\//i.test(cleanUrl)) return configuredAppOrigin;
    const params = new URLSearchParams();
    params.set('url', cleanUrl);
    params.set('auto', '1');
    if (mode) params.set('mode', mode);
    if (quality) params.set('quality', quality);
    return configuredAppOrigin + '/?' + params.toString();
  }

  function openInSalmanJattApp(opt) {
    const pageUrl = location.href;
    const fallbackUrl = buildTargetUrl(pageUrl, opt.mode, opt.quality);
    if (wrap) wrap.classList.remove('open');

    try {
      if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
        chrome.runtime.sendMessage(
          { type: 'SJ_OPEN_APP', url: pageUrl, mode: opt.mode, quality: opt.quality },
          () => {
            if (chrome.runtime.lastError) {
              window.open(fallbackUrl, '_blank', 'noopener,noreferrer');
            }
          }
        );
        return;
      }
    } catch {}

    window.open(fallbackUrl, '_blank', 'noopener,noreferrer');
  }

  // Bridge responder for the Salman Jatt web app itself
  window.addEventListener('message', (event) => {
    if (event.source !== window || !event.data) return;
    if (
      (location.origin === DEFAULT_APP_ORIGIN || location.origin === configuredAppOrigin) &&
      event.data.source === 'salman-jatt-app' &&
      event.data.type === 'PING'
    ) {
      window.postMessage(
        { source: 'salman-jatt-ext', requestId: event.data.requestId, ok: true, version: EXT_VERSION },
        location.origin
      );
    }
  });

  if (location.origin === DEFAULT_APP_ORIGIN || location.origin === configuredAppOrigin) {
    window.postMessage({ source: 'salman-jatt-ext', type: 'READY', version: EXT_VERSION }, location.origin);
    return;
  }

  function isYouTubePage() {
    return /youtube\\.com|youtu\\.be/i.test(location.hostname);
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
        min-width: 225px;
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
        padding: 6px 9px 4px;
        font-size: 10px;
        font-weight: 700;
        letter-spacing: 0.05em;
        color: #94a3b8;
        text-transform: uppercase;
      }
      .\${WRAP_CLASS} .sj-item {
        width: 100%;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        border: 0;
        border-radius: 6px;
        background: transparent;
        color: #f1f5f9;
        font-size: 12.5px;
        font-weight: 500;
        padding: 8px 10px;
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
    \`;
    (document.head || document.documentElement).appendChild(style);
  }

  let wrap = null;
  let hideTimer = null;
  const IS_YOUTUBE = isYouTubePage();

  function buildMenuItems(menuEl) {
    menuEl.innerHTML = '';
    const heading = document.createElement('div');
    heading.className = 'sj-menu-title';
    heading.textContent = 'Download via Salman Jatt';
    menuEl.appendChild(heading);

    for (const opt of QUALITY_OPTIONS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sj-item';

      const labelEl = document.createElement('span');
      labelEl.textContent = opt.label;

      const metaEl = document.createElement('span');
      metaEl.className = 'meta';
      metaEl.textContent = opt.meta;

      btn.appendChild(labelEl);
      btn.appendChild(metaEl);
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        openInSalmanJattApp(opt);
      });
      menuEl.appendChild(btn);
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
    bar.innerHTML =
      '<span class="sj-badge">SJ</span><span>Salman Jatt</span>' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" style="width:12px;height:12px;opacity:0.8"><path d="m6 9 6 6 6-6"/></svg>';

    const menuEl = document.createElement('div');
    menuEl.className = 'sj-menu';
    buildMenuItems(menuEl);

    bar.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (hideTimer) clearTimeout(hideTimer);
      wrap.classList.toggle('open');
    });

    document.addEventListener('click', (e) => {
      if (wrap && !wrap.contains(e.target)) wrap.classList.remove('open');
    });

    wrap.appendChild(bar);
    wrap.appendChild(menuEl);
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
    if (el.classList.contains('sj-docked')) {
      el.classList.remove('sj-docked');
      document.body.appendChild(el);
    }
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
      if (wrap && !wrap.classList.contains('open') && !wrap.classList.contains('sj-docked')) {
        wrap.style.opacity = '0';
        wrap.style.pointerEvents = 'none';
      }
    }, 1200);
  }

  function attachVideo(v) {
    if (v.__sjAttached) return;
    v.__sjAttached = true;
    const show = () => {
      if (hideTimer) clearTimeout(hideTimer);
      positionOutsideVideo(v);
    };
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
  <title>Salman Jatt (SJ)</title>
  <style>
    body { margin: 0; width: 300px; padding: 14px; background: #0b0f17; color: #f8fafc; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
    h1 { display: flex; align-items: center; gap: 8px; font-size: 14.5px; margin: 0 0 3px; }
    .badge { display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; border-radius: 6px; background: #2563eb; color: #fff; font-size: 10.5px; font-weight: 800; }
    p { font-size: 11px; color: #94a3b8; margin: 0 0 10px; line-height: 1.35; }
    .list { display: flex; flex-direction: column; gap: 5px; }
    .btn { width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 8px; border: 1px solid #1e293b; border-radius: 7px; background: #111827; color: #f1f5f9; padding: 8px 11px; font-size: 12.5px; font-weight: 500; cursor: pointer; text-align: left; }
    .btn:hover { background: #2563eb; border-color: #60a5fa; color: #fff; }
    .meta { font-family: ui-monospace, monospace; font-size: 10px; color: #93c5fd; white-space: nowrap; }
    .btn:hover .meta { color: #dbeafe; }
    .cfg { margin-top: 12px; padding-top: 10px; border-top: 1px solid #1e293b; }
    label { display: block; font-size: 10px; color: #94a3b8; margin-bottom: 4px; }
    .row { display: flex; gap: 6px; }
    input { flex: 1; min-width: 0; box-sizing: border-box; padding: 6px 8px; border-radius: 6px; border: 1px solid #334155; background: #111827; color: #f1f5f9; font-size: 11px; }
    .save { border: 1px solid #2563eb; background: #2563eb; color: #fff; border-radius: 6px; padding: 0 10px; font-size: 11px; font-weight: 600; cursor: pointer; }
    .save:hover { background: #1d4ed8; }
    .saved { font-size: 10px; color: #86efac; margin-top: 4px; min-height: 13px; }
  </style>
</head>
<body>
  <h1><span class="badge">SJ</span>Salman Jatt</h1>
  <p>Select a quality to open this video directly in your live Salman Jatt web app.</p>
  <div id="qualityList" class="list"></div>
  <div class="cfg">
    <label for="appOriginInput">Live Web App URL (editable)</label>
    <div class="row">
      <input id="appOriginInput" type="url" placeholder="https://your-app.workers.dev" />
      <button id="saveBtn" type="button" class="save">Save</button>
    </div>
    <div id="savedMsg" class="saved"></div>
  </div>
  <script src="popup.js"></script>
</body>
</html>
`;
}

export function buildPopupJs(appOrigin: string): string {
  const safeOrigin = normalizeExtensionOrigin(appOrigin);
  return `const DEFAULT_APP_ORIGIN = ${JSON.stringify(safeOrigin)};
const QUALITY_OPTIONS = [
  { label: '1080p MP4', meta: 'Full HD', mode: 'video', quality: '1080p' },
  { label: '720p MP4', meta: 'HD', mode: 'video', quality: '720p' },
  { label: '480p MP4', meta: 'SD', mode: 'video', quality: '480p' },
  { label: '360p MP4', meta: 'Data Saver', mode: 'video', quality: '360p' },
  { label: '320kbps MP3', meta: 'Audio', mode: 'audio', quality: 'audio_320' },
];

const qualityList = document.getElementById('qualityList');
const appOriginInput = document.getElementById('appOriginInput');
const saveBtn = document.getElementById('saveBtn');
const savedMsg = document.getElementById('savedMsg');

function normalizeOrigin(raw) {
  const s = String(raw || '').trim();
  if (!s) return DEFAULT_APP_ORIGIN;
  const withScheme = /^https?:\\/\\//i.test(s) ? s : 'https://' + s;
  try {
    const u = new URL(withScheme);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return DEFAULT_APP_ORIGIN;
    return u.origin;
  } catch {
    return DEFAULT_APP_ORIGIN;
  }
}

function saveOrigin(showNotice) {
  if (!appOriginInput) return DEFAULT_APP_ORIGIN;
  const clean = normalizeOrigin(appOriginInput.value);
  appOriginInput.value = clean;
  chrome.storage.local.set({ sjAppOrigin: clean }, () => {
    if (showNotice && savedMsg) {
      savedMsg.textContent = 'Saved: ' + clean;
      setTimeout(() => {
        if (savedMsg) savedMsg.textContent = '';
      }, 2200);
    }
  });
  return clean;
}

if (appOriginInput) {
  chrome.storage.local.get(['sjAppOrigin'], (res) => {
    appOriginInput.value = normalizeOrigin(res && res.sjAppOrigin);
  });
  appOriginInput.addEventListener('change', () => saveOrigin(true));
  appOriginInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') saveOrigin(true);
  });
}

if (saveBtn) {
  saveBtn.addEventListener('click', () => saveOrigin(true));
}

function openSelectedQuality(opt) {
  saveOrigin(false);
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tabUrl = tabs && tabs[0] && tabs[0].url ? tabs[0].url : '';
    chrome.runtime.sendMessage({
      type: 'SJ_OPEN_APP',
      url: /^https?:\\/\\//i.test(tabUrl) ? tabUrl : '',
      mode: opt.mode,
      quality: opt.quality,
    });
    window.close();
  });
}

if (qualityList) {
  for (const opt of QUALITY_OPTIONS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn';

    const labelEl = document.createElement('span');
    labelEl.textContent = opt.label;

    const metaEl = document.createElement('span');
    metaEl.className = 'meta';
    metaEl.textContent = opt.meta;

    btn.appendChild(labelEl);
    btn.appendChild(metaEl);
    btn.addEventListener('click', () => openSelectedQuality(opt));
    qualityList.appendChild(btn);
  }
}
`;
}

export function buildReadme(appOrigin: string): string {
  const safeOrigin = normalizeExtensionOrigin(appOrigin);
  const header = `Salman Jatt (SJ) — Chrome Extension v${EXTENSION_VERSION}`;
  return `${header}
${'='.repeat(header.length)}

Default Live Web App URL: ${safeOrigin}

HOW TO INSTALL / UPDATE:
1. Extract this ZIP folder anywhere on your PC (right-click -> Extract All).
2. Open chrome://extensions (or edge://extensions / brave://extensions).
3. Turn ON "Developer mode" (top right).
4. Remove any OLD Salman Jatt extension, then click "Load unpacked" and select THIS extracted folder.
5. Refresh YouTube — click the "SJ Salman Jatt" button cleanly docked in the top header bar (#masthead #end).

Features (v${EXTENSION_VERSION}):
- Clean instant dropdown: 1080p MP4, 720p MP4, 480p MP4, 360p MP4, 320kbps MP3.
- Clicking any option immediately opens your live Salman Jatt web app in a new tab with the link and quality pre-selected.
- Editable Live Web App URL right inside the extension popup (supports your *.workers.dev domain).
- Zero HTTP 403 errors (never calls blocked Piped/Invidious APIs inside YouTube).
- Zero external ad sites and zero localhost Python helpers needed.

Designed, launched, and published by Salman Jatt.
`;
}

export function buildUserscriptSource(appOrigin: string): string {
  const safeOrigin = normalizeExtensionOrigin(appOrigin);
  return `// ==UserScript==
// @name         Salman Jatt (SJ) — Video & Audio Downloader
// @namespace    ${safeOrigin}
// @version      ${EXTENSION_VERSION}
// @description  Header-docked SJ Salman Jatt button with instant 1080p/720p/480p/360p MP4 & 320kbps MP3 options opening directly in your Salman Jatt web app.
// @author       Salman Jatt
// @match        *://*/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

${buildContentScript(safeOrigin)}
`;
}
