import JSZip from 'jszip';

function normalizeOrigin(rawOrigin?: string): string {
  const candidate = rawOrigin || (typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000');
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

function buildContentScript(appOrigin: string): string {
  const safeOriginJson = JSON.stringify(appOrigin);
  return `(() => {
  'use strict';
  const APP_ORIGIN = ${safeOriginJson};
  const WRAP_CLASS = 'sj-idm-wrap';
  const STYLE_ID = 'sj-idm-style';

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
      .\${WRAP_CLASS} .sj-bar {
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
      .\${WRAP_CLASS} .sj-menu {
        margin-top: 6px;
        min-width: 240px;
        max-height: 75vh;
        overflow-y: auto;
        border-radius: 10px;
        border: 1px solid rgba(51, 65, 85, 0.9);
        background: rgba(15, 23, 42, 0.97);
        padding: 5px;
        box-shadow: 0 14px 36px rgba(0, 0, 0, 0.56);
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
        background: rgba(51, 65, 85, 0.7);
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
        font-size: 12px;
        font-weight: 500;
        padding: 7px 9px;
        text-align: left;
        cursor: pointer;
        transition: background 120ms ease;
      }
      .\${WRAP_CLASS} .sj-item:hover {
        background: rgba(37, 99, 235, 0.85);
        color: #ffffff;
      }
      .\${WRAP_CLASS} .sj-item span.meta {
        font-family: ui-monospace, SFMono-Regular, monospace;
        font-size: 10px;
        color: #93c5fd;
      }
      .\${WRAP_CLASS} .sj-item:hover span.meta {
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
    // 1. YouTube: always use canonical page URL
    if (/youtube\\.com|youtu\\.be/i.test(host)) {
      return location.href;
    }
    // 2. TikTok feed / profile -> exact video permalink
    if (/tiktok\\.com/i.test(host)) {
      const hit = video && findClosestLink(video, /\\/@[^/]+\\/video\\/\\d+/i);
      if (hit) return hit;
      if (/\\/video\\/\\d+/i.test(location.pathname)) return location.href;
    }
    // 3. Instagram feed / reels -> exact post/reel permalink
    if (/instagram\\.com/i.test(host)) {
      const hit = video && findClosestLink(video, /\\/(reel|reels|p|tv)\\/[A-Za-z0-9_-]+/i);
      if (hit) return hit;
      if (/\\/(reel|reels|p|tv)\\//i.test(location.pathname)) return location.href;
    }
    // 4. Facebook feed / watch / reels -> exact post/reel permalink
    if (/facebook\\.com|fb\\.watch/i.test(host)) {
      const hit = video && findClosestLink(video, /\\/(reel|videos|watch)\\/|story_fbid=/i);
      if (hit) return hit;
    }
    // 5. X / Twitter -> tweet status permalink inside article
    if (/(twitter|x)\\.com/i.test(host)) {
      const article = video && video.closest ? video.closest('article') : null;
      const hit = article && findClosestLink(article, /\\/status\\/\\d+/i);
      if (hit) return hit;
      if (/\\/status\\/\\d+/i.test(location.pathname)) return location.href;
    }
    // 6. Reddit -> post permalink
    if (/reddit\\.com/i.test(host)) {
      const post = video && video.closest ? video.closest('shreddit-post, article') : null;
      const attrLink = post && post.getAttribute && post.getAttribute('permalink');
      if (attrLink) {
        try { return new URL(attrLink, location.href).toString(); } catch {}
      }
      const hit = post && findClosestLink(post, /\\/comments\\/[A-Za-z0-9]+/i);
      if (hit) return hit;
    }
    // 7. LinkedIn -> post permalink
    if (/linkedin\\.com/i.test(host)) {
      const hit = video && findClosestLink(video, /\\/(posts|feed\\/update)\\//i);
      if (hit) return hit;
    }
    // 8. Generic sites: direct non-blob <video> src if playable, else page URL
    const src = (video && (video.currentSrc || video.getAttribute('src'))) || '';
    if (/^https?:\\/\\//i.test(src) && !src.startsWith('blob:')) {
      return src;
    }
    return location.href;
  }

  function openInSalmanJatt(url, mode, quality, lang, autostart) {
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

  const MENU_GROUPS = [
    {
      title: 'Video Quality',
      items: [
        { label: '4K', meta: '2160p MP4', mode: 'video', quality: '2160p' },
        { label: 'Full HD', meta: '1080p MP4', mode: 'video', quality: '1080p' },
        { label: 'HD', meta: '720p MP4', mode: 'video', quality: '720p' },
        { label: 'Standard', meta: '480p MP4', mode: 'video', quality: '480p' },
        { label: 'Data Saver', meta: '360p MP4', mode: 'video', quality: '360p' },
        { label: 'Low', meta: '240p MP4', mode: 'video', quality: '240p' },
        { label: '144p MP4', meta: '144p MP4', mode: 'video', quality: '144p' },
      ],
    },
    {
      title: 'Audio Quality',
      items: [
        { label: 'High Audio', meta: '320kbps MP3', mode: 'audio', quality: 'audio_320' },
        { label: 'Standard Audio', meta: '128kbps MP3', mode: 'audio', quality: 'audio_128' },
      ],
    },
    {
      title: 'More',
      items: [
        { label: 'Cover Thumbnail', meta: 'Image', mode: 'image', quality: 'image_orig' },
        { label: 'Listen in English', meta: 'Dub Audio', mode: 'dub', quality: '', lang: 'en-US' },
        { label: 'Listen in Any Language', meta: '18+ Langs', mode: 'dub', quality: '', lang: 'ur-PK' },
      ],
    },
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
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'sj-item';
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
          openInSalmanJatt(url, opt.mode, opt.quality, opt.lang);
        });
        menu.appendChild(item);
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
    // On YouTube, strictly dock inside the header bar (#masthead #end) so the video stays 100% unobstructed
    if (IS_YOUTUBE) {
      return mountYouTubeHeaderBar();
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
    // Place cleanly ABOVE the video player frame; if no space above, place below the frame outside the video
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

  // IDM-style automatic file, game & app link interception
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
    const hasDownloadAttr = anchor.hasAttribute('download');
    if (!DOWNLOAD_EXT_RE.test(pathLower) && !hasDownloadAttr) return;

    e.preventDefault();
    e.stopPropagation();
    openInSalmanJatt(absUrl.toString(), 'file', 'file_orig');
  }, true);
})();
`;
}

function buildBackgroundJs(appOrigin: string): string {
  return `const APP_ORIGIN = ${JSON.stringify(appOrigin)};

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
  chrome.contextMenus.create({
    id: 'salman-jatt-file',
    title: 'Download File / Game / App with Salman Jatt',
    contexts: ['link'],
  });
  chrome.contextMenus.create({
    id: 'salman-jatt-dub',
    title: 'Listen in English / Any Language (Salman Jatt)',
    contexts: ['page', 'link', 'video', 'audio'],
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const raw = info.srcUrl || info.linkUrl || info.pageUrl || (tab && tab.url) || '';
  if (!/^https?:\\/\\//i.test(raw)) return;
  if (info.menuItemId === 'salman-jatt-file') {
    chrome.tabs.create({
      url: APP_ORIGIN + '/?url=' + encodeURIComponent(raw) + '&mode=file&auto=1',
    });
    return;
  }
  if (info.menuItemId === 'salman-jatt-dub') {
    chrome.tabs.create({
      url: APP_ORIGIN + '/?url=' + encodeURIComponent(raw) + '&mode=dub&lang=en-US&auto=1',
    });
    return;
  }
  const isAudio = info.menuItemId === 'salman-jatt-audio';
  chrome.tabs.create({
    url:
      APP_ORIGIN +
      '/?url=' + encodeURIComponent(raw) +
      '&mode=' + (isAudio ? 'audio&quality=audio_320' : 'video&quality=2160p') +
      '&auto=1',
  });
});
`;
}

function buildPopupHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Salman Jatt (SJ)</title>
  <style>
    body {
      margin: 0;
      width: 280px;
      padding: 16px;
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
      max-height: 52px;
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
    button:disabled { opacity: 0.45; cursor: not-allowed; }
    button.primary { background: #2563eb; color: #fff; grid-column: span 2; }
    button.primary:hover:not(:disabled) { background: #1d4ed8; }
    button.secondary { background: #1e293b; color: #f1f5f9; border: 1px solid #334155; }
    button.secondary:hover:not(:disabled) { background: #334155; }
    button.accent { background: #111827; color: #93c5fd; border: 1px solid #2563eb; grid-column: span 2; }
    button.accent:hover:not(:disabled) { background: #1e3a8a; color: #fff; }
  </style>
</head>
<body>
  <h1><span class="badge">SJ</span>Salman Jatt</h1>
  <p>Grab the playing song, movie, or translated audio from this tab.</p>
  <div id="urlBox" class="url">Detecting current tab…</div>
  <select id="qualitySelect" style="width:100%;margin-bottom:8px;padding:7px 8px;border-radius:7px;border:1px solid #334155;background:#111827;color:#f1f5f9;font-size:12px;">
    <option value="video|2160p">4K (2160p MP4)</option>
    <option value="video|1080p" selected>Full HD (1080p MP4)</option>
    <option value="video|720p">HD (720p MP4)</option>
    <option value="video|480p">Standard (480p MP4)</option>
    <option value="video|360p">Data Saver (360p MP4)</option>
    <option value="video|240p">Low (240p MP4)</option>
    <option value="video|144p">144p MP4</option>
    <option value="audio|audio_320">High Audio (320kbps MP3)</option>
    <option value="audio|audio_128">Standard Audio (128kbps MP3)</option>
  </select>
  <div class="grid">
    <button id="btn4k" class="primary" type="button">Download Selected Quality</button>
    <button id="btnMp3" class="secondary" type="button">MP3 320k</button>
    <button id="btnMp3Low" class="secondary" type="button">MP3 128k</button>
    <button id="btnImg" class="secondary" type="button" style="grid-column: span 2;">Cover Thumbnail</button>
    <button id="btnDub" class="accent" type="button">Listen in English / Any Language</button>
  </div>
  <label style="display:flex;align-items:center;gap:8px;margin-top:12px;padding-top:10px;border-top:1px solid #1f2937;font-size:11px;color:#cbd5e1;cursor:pointer;">
    <input id="autoGrabToggle" type="checkbox" checked style="accent-color:#2563eb;" />
    <span>Auto-grab file links (.exe, .apk, .zip, .rar, .iso)</span>
  </label>
  <script src="popup.js"></script>
</body>
</html>
`;
}

function buildPopupJs(appOrigin: string): string {
  return `const APP_ORIGIN = ${JSON.stringify(appOrigin)};
const urlBox = document.getElementById('urlBox');
const btn4k = document.getElementById('btn4k');
const btnMp3 = document.getElementById('btnMp3');
const btnMp3Low = document.getElementById('btnMp3Low');
const btnImg = document.getElementById('btnImg');
const btnDub = document.getElementById('btnDub');
const qualitySelect = document.getElementById('qualitySelect');
const autoGrabToggle = document.getElementById('autoGrabToggle');
let currentUrl = '';

if (autoGrabToggle && chrome.storage && chrome.storage.local) {
  chrome.storage.local.get(['sjAutoGrabFiles'], (res) => {
    autoGrabToggle.checked = res.sjAutoGrabFiles !== false;
  });
  autoGrabToggle.addEventListener('change', () => {
    chrome.storage.local.set({ sjAutoGrabFiles: autoGrabToggle.checked });
  });
}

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
  if (btnMp3Low) btnMp3Low.disabled = !valid;
  btnImg.disabled = !valid;
  btnDub.disabled = !valid;
  if (qualitySelect) qualitySelect.disabled = !valid;
});

btn4k.addEventListener('click', () => {
  const val = (qualitySelect && qualitySelect.value) || 'video|1080p';
  const [m, q] = val.split('|');
  send(m || 'video', q || '1080p');
});
btnMp3.addEventListener('click', () => send('audio', 'audio_320'));
if (btnMp3Low) btnMp3Low.addEventListener('click', () => send('audio', 'audio_128'));
btnImg.addEventListener('click', () => send('image', 'image_orig'));
btnDub.addEventListener('click', () => send('dub', '', 'en-US'));
`;
}

function buildManifestJson(hasIcon: boolean): string {
  const manifest: Record<string, unknown> = {
    manifest_version: 3,
    name: 'Salman Jatt (SJ) — Video & Audio Downloader',
    version: '1.6.0',
    description:
      'IDM-style 1-click downloader for YouTube, TikTok, Instagram, Facebook, X/Twitter, Reddit & LinkedIn. Unobstructed header bar + auto-start 4K/1080p MP4 & MP3.',
    permissions: ['contextMenus', 'activeTab', 'scripting', 'storage'],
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

async function fetchIconBytes(): Promise<ArrayBuffer | null> {
  try {
    const res = await fetch('/pwa-192x192.png');
    if (!res.ok) return null;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!ct.includes('image/png')) return null;
    return await res.arrayBuffer();
  } catch {
    return null;
  }
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  window.setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 1500);
}

function buildReadme(appOrigin: string, isPcBundle: boolean): string {
  const header = isPcBundle
    ? 'Salman Jatt (SJ) — Complete PC Setup & Browser Extension'
    : 'Salman Jatt (SJ) — Browser Extension (Chrome / Edge / Brave / Opera)';
  return `${header}
${'='.repeat(header.length)}

Configured Salman Jatt App URL: ${appOrigin}

How to install the floating "SJ Salman Jatt" video button:
1. Extract this ZIP folder anywhere on your PC (right-click -> Extract All).
2. Open your browser and go to:
   - Chrome: chrome://extensions
   - Edge:   edge://extensions
   - Brave:  brave://extensions
   - Opera:  opera://extensions
3. Turn ON "Developer mode" (top right).
4. Click "Load unpacked" and select THIS extracted folder (the folder containing manifest.json).
${
  isPcBundle
    ? `
Optional PC Tools (for full 4K/1080p extraction from protected social links):
- Windows: Double-click Install-Windows.bat
- Mac / Linux: Run "bash Install-Mac-Linux.sh"
- Quick launch: Double-click Open-Salman-Jatt.url
`
    : ''
}
What the floating button gives you over YouTube & social videos:
- 4K (2160p MP4)
- Full HD (1080p MP4)
- HD (720p MP4)
- Standard (480p MP4)
- Data Saver (360p MP4)
- Low (240p MP4)
- 144p MP4
- High Audio (320kbps MP3)
- Standard Audio (128kbps MP3)
- Cover Thumbnail (Image)
- Listen in English / Any Language (18+ dubbed audio languages)
- Auto-intercepts downloadable files, games & apps (.exe, .msi, .apk, .zip, .rar, .7z, .iso, .dmg, .pdf)
  Hold Ctrl/Cmd or Shift while clicking any link to bypass auto-interception.

Designed, launched, and published by Salman Jatt.
`;
}

function buildWindowsBat(appOrigin: string): string {
  return `@echo off\r\nsetlocal\r\ntitle Salman Jatt (SJ) PC Setup\r\necho ============================================\r\necho   Salman Jatt (SJ) PC Setup (Windows)\r\necho ============================================\r\necho.\r\necho [1/3] Checking winget for yt-dlp and ffmpeg...\r\nwhere winget >nul 2>nul\r\nif %errorlevel%==0 (\r\n  echo Installing yt-dlp ^(4K/1080p/MP3 social extractor^)...\r\n  winget install -e --id yt-dlp.yt-dlp --accept-source-agreements --accept-package-agreements\r\n  echo Installing FFmpeg ^(media merger and converter^)...\r\n  winget install -e --id Gyan.FFmpeg --accept-source-agreements --accept-package-agreements\r\n) else (\r\n  echo winget not found. You can install yt-dlp manually with: pip install -U yt-dlp\r\n)\r\necho.\r\necho [2/3] Creating Salman Jatt Desktop shortcut...\r\nset "DESKTOP=%USERPROFILE%\\Desktop"\r\nset "URL_FILE=%DESKTOP%\\Salman-Jatt.url"\r\n> "%URL_FILE%" echo [InternetShortcut]\r\n>> "%URL_FILE%" echo URL=${appOrigin}\r\necho Created: %URL_FILE%\r\necho.\r\necho [3/3] Opening Salman Jatt in standalone app window...\r\nwhere msedge >nul 2>nul\r\nif %errorlevel%==0 (\r\n  start "" msedge --app=${appOrigin}\r\n) else (\r\n  start "" "${appOrigin}"\r\n)\r\necho.\r\necho Done! Open chrome://extensions ^(Developer mode ON -^> Load unpacked^)\r\necho and select this extracted folder to show the floating SJ Salman Jatt button.\r\npause\r\n`;
}

function buildMacLinuxSh(appOrigin: string): string {
  return `#!/usr/bin/env bash
set -euo pipefail

APP_URL="${appOrigin}"

echo "============================================"
echo "  Salman Jatt (SJ) PC Setup (macOS / Linux)"
echo "============================================"

if [[ "$(uname -s)" == "Darwin" ]]; then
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
echo "and select this extracted folder to enable the floating SJ Salman Jatt button."
`;
}

export async function generateExtensionZipBlob(
  rawOrigin?: string,
  includePcScripts = false
): Promise<Blob> {
  const appOrigin = normalizeOrigin(rawOrigin);
  const iconBytes = await fetchIconBytes();
  const hasIcon = Boolean(iconBytes && iconBytes.byteLength > 0);

  const zip = new JSZip();
  zip.file('manifest.json', buildManifestJson(hasIcon));
  zip.file('background.js', buildBackgroundJs(appOrigin));
  zip.file('content.js', buildContentScript(appOrigin));
  zip.file('popup.html', buildPopupHtml());
  zip.file('popup.js', buildPopupJs(appOrigin));
  zip.file('README.txt', buildReadme(appOrigin, includePcScripts));

  if (hasIcon && iconBytes) {
    zip.file('icon-192.png', iconBytes);
  }

  if (includePcScripts) {
    zip.file('Install-Windows.bat', buildWindowsBat(appOrigin));
    zip.file('Install-Mac-Linux.sh', buildMacLinuxSh(appOrigin), { unixPermissions: '755' });
    zip.file('Open-Salman-Jatt.url', `[InternetShortcut]\r\nURL=${appOrigin}\r\n`);
  }

  return zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
    mimeType: 'application/zip',
  });
}

export async function downloadExtensionZip(rawOrigin?: string): Promise<void> {
  const blob = await generateExtensionZipBlob(rawOrigin, false);
  triggerBlobDownload(blob, 'salman-jatt-extension.zip');
}

export async function downloadPcSetupZip(rawOrigin?: string): Promise<void> {
  const blob = await generateExtensionZipBlob(rawOrigin, true);
  triggerBlobDownload(blob, 'salman-jatt-pc-setup.zip');
}

export function downloadUserscript(rawOrigin?: string): void {
  const appOrigin = normalizeOrigin(rawOrigin);
  const script = `// ==UserScript==
// @name         Salman Jatt (SJ) — IDM 1-Click Media Grabber
// @namespace    ${appOrigin}
// @version      1.6.0
// @description  1-click IDM download menu for YouTube, TikTok, Instagram, Facebook, X/Twitter, Reddit & LinkedIn with 4K/1080p MP4, MP3 & autostart.
// @author       Salman Jatt
// @match        *://*/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

${buildContentScript(appOrigin)}
`;
  const blob = new Blob([script], { type: 'text/javascript;charset=utf-8' });
  triggerBlobDownload(blob, 'salman-jatt.user.js');
}
