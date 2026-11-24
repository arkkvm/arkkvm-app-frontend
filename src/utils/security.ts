import { env } from './env';

function hasUnsafeUrlInput(value: string): boolean {
  return /[\u0000-\u0020\u007f-\u009f\\]/.test(value) ||
    /%(?:0[0-9a-f]|1[0-9a-f]|7f|5c)/i.test(value);
}

/** Validate web URLs without granting OAuth redirect trust. */
export function getSafeExternalUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value || hasUnsafeUrlInput(value)) return null;
  if (!/^https?:\/\//i.test(value)) return null;
  try {
    const url = new URL(value);
    if (url.username || url.password || !url.hostname) return null;
    const loopback = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    if (loopback && !env.isDev) return null;
    if (url.protocol !== 'https:' && !(env.isDev && loopback && url.protocol === 'http:')) return null;
    return url.href;
  } catch {
    return null;
  }
}

/** Validate configured cloud/device addresses, including self-hosted HTTP deployments. */
export function normalizeCloudOrigin(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const raw = value.trim();
  if (!raw || hasUnsafeUrlInput(raw) || !/^https?:\/\//i.test(raw)) return null;
  try {
    const url = new URL(raw);
    if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password) return null;
    return url.origin;
  } catch {
    return null;
  }
}

/** Device return links accept literal private addresses or mDNS, never public websites. */
export function normalizeDeviceReturnOrigin(value: unknown): string | null {
  const origin = normalizeCloudOrigin(value);
  if (!origin) return null;
  const host = new URL(origin).hostname;
  const privateV4 = /^(10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$/.test(host);
  const privateV6 = /^\[(?:f[cd][0-9a-f]{2}:|fe[89ab][0-9a-f]:)/i.test(host);
  const mdns = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.local$/i.test(host);
  return privateV4 || privateV6 || mdns || (env.isDev && /^(localhost|127\.0\.0\.1)$/.test(host)) ? origin : null;
}

/** Generic redirects allow only local paths or the current origin, including self-hosted clouds. */
export function getSafeRedirectUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value || hasUnsafeUrlInput(value)) return null;
  if (value.startsWith('/')) {
    if (value.startsWith('//') || /^\/(?:%2f|%5c)/i.test(value)) return null;
    return value;
  }
  const origin = normalizeCloudOrigin(value);
  return origin && origin === window.location.origin ? new URL(value).href : null;
}

/** Syntax only. Device identity and ownership must be verified by the backend. */
export function normalizeDeviceId(value: unknown): string | null {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,255}$/.test(value)
    ? value : null;
}

/**
 * Sanitize a string for safe HTML rendering to prevent XSS attacks.
 * Escapes HTML special characters: < > " '
 */
export function sanitizeError(msg: string): string {
  return msg
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;');
}

/** Remove callback credentials from the visible URL after the page captures them.
 * This limits history/referrer exposure; it cannot undo the incoming HTTP request.
 */
export function clearOAuthCredentialsFromAddressBar(): void {
  const url = new URL(window.location.href);
  const keys = ['token', 'loginToken', 'oidcGoogle', 'clientId'];
  if (!keys.some(key => url.searchParams.has(key))) return;
  for (const key of keys) url.searchParams.delete(key);
  window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
}
