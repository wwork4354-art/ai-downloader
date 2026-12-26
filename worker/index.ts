/**
 * Cloudflare Worker entrypoint for Salman Jatt (SJ) — Deployable directly to *.workers.dev
 * Provides built-in /api/extract and /api/proxy-download streaming endpoints with
 * SSRF protection, Range support, Content-Disposition: attachment, and zero pop-up ads.
 * External YouTube fallback (when direct streaming is blocked) is https://cobalt.tools/.
 */

export interface WorkerEnv {
  ASSETS?: { fetch: (request: Request) => Promise<Response> };
}

const FALLBACK_WEB_URL = 'https://cobalt.tools/';
const COBALT_APIS = [
  'https://api.cobalt.tools/',
  'https://cobalt-backend.canine.tools/',
  'https://capi.3kh0.net/',
];
const PIPED_APIS = [
  'https://api.piped.private.coffee',
  'https://pipedapi.leptons.xyz',
  'https://pipedapi.kavin.rocks',
];
const INVIDIOUS_APIS = [
  'https://invidious.nerdvpn.de',
  'https://invidious.tiekoetter.com',
  'https://yt.chocolatemoo53.com',
];

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Range',
  'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Content-Disposition, Accept-Ranges',
};

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...CORS_HEADERS,
    },
  });
}

function sanitizeFilename(raw: string, fallback = 'Salman-Jatt-Media.mp4'): string {
  const cleaned = String(raw || '')
    .replace(/[\x00-\x1f\x7f<>:"/\\|?*]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .slice(0, 140);
  return cleaned || fallback;
}

function isBlockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host === 'localhost.localdomain' ||
    host === 'metadata.google.internal' ||
    host === 'metadata' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }
  // Block raw IPv4 private / loopback / link-local ranges
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      a >= 224
    ) {
      return true;
    }
  }
  // Block IPv6 loopback / private
  if (
    host === '::' ||
    host === '::1' ||
    host.startsWith('fc') ||
    host.startsWith('fd') ||
    host.startsWith('fe80') ||
    host.includes('127.0.0.1')
  ) {
    return true;
  }
  return false;
}

function validatePublicUrl(raw: string): URL {
  if (!raw || raw.length > 4096) throw new Error('Please provide a valid http(s) URL.');
  const u = new URL(raw.trim());
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs are allowed.');
  }
  if (u.username || u.password) {
    throw new Error('URLs with embedded credentials are blocked.');
  }
  if (isBlockedHost(u.hostname)) {
    throw new Error('Access to local or private network hosts is blocked.');
  }
  return u;
}

function extractYouTubeId(urlStr: string): string | null {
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
    // ignore
  }
  return null;
}

function buildProxyLink(streamUrl: string, filename: string): string {
  return `/api/proxy-download?url=${encodeURIComponent(streamUrl)}&filename=${encodeURIComponent(filename)}`;
}

async function fetchJsonWithTimeout(url: string, init: RequestInit = {}, timeoutMs = 7000): Promise<any | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        ...(init.headers || {}),
      },
    });
    if (!res.ok) return null;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!ct.includes('json')) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function safeProxyFetch(rawUrl: string, rangeHeader: string | null): Promise<Response> {
  let current = validatePublicUrl(rawUrl).toString();
  const headers: Record<string, string> = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
  };
  if (rangeHeader && /^bytes=\d*-\d*$/i.test(rangeHeader)) {
    headers.Range = rangeHeader;
  }
  for (let hop = 0; hop < 5; hop++) {
    const valid = validatePublicUrl(current);
    const res = await fetch(valid.toString(), {
      method: 'GET',
      redirect: 'manual',
      headers,
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) return res;
      current = new URL(loc, valid).toString();
      continue;
    }
    return res;
  }
  throw new Error('Too many redirects while fetching stream.');
}

