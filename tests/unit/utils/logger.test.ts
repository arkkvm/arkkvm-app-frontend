import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureLogger, createLogger, LogLevel, resetLoggerConfig } from '@/utils/logger';
import { redactLog } from '@/utils/redactLog';

vi.mock('@/utils/version', () => ({ isDevelopment: () => false, isProduction: () => true }));

beforeEach(() => {
  configureLogger({ enableConsole: true, level: LogLevel.DEBUG, productionLevel: LogLevel.DEBUG });
});
afterEach(() => { vi.restoreAllMocks(); resetLoggerConfig(); });

describe('credential redaction with diagnostic logging enabled', () => {
  it('redacts nested credentials without changing source objects or diagnostics', () => {
    const source = { code: 500, duration: 42, requestId: 'req-123', nested: [
      { password: 'test-password', access_token: 'test-access', refreshToken: 'test-refresh', csrfToken: 'test-csrf' },
      { headers: { Authorization: 'Bearer test-auth', 'X-CSRF-Token': 'test-header' } },
    ] };
    const output = JSON.stringify(redactLog(source));
    for (const secret of ['test-password', 'test-access', 'test-refresh', 'test-csrf', 'test-auth', 'test-header']) {
      expect(output).not.toContain(secret);
    }
    expect(output).toContain('req-123');
    expect(output).toContain('500');
    expect(output).toContain('42');
    expect(source.nested[0]).toHaveProperty('password', 'test-password');
  });
  it('handles real Headers, Map and URLSearchParams', () => {
    const output = JSON.stringify(redactLog({
      headers: new Headers({ Authorization: 'Bearer test-auth', 'X-CSRF-Token': 'test-csrf', Cookie: 'session=test-cookie', 'X-Request-ID': 'req-1' }),
      params: new URLSearchParams('access_token=test-access&refresh_token=test-refresh'),
      map: new Map([['password', 'test-password']]),
    }));
    expect(output).not.toMatch(/test-(auth|csrf|cookie|access|refresh|password)/);
    expect(output).toContain('req-1');
  });
  it('redacts non-enumerable Error fields, stack, nested cause and request config', () => {
    const error = new Error('request failed: csrfToken=test-csrf');
    Object.defineProperty(error, 'cause', { value: { config: { headers: new Headers({ Authorization: 'Bearer test-auth' }) }, password: 'test-password' } });
    error.stack = 'Error: access_token=test-access\n at test.ts:12';
    const output = JSON.stringify(redactLog(error));
    expect(output).not.toMatch(/test-(csrf|auth|password|access)/);
    expect(output).toContain('test.ts:12');
  });
  it('also removes credential values echoed in error messages', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const error = new Error('Failed using test-password');
    Object.defineProperty(error, 'cause', { value: { password: 'test-password' } });
    createLogger('API').error('Server echoed test-password', error);
    expect(JSON.stringify(spy.mock.calls)).not.toContain('test-password');
  });
  it('redacts labeled text, JSON and URL credentials', () => {
    const output = String(redactLog('https://user:test-password@example.com/?access_token=test-access&requestId=req-1 {"refreshToken":"test-refresh"} Authorization: Bearer test-auth'));
    expect(output).not.toMatch(/test-(password|access|refresh|auth)/);
    expect(output).toContain('requestId=req-1');
  });
  it('does not invoke getters and tolerates cycles and deep objects', () => {
    const getter = vi.fn(() => 'test-password');
    const data: Record<string, unknown> = { code: 500 };
    Object.defineProperty(data, 'payload', { get: getter });
    data.self = data;
    expect(JSON.stringify(redactLog(data))).toContain('[Circular]');
    expect(getter).not.toHaveBeenCalled();
  });
  it.each(['debug', 'info', 'warn', 'error'] as const)('sanitizes console.%s', level => {
    const spy = vi.spyOn(console, level).mockImplementation(() => {});
    createLogger('API')[level]('access_token=test-access', { password: 'test-password', code: 500 });
    const output = JSON.stringify(spy.mock.calls);
    expect(output).not.toMatch(/test-(access|password)/);
    expect(output).toContain('API');
    expect(output).toContain('500');
  });
  it('sanitizes table, group and timer labels', () => {
    const table = vi.spyOn(console, 'table').mockImplementation(() => {});
    const group = vi.spyOn(console, 'group').mockImplementation(() => {});
    const time = vi.spyOn(console, 'time').mockImplementation(() => {});
    const timeEnd = vi.spyOn(console, 'timeEnd').mockImplementation(() => {});
    const logger = createLogger('API');
    logger.table({ csrfToken: 'test-csrf' });
    logger.group('password=test-password');
    logger.time('access_token=test-access');
    logger.timeEnd('access_token=test-access');
    expect(JSON.stringify([table.mock.calls, group.mock.calls, time.mock.calls, timeEnd.mock.calls])).not.toMatch(/test-(csrf|password|access)/);
    expect(time.mock.calls).toEqual(timeEnd.mock.calls);
  });
});
