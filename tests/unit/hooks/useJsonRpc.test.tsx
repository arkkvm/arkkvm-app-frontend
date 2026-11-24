// @no-export
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/i18n';
import { getRpcErrorMessage } from '@/i18n/errors';
import { useJsonRpc, type JsonRpcHandle } from '@/hooks/useJsonRpc';

const state = vi.hoisted(() => ({
  channel: null as RTCDataChannel | null,
  peerConnectionState: 'connected',
  error: vi.fn(),
  success: vi.fn(),
}));
vi.mock('@/stores', () => ({
  useRTCStore: (selector: (value: { rpcDataChannel: RTCDataChannel | null; peerConnectionState: string }) => unknown) =>
    selector({ rpcDataChannel: state.channel, peerConnectionState: state.peerConnectionState }),
}));
vi.mock('sonner', () => ({ toast: { error: state.error, success: state.success } }));

class Channel extends EventTarget {
  readyState = 'open';
  bufferedAmount = 0;
  send = vi.fn();
  reply(payload: object) {
    this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(payload) }));
  }
  close() {
    this.readyState = 'closed';
    this.dispatchEvent(new Event('close'));
  }
  get lastRequest() { return JSON.parse(this.send.mock.calls.at(-1)![0]) as { id: number; method: string }; }
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;
let channel: Channel;
let handle: JsonRpcHandle;
function Probe() { handle = useJsonRpc(); return null; }

beforeEach(async () => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  channel = new Channel();
  state.channel = channel as unknown as RTCDataChannel;
  state.peerConnectionState = 'connected';
  await i18n.changeLanguage('en');
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(<Probe />));
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  globalThis.__jsonrpcStore__?.callbackStore.clear();
  globalThis.__jsonrpcStore__?.pendingResolvers.clear();
  globalThis.__jsonrpcStore__?.pendingTimers.clear();
  vi.useRealTimers();
});

