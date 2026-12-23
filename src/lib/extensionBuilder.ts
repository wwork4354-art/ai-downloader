import JSZip from 'jszip';
import {
  HELPER_BASE_URL,
  buildServerPy,
  buildStartHelperBat,
  buildStartHelperSh,
} from './localHelperScripts';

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
  const safeHelperJson = JSON.stringify(HELPER_BASE_URL);
  return `(() => {
  'use strict';
  const APP_ORIGIN = ${safeOriginJson};
  const HELPER_BASE = ${safeHelperJson};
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
      .\${WRAP_CLASS} .sj-status {
        position: absolute;
        top: calc(100% + 6px);
        right: 0;
        display: none;
        align-items: center;
        gap: 6px;
        white-space: nowrap;
        border-radius: 7px;
        border: 1px solid rgba(51, 65, 85, 0.92);
        background: rgba(15, 23, 42, 0.96);
        color: #f8fafc;
        font-size: 11px;
        font-weight: 500;
        padding: 6px 10px;
        box-shadow: 0 10px 26px rgba(0, 0, 0, 0.48);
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
      .\${WRAP_CLASS} .sj-status.warn .dot {
        background: #f59e0b;
      }
      .\${WRAP_CLASS} .sj-menu {
        margin-top: 6px;
        min-width: 244px;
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

  function showStatus(text, isWarn) {
    if (!statusEl) return;
    if (statusTimer) clearTimeout(statusTimer);
    statusEl.classList.toggle('warn', Boolean(isWarn));
    const textNode = statusEl.querySelector('.msg');
    if (textNode) textNode.textContent = text;
    statusEl.classList.add('show');
    statusTimer = setTimeout(() => {
      if (statusEl) statusEl.classList.remove('show');
    }, isWarn ? 4500 : 3200);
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

  function triggerSilentDownload(url, mode, quality, label) {
    const title = cleanTitle();
    if (mode === 'image') {
      const ytId = extractYouTubeId(url);
      const imgUrl = ytId ? 'https://i.ytimg.com/vi/' + ytId + '/maxresdefault.jpg' : url;
      if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
        chrome.runtime.sendMessage(
          { type: 'SJ_SILENT_DOWNLOAD', url: imgUrl, mode: 'image', quality: quality || 'image_orig', title },
          (res) => {
            if (res && res.ok) showStatus('Saving thumbnail to Downloads…', false);
            else showStatus('Could not save thumbnail', true);
          }
        );
      } else {
        hiddenDownloadLink(imgUrl, title + '.jpg');
        showStatus('Saving thumbnail to Downloads…', false);
      }
      return;
    }

    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
      showStatus('Starting silent download (' + (label || quality) + ')…', false);
      chrome.runtime.sendMessage(
        { type: 'SJ_SILENT_DOWNLOAD', url, mode, quality, title },
        (res) => {
          if (chrome.runtime.lastError) {
            showStatus('Reload extension & run start-salman-jatt-pc.bat', true);
            return;
          }
          if (res && res.ok) {
            showStatus('Downloading ' + (label || quality) + ' → Downloads folder', false);
          } else if (res && res.via === 'helper-offline') {
            showStatus('Start start-salman-jatt-pc.bat for silent IDM download', true);
          } else {
            showStatus((res && res.message) || 'Download could not start', true);
          }
        }
      );
      return;
    }

    // Userscript / non-extension fallback: hidden link directly to local helper (zero extra tab)
    const helperUrl =
      HELPER_BASE +
      '/download?url=' + encodeURIComponent(url) +
      '&mode=' + encodeURIComponent(mode || 'video') +
      '&quality=' + encodeURIComponent(quality || '1080p') +
      '&title=' + encodeURIComponent(title);
    hiddenDownloadLink(helperUrl, title + (mode === 'audio' ? '.mp3' : '.mp4'));
    showStatus('Downloading ' + (label || quality) + ' → Downloads folder', false);
  }

  function openDubStudio(url, lang) {
    const target =
      APP_ORIGIN +
      '/?url=' + encodeURIComponent(url) +
      '&auto=1&mode=dub' +
      (lang ? '&lang=' + encodeURIComponent(lang) : '');
    window.open(target, '_blank', 'noopener,noreferrer');
  }

  let activeVideo = null;
  let wrap = null;
  let hideTimer = null;

  const MENU_GROUPS = [
    {
      title: 'Silent Video Download',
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
      title: 'Silent Audio Download',
      items: [
        { label: 'High Audio', meta: '320kbps MP3', mode: 'audio', quality: 'audio_320' },
        { label: 'Standard Audio', meta: '128kbps MP3', mode: 'audio', quality: 'audio_128' },
      ],
    },
    {
      title: 'More',
      items: [
        { label: 'Cover Thumbnail', meta: 'JPG', mode: 'image', quality: 'image_orig' },
        { label: 'Listen in English', meta: 'Dub Studio', mode: 'dub', quality: '', lang: 'en-US' },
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
          if (opt.mode === 'dub') {
            openDubStudio(url, opt.lang);
          } else {
            triggerSilentDownload(url, opt.mode, opt.quality, opt.meta);
          }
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

  // IDM-style silent file, game & app link interception via chrome.downloads.download()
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
    triggerSilentDownload(absUrl.toString(), 'file', 'file_orig', 'File');
  }, true);
})();
`;
}

