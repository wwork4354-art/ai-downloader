/**
 * Cloudflare Pages Functions / Workers endpoint: GET /api/download?url=...&filename=...
 *
 * Streams the remote media file directly with:
 *   Content-Disposition: attachment; filename="..."
 *   Content-Type: application/octet-stream
 * so Chrome/Edge save the file directly into the user's PC Downloads folder
 * instead of opening a new tab or inline media player.
 */

const BLOCKED_HOSTS = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata',
  'instance-data',
]);

function isPrivateIpLiteral(host: string): boolean {
  const lower = host.trim().toLowerCase().replace(/^\[|\]$/g, '');
  const v4 = lower.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a >= 224) return true;
    return false;
  }
  if (lower.includes(':')) {
    return (
      lower === '::' ||
      lower === '::1' ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('fe8') ||
      lower.startsWith('fe9') ||
      lower.startsWith('fea') ||
      lower.startsWith('feb') ||
      lower.startsWith('::ffff:')
    );
  }
  return false;
}

function validateRemoteUrl(rawUrl: string): URL {
  if (!rawUrl || rawUrl.length > 4096) {
    throw new Error('Missing or invalid url parameter.');
  }
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs are permitted.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('URLs containing credentials are not permitted.');
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || BLOCKED_HOSTS.has(host) || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('Local or internal hosts are blocked.');
  }
  if (isPrivateIpLiteral(host)) {
    throw new Error('Private or loopback IP addresses are blocked.');
  }
  return parsed;
}

function sanitizeFilename(name: string, fallback = 'video.mp4'): string {
  const cleaned = (name || '')
    .replace(/[\x00-\x1f\x7f<>:"/\\|?*"]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .slice(0, 140);
  const finalName = cleaned || fallback;
  return /\.[a-z0-9]{2,5}$/i.test(finalName) ? finalName : `${finalName}.mp4`;
}

function jsonError(message: string, status: number): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  });
}

export const onRequestOptions = async (): Promise<Response> => {
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Range, Content-Type',
      'Access-Control-Expose-Headers': 'Content-Disposition, Content-Length, Content-Range, Accept-Ranges',
    },
  });
};

export const onRequestGet = async (context: { request: Request }): Promise<Response> => {
  const reqUrl = new URL(context.request.url);
  const rawTarget = (reqUrl.searchParams.get('url') || '').trim();
  const safeName = sanitizeFilename(reqUrl.searchParams.get('filename') || 'video.mp4');

  if (!rawTarget) {
    return jsonError('Missing url query parameter.', 400);
  }

  let currentUrl: string;
  try {
    currentUrl = validateRemoteUrl(rawTarget).toString();
  } catch (err) {
    return jsonError(err instanceof Error ? err.message : 'Invalid URL.', 400);
  }

  const upstreamHeaders = new Headers({
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  });
  const incomingRange = context.request.headers.get('range');
  if (incomingRange && /^bytes=\d*-\d*$/i.test(incomingRange.trim())) {
    upstreamHeaders.set('Range', incomingRange.trim());
  }

  let upstreamRes: Response | null = null;
  for (let hop = 0; hop <= 6; hop++) {
    const res = await fetch(currentUrl, {
      method: 'GET',
      headers: upstreamHeaders,
      redirect: 'manual',
    });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) {
        upstreamRes = res;
        break;
      }
      try {
        currentUrl = validateRemoteUrl(new URL(location, currentUrl).toString()).toString();
      } catch (err) {
        return jsonError(err instanceof Error ? err.message : 'Blocked redirect target.', 400);
      }
      continue;
    }
    upstreamRes = res;
    break;
  }

  if (!upstreamRes) {
    return jsonError('Too many redirects while fetching remote file.', 502);
  }
  if (!upstreamRes.ok && upstreamRes.status !== 206) {
    return jsonError(`Upstream server returned HTTP ${upstreamRes.status}.`, upstreamRes.status >= 400 ? upstreamRes.status : 502);
  }

  const ct = (upstreamRes.headers.get('content-type') || '').toLowerCase();
  if (ct.includes('text/html') && !/\.html?$/i.test(safeName)) {
    return jsonError('Upstream returned an HTML page instead of a downloadable file.', 502);
  }

  const outHeaders = new Headers({
    'Content-Type': 'application/octet-stream',
    'Content-Disposition': `attachment; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(safeName)}`,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Expose-Headers': 'Content-Disposition, Content-Length, Content-Range, Accept-Ranges',
  });

  const cl = upstreamRes.headers.get('content-length');
  if (cl) outHeaders.set('Content-Length', cl);
  const ar = upstreamRes.headers.get('accept-ranges');
  if (ar) outHeaders.set('Accept-Ranges', ar);
  const cr = upstreamRes.headers.get('content-range');
  if (cr) outHeaders.set('Content-Range', cr);

  return new Response(upstreamRes.body, {
    status: upstreamRes.status,
    headers: outHeaders,
  });
};
