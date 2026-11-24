// @no-export
import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JsonRpcSendAsync } from '@/api/rpc/types';
import { useControlLease } from '@/components/kvm/ControlLease/useControlLease';
import { useAppStore } from '@/stores';

vi.mock('@/utils/env', () => ({ env: { isDev: true } }));

describe('Web control lease notifications', () => {
  let root: Root;
  let host: HTMLDivElement;
  let lease: ReturnType<typeof useControlLease>;
  let channel: RTCDataChannel;
  function Harness() { lease = useControlLease(channel); return null; }
  beforeEach(async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    vi.spyOn(console, 'info').mockImplementation(() => {});
    channel = Object.assign(new EventTarget(), { readyState: 'open' }) as RTCDataChannel;
    host = document.createElement('div');
    root = createRoot(host);
    await React.act(async () => root.render(<Harness />));
  });
  afterEach(async () => { await React.act(async () => root.unmount()); vi.useRealTimers(); vi.restoreAllMocks(); });
  function notify(method: string, params: unknown) {
    React.act(() => { lease.onNotification(method, params); });
  }
  function request(id = 'request-1') {
    notify('controlConflict', { owner: 'user', pending: { requester: 'agent', requestId: id, reason: 'humanHasControl', deadlineMs: 120000, timeoutPolicy: 'grantRequester' } });
  }

  it('synchronizes agentHasControl into the global state independently of the prompt', () => {
    notify('controlConflict', { owner: 'agent', reason: 'agentHasControl' });
    expect(useAppStore.getState().agentControlOwner).toBe('agent');
    React.act(() => lease.reset());
    expect(lease.prompt).toBeNull();
    expect(useAppStore.getState().agentControlOwner).toBe('agent');
  });

  it('keeps the agent in view-only after user takeover and clears that state on disconnect', () => {
    notify('controlConflict', { owner: 'agent', reason: 'agentHasControl' });
    notify('controlChanged', { owner: 'user', reason: 'takeOver' });
    expect(lease.prompt).toBeNull();
    expect(useAppStore.getState().agentViewOnly).toBe(true);
    React.act(() => useAppStore.getState().setAgentControlOwner('user'));
    expect(useAppStore.getState().agentViewOnly).toBe(true);
    notify('controlChanged', { owner: 'agent', reason: 'timeoutGranted' });
    expect(useAppStore.getState().agentViewOnly).toBe(false);
    notify('controlChanged', { owner: 'user', reason: 'takeOver' });
    React.act(() => channel.dispatchEvent(new Event('close')));
    expect(useAppStore.getState().agentViewOnly).toBe(false);
  });

  it('sets view-only after a successful takeover RPC without waiting for a notification', async () => {
    notify('controlConflict', { owner: 'agent', reason: 'agentHasControl' });
    const send = vi.fn().mockResolvedValue({ success: true, result: { owner: 'user', pending: null } });
    await React.act(async () => lease.act('takeOverControl', send as JsonRpcSendAsync));
    expect(useAppStore.getState().agentControlOwner).toBe('user');
    expect(useAppStore.getState().agentViewOnly).toBe(true);
  });

  it('dismisses the active-agent prompt after 120 seconds without a device notification', () => {
    vi.useFakeTimers();
    notify('controlConflict', { owner: 'agent' });
    React.act(() => vi.advanceTimersByTime(119999));
    expect(lease.prompt).toEqual({ kind: 'agent' });
    React.act(() => vi.advanceTimersByTime(1));
    expect(lease.prompt).toBeNull();
    expect(lease.busy).toBe(false);
    expect(useAppStore.getState().agentControlOwner).toBe('agent');
  });

  it('retains control ownership after dismissing a prompt and clears it on disconnect', () => {
    notify('controlChanged', { owner: 'agent' });
    React.act(() => lease.reset());
    expect(useAppStore.getState().agentControlOwner).toBe('agent');
    notify('controlChanged', { owner: 'user' });
    expect(useAppStore.getState().agentControlOwner).toBe('user');
    React.act(() => channel.dispatchEvent(new Event('close')));
    expect(useAppStore.getState().agentControlOwner).toBeUndefined();
  });

  it('does not let an old active-agent timer dismiss a later control request', () => {
    vi.useFakeTimers();
    notify('controlConflict', { owner: 'agent' });
    React.act(() => vi.advanceTimersByTime(60000));
    request('later-request');
    React.act(() => vi.advanceTimersByTime(120000));
    expect(lease.prompt).toEqual({ kind: 'request', requestId: 'later-request' });
  });

  it('cleans up the dismissal timer on disconnect', () => {
    vi.useFakeTimers();
    notify('controlConflict', { owner: 'agent' });
    expect(vi.getTimerCount()).toBe(1);
    React.act(() => channel.dispatchEvent(new Event('close')));
    expect(lease.prompt).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cancels automatic dismissal immediately when taking over, including a failed response', async () => {
    vi.useFakeTimers();
    notify('controlConflict', { owner: 'agent' });
    React.act(() => vi.advanceTimersByTime(119000));
    let resolve!: (value: unknown) => void;
    const send = vi.fn(() => new Promise(r => { resolve = r; }));
    let operation!: Promise<void>;
    React.act(() => { operation = lease.act('takeOverControl', send as JsonRpcSendAsync); });
    expect(vi.getTimerCount()).toBe(0);
    React.act(() => vi.advanceTimersByTime(2000));
    expect(lease.busy).toBe(true);
    expect(lease.prompt?.kind).toBe('agent');
    await React.act(async () => {
      resolve({ success: false, error: { code: -32001, data: { code: 'controlStale' } } });
      await operation;
    });
    expect(lease.error).toBe('stale');
    expect(lease.prompt?.kind).toBe('agent');
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['grantControl', 'denyControl'] as const)('previews scenario three without sending %s to the device', async action => {
    React.act(() => { window.dispatchEvent(new Event('arkkvm:preview-control-conflict')); });
    expect(lease.prompt).toEqual({ kind: 'request', requestId: 'preview-human-to-agent' });
    const send = vi.fn();
    await React.act(async () => lease.act(action, send as JsonRpcSendAsync));
    expect(send).not.toHaveBeenCalled();
    expect(lease.prompt).toBeNull();
  });

  it('ignores unrelated pending and handles real requests after preview', async () => {
    notify('controlConflict', { owner: 'user', pending: null });
    expect(lease.prompt).toBeNull();
    notify('controlConflict', { owner: 'user', pending: { requester: 'agent', requestId: 'unrelated', reason: 'other' } });
    expect(lease.prompt).toBeNull();
    React.act(() => { window.dispatchEvent(new Event('arkkvm:preview-control-conflict')); });
    request('real-request');
    const send = vi.fn().mockResolvedValue({ success: true, result: { owner: 'agent', pending: null } });
    await React.act(async () => lease.act('grantControl', send as JsonRpcSendAsync));
    expect(send).toHaveBeenCalledWith({ method: 'grantControl', params: { requestId: 'real-request' } });
  });

  it('resolves scenario three from device notifications without sending a decision', () => {
    request();
    notify('controlChanged', { owner: 'user', reason: 'denied' });
    expect(lease.prompt).toBeNull();
    request();
    notify('controlChanged', { owner: 'agent', reason: 'timeoutGranted' });
    expect(lease.prompt).toBeNull();
  });

  it('opens for agent, closes for user/null, and can reopen after View Only', () => {
    notify('controlChanged', { owner: 'agent' });
    expect(lease.prompt?.kind).toBe('agent');
    React.act(() => lease.reset());
    expect(lease.prompt).toBeNull();
    notify('controlChanged', { owner: 'agent' });
    expect(lease.prompt?.kind).toBe('agent');
    notify('controlChanged', { owner: 'user' });
    expect(lease.prompt).toBeNull();
    request();
    expect(lease.prompt?.kind).toBe('request');
    notify('controlChanged', { owner: null });
    expect(lease.prompt).toBeNull();
  });

  it.each(['grantControl', 'denyControl'] as const)('sends %s with the exact pending ID', async action => {
    request();
    const send = vi.fn().mockResolvedValue({ success: true, result: { owner: 'user', pending: null } });
    await React.act(async () => lease.act(action, send as JsonRpcSendAsync));
    expect(send).toHaveBeenCalledWith({ method: action, params: { requestId: 'request-1' } });
    expect(lease.prompt).toBeNull();
  });

  it('prevents duplicate takeover and ignores late responses after a newer event', async () => {
    notify('controlChanged', { owner: 'agent' });
    let resolve!: (value: unknown) => void;
    const send = vi.fn(() => new Promise(r => { resolve = r; }));
    let operation!: Promise<void>;
    React.act(() => {
      operation = lease.act('takeOverControl', send as JsonRpcSendAsync);
      void lease.act('takeOverControl', send as JsonRpcSendAsync);
    });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith({ method: 'takeOverControl' });
    request('new-request');
    await React.act(async () => { resolve({ success: true, result: { owner: 'user', pending: null } }); await operation; });
    expect(lease.prompt).toEqual({ kind: 'request', requestId: 'new-request' });
  });

  it('keeps failed actions visible and clears state when the channel closes', async () => {
    request();
    const send = vi.fn().mockResolvedValue({ success: false, error: { code: -32001, data: { code: 'controlStale' } } });
    await React.act(async () => lease.act('grantControl', send as JsonRpcSendAsync));
    expect(lease.error).toBe('stale');
    expect(lease.prompt?.kind).toBe('request');
    React.act(() => channel.dispatchEvent(new Event('close')));
    expect(lease.prompt).toBeNull();
  });
});