function buildBackgroundJs(appOrigin: string): string {
  return `const APP_ORIGIN = ${JSON.stringify(appOrigin)};
const HELPER_BASE = ${JSON.stringify(HELPER_BASE_URL)};
const DIRECT_FILE_RE = /\\.(mp4|mkv|webm|mov|avi|mp3|m4a|flac|wav|ogg|jpg|jpeg|png|webp|gif|exe|msi|apk|xapk|zip|rar|7z|iso|dmg|pkg|deb|rpm|pdf|docx?|xlsx?|pptx?|epub|torrent)(\\?|$)/i;

function sanitizeName(raw, fallback) {
  const cleaned = String(raw || '')
    .replace(/[<>:"/\\\\|?*\\x00-\\x1f]+/g, ' ')
    .replace(/\\s+/g, ' ')
    .trim()
    .replace(/\\.+$/, '')
    .slice(0, 120);
  return cleaned || fallback || 'Salman-Jatt-Media';
}

function isHelperOnline(timeoutMs = 2000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(HELPER_BASE + '/health', { method: 'GET', signal: controller.signal, cache: 'no-store' })
    .then((res) => res.ok)
    .catch(() => false)
    .finally(() => clearTimeout(timer));
}

function startChromeDownload(url, filename) {
  return new Promise((resolve) => {
    const opts = {
      url,
      conflictAction: 'uniquify',
      saveAs: false,
    };
    if (filename) opts.filename = filename;
    chrome.downloads.download(opts, (downloadId) => {
      if (chrome.runtime.lastError || typeof downloadId !== 'number') {
        resolve({
          ok: false,
          via: 'chrome-downloads',
          message: (chrome.runtime.lastError && chrome.runtime.lastError.message) || 'Download blocked by browser.',
        });
      } else {
        resolve({ ok: true, via: 'helper', downloadId });
      }
    });
  });
}

async function handleSilentDownload(msg) {
  const rawUrl = String((msg && msg.url) || '').trim();
  const mode = String((msg && msg.mode) || 'video').trim().toLowerCase();
  const quality = String((msg && msg.quality) || '1080p').trim().toLowerCase();
  const title = sanitizeName(msg && msg.title, 'Salman-Jatt-Media');

  if (!/^https?:\\/\\//i.test(rawUrl)) {
    return { ok: false, via: 'validation', message: 'Invalid URL' };
  }

  // Direct images, direct video/audio URLs & binary files download immediately via chrome.downloads.download()
  if (mode === 'image' || mode === 'file' || DIRECT_FILE_RE.test(rawUrl)) {
    let ext = mode === 'image' ? 'jpg' : '';
    if (!ext) {
      try {
        const m = new URL(rawUrl).pathname.match(/\\.([a-z0-9]{2,6})$/i);
        if (m) ext = m[1].toLowerCase();
      } catch {}
    }
    const fname = ext ? title + '.' + ext : undefined;
    return startChromeDownload(rawUrl, fname);
  }

  // Social / YouTube streams: route 100% silently through local PC helper (127.0.0.1:8765)
  const online = await isHelperOnline(2000);
  if (!online) {
    return {
      ok: false,
      via: 'helper-offline',
      message: 'Start start-salman-jatt-pc.bat (127.0.0.1:8765) for silent IDM downloads.',
    };
  }

  const helperUrl =
    HELPER_BASE +
    '/download?url=' + encodeURIComponent(rawUrl) +
    '&mode=' + encodeURIComponent(mode) +
    '&quality=' + encodeURIComponent(quality) +
    '&title=' + encodeURIComponent(title);

  return startChromeDownload(helperUrl, undefined);
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || msg.type !== 'SJ_SILENT_DOWNLOAD') return false;
  handleSilentDownload(msg).then(sendResponse);
  return true;
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'salman-jatt-video',
      title: 'Download with Salman Jatt (1080p MP4 — Silent)',
      contexts: ['page', 'link', 'video', 'audio', 'image'],
    });
    chrome.contextMenus.create({
      id: 'salman-jatt-audio',
      title: 'Download Audio (MP3 320k — Silent)',
      contexts: ['page', 'link', 'video', 'audio'],
    });
    chrome.contextMenus.create({
      id: 'salman-jatt-file',
      title: 'Download File / App with Salman Jatt',
      contexts: ['link'],
    });
    chrome.contextMenus.create({
      id: 'salman-jatt-dub',
      title: 'Listen in English / Any Language (Salman Jatt)',
      contexts: ['page', 'link', 'video', 'audio'],
    });
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const raw = info.srcUrl || info.linkUrl || info.pageUrl || (tab && tab.url) || '';
  if (!/^https?:\\/\\//i.test(raw)) return;
  if (info.menuItemId === 'salman-jatt-dub') {
    chrome.tabs.create({
      url: APP_ORIGIN + '/?url=' + encodeURIComponent(raw) + '&mode=dub&lang=en-US&auto=1',
    });
    return;
  }
  const title = (tab && tab.title) || 'Salman-Jatt-Media';
  if (info.menuItemId === 'salman-jatt-file') {
    void handleSilentDownload({ url: raw, mode: 'file', quality: 'file_orig', title });
    return;
  }
  const isAudio = info.menuItemId === 'salman-jatt-audio';
  void handleSilentDownload({
    url: raw,
    mode: isAudio ? 'audio' : 'video',
    quality: isAudio ? 'audio_320' : '1080p',
    title,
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
      width: 290px;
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
      margin: 0 0 6px;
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
    .helper-bar {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 11px;
      padding: 6px 8px;
      border-radius: 6px;
      background: #111827;
      border: 1px solid #1f2937;
      color: #cbd5e1;
      margin-bottom: 10px;
    }
    .helper-dot {
      width: 7px;
      height: 7px;
      border-radius: 9999px;
      background: #64748b;
      flex-shrink: 0;
    }
    .helper-dot.online { background: #22c55e; }
    .helper-dot.offline { background: #f59e0b; }
    .url {
      font-family: ui-monospace, monospace;
      font-size: 11px;
      color: #cbd5e1;
      background: #111827;
      border: 1px solid #1f2937;
      border-radius: 6px;
      padding: 8px;
      word-break: break-all;
      max-height: 46px;
      overflow: hidden;
      margin-bottom: 10px;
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
    .feedback {
      display: none;
      margin-top: 8px;
      font-size: 11px;
      padding: 6px 8px;
      border-radius: 6px;
      background: rgba(34, 197, 94, 0.14);
      border: 1px solid rgba(34, 197, 94, 0.35);
      color: #bbf7d0;
    }
    .feedback.warn {
      background: rgba(245, 158, 11, 0.14);
      border-color: rgba(245, 158, 11, 0.35);
      color: #fde68a;
    }
  </style>
</head>
<body>
  <h1><span class="badge">SJ</span>Salman Jatt</h1>
  <div class="helper-bar">
    <span id="helperDot" class="helper-dot"></span>
    <span id="helperText">Checking local helper (127.0.0.1:8765)…</span>
  </div>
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
    <button id="btn4k" class="primary" type="button">Silent Download (No New Tab)</button>
    <button id="btnMp3" class="secondary" type="button">MP3 320k</button>
    <button id="btnMp3Low" class="secondary" type="button">MP3 128k</button>
    <button id="btnImg" class="secondary" type="button" style="grid-column: span 2;">Cover Thumbnail</button>
    <button id="btnDub" class="accent" type="button">Listen in English / Any Language</button>
  </div>
  <div id="feedback" class="feedback"></div>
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
const HELPER_BASE = ${JSON.stringify(HELPER_BASE_URL)};
const urlBox = document.getElementById('urlBox');
const helperDot = document.getElementById('helperDot');
const helperText = document.getElementById('helperText');
const feedback = document.getElementById('feedback');
const btn4k = document.getElementById('btn4k');
const btnMp3 = document.getElementById('btnMp3');
const btnMp3Low = document.getElementById('btnMp3Low');
const btnImg = document.getElementById('btnImg');
const btnDub = document.getElementById('btnDub');
const qualitySelect = document.getElementById('qualitySelect');
const autoGrabToggle = document.getElementById('autoGrabToggle');
let currentUrl = '';
let currentTitle = 'Salman-Jatt-Media';

function showFeedback(text, isWarn) {
  feedback.textContent = text;
  feedback.className = 'feedback' + (isWarn ? ' warn' : '');
  feedback.style.display = 'block';
}

fetch(HELPER_BASE + '/health', { cache: 'no-store' })
  .then((r) => (r.ok ? r.json() : null))
  .then((data) => {
    if (data && data.ok) {
      helperDot.className = 'helper-dot online';
      helperText.textContent = 'Helper connected' + (data.ffmpeg ? ' (4K/1080p FFmpeg ready)' : ' (MP4 mode)');
    } else {
      throw new Error('offline');
    }
  })
  .catch(() => {
    helperDot.className = 'helper-dot offline';
    helperText.textContent = 'Run start-salman-jatt-pc.bat for silent IDM';
  });

if (autoGrabToggle && chrome.storage && chrome.storage.local) {
  chrome.storage.local.get(['sjAutoGrabFiles'], (res) => {
    autoGrabToggle.checked = res.sjAutoGrabFiles !== false;
  });
  autoGrabToggle.addEventListener('change', () => {
    chrome.storage.local.set({ sjAutoGrabFiles: autoGrabToggle.checked });
  });
}

function sendSilent(mode, quality) {
  if (!/^https?:\\/\\//i.test(currentUrl)) return;
  showFeedback('Starting silent download to PC Downloads…', false);
  chrome.runtime.sendMessage(
    { type: 'SJ_SILENT_DOWNLOAD', url: currentUrl, mode, quality, title: currentTitle },
    (res) => {
      if (res && res.ok) {
        showFeedback('Downloading directly to PC Downloads folder!', false);
      } else {
        showFeedback((res && res.message) || 'Start start-salman-jatt-pc.bat first.', true);
      }
    }
  );
}

function openDub(lang) {
  if (!/^https?:\\/\\//i.test(currentUrl)) return;
  chrome.tabs.create({
    url: APP_ORIGIN + '/?url=' + encodeURIComponent(currentUrl) + '&mode=dub&lang=' + encodeURIComponent(lang) + '&auto=1',
  });
}

chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
  const tab = tabs && tabs[0];
  currentUrl = (tab && tab.url) || '';
  currentTitle = ((tab && tab.title) || 'Salman-Jatt-Media').replace(/\\s*-\\s*YouTube$/i, '').trim();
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
  sendSilent(m || 'video', q || '1080p');
});
btnMp3.addEventListener('click', () => sendSilent('audio', 'audio_320'));
if (btnMp3Low) btnMp3Low.addEventListener('click', () => sendSilent('audio', 'audio_128'));
btnImg.addEventListener('click', () => sendSilent('image', 'image_orig'));
btnDub.addEventListener('click', () => openDub('en-US'));
`;
}

