import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { beginCloudRegistrationContext, readCloudRegistrationContext, logCloudRegistration } from '@/utils/cloudRegistrationContext';
import { configureLogger, LogLevel, resetLoggerConfig } from '@/utils/logger';
const key = 'arkkvm:pending-cloud-registration';
beforeEach(() => { sessionStorage.clear(); vi.useFakeTimers(); });
afterEach(() => { sessionStorage.clear(); vi.useRealTimers(); vi.restoreAllMocks(); resetLoggerConfig(); });
function seed() {
  beginCloudRegistrationContext({ requestId:'request-1', deviceId: 'device-123', deviceReturnTo: 'http://192.168.2.28/ad-login' });

}
it('removes expired credentials from storage rather than only hiding them', () => {
  seed();
  vi.advanceTimersByTime(5 * 60 * 1000 + 1);
  expect(readCloudRegistrationContext('device-123')).toBeNull();
  expect(sessionStorage.getItem(key)).toBeNull();
});
it('preserves valid credentials when another device is queried', () => {
  seed();
  expect(readCloudRegistrationContext('other-device')).toBeNull();
  expect(readCloudRegistrationContext('device-123')?.requestId).toBe('request-1');
});
it('removes malformed context', () => {
  sessionStorage.setItem(key, '{invalid');
  expect(readCloudRegistrationContext('device-123')).toBeNull();
  expect(sessionStorage.getItem(key)).toBeNull();
});
it('redacts sensitive diagnostic details through the shared logger', () => {
  configureLogger({ enableConsole: true, level: LogLevel.INFO, productionLevel: LogLevel.INFO });
  const spy = vi.spyOn(console, 'info').mockImplementation(() => {});
  logCloudRegistration('test', 'device-123', {}, { password: 'test-password', url: 'https://example.com/?token=test-token' });
  const output = JSON.stringify(spy.mock.calls);
  expect(output).not.toContain('test-password');
  expect(output).not.toContain('test-token');
  expect(output).toContain('device-123');
});

it('returns null when storage access and cleanup are both blocked', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
  vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => { throw new Error('blocked'); });
  expect(readCloudRegistrationContext('device-123')).toBeNull();
});
it('deletes context with an invalid stored device identity', () => {
  seed();
  const context = JSON.parse(sessionStorage.getItem(key)!);
  sessionStorage.setItem(key, JSON.stringify({ ...context, deviceId: '../invalid' }));
  expect(readCloudRegistrationContext('device-123')).toBeNull();
  expect(sessionStorage.getItem(key)).toBeNull();
});

it('does not retain old credentials in parsed context', () => {
 seed();
 const value=JSON.parse(sessionStorage.getItem(key)!);
 sessionStorage.setItem(key,JSON.stringify({...value,webToken:'old',pairingToken:'old',oidcGoogle:'old',clientId:'old'}));
 const parsed=readCloudRegistrationContext('device-123');
 expect(parsed).not.toHaveProperty('webToken');expect(parsed).not.toHaveProperty('pairingToken');
 expect(parsed).not.toHaveProperty('oidcGoogle');expect(parsed).not.toHaveProperty('clientId');
});
