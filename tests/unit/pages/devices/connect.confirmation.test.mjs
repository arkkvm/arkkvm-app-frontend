import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import ConnectDevicePage from '@/pages/devices/connect.page';
import {
  beginCloudRegistrationContext,
  readCloudRegistrationContext,
} from '@/utils/cloudRegistrationContext';

const m = vi.hoisted(() => ({
  props: null, getUserInfo: vi.fn(), logout: vi.fn(), navigate: vi.fn(),
  post: vi.fn(), remove: vi.fn(), replace: vi.fn(), t: key => key,
}));
const id = '990b8c482d2f6afb';
vi.mock('@/api', () => ({ request: { post: m.post, delete: m.remove } }));
vi.mock('@/stores', () => ({ useAppStore: selector => selector(m) }));
vi.mock('@/components/auth/ConnectDevice', () => ({ default: props => {
  m.props = props;
  return React.createElement('div');
} }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: m.t }) }));
vi.mock('react-router-dom', () => ({
  useNavigate: () => m.navigate,
  useParams: () => ({ id: '990b8c482d2f6afb' }),
  useSearchParams: () => [new URLSearchParams()],
}));
vi.mock('@/utils/cloudRegistrationContext', async importOriginal => ({
  ...await importOriginal(), logCloudRegistration: vi.fn(),
}));

let root, host;
beforeEach(async () => {
  vi.clearAllMocks();
  localStorage.clear(); sessionStorage.clear();
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const realWindow = window;
  vi.stubGlobal('window', new Proxy(realWindow, { get(target, key) {
    if (key === 'location') return { origin: 'https://app.example.com', replace: m.replace };
    return Reflect.get(target, key, target);
  } }));
  m.getUserInfo.mockResolvedValue({ id: 42, email: 'current@example.com', identities: [] });
  m.logout.mockResolvedValue(true);
  localStorage.setItem('token', 'current-login');
  beginCloudRegistrationContext({
    requestId: 'request-1', deviceId: id, deviceReturnTo: 'https://device.example.com/ad-login',
    firmwareVersion: '0.6.1', systemVersion: '0.6.2',
  });
  host = document.createElement('div'); document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(React.createElement(ConnectDevicePage)));
  expect(m.props.blocked).toBe(false);
  expect(m.post).not.toHaveBeenCalled();
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove(); vi.unstubAllGlobals();
});

it('waits for confirmation, prevents duplicate clicks, and hands off only the fresh token', async () => {
  let resolve;
  m.post.mockImplementation(() => new Promise(done => { resolve = done; }));
  let connecting;
  await act(async () => {
    connecting = m.props.onConnect();
    void m.props.onConnect();
    m.props.onSwitchAccount();
  });
  expect(m.post).toHaveBeenCalledTimes(1);
  expect(m.post).toHaveBeenCalledWith(`/devices/${id}/bind`, {requestId:'request-1',confirm:true}, expect.objectContaining({ timeout:15000, signal:expect.any(AbortSignal) }));
  expect(m.replace).not.toHaveBeenCalled();
  expect(m.logout).not.toHaveBeenCalled();
  await act(async () => {
    resolve({ success: true, data: { requestId:'request-1', deviceReturnTo:'https://device.example.com/ad-login', deviceId: id, tempToken: 'confirmed-token' } });
    await connecting;
  });
  const destination = new URL(m.replace.mock.calls[0][0]);
  expect(destination.origin).toBe('https://device.example.com');
  expect(destination.pathname).toBe('/ad-login');
  expect(new URLSearchParams(destination.hash.slice(1)).get('token')).toBe('confirmed-token');
  expect(destination.search).toBe('');
  expect(destination.hash).not.toContain('loginToken');
  expect(readCloudRegistrationContext(id).requestId).toBe('request-1');
  expect(m.remove).not.toHaveBeenCalled();
});

it.each([
  ['business failure', { success: false, data: null }],
  ['wrong device', { success: true, data: { deviceId: 'other', tempToken: 'bad' } }],
  ['empty credential', { success: true, data: { deviceId: id, tempToken: '' } }],
])('keeps the confirmation page on %s and allows retry', async (_name, response) => {
  m.post.mockResolvedValueOnce(response).mockResolvedValueOnce({ success: true, data: { requestId:'request-1', deviceReturnTo:'https://device.example.com/ad-login', deviceId: id, tempToken: 'retry-token' } });
  await act(async () => m.props.onConnect());
  expect(m.replace).not.toHaveBeenCalled();
  expect(m.props.error).toBe('deviceConnect.confirmationError');
  expect(m.props.blocked).toBe(true);
  await act(async () => m.props.onRetry());
  expect(readCloudRegistrationContext(id).requestId).toBe('request-1');
  await act(async () => m.props.onConnect());
  expect(new URLSearchParams(new URL(m.replace.mock.calls[0][0]).hash.slice(1)).get('token')).toBe('retry-token');
});

