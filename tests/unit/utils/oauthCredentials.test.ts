import { afterEach, expect, it } from 'vitest';
import { clearOAuthCredentialsFromAddressBar } from '@/utils/security';
import { beginCloudRegistrationContext, readCloudRegistrationContext, saveCloudRegistrationName, clearCloudRegistrationCredentials } from '@/utils/cloudRegistrationContext';

afterEach(() => { window.history.replaceState(null, '', '/'); sessionStorage.clear(); });

it('removes every credential occurrence while preserving routing and history state', () => {
  const state = { idx: 3, key: 'callback' };
  window.history.replaceState(state, '', '/ad-login?token=pair&token=other&loginToken=web&oidcGoogle=id&clientId=client&deviceId=dev&sn=1#completion');
  clearOAuthCredentialsFromAddressBar();
  expect(window.location.search).toBe('?deviceId=dev&sn=1');
  expect(window.location.hash).toBe('#completion');
  expect(window.history.state).toEqual(state);
  clearOAuthCredentialsFromAddressBar();
  expect(window.location.search).toBe('?deviceId=dev&sn=1');
});

it('stores only request metadata, never credentials supplied by an older frontend', () => {
  const input = { requestId: 'request-1', deviceId: 'dev', deviceReturnTo: 'https://device.test/ad-login',
    oidcGoogle: 'google-token', clientId: 'google-client', webToken: 'cloud-session', pairingToken: 'pairing-token' };
  beginCloudRegistrationContext(input);
  const context = readCloudRegistrationContext('dev');
  expect(context).toMatchObject({ deviceId: 'dev', requestId: 'request-1' });
  expect(saveCloudRegistrationName('dev', 'My device')).toBe(true);
  const saved = sessionStorage.getItem('arkkvm:pending-cloud-registration')!;
  expect(saved).not.toMatch(/google-token|google-client|cloud-session|pairing-token/);
  for (const key of ['pairingToken', 'webToken', 'oidcGoogle', 'clientId']) expect(JSON.parse(saved)).not.toHaveProperty(key);
});

it('removes credentials persisted by older frontends while preserving request metadata', () => {
  sessionStorage.setItem('arkkvm:pending-cloud-registration', JSON.stringify({
    requestId: 'request-1', deviceId: 'dev', deviceReturnTo: 'https://device.test/ad-login',
    name: 'My device', createdAt: Date.now(), oidcGoogle: 'google-token', clientId: 'google-client', webToken: 'cloud-session', pairingToken: 'pairing-token',
  }));
  clearCloudRegistrationCredentials();
  const saved = sessionStorage.getItem('arkkvm:pending-cloud-registration')!;
  expect(JSON.parse(saved)).toMatchObject({ requestId: 'request-1', name: 'My device' });
  expect(saved).not.toMatch(/google-token|google-client|cloud-session|pairing-token/);
  for (const key of ['pairingToken', 'webToken', 'oidcGoogle', 'clientId']) expect(JSON.parse(saved)).not.toHaveProperty(key);
});
