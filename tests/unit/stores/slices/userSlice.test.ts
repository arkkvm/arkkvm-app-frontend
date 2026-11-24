import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { create } from 'zustand';
import type { RootState } from '@/stores/types';
import { createUserSlice } from '@/stores/slices/userSlice';

const mocks = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), target: 'cloud' }));
vi.mock('@/api', () => ({ request: { get: mocks.get, post: mocks.post } }));
vi.mock('@/utils', () => ({ env: mocks }));
const replace = vi.fn();
const addEventListener = vi.fn();
function makeStore() {
  return create<RootState>()((set, get, api) => ({
    ...createUserSlice(set, get, api),
    rtc: { resetRTC: vi.fn() },
    clearUploads: vi.fn(),
    virtualMedia: { customImages: [{ name: 'private-image' }] },
  } as unknown as RootState));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  mocks.target = 'cloud';
  mocks.post.mockResolvedValue({ success: true });
  vi.stubGlobal('window', { location: { replace }, addEventListener });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

function seed() {
  const store = makeStore();
  store.getState().login('private-token', { id: '1', email: 'private@example.com', googleId: '1' });
  sessionStorage.setItem('csrfToken', 'private-csrf');
  localStorage.setItem('cloudCsrfToken', 'private-cloud-csrf');
  sessionStorage.setItem('device_list_cache', 'private-devices');
  sessionStorage.setItem('arkkvm:pending-cloud-registration', JSON.stringify({ deviceId: 'device-123', deviceReturnTo: 'http://192.168.2.28/ad-login', name: 'Saved name', systemVersion: '1.0', createdAt: Date.now(), pairingToken: 'private-pairing', webToken: 'private-web' }));
  localStorage.setItem('devices-storage', 'private-settings');
  return store;
}
function expectCleared(store: ReturnType<typeof makeStore>) {
  expect(store.getState()).toMatchObject({ token: null, userInfo: null, isLoggedIn: false, loading: false });
  expect(localStorage.getItem('token')).toBeNull();
  expect(localStorage.getItem('cloudCsrfToken')).toBeNull();
  expect(localStorage.getItem('devices-storage')).toBeNull();
  expect(sessionStorage.getItem('csrfToken')).toBeNull();
  expect(sessionStorage.getItem('device_list_cache')).toBeNull();
  const context = JSON.parse(sessionStorage.getItem('arkkvm:pending-cloud-registration')!);
  expect(context).toMatchObject({ name: 'Saved name', systemVersion: '1.0' });
  for (const key of ['pairingToken', 'webToken', 'oidcGoogle', 'clientId']) {
    expect(context).not.toHaveProperty(key);
  }
  expect(JSON.stringify(context)).not.toMatch(/private-pairing|private-web/);
  expect(store.getState().rtc.resetRTC).toHaveBeenCalled();
  expect(store.getState().clearUploads).toHaveBeenCalled();
  expect(store.getState().virtualMedia.customImages).toEqual([]);
}

describe('logout', () => {
  it.each([true, false])('cleans locally when server success is %s', async success => {
    mocks.post.mockResolvedValue({ success, code: success ? 200 : 500 });
    const store = seed();
    expect(await store.getState().logout()).toBe(success);
    expectCleared(store);
    expect(replace).toHaveBeenCalledWith('/login');
    expect(mocks.post).toHaveBeenCalledWith('/logout', undefined, expect.objectContaining({ signal: expect.any(AbortSignal) }));
    expect(sessionStorage.getItem('logout-revocation-failed')).toBe(success ? null : '1');
  });
  it('cleans immediately and bounds a stalled request', async () => {
    mocks.post.mockReturnValue(new Promise(() => {}));
    const store = seed();
    const pending = store.getState().logout();
    expectCleared(store);
    expect(store.getState().logout()).toBe(pending);
    await vi.advanceTimersByTimeAsync(5000);
    expect(await pending).toBe(false);
    expect(mocks.post.mock.calls[0][2].signal.aborted).toBe(true);
    expect(replace).toHaveBeenCalledWith('/login');
  });
  it('cleans on network errors', async () => {
    mocks.post.mockRejectedValue(new TypeError('Failed to fetch'));
    const store = seed();
    expect(await store.getState().logout()).toBe(false);
    expectCleared(store);
    expect(sessionStorage.getItem('logout-revocation-failed')).toBe('1');
  });
  it('uses the device logout endpoint', async () => {
    mocks.target = 'device';
    mocks.post.mockResolvedValue({ success: false });
    const store = seed();
    await store.getState().logout();
    expect(mocks.post).toHaveBeenCalledWith('/auth/logout', undefined, expect.objectContaining({ signal: expect.any(AbortSignal) }));
    expectCleared(store);
    expect(replace).toHaveBeenCalledWith('/login-local');
  });
  it('rejects a late user response after logout', async () => {
    let resolveUser: (value: unknown) => void = () => {};
    mocks.get.mockImplementation((url: string) => url === '/me'
      ? new Promise(resolve => { resolveUser = resolve; })
      : Promise.resolve({ success: true }));
    const store = seed();
    const user = store.getState().getUserInfo(true);
    await store.getState().logout();
    resolveUser({ success: true, data: { id: 'old-user' } });
    expect(await user).toBeNull();
    expectCleared(store);
  });
  it('does not request user details again after local logout', async () => {
    mocks.get.mockResolvedValue({ success: true });
    const store = seed();
    await store.getState().logout();
    mocks.get.mockClear();
    expect(await store.getState().fetchUserDetail()).toBeNull();
    expect(await store.getState().getUserInfo(true)).toBeNull();
    expect(mocks.get).not.toHaveBeenCalled();
  });
  it('clears CSRF and list cache written during revocation', async () => {
    let resolveLogout: (value: { success: boolean }) => void = () => {};
    mocks.post.mockReturnValue(new Promise(resolve => { resolveLogout = resolve; }));
    const store = seed();
    const pending = store.getState().logout();
    sessionStorage.setItem('csrfToken', 'late-csrf');
    localStorage.setItem('cloudCsrfToken', 'late-cloud-csrf');
    sessionStorage.setItem('device_list_cache', 'late-list');
    resolveLogout({ success: true });
    await pending;
    expectCleared(store);
  });
  it('clears another tab without repeating server logout', () => {
    const store = seed();
    const listener = addEventListener.mock.calls.find(call => call[0] === 'storage')?.[1];
    listener({ key: 'arkkvm-logout', newValue: 'another-tab' });
    expectCleared(store);
    expect(mocks.get).not.toHaveBeenCalled();
    expect(replace).toHaveBeenCalledWith('/login');
  });
});

describe('Cookie-only cloud session migration', () => {
  it('discards old readable cloud credentials at startup', () => {
    localStorage.setItem('token', 'legacy-readable-credential');
    const store = makeStore();
    expect(localStorage.getItem('token')).toBeNull();
    expect(store.getState().token).toBeNull();
  });
  it('keeps non-authenticating UI session markers', () => {
    const marker = 'cookie-session:' + 'ab'.repeat(32);
    localStorage.setItem('token', marker);
    expect(makeStore().getState().token).toBe(marker);
  });
  it('does not change LAN device credential behavior', () => {
    mocks.target = 'device';
    localStorage.setItem('token', 'local-device-token');
    expect(makeStore().getState().token).toBe('local-device-token');
  });
});
