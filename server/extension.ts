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
  const VELOGRAB_ORIGIN = ${safeOriginJson};
  const BTN_CLASS = 'velograb-floating-btn';
  const STYLE_ID = 'velograb-floating-style';

  if (location.origin === VELOGRAB_ORIGIN) return;

  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = \`
      .\${BTN_CLASS} {
        position: fixed;
        z-index: 2147483646;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 7px 12px;
        border-radius: 8px;
        border: 1px solid rgba(59, 130, 246, 0.55);
        background: rgba(11, 15, 23, 0.92);
        color: #f8fafc;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        font-size: 12px;
        font-weight: 600;
        line-height: 1;
        letter-spacing: 0.01em;
        cursor: pointer;
        box-shadow: 0 6px 20px rgba(0, 0, 0, 0.42);
        backdrop-filter: blur(8px);
        transition: opacity 150ms ease, transform 150ms ease, background 150ms ease;
        user-select: none;
      }
      .\${BTN_CLASS}:hover {
        background: #2563eb;
        border-color: #60a5fa;
        transform: translateY(-1px);
      }
      .\${BTN_CLASS} svg {
        width: 14px;
        height: 14px;
        flex-shrink: 0;
      }
    \`;
    (document.head || document.documentElement).appendChild(style);
  }

  function resolveTargetUrl(video) {
    const src = video.currentSrc || video.getAttribute('src') || '';
    if (/^https?:\\/\\//i.test(src) && !src.startsWith('blob:') && !/youtube\\.com|youtu\\.be/i.test(location.hostname)) {
      return src;
    }
    return location.href;
  }

  function sendToVeloGrab(url) {
    const target = VELOGRAB_ORIGIN + '/?url=' + encodeURIComponent(url) + '&auto=1';
    window.open(target, '_blank', 'noopener,noreferrer');
  }

  let activeVideo = null;
  let btn = null;
  let hideTimer = null;

  function ensureButton() {
    if (btn && document.body.contains(btn)) return btn;
    injectStyle();
    btn = document.createElement('button');
    btn.type = 'button';
    btn.className = BTN_CLASS;
    btn.style.opacity = '0';
    btn.style.pointerEvents = 'none';
    btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v12"/><path d="m7 11 5 5 5-5"/><path d="M5 20h14"/></svg><span>Download Video</span>';
    btn.addEventListener('mouseenter', () => {
      if (hideTimer) clearTimeout(hideTimer);
      btn.style.opacity = '1';
      btn.style.pointerEvents = 'auto';
    });
    btn.addEventListener('mouseleave', scheduleHide);
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const targetUrl = activeVideo ? resolveTargetUrl(activeVideo) : location.href;
      sendToVeloGrab(targetUrl);
    });
    document.body.appendChild(btn);
    return btn;
  }

  function positionButton(video) {
    const rect = video.getBoundingClientRect();
    if (rect.width < 180 || rect.height < 110 || rect.bottom < 0 || rect.top > window.innerHeight) {
      return false;
    }
    const el = ensureButton();
    const top = Math.max(10, rect.top + 12);
    const right = Math.max(12, window.innerWidth - rect.right + 12);
    el.style.top = top + 'px';
    el.style.right = right + 'px';
    el.style.opacity = '1';
    el.style.pointerEvents = 'auto';
    return true;
  }

  function scheduleHide() {
    if (hideTimer) clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (btn) {
        btn.style.opacity = '0';
        btn.style.pointerEvents = 'none';
      }
    }, 900);
  }

  function attachVideoListeners(video) {
    if (video.__vgAttached) return;
    video.__vgAttached = true;
    const show = () => {
      activeVideo = video;
      if (hideTimer) clearTimeout(hideTimer);
      positionButton(video);
    };
    video.addEventListener('mouseenter', show);
    video.addEventListener('mousemove', show, { passive: true });
    video.addEventListener('play', show);
    video.addEventListener('mouseleave', scheduleHide);
  }

  function scan() {
    const videos = document.querySelectorAll('video');
    for (const v of videos) attachVideoListeners(v);
  }

  scan();
  const observer = new MutationObserver(scan);
  observer.observe(document.documentElement, { childList: true, subtree: true });

  window.addEventListener('scroll', () => {
    if (activeVideo && btn && btn.style.opacity === '1') {
      positionButton(activeVideo);
    }
  }, { passive: true });

  window.addEventListener('resize', () => {
    if (activeVideo && btn && btn.style.opacity === '1') {
      positionButton(activeVideo);
    }
  }, { passive: true });
})();
`;
}