it('does not redirect on a network error or a missing current login', async () => {
  m.post.mockRejectedValueOnce(new Error('offline'));
  await act(async () => m.props.onConnect());
  expect(m.replace).not.toHaveBeenCalled();
  localStorage.removeItem('token');
  await act(async () => m.props.onConnect());
  expect(m.post).toHaveBeenCalledTimes(1);
  expect(m.props.error).toBe('deviceConnect.confirmationError');
});

it('switches accounts without unbinding and clears old credentials while retaining device metadata', async () => {
  await act(async () => { m.props.onSwitchAccount(); });
  expect(m.remove).not.toHaveBeenCalled();
  expect(m.post).not.toHaveBeenCalled();
  expect(m.logout).toHaveBeenCalledTimes(1);
  const login = new URL(m.logout.mock.calls[0][0], 'https://app.example.com');
  expect(login.pathname).toBe('/login');
  expect(login.searchParams.get('deviceId')).toBe(id);
  expect(login.searchParams.get('switchAccount')).toBe('1');
  const context = readCloudRegistrationContext(id);
  expect(context).not.toHaveProperty('pairingToken');
  expect(context).not.toHaveProperty('webToken');
  expect(context.name).toBe('arkkvm');
  expect(context.systemVersion).toBe('0.6.2');
  expect(context.deviceReturnTo).toBe('https://device.example.com/ad-login');
});

it('rejects an account changed in another tab before confirmation', async () => {
  localStorage.setItem('token', 'other-account-session');
  await act(async () => m.props.onConnect());
  expect(m.post).not.toHaveBeenCalled();
  expect(m.replace).not.toHaveBeenCalled();
  expect(m.props.error).toBe('deviceConnect.confirmationError');
});
it('rejects a different current account even if the local session reference is unchanged', async () => {
  m.getUserInfo.mockResolvedValue({ id: 99, email: 'other@example.com' });
  await act(async () => m.props.onConnect());
  expect(m.post).not.toHaveBeenCalled();
  expect(m.replace).not.toHaveBeenCalled();
  expect(m.props.blocked).toBe(true);
});
it('does not hand off a response after the local session changes during confirmation', async () => {
  let resolve;
  m.post.mockReturnValue(new Promise(done => { resolve = done; }));
  let connecting;
  await act(async () => { connecting=m.props.onConnect(); });
  localStorage.setItem('token','other-account-session');
  await act(async () => {
    resolve({ success:true,data:{ requestId:'request-1',deviceId:id,deviceReturnTo:'https://device.example.com/ad-login',tempToken:'late-token' } });
    await connecting;
  });
  expect(m.replace).not.toHaveBeenCalled();
  expect(m.props.error).toBe('deviceConnect.confirmationError');
});
it('aborts confirmation and ignores a late response after unmount', async () => {
  let resolve;
  m.post.mockReturnValue(new Promise(done => { resolve=done; }));
  let connecting;
  await act(async () => { connecting=m.props.onConnect(); });
  const signal=m.post.mock.calls[0][2].signal;
  await act(async () => root.unmount());
  expect(signal.aborted).toBe(true);
  await act(async () => {
    resolve({ success:true,data:{ requestId:'request-1',deviceId:id,deviceReturnTo:'https://device.example.com/ad-login',tempToken:'late-token' } });
    await connecting;
  });
  expect(m.replace).not.toHaveBeenCalled();
});

it('pins the CSRF token read for the verified account in the bind request', async () => {
  localStorage.setItem('cloudCsrfToken','confirmed-account-csrf');
  m.post.mockResolvedValue({ success:true,data:{ requestId:'request-1',deviceId:id,deviceReturnTo:'https://device.example.com/ad-login',tempToken:'confirmed-token' } });
  await act(async () => m.props.onConnect());
  expect(m.post.mock.calls[0][2].headers).toEqual({ 'X-CSRF-Token':'confirmed-account-csrf' });
});
