export interface SafeJsonResult<T = any> {
  ok: boolean;
  status: number;
  data: T | null;
  isJson: boolean;
  rawText: string;
  contentType: string;
}

/**
 * Safely reads a Fetch Response as JSON without ever throwing
 * "Unexpected end of JSON input" or "Unexpected token '<'" on empty
 * bodies, Cloudflare Workers SPA HTML fallbacks, or gateway errors.
 */
export async function safeReadJson<T = any>(res: Response): Promise<SafeJsonResult<T>> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  let rawText = '';
  try {
    rawText = await res.text();
  } catch {
    return {
      ok: res.ok,
      status: res.status,
      data: null,
      isJson: false,
      rawText: '',
      contentType,
    };
  }

  const trimmed = rawText.trim();
  if (!trimmed) {
    return {
      ok: res.ok,
      status: res.status,
      data: null,
      isJson: false,
      rawText,
      contentType,
    };
  }

  // Detect HTML SPA fallback pages immediately
  if (
    contentType.includes('text/html') ||
    /^<!doctype html/i.test(trimmed) ||
    /^<html[\s>]/i.test(trimmed)
  ) {
    return {
      ok: res.ok,
      status: res.status,
      data: null,
      isJson: false,
      rawText,
      contentType,
    };
  }

  try {
    const parsed = JSON.parse(trimmed) as T;
    return {
      ok: res.ok,
      status: res.status,
      data: parsed,
      isJson: true,
      rawText,
      contentType,
    };
  } catch {
    return {
      ok: res.ok,
      status: res.status,
      data: null,
      isJson: false,
      rawText,
      contentType,
    };
  }
}

/**
 * Returns true when an API response indicates the Express backend
 * is absent or returning a static-host fallback (e.g., Cloudflare Workers/Pages).
 */
export function isBackendUnavailable(parsed: SafeJsonResult<any>): boolean {
  if (parsed.isJson) return false;
  if (
    parsed.status === 404 ||
    parsed.status === 405 ||
    parsed.status === 501 ||
    parsed.status === 502 ||
    parsed.status === 503 ||
    parsed.status === 504
  ) {
    return true;
  }
  return !parsed.rawText.trim() || /^<!doctype html|^<html/i.test(parsed.rawText.trim());
}

/**
 * Fetch wrapper with an AbortController timeout so slow or unreachable
 * third-party APIs fail fast and allow automatic fallback.
 */
export async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 8000
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    window.clearTimeout(timer);
  }
}