async function handleExtract(request: Request): Promise<Response> {
  try {
    const reqUrl = new URL(request.url);
    let targetUrl = reqUrl.searchParams.get('url') || '';
    let customCobalt = reqUrl.searchParams.get('cobaltUrl') || '';
    if (request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as { url?: string; cobaltUrl?: string };
      targetUrl = String(body.url || targetUrl || '').trim();
      customCobalt = String(body.cobaltUrl || customCobalt || '').trim();
    }
    const valid = validatePublicUrl(targetUrl);
    const normalized = valid.toString();
    const ytId = extractYouTubeId(normalized);
    const host = valid.hostname.toLowerCase();

    // 1) Cobalt API (custom instance first, then public pool)
    const cobaltList = customCobalt ? [customCobalt, ...COBALT_APIS] : COBALT_APIS;
    for (const apiBase of cobaltList) {
      try {
        const endpoint = validatePublicUrl(apiBase).toString();
        const data = await fetchJsonWithTimeout(
          endpoint,
          {
            method: 'POST',
            headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
            body: JSON.stringify({
              url: normalized,
              videoQuality: '1080',
              audioFormat: 'mp3',
              filenameStyle: 'pretty',
            }),
          },
          6500
        );
        if (data && (data.status === 'tunnel' || data.status === 'redirect' || data.status === 'stream') && typeof data.url === 'string') {
          const filename = sanitizeFilename(data.filename || 'Salman-Jatt-Video.mp4');
          return jsonResponse({
            ok: true,
            url: normalized,
            title: filename.replace(/\.[a-z0-9]{2,5}$/i, ''),
            engineUsed: 'cobalt',
            canDownloadDirectly: true,
            streams: [
              {
                id: '1080p',
                label: 'Best Quality MP4',
                shortLabel: 'HD MP4',
                category: 'video',
                container: filename.split('.').pop()?.toLowerCase() || 'mp4',
                sourceUrl: data.url,
                proxyDownloadUrl: buildProxyLink(data.url, filename),
                directMatch: true,
              },
            ],
            fallbackMirrorUrl: FALLBACK_WEB_URL,
          });
        }
      } catch {
        // continue
      }
    }

    // 2) TikTok via TikWM
    if (host.includes('tiktok.com')) {
      const data = await fetchJsonWithTimeout(`https://www.tikwm.com/api/?url=${encodeURIComponent(normalized)}&hd=1`);
      const d = data?.code === 0 ? data.data : null;
      if (d && (d.hdplay || d.play)) {
        const title = sanitizeFilename(d.title || 'TikTok-Video');
        const streams: any[] = [];
        if (d.hdplay) {
          streams.push({
            id: '1080p',
            label: 'HD No Watermark',
            shortLabel: 'HD MP4',
            category: 'video',
            container: 'mp4',
            sourceUrl: d.hdplay,
            proxyDownloadUrl: buildProxyLink(d.hdplay, `${title}.mp4`),
            directMatch: true,
          });
        }
        if (d.play) {
          streams.push({
            id: '720p',
            label: 'No Watermark',
            shortLabel: 'MP4',
            category: 'video',
            container: 'mp4',
            sourceUrl: d.play,
            proxyDownloadUrl: buildProxyLink(d.play, `${title}.mp4`),
            directMatch: !d.hdplay,
          });
        }
        if (d.music) {
          streams.push({
            id: 'audio_320',
            label: 'TikTok Sound (MP3)',
            shortLabel: 'MP3',
            category: 'audio',
            container: 'mp3',
            sourceUrl: d.music,
            proxyDownloadUrl: buildProxyLink(d.music, `${title}.mp3`),
            directMatch: true,
          });
        }
        return jsonResponse({
          ok: true,
          url: normalized,
          title,
          author: d.author?.nickname || 'TikTok',
          thumbnailUrl: d.origin_cover || d.cover || null,
          engineUsed: 'tikwm',
          canDownloadDirectly: true,
          streams,
          fallbackMirrorUrl: FALLBACK_WEB_URL,
        });
      }
    }

    // 3) X / Twitter via FxTwitter
    const tweetId = normalized.match(/(?:twitter\.com|x\.com)\/[^/]+\/status(?:es)?\/(\d+)/i)?.[1];
    if (tweetId) {
      const data = await fetchJsonWithTimeout(`https://api.fxtwitter.com/i/status/${tweetId}`);
      const videos = data?.tweet?.media?.videos || [];
      if (videos.length > 0) {
        const title = sanitizeFilename((data.tweet.text || '').replace(/https?:\/\/\S+/g, '').trim() || `X-Video-${tweetId}`);
        const variants = (videos[0].variants || [])
          .filter((v: any) => typeof v?.url === 'string' && String(v?.content_type || '').includes('mp4'))
          .sort((a: any, b: any) => (b.bitrate || 0) - (a.bitrate || 0));
        const streams = variants.slice(0, 4).map((v: any, idx: number) => ({
          id: idx === 0 ? '1080p' : `v_${idx}`,
          label: idx === 0 ? 'Best MP4' : `MP4 Variant ${idx + 1}`,
          shortLabel: idx === 0 ? 'Best MP4' : 'MP4',
          category: 'video',
          container: 'mp4',
          sourceUrl: v.url,
          proxyDownloadUrl: buildProxyLink(v.url, `${title}.mp4`),
          directMatch: idx === 0,
        }));
        if (streams.length > 0) {
          return jsonResponse({
            ok: true,
            url: normalized,
            title,
            thumbnailUrl: videos[0].thumbnail_url || null,
            engineUsed: 'fxtwitter',
            canDownloadDirectly: true,
            streams,
            fallbackMirrorUrl: FALLBACK_WEB_URL,
          });
        }
      }
    }

    // 4) YouTube via Piped & Invidious
    if (ytId) {
      for (const base of PIPED_APIS) {
        const d = await fetchJsonWithTimeout(`${base}/streams/${ytId}`, {}, 6000);
        if (!d || d.error) continue;
        const title = sanitizeFilename(d.title || 'YouTube-Video');
        const videoStreams = (Array.isArray(d.videoStreams) ? d.videoStreams : [])
          .filter((v: any) => v?.videoOnly === false && typeof v?.url === 'string' && !/\.m3u8|\.mpd/i.test(v.url));
        const audioStreams = (Array.isArray(d.audioStreams) ? d.audioStreams : [])
          .filter((a: any) => typeof a?.url === 'string' && !/\.m3u8|\.mpd/i.test(a.url));
        if (videoStreams.length > 0 || audioStreams.length > 0) {
          const streams = [
            ...videoStreams.map((v: any, i: number) => ({
              id: v.quality || `v_${i}`,
              label: `${v.quality || 'HD'} MP4`,
              shortLabel: v.quality || 'MP4',
              category: 'video',
              container: 'mp4',
              sourceUrl: v.url,
              proxyDownloadUrl: buildProxyLink(v.url, `${title}.mp4`),
              directMatch: true,
            })),
            ...audioStreams.slice(0, 2).map((a: any, i: number) => ({
              id: `audio_${i}`,
              label: `Audio (${a.quality || 'Best'})`,
              shortLabel: 'Audio',
              category: 'audio',
              container: String(a.format || 'm4a').toLowerCase().includes('webm') ? 'webm' : 'm4a',
              sourceUrl: a.url,
              proxyDownloadUrl: buildProxyLink(a.url, `${title}.m4a`),
              directMatch: true,
            })),
          ];
          return jsonResponse({
            ok: true,
            url: normalized,
            title,
            author: d.uploader || 'YouTube',
            thumbnailUrl: `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
            engineUsed: 'piped',
            canDownloadDirectly: true,
            streams,
            fallbackMirrorUrl: FALLBACK_WEB_URL,
          });
        }
      }

      for (const base of INVIDIOUS_APIS) {
        const d = await fetchJsonWithTimeout(`${base}/api/v1/videos/${ytId}`, {}, 6000);
        if (!d || d.error) continue;
        const title = sanitizeFilename(d.title || 'YouTube-Video');
        const formatStreams = (Array.isArray(d.formatStreams) ? d.formatStreams : [])
          .filter((v: any) => typeof v?.url === 'string' && !/\.m3u8|\.mpd/i.test(v.url));
        if (formatStreams.length > 0) {
          const streams = formatStreams.map((v: any, i: number) => ({
            id: v.qualityLabel || `v_${i}`,
            label: `${v.qualityLabel || 'HD'} MP4`,
            shortLabel: v.qualityLabel || 'MP4',
            category: 'video',
            container: 'mp4',
            sourceUrl: v.url,
            proxyDownloadUrl: buildProxyLink(v.url, `${title}.mp4`),
            directMatch: true,
          }));
          return jsonResponse({
            ok: true,
            url: normalized,
            title,
            author: d.author || 'YouTube',
            thumbnailUrl: `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
            engineUsed: 'invidious',
            canDownloadDirectly: true,
            streams,
            fallbackMirrorUrl: FALLBACK_WEB_URL,
          });
        }
      }

      return jsonResponse({
        ok: true,
        url: normalized,
        title: 'YouTube Video',
        thumbnailUrl: `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
        engineUsed: 'oembed',
        canDownloadDirectly: false,
        streams: [],
        fallbackMirrorUrl: FALLBACK_WEB_URL,
        note: 'Direct YouTube stream blocked — open https://cobalt.tools/ (paste copied link) or use SSYouTube / Y2Mate backup mirrors.',
      });
    }

    return jsonResponse({
      ok: false,
      error: 'No direct stream extracted from this URL.',
      fallbackMirrorUrl: FALLBACK_WEB_URL,
    }, 422);
  } catch (err: any) {
    return jsonResponse(
      { ok: false, error: err?.message || 'Invalid URL.', fallbackMirrorUrl: FALLBACK_WEB_URL },
      400
    );
  }
}

async function handleProxyDownload(request: Request): Promise<Response> {
  try {
    const reqUrl = new URL(request.url);
    const rawTarget = reqUrl.searchParams.get('url') || '';
    if (!rawTarget) {
      return jsonResponse({ error: 'Missing stream URL.' }, 400);
    }
    const validTarget = validatePublicUrl(rawTarget);
    const requestedName = reqUrl.searchParams.get('filename') || '';
    const baseName = requestedName || validTarget.pathname.split('/').pop() || 'Salman-Jatt-Media.mp4';
    const safeName = sanitizeFilename(baseName, 'Salman-Jatt-Media.mp4');
    const isMediaExt = /\.(mp4|mkv|webm|mov|m4v|mp3|m4a|wav|ogg|flac|aac)$/i.test(safeName);

    const upstream = await safeProxyFetch(validTarget.toString(), request.headers.get('range'));
    if (!upstream.ok && upstream.status !== 206) {
      return jsonResponse({ error: `Upstream returned HTTP ${upstream.status}.` }, upstream.status === 404 ? 404 : 502);
    }

    const ct = (upstream.headers.get('content-type') || '').toLowerCase();
    if (
      isMediaExt &&
      (ct.startsWith('text/html') ||
        ct.startsWith('application/json') ||
        ct.startsWith('text/plain') ||
        ct.startsWith('application/xml'))
    ) {
      return jsonResponse({ error: 'Upstream returned a webpage instead of a media stream.' }, 502);
    }

    const outHeaders = new Headers({
      'Content-Type': ct && ct !== 'application/octet-stream' ? ct : 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${safeName.replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(safeName)}`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
      ...CORS_HEADERS,
    });
    const cl = upstream.headers.get('content-length');
    if (cl) outHeaders.set('Content-Length', cl);
    const cr = upstream.headers.get('content-range');
    if (cr) outHeaders.set('Content-Range', cr);
    const ar = upstream.headers.get('accept-ranges');
    if (ar) outHeaders.set('Accept-Ranges', ar);

    return new Response(upstream.body, {
      status: upstream.status === 206 ? 206 : 200,
      headers: outHeaders,
    });
  } catch (err: any) {
    return jsonResponse({ error: err?.message || 'Proxy download failed.' }, 400);
  }
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS' && url.pathname.startsWith('/api/')) {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
    if (url.pathname === '/api/extract' && (request.method === 'GET' || request.method === 'POST')) {
      return handleExtract(request);
    }
    if (url.pathname === '/api/proxy-download' && request.method === 'GET') {
      return handleProxyDownload(request);
    }
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return new Response('Salman Jatt Worker is online. Use /api/extract and /api/proxy-download.', {
      status: 200,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  },
};
