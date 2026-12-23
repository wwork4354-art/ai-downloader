import fs from 'node:fs';
import path from 'node:path';
import { buildZipBuffer, type ZipEntry } from './zip.ts';

export function normalizeAppOrigin(rawOrigin: string): string {
  try {
    const parsed = new URL(rawOrigin);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return 'http://localhost:3000';
    }
    return parsed.origin;
  } catch {
    return 'http://localhost:3000';
  }
}

function buildContentScript(appOrigin: string): string {
  const safeOriginJson = JSON.stringify(appOrigin);
  return `(() => {
  'use strict';
  const APP_ORIGIN = ${safeOriginJson};
  const WRAP_CLASS = 'ai-dl-idm-wrap';
  const STYLE_ID = 'ai-dl-idm-style';

  if (location.origin === APP_ORIGIN) return;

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
      .\${WRAP_CLASS} .ai-dl-bar {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        padding: 7px 12px;
        border-radius: 8px;
        border: 1px solid rgba(59, 130, 246, 0.72);
        background: rgba(11, 15, 23, 0.94);
        color: #f8fafc;
        font-size: 12px;
        font-weight: 600;
        line-height: 1;
        cursor: pointer;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.48);
        backdrop-filter: blur(8px);
        transition: background 140ms ease, border-color 140ms ease, transform 140ms ease;
      }
      .\${WRAP_CLASS} .ai-dl-bar:hover {
        background: #2563eb;
        border-color: #93c5fd;
        transform: translateY(-1px);
      }
      .\${WRAP_CLASS} .ai-dl-bar svg {
        width: 14px;
        height: 14px;
        flex-shrink: 0;
      }
      .\${WRAP_CLASS} .ai-dl-menu {
        margin-top: 6px;
        min-width: 216px;
        border-radius: 10px;
        border: 1px solid rgba(51, 65, 85, 0.9);
        background: rgba(15, 23, 42, 0.97);
        padding: 5px;
        box-shadow: 0 14px 36px rgba(0, 0, 0, 0.56);
        backdrop-filter: blur(12px);
        display: none;
      }
      .\${WRAP_CLASS}.sj-docked .ai-dl-menu {
        position: absolute;
        top: calc(100% + 6px);
        right: 0;
        margin-top: 0;
        z-index: 2147483647;
      }
      .\${WRAP_CLASS}.open .ai-dl-menu {
        display: block;
      }
      .\${WRAP_CLASS} .ai-dl-menu-title {
        padding: 5px 9px 4px;
        font-size: 10px;
        font-weight: 600;
        letter-spacing: 0.04em;
        color: #94a3b8;
        text-transform: uppercase;
      }
      .\${WRAP_CLASS} .ai-dl-item {
        width: 100%;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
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
      .\${WRAP_CLASS} .ai-dl-item:hover {
        background: rgba(37, 99, 235, 0.85);
        color: #ffffff;
      }
      .\${WRAP_CLASS} .ai-dl-item span.meta {
        font-family: ui-monospace, SFMono-Regular, monospace;
        font-size: 10px;
        color: #93c5fd;
      }
      .\${WRAP_CLASS} .ai-dl-item:hover span.meta {
        color: #dbeafe;
      }
    \`;
    (document.head || document.documentElement).appendChild(style);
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
            try {
              return new URL(href, location.href).toString();
            } catch {}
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
    if (/youtube\\.com|youtu\\.be/i.test(host)) {
      return location.href;
    }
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
    if (/facebook\\.com|fb\\.watch/i.test(host)) {
      const hit = video && findClosestLink(video, /\\/(reel|videos|watch)\\/|story_fbid=/i);
      if (hit) return hit;
    }
    if (/(twitter|x)\\.com/i.test(host)) {
      const article = video && video.closest ? video.closest('article') : null;
      const hit = article && findClosestLink(article, /\\/status\\/\\d+/i);
      if (hit) return hit;
      if (/\\/status\\/\\d+/i.test(location.pathname)) return location.href;
    }
    if (/reddit\\.com/i.test(host)) {
      const post = video && video.closest ? video.closest('shreddit-post, article') : null;
      const attrLink = post && post.getAttribute && post.getAttribute('permalink');
      if (attrLink) {
        try { return new URL(attrLink, location.href).toString(); } catch {}
      }
      const hit = post && findClosestLink(post, /\\/comments\\/[A-Za-z0-9]+/i);
      if (hit) return hit;
    }
    if (/linkedin\\.com/i.test(host)) {
      const hit = video && findClosestLink(video, /\\/(posts|feed\\/update)\\//i);
      if (hit) return hit;
    }
    const src = (video && (video.currentSrc || video.getAttribute('src'))) || '';
    if (/^https?:\\/\\//i.test(src) && !src.startsWith('blob:')) {
      return src;
    }
    return location.href;
  }

  function openInAiDownloader(url, mode, quality, lang, autostart) {
    let target = APP_ORIGIN + '/?url=' + encodeURIComponent(url) + '&auto=1';
    if (mode) target += '&mode=' + encodeURIComponent(mode);
    if (quality) target += '&quality=' + encodeURIComponent(quality);
    if (lang) target += '&lang=' + encodeURIComponent(lang);
    if (autostart !== false && mode !== 'dub') target += '&autostart=1';
    window.open(target, '_blank', 'noopener,noreferrer');
  }

  let activeVideo = null;
  let wrap = null;
  let hideTimer = null;

  const MENU_OPTIONS = [
    { label: 'Movie / Video 4K', meta: '2160p MP4', mode: 'video', quality: '2160p' },
    { label: 'Full HD Video', meta: '1080p MP4', mode: 'video', quality: '1080p' },
    { label: 'HD Video', meta: '720p MP4', mode: 'video', quality: '720p' },
    { label: 'Song / Audio MP3', meta: '320 kbps', mode: 'audio', quality: 'audio_320' },
    { label: 'Cover Thumbnail', meta: 'Image', mode: 'image', quality: 'image_orig' },
    { label: 'Listen in English', meta: 'Dub Audio', mode: 'dub', quality: '', lang: 'en-US' },
    { label: 'Listen in Any Language', meta: '18+ Langs', mode: 'dub', quality: '', lang: 'ur-PK' },
  ];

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
    bar.className = 'ai-dl-bar';
    bar.innerHTML =
      '<span style="display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;border-radius:4px;background:#2563eb;color:#fff;font-size:9px;font-weight:800;letter-spacing:-0.02em;flex-shrink:0;">SJ</span>' +
      '<span>Salman Jatt</span>' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="width:12px;height:12px;opacity:0.8"><path d="m6 9 6 6 6-6"/></svg>';

    const menu = document.createElement('div');
    menu.className = 'ai-dl-menu';

    const heading = document.createElement('div');
    heading.className = 'ai-dl-menu-title';
    heading.textContent = 'Download from this video';
    menu.appendChild(heading);

    for (const opt of MENU_OPTIONS) {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'ai-dl-item';
      const labelEl = document.createElement('span');
      labelEl.textContent = opt.label;
      const metaEl = document.createElement('span');
      metaEl.className = 'meta';
      metaEl.textContent = opt.meta;
      item.appendChild(labelEl);
      item.appendChild(metaEl);
      item.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const url = activeVideo ? resolveTargetUrl(activeVideo) : location.href;
        wrap.classList.remove('open');
        openInAiDownloader(url, opt.mode, opt.quality, opt.lang);
      });
      menu.appendChild(item);
    }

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
    if (IS_YOUTUBE && mountYouTubeHeaderBar()) {
      return true;
    }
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
    if (video.__aiDlAttached) return;
    video.__aiDlAttached = true;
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

  // Dock cleanly in YouTube's top header bar (#masthead #end) so the video stays 100% unobstructed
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
  window.addEventListener('yt-navigate-finish', () => setTimeout(checkYouTubePlayer, 300));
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

export function buildUserscript(appOrigin: string): string {
  const safeOrigin = normalizeAppOrigin(appOrigin);
  return `// ==UserScript==
// @name         Salman Jatt — IDM 1-Click Media Grabber
// @namespace    ${safeOrigin}
// @version      1.6.0
// @description  1-click IDM download menu for YouTube, TikTok, Instagram, Facebook, X/Twitter, Reddit & LinkedIn with 4K/1080p MP4, MP3 & autostart.
// @author       Salman Jatt
// @match        *://*/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

${buildContentScript(safeOrigin)}
`;
}

function buildExtensionEntries(safeOrigin: string): ZipEntry[] {

  const manifest = JSON.stringify(
    {
      manifest_version: 3,
      name: 'Salman Jatt — IDM 1-Click Media Grabber',
      version: '1.6.0',
      description:
        '1-click IDM downloader for YouTube, TikTok, Instagram, Facebook, X/Twitter, Reddit & LinkedIn. Unobstructed header bar + auto-start 4K/1080p MP4 & MP3.',
      permissions: ['contextMenus', 'activeTab', 'scripting'],
      background: {
        service_worker: 'background.js',
      },
      action: {
        default_title: 'Salman Jatt',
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
      icons: {
        192: 'icon-192.png',
      },
    },
    null,
    2
  );

  const backgroundJs = `const APP_ORIGIN = ${JSON.stringify(safeOrigin)};

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: 'salman-jatt-video',
    title: 'Download with Salman Jatt (4K / MP4)',
    contexts: ['page', 'link', 'video', 'audio', 'image'],
  });
  chrome.contextMenus.create({
    id: 'salman-jatt-audio',
    title: 'Download Song / Audio (MP3 320k)',
    contexts: ['page', 'link', 'video', 'audio'],
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const raw = info.srcUrl || info.linkUrl || info.pageUrl || (tab && tab.url) || '';
  if (!/^https?:\\/\\//i.test(raw)) return;
  const isAudio = info.menuItemId === 'salman-jatt-audio';
  const target =
    APP_ORIGIN +
    '/?url=' + encodeURIComponent(raw) +
    '&mode=' + (isAudio ? 'audio&quality=audio_320' : 'video&quality=2160p') +
    '&auto=1';
  chrome.tabs.create({ url: target });
});
`;

  const popupHtml = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    body {
      margin: 0;
      width: 272px;
      padding: 16px;
      background: #0b0f17;
      color: #f8fafc;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    h1 { font-size: 15px; margin: 0 0 4px; }
    p { font-size: 12px; color: #94a3b8; margin: 0 0 12px; line-height: 1.4; }
    .url {
      font-family: ui-monospace, monospace;
      font-size: 11px;
      color: #cbd5e1;
      background: #111827;
      border: 1px solid #1f2937;
      border-radius: 6px;
      padding: 8px;
      word-break: break-all;
      max-height: 50px;
      overflow: hidden;
      margin-bottom: 12px;
    }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    button {
      border: 0;
      border-radius: 8px;
      padding: 9px 10px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    button.primary { background: #2563eb; color: #fff; grid-column: span 2; }
    button.primary:hover { background: #1d4ed8; }
    button.secondary { background: #1e293b; color: #f1f5f9; border: 1px solid #334155; }
    button.secondary:hover { background: #334155; }
  </style>
</head>
<body>
  <h1 style="display:flex;align-items:center;gap:8px;"><span style="display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:6px;background:#2563eb;color:#fff;font-size:11px;font-weight:800;">SJ</span>Salman Jatt</h1>
  <p>Grab the playing song, movie, or image from this tab.</p>
  <div id="urlBox" class="url">Detecting current tab…</div>
  <div class="grid">
    <button id="btn4k" class="primary" type="button">Movie / Video (4K / 1080p)</button>
    <button id="btnMp3" class="secondary" type="button">Song (MP3)</button>
    <button id="btnImg" class="secondary" type="button">Thumbnail</button>
    <button id="btnDub" class="secondary" type="button" style="grid-column: span 2; border-color: #2563eb; color: #93c5fd;">Listen in English / Any Language</button>
  </div>
  <script src="popup.js"></script>
</body>
</html>
`;

  const popupJs = `const APP_ORIGIN = ${JSON.stringify(safeOrigin)};
const urlBox = document.getElementById('urlBox');
const btn4k = document.getElementById('btn4k');
const btnMp3 = document.getElementById('btnMp3');
const btnImg = document.getElementById('btnImg');
const btnDub = document.getElementById('btnDub');
let currentUrl = '';

function send(mode, quality, lang) {
  if (!/^https?:\\/\\//i.test(currentUrl)) return;
  let target =
    APP_ORIGIN +
    '/?url=' + encodeURIComponent(currentUrl) +
    '&mode=' + encodeURIComponent(mode) +
    '&auto=1';
  if (quality) target += '&quality=' + encodeURIComponent(quality);
  if (lang) target += '&lang=' + encodeURIComponent(lang);
  if (mode !== 'dub') target += '&autostart=1';
  chrome.tabs.create({ url: target });
}

chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
  const tab = tabs && tabs[0];
  currentUrl = (tab && tab.url) || '';
  const valid = /^https?:\\/\\//i.test(currentUrl);
  urlBox.textContent = valid ? currentUrl : 'Open a YouTube, video, or song webpage first.';
  btn4k.disabled = !valid;
  btnMp3.disabled = !valid;
  btnImg.disabled = !valid;
  btnDub.disabled = !valid;
});

btn4k.addEventListener('click', () => send('video', '2160p'));
btnMp3.addEventListener('click', () => send('audio', 'audio_320'));
btnImg.addEventListener('click', () => send('image', 'image_orig'));
btnDub.addEventListener('click', () => send('dub', '', 'en-US'));
`;

  const readme = `Salman Jatt Browser Extension (Chrome / Edge / Brave / Opera)
===============================================================

Configured Salman Jatt URL: ${safeOrigin}

Install in 3 easy steps:
1. Extract this ZIP folder anywhere on your computer.
2. Open your browser and go to:
   - Chrome: chrome://extensions
   - Edge:   edge://extensions
   - Brave:  brave://extensions
3. Turn ON "Developer mode" (top right), click "Load unpacked", and select this folder.

Whenever you play a song or movie on YouTube, Instagram, Facebook, Snapchat,
TikTok, Reddit, X / Twitter, LinkedIn, or any website, the floating
"SJ Salman Jatt" menu appears over the video so you can download:
- Movie / Video 4K (2160p MP4)
- Full HD Video (1080p MP4)
- HD Video (720p MP4)
- Song / Audio (MP3 320 kbps)
- Cover Thumbnail (Image)
- Listen in English / Any Language (18+ dubbed audio languages)
`;

  const entries: ZipEntry[] = [
    { name: 'manifest.json', content: manifest },
    { name: 'background.js', content: backgroundJs },
    { name: 'content.js', content: buildContentScript(safeOrigin) },
    { name: 'popup.html', content: popupHtml },
    { name: 'popup.js', content: popupJs },
    { name: 'README.txt', content: readme },
  ];

  const iconPath = path.resolve(process.cwd(), 'public', 'pwa-192x192.png');
  if (fs.existsSync(iconPath)) {
    entries.push({
      name: 'icon-192.png',
      content: fs.readFileSync(iconPath),
    });
  }

  return entries;
}