export function buildUserscript(appOrigin: string): string {
  const safeOrigin = normalizeAppOrigin(appOrigin);
  return `// ==UserScript==
// @name         VeloGrab — IDM Video & Media Grabber
// @namespace    ${safeOrigin}
// @version      1.0.0
// @description  Shows a floating Download button on top of playing videos across YouTube, Instagram, Facebook, Snapchat, TikTok, Reddit, X, LinkedIn, and any HTML5 video site.
// @author       VeloGrab
// @match        *://*/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

${buildContentScript(safeOrigin)}
`;
}

export function buildExtensionZip(appOrigin: string): Buffer {
  const safeOrigin = normalizeAppOrigin(appOrigin);

  const manifest = JSON.stringify(
    {
      manifest_version: 3,
      name: 'VeloGrab — IDM Video Grabber',
      version: '1.0.0',
      description:
        'Floats a fast Download button over playing videos on YouTube, Instagram, Facebook, Snapchat, TikTok, Reddit, X, LinkedIn, and web pages, sending them directly to VeloGrab.',
      permissions: ['contextMenus', 'activeTab', 'scripting'],
      background: {
        service_worker: 'background.js',
      },
      action: {
        default_title: 'Send to VeloGrab',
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

  const backgroundJs = `const VELOGRAB_ORIGIN = ${JSON.stringify(safeOrigin)};

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: 'velograb-send',
    title: 'Download with VeloGrab',
    contexts: ['page', 'link', 'video', 'audio', 'image'],
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const raw = info.srcUrl || info.linkUrl || info.pageUrl || (tab && tab.url) || '';
  if (!/^https?:\\/\\//i.test(raw)) return;
  const target = VELOGRAB_ORIGIN + '/?url=' + encodeURIComponent(raw) + '&auto=1';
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
      width: 260px;
      padding: 16px;
      background: #0b0f17;
      color: #f8fafc;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    h1 { font-size: 15px; margin: 0 0 6px; }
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
      max-height: 54px;
      overflow: hidden;
      margin-bottom: 12px;
    }
    button {
      width: 100%;
      border: 0;
      border-radius: 8px;
      padding: 10px 12px;
      background: #2563eb;
      color: #fff;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }
    button:hover { background: #1d4ed8; }
  </style>
</head>
<body>
  <h1>VeloGrab Grabber</h1>
  <p>Send the active page or playing video directly to your download queue.</p>
  <div id="urlBox" class="url">Detecting current tab…</div>
  <button id="sendBtn" type="button">Download with VeloGrab</button>
  <script src="popup.js"></script>
</body>
</html>
`;

  const popupJs = `const VELOGRAB_ORIGIN = ${JSON.stringify(safeOrigin)};
const urlBox = document.getElementById('urlBox');
const sendBtn = document.getElementById('sendBtn');
let currentUrl = '';

chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
  const tab = tabs && tabs[0];
  currentUrl = (tab && tab.url) || '';
  urlBox.textContent = /^https?:\\/\\//i.test(currentUrl)
    ? currentUrl
    : 'Open a video or media webpage first.';
  sendBtn.disabled = !/^https?:\\/\\//i.test(currentUrl);
});

sendBtn.addEventListener('click', () => {
  if (!/^https?:\\/\\//i.test(currentUrl)) return;
  const target = VELOGRAB_ORIGIN + '/?url=' + encodeURIComponent(currentUrl) + '&auto=1';
  chrome.tabs.create({ url: target });
});
`;

  const readme = `VeloGrab Browser Extension (Chrome / Edge / Brave / Opera)
=========================================================

Configured VeloGrab URL: ${safeOrigin}

Install in 3 easy steps:
1. Extract this ZIP folder anywhere on your computer.
2. Open your browser and go to:
   - Chrome: chrome://extensions
   - Edge:   edge://extensions
   - Brave:  brave://extensions
3. Turn ON "Developer mode" (top right), click "Load unpacked", and select this folder.

Now whenever you play a video on YouTube, Instagram, Facebook, Snapchat,
TikTok, Reddit, X / Twitter, LinkedIn, or any website, hover over the video
to see the floating "Download Video" button — or right-click any media/link
and choose "Download with VeloGrab".
`;

  const entries: ZipEntry[] = [
    { name: 'velograb-extension/manifest.json', content: manifest },
    { name: 'velograb-extension/background.js', content: backgroundJs },
    { name: 'velograb-extension/content.js', content: buildContentScript(safeOrigin) },
    { name: 'velograb-extension/popup.html', content: popupHtml },
    { name: 'velograb-extension/popup.js', content: popupJs },
    { name: 'velograb-extension/README.txt', content: readme },
  ];

  const iconPath = path.resolve(process.cwd(), 'public', 'pwa-192x192.png');
  if (fs.existsSync(iconPath)) {
    entries.push({
      name: 'velograb-extension/icon-192.png',
      content: fs.readFileSync(iconPath),
    });
  }

  return buildZipBuffer(entries);
}
