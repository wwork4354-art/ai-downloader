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
  const SAVEFROM_BASE = 'https://savefrom.net/';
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

  function buildSaveFromUrl(rawUrl) {
    const clean = String(rawUrl || '').trim();
    if (/^https?:\\/\\//i.test(clean)) {
      return SAVEFROM_BASE + '#url=' + encodeURIComponent(clean);
    }
    return SAVEFROM_BASE;
  }

  let statusEl = null;
  let statusTimer = null;

  function showStatus(text) {
    if (!statusEl) return;
    if (statusTimer) clearTimeout(statusTimer);
    const textNode = statusEl.querySelector('.msg');
    if (textNode) textNode.textContent = text;
    statusEl.classList.add('show');
    statusTimer = setTimeout(() => {
      if (statusEl) statusEl.classList.remove('show');
    }, 3000);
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

  function openSaveFrom(url, label) {
    const target = buildSaveFromUrl(url);
    window.open(target, '_blank', 'noopener,noreferrer');
    showStatus('Opening SaveFrom for ' + (label || 'download') + '…');
  }

  function triggerDownload(url, mode, quality, label) {
    const title = cleanTitle();
    if (mode === 'image') {
      const ytId = extractYouTubeId(url);
      const imgUrl = ytId ? 'https://i.ytimg.com/vi/' + ytId + '/maxresdefault.jpg' : url;
      if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
        chrome.runtime.sendMessage(
          { type: 'SJ_DIRECT_DOWNLOAD', url: imgUrl, mode: 'image', title },
          (res) => {
            if (res && res.ok) showStatus('Saving thumbnail to Downloads…');
            else openSaveFrom(url, 'Thumbnail');
          }
        );
      } else {
        hiddenDownloadLink(imgUrl, title + '.jpg');
        showStatus('Saving thumbnail to Downloads…');
      }
      return;
    }

    if (mode === 'file') {
      if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
        chrome.runtime.sendMessage(
          { type: 'SJ_DIRECT_DOWNLOAD', url, mode: 'file', title },
          () => showStatus('Downloading file to Downloads…')
        );
      } else {
        hiddenDownloadLink(url, '');
        showStatus('Downloading file…');
      }
      return;
    }

    // Video & Audio (4K, 1080p, 720p, 480p, 360p, 240p, 144p, MP3) -> open SaveFrom immediately
    openSaveFrom(url, label || quality);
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
            triggerDownload(url, opt.mode, opt.quality, opt.meta);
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

  // Automatic file, game & app link interception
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
    triggerDownload(absUrl.toString(), 'file', 'file_orig', 'File');
  }, true);
})();
`;
}

function buildBackgroundJs(appOrigin: string): string {
  return `const APP_ORIGIN = ${JSON.stringify(appOrigin)};
const SAVEFROM_BASE = 'https://savefrom.net/';

