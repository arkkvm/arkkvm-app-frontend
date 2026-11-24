import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const fetchMock = vi.fn();
beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('RSB_BUILD_TARGET', 'cloud');
  vi.stubEnv('RSB_MODE', 'production');
  vi.stubEnv('DEV', false);
  vi.stubEnv('RSB_API_BASE_URL', 'https://api.arkkvm.com');
  vi.stubEnv('RSB_API_DOMAIN', 'https://api.arkkvm.com');
  vi.stubGlobal('window', { location: new URL('https://app-test.example.cn'), isSecureContext: true });
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
it('resolves once before the client uses its addresses and never switches after business failure', async () => {
  const config = { apiBaseUrl: 'https://api-test.example.cn', appBaseUrl: 'https://app-test.example.cn' };
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(config)));
  const { initializeCloudEnvironment, env } = await import('@/utils/env');
  const first = initializeCloudEnvironment();
  expect(initializeCloudEnvironment()).toBe(first);
  await first;
  expect(env.apiBaseUrl).toBe(config.apiBaseUrl);
  expect(env.appBaseUrl).toBe(config.appBaseUrl);
  expect(env.loginCloudUrl).toBe(config.apiBaseUrl);
  expect(env.signalingUrl).toBe('wss://api-test.example.cn/webrtc/signaling/client');
  const { request } = await import('@/api/request');
  localStorage.setItem('token', 'test-token');
  sessionStorage.setItem('csrfToken', 'test-csrf');
  fetchMock.mockResolvedValueOnce(new Response('{}', { status: 500 }));
  expect((await request.get('/me')).success).toBe(false);
  expect(fetchMock.mock.calls[1][0]).toBe('https://api-test.example.cn/me');
  const headers = fetchMock.mock.calls[1][1].headers as Headers;
  expect(headers.get('Authorization')).toBe('Bearer test-token');
  expect(headers.get('X-CSRF-Token')).toBe('test-csrf');
  await initializeCloudEnvironment();
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(env.apiBaseUrl).toBe(config.apiBaseUrl);
  localStorage.removeItem('token');
  sessionStorage.removeItem('csrfToken');
});
it.each(['development', 'device'])('preserves %s logic without fetching runtime config', async mode => {
  if (mode === 'development') vi.stubEnv('RSB_MODE', 'development');
  else vi.stubEnv('RSB_BUILD_TARGET', 'device');
  const { env, initializeCloudEnvironment } = await import('@/utils/env');
  const before = { api: env.apiBaseUrl, app: env.appBaseUrl, login: env.loginCloudUrl };
  await initializeCloudEnvironment();
  expect(fetchMock).not.toHaveBeenCalled();
  expect({ api: env.apiBaseUrl, app: env.appBaseUrl, login: env.loginCloudUrl }).toEqual(before);
});

it('keeps separately configured self-hosted API and login URLs on fallback', async () => {
  vi.stubGlobal('window', { location: new URL('https://self.example.com'), isSecureContext: true });
  vi.stubEnv('RSB_API_BASE_URL', 'https://self.example.com/api');
  vi.stubEnv('RSB_API_DOMAIN', 'https://login.self.example.com');
  fetchMock.mockResolvedValueOnce(new Response('', { status: 404 }));
  const { env, initializeCloudEnvironment } = await import('@/utils/env');
  const before = { api: env.apiBaseUrl, login: env.loginCloudUrl, signaling: env.signalingUrl };
  await initializeCloudEnvironment();
  expect({ api: env.apiBaseUrl, login: env.loginCloudUrl, signaling: env.signalingUrl }).toEqual(before);
});

it('starts without injected addresses and derives both region links', async () => {
  for (const key of ['RSB_API_BASE_URL', 'RSB_API_DOMAIN', 'RSB_API_BASE_URL_CLOUD', 'RSB_APP_BASE_URL_CLOUD', 'RSB_API_BASE_URL_CLOUD_CN', 'RSB_APP_BASE_URL_CLOUD_CN']) vi.stubEnv(key, '');
  fetchMock.mockResolvedValueOnce(new Response('', { status: 404 }));
  const { env, initializeCloudEnvironment, cloudRegions } = await import('@/utils/env');
  await initializeCloudEnvironment();
  expect(env.apiBaseUrl).toBe('https://api-test.example.cn');
  expect(env.loginCloudUrl).toBe('https://api-test.example.cn');
  expect(cloudRegions).toEqual([
    { id: 'global', apiUrl: 'https://api-test.example.com', appUrl: 'https://app-test.example.com' },
    { id: 'china', apiUrl: 'https://api-test.example.cn', appUrl: 'https://app-test.example.cn' },
  ]);
});

it.each(['https://www.jetkvm.cn', 'http://kvm.example.com:8080'])('routes API, login and signaling to self-hosted origin %s', async origin => {
  vi.stubGlobal('window', { location: new URL(origin), isSecureContext: origin.startsWith('https:') });
  vi.stubEnv('RSB_API_BASE_URL', '');
  vi.stubEnv('RSB_API_DOMAIN', '');
  fetchMock.mockResolvedValueOnce(new Response('', { status: 404 }));
  const { env, initializeCloudEnvironment } = await import('@/utils/env');
  await initializeCloudEnvironment();
  expect(env.apiBaseUrl).toBe(origin);
  expect(env.loginCloudUrl).toBe(origin);
  expect(env.appBaseUrl).toBe(origin);
  expect(env.signalingUrl).toBe(`${origin.replace(/^http/, 'ws')}/webrtc/signaling/client`);
  const { request } = await import('@/api/request');
  fetchMock.mockResolvedValueOnce(new Response('{}', { status: 500 }));
  expect((await request.get('/me')).success).toBe(false);
  expect(fetchMock.mock.calls[1][0]).toBe(`${origin}/me`);
  await initializeCloudEnvironment();
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(env.apiBaseUrl).toBe(origin);
});
