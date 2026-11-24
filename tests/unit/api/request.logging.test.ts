import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { request } from '@/api/request';
import { configureLogger, LogLevel, resetLoggerConfig } from '@/utils/logger';

vi.mock('@/utils/env', () => ({ env: { target: 'cloud', apiBaseUrl: 'https://api.example.com' } }));
vi.mock('@/utils/common', () => ({ normalizeUrl: (value: string) => value }));
vi.mock('@/utils/version', () => ({ isDevelopment: () => false, isProduction: () => true }));

beforeEach(() => {
  configureLogger({ enableConsole: true, level: LogLevel.DEBUG, productionLevel: LogLevel.DEBUG });
  sessionStorage.clear();
  localStorage.clear();
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); resetLoggerConfig(); });

it('stores CSRF from headers/body without logging either value', async () => {
  const debug = vi.spyOn(console, 'debug').mockImplementation(() => {});
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ csrfToken: 'test-body-csrf' }), {
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': 'test-header-csrf' },
  })));
  expect((await request.get('/me')).success).toBe(true);
  expect(localStorage.getItem('cloudCsrfToken')).toBe('test-header-csrf');
  expect(JSON.stringify(debug.mock.calls)).not.toMatch(/test-(body|header)-csrf/);
});
it('logs HTTP status without dumping server error payloads', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'debug').mockImplementation(() => {});
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
    message: 'server echoed test-secret', password: 'test-password', nested: { csrfToken: 'test-csrf' },
  }), { status: 500, headers: { 'Content-Type': 'application/json' } })));
  const response = await request.get('/me');
  expect(response.code).toBe(500);
  expect(response.message).toBe('server echoed test-secret');
  const output = JSON.stringify(error.mock.calls);
  expect(output).not.toMatch(/test-(secret|password|csrf)/);
  expect(output).toContain('500');
});