function buildManifestJson(hasIcon: boolean): string {
  const manifest: Record<string, unknown> = {
    manifest_version: 3,
    name: 'Salman Jatt (SJ) — Silent IDM Downloader',
    version: '2.0.0',
    description:
      'Silent IDM-style 1-click downloader for YouTube, TikTok, Instagram, Facebook, X/Twitter, Reddit & LinkedIn. Header-docked button + direct background chrome.downloads MP4/MP3.',
    permissions: ['downloads', 'contextMenus', 'activeTab', 'scripting', 'storage'],
    host_permissions: [
      `http://127.0.0.1:8765/*`,
      `http://localhost:8765/*`,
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
    ? 'Salman Jatt (SJ) — Silent IDM PC Setup & Chrome Extension v2.0.0'
    : 'Salman Jatt (SJ) — Silent IDM Chrome Extension v2.0.0';
  return `${header}
${'='.repeat(header.length)}

Configured Salman Jatt App URL: ${appOrigin}
Local Silent Helper URL: ${HELPER_BASE_URL}

HOW TO USE (100% SILENT — NO EXTRA TABS OR SAVEFROM):
1. Extract this ZIP folder anywhere on your PC (right-click -> Extract All).
2. Load the Chrome Extension:
   - Open chrome://extensions (or edge://extensions / brave://extensions)
   - Turn ON "Developer mode" (top right)
   - Click "Load unpacked" and select THIS extracted folder (containing manifest.json)
3. Start the Silent Local Helper (one time per PC session):
   - Windows: Double-click start-salman-jatt-pc.bat (auto-installs yt-dlp, flask, flask-cors, imageio-ffmpeg)
   - Mac / Linux: Run "bash start-salman-jatt-mac-linux.sh"
4. Go to YouTube — click the "SJ Salman Jatt" button cleanly docked in the top header bar (#masthead #end)
   and pick 4K, 1080p, 720p, 480p, 360p, or MP3.
   Chrome immediately downloads the merged MP4/MP3 file straight into your PC Downloads folder
   with ZERO new tabs, websites, or popups!
${
  isPcBundle
    ? `
Extra shortcut:
- Open-Salman-Jatt.url -> Opens the web app
`
    : ''
}
Designed, launched, and published by Salman Jatt.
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
  zip.file('server.py', buildServerPy());
  zip.file('start-salman-jatt-pc.bat', buildStartHelperBat());
  zip.file('start-salman-jatt-mac-linux.sh', buildStartHelperSh(), { unixPermissions: '755' });
  zip.file('README.txt', buildReadme(appOrigin, includePcScripts));

  if (hasIcon && iconBytes) {
    zip.file('icon-192.png', iconBytes);
  }

  if (includePcScripts) {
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
// @name         Salman Jatt (SJ) — Silent IDM Media Grabber
// @namespace    ${appOrigin}
// @version      2.0.0
// @description  Silent 1-click IDM download menu for YouTube & social sites using local helper (127.0.0.1:8765) with zero extra tabs.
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
