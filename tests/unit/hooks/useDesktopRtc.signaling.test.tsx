// @no-export
import { webcrypto } from 'node:crypto';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useDesktopRtc } from '@/hooks/useDesktopRtc';

const state = vi.hoisted(() => ({
  env: { target: 'cloud', isDev: false },
  ws: vi.fn(),
  getWebSocket: () => null,
}));
vi.mock('@/utils', () => ({ env: state.env }));
vi.mock('@/utils/logger', () => ({ createLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));
vi.mock('react-use-websocket', () => ({ default: (url: unknown, options: unknown) => {
  state.ws(url, options);
  return { getWebSocket: state.getWebSocket };
} }));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let container: HTMLDivElement;
function Probe({ token = 'first' }: { token?: string }) {
  const rtc = useDesktopRtc({ serverUrl: `${state.env.target === 'cloud' ? 'wss' : 'ws'}://localhost/webrtc/signaling/client?id=device&token=${token}`, autoConnect: false, reconnectAttempts: 0 });
  return React.createElement('div', null, rtc.connectionStatusMessage);
}
function lastConnection() {
  const [getUrl, options] = state.ws.mock.calls.at(-1)! as [(() => string | Promise<string>) | null, { protocols?: string[] }];
  return { getUrl, protocols: options.protocols };
}
beforeEach(() => {
  state.env.target = 'cloud'; state.ws.mockClear();
  container = document.createElement('div'); document.body.append(container); root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

it('preserves device URLs and allows cloud Cookie connections without a readable token', () => {
  state.env.target = 'device';

  act(() => root.render(React.createElement(Probe)));
  expect(lastConnection().getUrl?.()).toContain('token=first');
  expect(lastConnection().protocols).toBeUndefined();
  state.env.target = 'cloud';
  act(() => root.render(React.createElement(Probe, { token: '' })));
  expect(lastConnection().getUrl).not.toBeNull();
});


it('opens cloud sockets without an extra Cookie request and binds changed sessions', async () => {
  vi.stubGlobal('crypto', webcrypto);
  state.env.target = 'cloud';
  const request = vi.fn().mockResolvedValue({ ok: true, headers: new Headers({ 'X-CSRF-Token': 'synthetic-csrf' }) });
  vi.stubGlobal('fetch', request);
  act(() => root.render(React.createElement(Probe)));
  const first = lastConnection();
  act(() => root.render(React.createElement(Probe)));
  expect(lastConnection().getUrl).toBe(first.getUrl);
  expect(first.protocols).toBeUndefined();
  expect(await first.getUrl?.()).not.toContain('token=');
  expect(await first.getUrl?.()).not.toContain('sessionRef=');
  expect(request).not.toHaveBeenCalled();
  act(() => root.render(React.createElement(Probe, { token: 'second' })));
  const next = lastConnection();
  expect(next.getUrl).not.toBe(first.getUrl);
  expect(await next.getUrl?.()).not.toContain('token=');
  expect(await next.getUrl?.()).not.toContain('sessionRef=');
  expect(request).not.toHaveBeenCalled();
});

it.each([{ code: 'busy', message: 'not text', value: -13003 }, ['invalid'], null])('keeps malformed signaling errors renderable: %j', async message => {
  act(() => root.render(React.createElement(Probe)));
  const options = state.ws.mock.calls.at(-1)![1] as { onMessage: (event: { data: string }) => Promise<void> };
  await act(async () => { await options.onMessage({ data: JSON.stringify({ type: 'error', data: { code: 'agentSlotOccupied', message } }) }); });
  expect(container.textContent).not.toBe('');
  expect(container.textContent).not.toContain('[object Object]');
});
it('preserves a legacy signaling string message', async () => {
  act(() => root.render(React.createElement(Probe)));
  const options = state.ws.mock.calls.at(-1)![1] as { onMessage: (event: { data: string }) => Promise<void> };
  await act(async () => { await options.onMessage({ data: JSON.stringify({ type: 'error', data: { code: 'agentSlotOccupied', message: 'Agent is occupied' } }) }); });
  expect(container.textContent).toBe('Agent is occupied');
});

it.each([4401, 4403, 4409])('stops cloud reconnection and reports security close %s', code => {
  const lost = vi.fn();
  function SecurityProbe() {
    useDesktopRtc({ serverUrl: 'wss://localhost/webrtc/signaling/client?id=device', autoConnect: false, onConnectionLost: lost });
    return null;
  }
  act(() => root.render(React.createElement(SecurityProbe)));
  const options = state.ws.mock.calls.at(-1)![1] as { onClose: (event: CloseEvent) => void; shouldReconnect: () => boolean };
  act(() => options.onClose({ code } as CloseEvent));
  expect(options.shouldReconnect()).toBe(false);
  expect(lost).toHaveBeenCalledWith('websocket', code === 4401 ? 'authorization-revoked' : code === 4403 ? 'authorization-forbidden' : 'session-replaced');
});

it('does not treat a local socket close as cloud credential revocation', () => {
  state.env.target = 'device';
  const lost = vi.fn();
  function LocalProbe() {
    useDesktopRtc({ serverUrl: 'ws://localhost/webrtc/signaling/client', autoConnect: false, onConnectionLost: lost });
    return null;
  }
  act(() => root.render(React.createElement(LocalProbe)));
  const options = state.ws.mock.calls.at(-1)![1] as { onClose: (event: CloseEvent) => void };
  act(() => options.onClose({ code: 4401 } as CloseEvent));
  expect(lost).not.toHaveBeenCalled();
});