describe('uniform sendAsync results', () => {
  it.each([null, 'invalid error', [], { code: -32603 }, { code: 'bad', message: 'bad' }, { code: -32603, message: { private: 'diagnostic' } }])('normalizes invalid incoming errors before delivering them to callers: %j', async error => {
    const promise = handle[2]({ method: 'getDeviceID' });
    channel.reply({ jsonrpc: '2.0', id: channel.lastRequest.id, error });
    const response = await promise;
    expect(response).toEqual({ success: false, result: null, error: { code: -32603, message: i18n.t('errors:-19001') } });
    expect(state.error).toHaveBeenCalledWith(i18n.t('errors:-19001'));
    expect(globalThis.__jsonrpcStore__?.callbackStore.size).toBe(0);
    expect(globalThis.__jsonrpcStore__?.pendingTimers.size).toBe(0);
  });

  it('rejects malformed text and prefix options on success and error notifications', () => {
    for (const option of [{ text: { code: 'bad' } }, { prefix: { code: 'bad' } }]) {
      const invalid = option as unknown as { text: string };
      handle[0]({ method: 'getDeviceID', successMessage: invalid, onResponse: vi.fn() });
      channel.reply({ jsonrpc: '2.0', id: channel.lastRequest.id, result: 'ok' });
      handle[0]({ method: 'getDeviceID', errorMessage: invalid, showUnhandledErrorToast: true, onResponse: vi.fn() });
      channel.reply({ jsonrpc: '2.0', id: channel.lastRequest.id, error: { code: -32603, message: 'Internal error' } });
    }
    expect(state.error).not.toHaveBeenCalled();
    expect(state.success).not.toHaveBeenCalled();
  });
  it('preserves valid text and prefix notification options', () => {
    handle[0]({ method: 'getDeviceID', successMessage: { prefix: 'Saved' }, onResponse: vi.fn() });
    channel.reply({ jsonrpc: '2.0', id: channel.lastRequest.id, result: { message: 'done' } });
    expect(state.success).toHaveBeenCalledWith('Saved: done');
    handle[0]({ method: 'getDeviceID', errorMessage: { text: 'Could not save' }, showUnhandledErrorToast: true, onResponse: vi.fn() });
    channel.reply({ jsonrpc: '2.0', id: channel.lastRequest.id, error: { code: -32603, message: 'Internal error' } });
    expect(state.error).toHaveBeenCalledWith('Could not save');
  });

  it('settles remote errors even when an error observer throws', async () => {
    const error = { code: -32603, message: 'Internal error', data: { value: -13003 } };
    const promise = handle[2]({ method: 'getDeviceID', onError: () => { throw new Error('observer failed'); } });
    channel.reply({ jsonrpc: '2.0', id: channel.lastRequest.id, error });
    await expect(promise).resolves.toEqual({ success: false, result: null, error });
    expect(globalThis.__jsonrpcStore__?.callbackStore.size).toBe(0);
    expect(globalThis.__jsonrpcStore__?.pendingTimers.size).toBe(0);
  });
  it('returns unavailable-channel failure even when its error observer throws', async () => {
    state.channel = null;
    act(() => root.render(<Probe />));
    await expect(handle[2]({ method: 'getDeviceID', onError: () => { throw new Error('observer failed'); } })).resolves.toMatchObject({ success: false, result: null });
  });
  it('never forwards an object returned by a custom error formatter to toast', async () => {
    const formatter = () => ({ code: 'invalid formatter output' }) as unknown as string;
    const promise = handle[2]({ method: 'getDeviceID' }, { showUnhandledErrorToast: formatter });
    channel.reply({ jsonrpc: '2.0', id: channel.lastRequest.id, error: { code: -32603, message: 'Internal error' } });
    expect((await promise).success).toBe(false);
    expect(state.error).not.toHaveBeenCalled();
  });

  it.each([false, 0, null, { enabled: true }])('preserves successful result %j', async result => {
    const promise = handle[2]({ method: 'getJigglerState' });
    channel.reply({ jsonrpc: '2.0', id: channel.lastRequest.id, result });
    await expect(promise).resolves.toEqual({ success: true, result });
    expect(state.error).not.toHaveBeenCalled();
    expect(globalThis.__jsonrpcStore__?.pendingTimers.size).toBe(0);
  });

  it('localizes numeric data.value and preserves the original error', async () => {
    const error = { code: -32603, message: 'Internal error', data: { code: 'rpcInternal', value: -13002, message: 'private diagnostic' } };
    const promise = handle[2]({ method: 'getDeviceID' });
    channel.reply({ jsonrpc: '2.0', id: channel.lastRequest.id, error });
    await expect(promise).resolves.toEqual({ success: false, result: null, error });
    expect(state.error).toHaveBeenCalledTimes(1);
    expect(state.error).toHaveBeenCalledWith('A file with this name already exists. Rename the file and try again.');
  });

  it('supports legacy strings, protocol errors and suppression', async () => {
    const error = { code: -32603, message: 'Internal error', data: 'legacy error' };
    const promise = handle[2]({ method: 'getDeviceID' }, { showUnhandledErrorToast: false });
    channel.reply({ jsonrpc: '2.0', id: channel.lastRequest.id, error });
    expect((await promise).success).toBe(false);
    expect(state.error).not.toHaveBeenCalled();
    expect(getRpcErrorMessage(error)).toBe('legacy error');
    expect(getRpcErrorMessage({ code: -32602, message: 'Invalid params', data: { field: 'macAddress' } })).toBe('Invalid params');
    expect(getRpcErrorMessage({ code: -32602, message: 'Invalid params', data: { code: 'fieldCode', value: -13002 } })).toBe('Invalid params');
  });

  it('does not expose unknown structured internal details', () => {
    expect(getRpcErrorMessage({ code: -32603, message: 'Internal error', data: { value: -99999, code: 'futureError', message: 'secret URL' } })).toBe('The operation failed due to an unclassified device error. If the problem persists, contact support.');
    expect(getRpcErrorMessage({ code: -32603, message: 'Internal error', data: { code: 'futureError', message: 'secret URL' } })).toBe('The operation failed due to an unclassified device error. If the problem persists, contact support.');
    expect(getRpcErrorMessage({ code: -32603, message: 'Internal error' })).toBe('The operation failed due to an unclassified device error. If the problem persists, contact support.');
    expect(getRpcErrorMessage({ code: -32001, message: 'denied', data: { code: 'controlDenied', message: 'legacy control reason' } })).toBe('legacy control reason');
  });

  it('uses the active language at presentation time', async () => {
    await i18n.changeLanguage('zh');
    expect(getRpcErrorMessage({ code: -32603, message: 'Internal error', data: { value: -15018 } })).toBe('MAC 地址格式无效，请使用 AA:BB:CC:DD:EE:FF 或 AA-BB-CC-DD-EE-FF 格式。');
  });

  it('passes the full error and request ID to custom formatting', async () => {
    const formatter = vi.fn(() => 'custom');
    const promise = handle[2]({ method: 'getDeviceID' }, { showUnhandledErrorToast: formatter });
    const id = channel.lastRequest.id;
    const error = { code: -32603, message: 'Internal error', data: { value: -19001 } };
    channel.reply({ jsonrpc: '2.0', id, error });
    await promise;
    expect(formatter).toHaveBeenCalledWith({ jsonrpc: '2.0', id, error });
    expect(state.error).toHaveBeenCalledTimes(1);
    expect(state.error).toHaveBeenCalledWith('custom');
  });

  it('returns a failure and one toast when no channel exists', async () => {
    state.channel = null;
    act(() => root.render(<Probe />));
    const result = await handle[2]({ method: 'getDeviceID' }, { });
    expect(result.success).toBe(false);
    expect(state.error).toHaveBeenCalledTimes(1);
  });

  it('settles timeout and ignores late responses', async () => {
    const promise = handle[2]({ method: 'getDeviceID' }, { timeout: 20 });
    const id = channel.lastRequest.id;
    await vi.advanceTimersByTimeAsync(20);
    expect((await promise).success).toBe(false);
    channel.reply({ jsonrpc: '2.0', id, result: 'late' });
    expect(state.error).toHaveBeenCalledTimes(1);
    expect(globalThis.__jsonrpcStore__?.callbackStore.size).toBe(0);
  });

  it('returns send failures through the same result shape', async () => {
    channel.send.mockImplementationOnce(() => { throw new Error('send failed'); });
    const result = await handle[2]({ method: 'getDeviceID' });
    expect(result).toEqual({ success: false, result: null, error: { code: -32000, message: 'send failed' } });
    expect(state.error).toHaveBeenCalledTimes(1);
    // A failed send must not leave an unreachable callback behind.
    expect(globalThis.__jsonrpcStore__?.callbackStore.size).toBe(0);
  });

  it('does not send when the peer is disconnected', async () => {
    state.peerConnectionState = 'disconnected';
    act(() => root.render(<Probe />));
    const result = await handle[2]({ method: 'getDeviceID' });
    expect(result.success).toBe(false);
    expect(channel.send).not.toHaveBeenCalled();
    expect(state.error).toHaveBeenCalledTimes(1);
  });

  it('settles all pending requests on close without duplicates across hook instances', async () => {
    act(() => root.render(<><Probe /><Probe /></>));
    const first = handle[2]({ method: 'getDeviceID' });
    const second = handle[2]({ method: 'getJigglerState' }, { showUnhandledErrorToast: false });
    act(() => channel.close());
    expect((await first).success).toBe(false);
    expect((await second).success).toBe(false);
    expect(state.error).toHaveBeenCalledTimes(1);
    expect(globalThis.__jsonrpcStore__?.pendingTimers.size).toBe(0);
  });
});
