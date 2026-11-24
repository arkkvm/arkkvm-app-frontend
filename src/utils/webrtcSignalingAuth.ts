import { captureCsrfRequest, isCurrentCsrfRequest, updateCsrfToken } from '@/api/csrfSession';

/** Verify the HttpOnly Cookie; return a non-authenticating marker for UI session guards. */
export async function verifyCloudSession(apiUrl: string, signal: AbortSignal): Promise<string> {
  const context = captureCsrfRequest(localStorage.getItem('cloudCsrfToken'), false, true);
  const url = new URL(`${apiUrl.replace(/\/+$/, '')}/me`, window.location.href);
  if (url.protocol !== 'https:') throw new Error('HTTPS session required');
  const response = await fetch(url.toString(), {
    method: 'GET',
    credentials: 'include',
    redirect: 'error',
    cache: 'no-store',
    signal,
  });
  const csrf = response.headers?.get('X-CSRF-Token');
  const reference = response.headers?.get('X-Session-Reference');
  if (!response.ok || !csrf || !reference || !/^[a-f0-9]{64}$/.test(reference))
    throw new Error('Browser session unavailable');
  const body: unknown = await response.json();
  if (
    !body ||
    typeof body !== 'object' ||
    !('success' in body) ||
    body.success !== true ||
    !('data' in body) ||
    !body.data ||
    typeof body.data !== 'object' ||
    !('id' in body.data) ||
    (typeof body.data.id !== 'number' && typeof body.data.id !== 'string')
  )
    throw new Error('Browser session unavailable');
  if (signal.aborted || !isCurrentCsrfRequest(context)) throw new Error('Browser session changed');
  updateCsrfToken(csrf, context);
  return `cookie-session:${reference}`;
}

/** Cloud sockets carry only Cookies; LAN keeps its original CSRF URL. */
export function buildSignalingConnection(
  serverUrl: string,
  clientType: 'user' | 'agent',
  cookieAuth = false
): { url: string; getUrl: () => string } {
  if (!serverUrl) return { url: '', getUrl: () => '' };
  const url = new URL(serverUrl, window.location.href);
  url.searchParams.set('clientType', clientType);
  if (cookieAuth) {
    if (url.protocol !== 'wss:') return { url: '', getUrl: () => '' };
    url.searchParams.delete('token');
    url.searchParams.delete('sessionRef');
  }
  return { url: url.toString(), getUrl: () => url.toString() };
}
