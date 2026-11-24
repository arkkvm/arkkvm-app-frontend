import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { request } from '@/api/request';

vi.mock('@/utils/env', () => ({ env: { target: 'cloud', apiBaseUrl: 'https://api.example.com' } }));
vi.mock('@/utils/common', () => ({ normalizeUrl: (value: string) => value }));
vi.mock('@/utils/logger', () => ({ createLogger: () => ({ debug: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));
const fetchMock = vi.fn();
beforeEach(() => {
  vi.useFakeTimers(); localStorage.clear(); sessionStorage.clear(); fetchMock.mockReset();
  localStorage.setItem('token', 'legacy-control-page-token');
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });
const success = (csrf?: string) => new Response(JSON.stringify({ success: true, code: 200, data: {} }), {
  headers: { 'Content-Type': 'application/json', ...(csrf ? { 'X-CSRF-Token': csrf } : {}) },
});

it('uses Cookie credentials for cloud reads without automatically sending a Bearer', async () => {
  fetchMock.mockResolvedValue(success('current-session-csrf'));
  expect((await request.get('/devices')).success).toBe(true);
  const [url, options] = fetchMock.mock.calls[0];
  expect(url).toBe('https://api.example.com/devices');
  expect(options.credentials).toBe('include');
  expect(options.headers.has('Authorization')).toBe(false);
  expect(localStorage.getItem('cloudCsrfToken')).toBe('current-session-csrf');
  expect(localStorage.getItem('token')).toBe('legacy-control-page-token');
});

it('sends session-bound CSRF with Cookie writes, including a newly opened tab', async () => {
  localStorage.setItem('cloudCsrfToken', 'current-session-csrf');
  sessionStorage.clear();
  fetchMock.mockResolvedValue(success());
  await request.post('/webrtc/ice_config', {});
  const [, options] = fetchMock.mock.calls[0];
  expect(options.credentials).toBe('include');
  expect(options.headers.get('X-CSRF-Token')).toBe('current-session-csrf');
  expect(options.headers.has('Authorization')).toBe(false);
});

it('preserves explicit isolated Bearer requests without sending browser Cookies or CSRF', async () => {
  localStorage.setItem('cloudCsrfToken', 'current-session-csrf');
  fetchMock.mockResolvedValue(success('foreign-csrf'));
  await request.get('/me', { baseURL: 'https://other.example.com', headers: { Authorization: 'Bearer explicit-token' } });
  const [, options] = fetchMock.mock.calls[0];
  expect(options.credentials).toBe('omit');
  expect(options.headers.get('Authorization')).toBe('Bearer explicit-token');
  expect(options.headers.has('X-CSRF-Token')).toBe(false);
  expect(localStorage.getItem('cloudCsrfToken')).toBe('current-session-csrf');
});


it('ignores an old response CSRF after the browser session changes', async () => {
  localStorage.setItem('cloudCsrfToken', 'old-session-csrf');
  let finish: ((body: unknown) => void) | undefined;
  const response = success();
  vi.spyOn(response, 'json').mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  fetchMock.mockResolvedValue(response);
  const pending = request.get('/me');
  await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
  localStorage.setItem('cloudCsrfToken', 'new-session-csrf');
  finish!({ csrfToken: 'old-session-csrf' });
  await pending;
  expect(localStorage.getItem('cloudCsrfToken')).toBe('new-session-csrf');
});

it('a delayed old 401 cannot clear a newer cloud login', async () => {
  localStorage.setItem('cloudCsrfToken', 'old-session-csrf');
  let finish: ((response: Response) => void) | undefined;
  fetchMock.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const pending = request.get('/devices');
  localStorage.setItem('cloudCsrfToken', 'new-session-csrf');
  localStorage.setItem('token', 'new-legacy-compat-token');
  finish!(new Response('{}', { status: 401, headers: { 'Content-Type': 'application/json' } }));
  expect((await pending).success).toBe(false);
  expect(localStorage.getItem('cloudCsrfToken')).toBe('new-session-csrf');
  expect(localStorage.getItem('token')).toBe('new-legacy-compat-token');
});
