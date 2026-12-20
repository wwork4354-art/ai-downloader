import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'node:path';

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let val = 0;
  for (const part of parts) {
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    val = ((val << 8) + n) >>> 0;
  }
  return val;
}

function inCidr(ipInt: number, base: string, maskBits: number): boolean {
  const baseInt = ipv4ToInt(base);
  if (baseInt === null) return false;
  const mask = maskBits === 0 ? 0 : (~0 << (32 - maskBits)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}

export function isPrivateOrReservedIp(ip: string): boolean {
  const lower = ip.trim().toLowerCase();

  // IPv4-mapped IPv6 address (e.g. ::ffff:127.0.0.1)
  if (lower.startsWith('::ffff:')) {
    const v4Part = lower.slice(7);
    if (net.isIPv4(v4Part)) {
      return isPrivateOrReservedIp(v4Part);
    }
    const hexParts = v4Part.split(':');
    if (hexParts.length === 2) {
      const hi = parseInt(hexParts[0], 16);
      const lo = parseInt(hexParts[1], 16);
      if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
        const reconstructed = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
        return isPrivateOrReservedIp(reconstructed);
      }
    }
  }

  if (net.isIPv4(lower)) {
    const n = ipv4ToInt(lower);
    if (n === null) return true;
    return (
      inCidr(n, '0.0.0.0', 8) ||
      inCidr(n, '10.0.0.0', 8) ||
      inCidr(n, '100.64.0.0', 10) ||
      inCidr(n, '127.0.0.0', 8) ||
      inCidr(n, '169.254.0.0', 16) ||
      inCidr(n, '172.16.0.0', 12) ||
      inCidr(n, '192.0.0.0', 24) ||
      inCidr(n, '192.0.2.0', 24) ||
      inCidr(n, '192.168.0.0', 16) ||
      inCidr(n, '198.18.0.0', 15) ||
      inCidr(n, '198.51.100.0', 24) ||
      inCidr(n, '203.0.113.0', 24) ||
      inCidr(n, '224.0.0.0', 4) ||
      inCidr(n, '240.0.0.0', 4)
    );
  }

  if (net.isIPv6(lower)) {
    return (
      lower === '::' ||
      lower === '::1' ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('fe8') ||
      lower.startsWith('fe9') ||
      lower.startsWith('fea') ||
      lower.startsWith('feb') ||
      lower.startsWith('ff')
    );
  }

  return true;
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata',
  'instance-data',
]);

export async function validatePublicHttpUrl(rawUrl: string): Promise<URL> {
  if (typeof rawUrl !== 'string' || rawUrl.trim().length === 0 || rawUrl.length > 4096) {
    throw new Error('Please enter a valid web URL.');
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('URL format is invalid. Include https:// or http://.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs are supported.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('URLs containing embedded credentials are not permitted.');
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || BLOCKED_HOSTNAMES.has(host) || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('Access to local or internal network hosts is blocked.');
  }

  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error('Access to private or loopback IP addresses is blocked.');
    }
    return parsed;
  }

  let resolved: Array<{ address: string }>;
  try {
    resolved = await dns.lookup(host, { all: true });
  } catch {
    // Allow hostname format validation error to surface cleanly
    throw new Error(`Could not resolve host "${host}". Check the URL or network connection.`);
  }

  if (!resolved.length) {
    throw new Error(`Could not resolve host "${host}".`);
  }

  for (const record of resolved) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new Error('Host resolves to a restricted private network address.');
    }
  }

  return parsed;
}

export async function safeFetch(
  initialUrl: string,
  init: RequestInit = {},
  maxRedirects = 5,
  timeoutMs = 12000
): Promise<{ response: Response; finalUrl: string }> {
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const valid = await validatePublicHttpUrl(currentUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    const onExternalAbort = () => controller.abort();
    if (init.signal) {
      if (init.signal.aborted) {
        clearTimeout(timer);
        throw new DOMException('Aborted', 'AbortError');
      }
      init.signal.addEventListener('abort', onExternalAbort, { once: true });
    }

    try {
      const response = await fetch(valid.toString(), {
        ...init,
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          ...(init.headers ?? {}),
        },
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) {
          return { response, finalUrl: valid.toString() };
        }
        await response.body?.cancel().catch(() => {});
        const nextUrl = new URL(location, valid).toString();
        currentUrl = nextUrl;
        continue;
      }

      return { response, finalUrl: valid.toString() };
    } finally {
      clearTimeout(timer);
      if (init.signal) {
        init.signal.removeEventListener('abort', onExternalAbort);
      }
    }
  }

  throw new Error('Too many redirects while fetching the URL.');
}

export function sanitizeFilename(name: string, fallback = 'velograb_media'): string {
  const cleaned = String(name || '')
    .replace(/[\x00-\x1f\x7f<>:"/\\|?*]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .slice(0, 120);
  return cleaned || fallback;
}

export function resolveSafeChildPath(baseDir: string, ...segments: string[]): string {
  const normalizedBase = path.resolve(baseDir);
  const resolved = path.resolve(normalizedBase, ...segments);
  if (!resolved.startsWith(normalizedBase + path.sep)) {
    throw new Error('Invalid file path outside storage directory.');
  }
  return resolved;
}