function sanitizeName(raw, fallback) {
  const cleaned = String(raw || '')
    .replace(/[<>:"/\\\\|?*\\x00-\\x1f]+/g, ' ')
    .replace(/\\s+/g, ' ')
    .trim()
    .replace(/\\.+$/, '')
    .slice(0, 120);
  return cleaned || fallback || 'Salman-Jatt-Media';
}

function buildSaveFromUrl(rawUrl) {
  const clean = String(rawUrl || '').trim();
  if (/^https?:\\/\\//i.test(clean)) {
    return SAVEFROM_BASE + '#url=' + encodeURIComponent(clean);
  }
  return SAVEFROM_BASE;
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
        resolve({ ok: true, downloadId });
      }
    });
  });
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || msg.type !== 'SJ_DIRECT_DOWNLOAD') return false;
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
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'salman-jatt-video',
      title: 'Download with Salman Jatt (SaveFrom HD)',
      contexts: ['page', 'link', 'video', 'audio', 'image'],
    });
    chrome.contextMenus.create({
      id: 'salman-jatt-audio',
      title: 'Download Audio / MP3 (SaveFrom)',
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
  if (info.menuItemId === 'salman-jatt-file') {
    void startDirectDownload(raw, undefined);
    return;
  }
  chrome.tabs.create({ url: buildSaveFromUrl(raw) });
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
      width: 286px;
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
    p { font-size: 12px; color: #94a3b8; margin: 0 0 10px; line-height: 1.4; }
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
  </style>
</head>
<body>
  <h1><span class="badge">SJ</span>Salman Jatt</h1>
  <p>Instant 1-click download — no Python or PC setup required.</p>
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
    <button id="btn4k" class="primary" type="button">Download on SaveFrom</button>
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
const SAVEFROM_BASE = 'https://savefrom.net/';
const urlBox = document.getElementById('urlBox');
const btn4k = document.getElementById('btn4k');
const btnMp3 = document.getElementById('btnMp3');
const btnMp3Low = document.getElementById('btnMp3Low');
const btnImg = document.getElementById('btnImg');
const btnDub = document.getElementById('btnDub');
const qualitySelect = document.getElementById('qualitySelect');
const autoGrabToggle = document.getElementById('autoGrabToggle');
let currentUrl = '';
let currentTitle = 'Salman-Jatt-Media';

if (autoGrabToggle && chrome.storage && chrome.storage.local) {
  chrome.storage.local.get(['sjAutoGrabFiles'], (res) => {
    autoGrabToggle.checked = res.sjAutoGrabFiles !== false;
  });
  autoGrabToggle.addEventListener('change', () => {
    chrome.storage.local.set({ sjAutoGrabFiles: autoGrabToggle.checked });
  });
}

function openSaveFrom() {
  if (!/^https?:\\/\\//i.test(currentUrl)) return;
  chrome.tabs.create({ url: SAVEFROM_BASE + '#url=' + encodeURIComponent(currentUrl) });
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

function saveThumbnail() {
  if (!/^https?:\\/\\//i.test(currentUrl)) return;
  const ytId = extractYouTubeId(currentUrl);
  const imgUrl = ytId ? 'https://i.ytimg.com/vi/' + ytId + '/maxresdefault.jpg' : currentUrl;
  chrome.runtime.sendMessage({ type: 'SJ_DIRECT_DOWNLOAD', url: imgUrl, mode: 'image', title: currentTitle });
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

btn4k.addEventListener('click', openSaveFrom);
btnMp3.addEventListener('click', openSaveFrom);
if (btnMp3Low) btnMp3Low.addEventListener('click', openSaveFrom);
btnImg.addEventListener('click', saveThumbnail);
btnDub.addEventListener('click', () => openDub('en-US'));
`;
}

function buildManifestJson(hasIcon: boolean): string {
  const manifest: Record<string, unknown> = {
    manifest_version: 3,
    name: 'Salman Jatt (SJ) — Video & Audio Downloader',
    version: '2.1.0',
    description:
      '1-click downloader for YouTube, TikTok, Instagram, Facebook, X/Twitter, Reddit & LinkedIn. Header-docked button opens SaveFrom instantly with no Python or PC setup.',
    permissions: ['downloads', 'contextMenus', 'activeTab', 'scripting', 'storage'],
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

function buildReadme(appOrigin: string): string {
  const header = 'Salman Jatt (SJ) — Chrome Extension v2.1.0';
  return `${header}
${'='.repeat(header.length)}

Configured Salman Jatt App URL: ${appOrigin}

HOW TO INSTALL (NO PYTHON OR PC SCRIPT NEEDED):
1. Extract this ZIP folder anywhere on your PC (right-click -> Extract All).
2. Open chrome://extensions (or edge://extensions / brave://extensions).
3. Turn ON "Developer mode" (top right).
4. Click "Load unpacked" and select THIS extracted folder (containing manifest.json).
5. Go to YouTube — click the "SJ Salman Jatt" button cleanly docked in the top header bar (#masthead #end)
   and pick 4K, 1080p, 720p, 480p, 360p, or MP3.
   It opens https://savefrom.net immediately in a new tab for instant download — zero PC setup required!

Direct files (.exe, .apk, .zip, .rar, .iso, .pdf) and Cover Thumbnails save straight to Downloads.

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
  zip.file('README.txt', buildReadme(appOrigin));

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
// @name         Salman Jatt (SJ) — Video & Audio Downloader
// @namespace    ${appOrigin}
// @version      2.1.0
// @description  Header-docked YouTube button that opens SaveFrom directly for instant 4K/1080p/720p/MP3 downloads with no Python or PC script.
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