export function buildExtensionZip(appOrigin: string): Buffer {
  const safeOrigin = normalizeAppOrigin(appOrigin);
  const rawEntries = buildExtensionEntries(safeOrigin);
  return buildZipBuffer(
    rawEntries.map((e) => ({ name: `salman-jatt-extension/${e.name}`, content: e.content }))
  );
}

export function buildPcSetupZip(appOrigin: string): Buffer {
  const safeOrigin = normalizeAppOrigin(appOrigin);
  // Strict origin string (protocol + host + optional port) safe for shell/bat shortcuts
  const safeUrl = new URL(safeOrigin).origin;
  const rawEntries = buildExtensionEntries(safeUrl);

  const installWindowsBat = `@echo off
setlocal
title Salman Jatt PC Setup
echo ============================================
echo   Salman Jatt PC Setup (Windows)
echo ============================================
echo.
echo [1/3] Checking winget for yt-dlp and ffmpeg...
where winget >nul 2>nul
if %errorlevel%==0 (
  echo Installing yt-dlp ^(4K/1080p/MP3 social extractor^)...
  winget install -e --id yt-dlp.yt-dlp --accept-source-agreements --accept-package-agreements
  echo Installing FFmpeg ^(media merger and converter^)...
  winget install -e --id Gyan.FFmpeg --accept-source-agreements --accept-package-agreements
) else (
  echo winget not found. You can install yt-dlp manually with: pip install -U yt-dlp
)
echo.
echo [2/3] Creating Salman Jatt Desktop shortcut...
set "DESKTOP=%USERPROFILE%\\Desktop"
set "URL_FILE=%DESKTOP%\\Salman-Jatt.url"
> "%URL_FILE%" echo [InternetShortcut]
>> "%URL_FILE%" echo URL=${safeUrl}
echo Created: %URL_FILE%
echo.
echo [3/3] Opening Salman Jatt in standalone app window...
where msedge >nul 2>nul
if %errorlevel%==0 (
  start "" msedge --app=${safeUrl}
) else (
  start "" "${safeUrl}"
)
echo.
echo Done! Next, load the "extension" folder inside chrome://extensions
echo ^(Developer mode ON -^> Load unpacked^) to show the floating Salman Jatt
echo button over YouTube, Instagram, Facebook, TikTok, Reddit, X, and LinkedIn!
pause
`;

  const installMacLinuxSh = `#!/usr/bin/env bash
set -euo pipefail

APP_URL="${safeUrl}"

echo "============================================"
echo "  Salman Jatt PC Setup (macOS / Linux)"
echo "============================================"

if [[ "\$(uname -s)" == "Darwin" ]]; then
  if command -v brew >/dev/null 2>&1; then
    echo "Installing yt-dlp and ffmpeg via Homebrew..."
    brew install yt-dlp ffmpeg || true
  else
    echo "Install Homebrew from https://brew.sh or run: pip3 install -U yt-dlp"
  fi
elif command -v apt-get >/dev/null 2>&1; then
  echo "Installing ffmpeg and yt-dlp..."
  sudo apt-get update -y && sudo apt-get install -y ffmpeg python3-pip || true
  python3 -m pip install --user -U yt-dlp || true
else
  echo "Install yt-dlp with: pip3 install -U yt-dlp"
fi

if command -v open >/dev/null 2>&1; then
  open "$APP_URL"
elif command -v xdg-open >/dev/null 2>&1; then
  xdg-open "$APP_URL" >/dev/null 2>&1 &
fi

echo "Setup complete! Open chrome://extensions (Developer mode ON -> Load unpacked)"
echo "and select the 'extension' folder to enable the floating YouTube download bar."
`;

  const shortcutUrl = `[InternetShortcut]\r\nURL=${safeUrl}\r\n`;

  const setupReadme = `Salman Jatt — Complete PC Installer Bundle
==============================================

Configured App URL: ${safeUrl}

What is inside this folder:
1. Install-Windows.bat    -> Double-click on Windows to install yt-dlp + FFmpeg,
                             create a Desktop shortcut, and launch Salman Jatt.
2. Install-Mac-Linux.sh   -> Run "bash Install-Mac-Linux.sh" on macOS or Linux
                             to install yt-dlp + FFmpeg and open Salman Jatt.
3. Open-Salman-Jatt.url   -> Direct 1-click shortcut to open Salman Jatt.
4. extension/             -> Chrome / Edge / Brave / Opera extension that puts
                             the floating "SJ Salman Jatt" Song & Movie button
                             directly on top of YouTube and social videos!

How to enable the floating button over YouTube videos:
1. Open chrome://extensions (or edge://extensions / brave://extensions).
2. Turn ON "Developer mode" (top right).
3. Click "Load unpacked" and choose the "extension" folder inside this ZIP.

Supported Platforms:
YouTube · Instagram · Facebook · Snapchat · TikTok · Reddit · X / Twitter · LinkedIn
plus any direct MP4, MKV, WebM, MP3, M4A, WAV, JPG, PNG, or WebP link.
`;

  const entries: ZipEntry[] = [
    { name: 'Salman-Jatt-PC/Install-Windows.bat', content: installWindowsBat },
    { name: 'Salman-Jatt-PC/Install-Mac-Linux.sh', content: installMacLinuxSh },
    { name: 'Salman-Jatt-PC/Open-Salman-Jatt.url', content: shortcutUrl },
    { name: 'Salman-Jatt-PC/README.txt', content: setupReadme },
    ...rawEntries.map((e) => ({ name: `Salman-Jatt-PC/extension/${e.name}`, content: e.content })),
  ];

  return buildZipBuffer(entries);
}
