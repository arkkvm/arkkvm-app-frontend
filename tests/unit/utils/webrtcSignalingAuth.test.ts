import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { buildSignalingConnection, verifyCloudSession } from '@/utils/webrtcSignalingAuth';

const digest = async (token: string) => Buffer.from(await webcrypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
beforeEach(() => { localStorage.clear(); sessionStorage.clear(); vi.stubGlobal('crypto', webcrypto); });
afterEach(() => vi.unstubAllGlobals());

it('removes cloud URL credentials without making any Cookie exchange request', async () => {
 const request = vi.fn(); vi.stubGlobal('fetch', request);
 const connection = buildSignalingConnection('wss://api.example.com/webrtc/signaling/client?id=device&token=synthetic', 'agent', true);
 const url = new URL(await connection.getUrl());
 expect(url.searchParams.has('token')).toBe(false);
 expect(url.searchParams.has('sessionRef')).toBe(false);
 expect([...url.searchParams.keys()].sort()).toEqual(['clientType', 'id']);
 expect(url.searchParams.get('id')).toBe('device');
 expect(url.searchParams.get('clientType')).toBe('agent');
 expect(request).not.toHaveBeenCalled();
});

it('works with only the login Cookie and no readable token', async () => {
 const connection = buildSignalingConnection('wss://api.example.com/webrtc/signaling/client?id=device', 'user', true);
 expect(new URL(await connection.getUrl()).searchParams.has('sessionRef')).toBe(false);
});

it('leaves device CSRF URLs unchanged', async () => {
 const connection = buildSignalingConnection('ws://device.local/webrtc/signaling/client?csrf-token=synthetic', 'user');
 expect(new URL(await connection.getUrl()).searchParams.get('csrf-token')).toBe('synthetic');
});

it.each(['', 'ws://api.example.com/client?token=synthetic'])('rejects invalid cloud transport %s', input => {
 expect(buildSignalingConnection(input, 'user', true).url).toBe('');
});

it('confirms the Cookie without retrieving any readable credential', async () => {
 const request = vi.fn().mockResolvedValue({ ok: true, headers: new Headers({ 'X-CSRF-Token': 'current-csrf', 'X-Session-Reference': await digest('current') }), json: async () => ({success:true,data:{id:42}}) });
 vi.stubGlobal('fetch', request);
 expect(await verifyCloudSession('https://api.example.com', new AbortController().signal)).toBe(`cookie-session:${await digest('current')}`);
 expect(request).toHaveBeenCalledWith('https://api.example.com/me', expect.objectContaining({ method: 'GET', credentials: 'include' }));
 expect(request.mock.calls[0][1]).not.toHaveProperty('headers');
 expect(localStorage.getItem('cloudCsrfToken')).toBe('current-csrf');
});

it('rejects malformed noncredential session references', async () => {
 vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, headers: new Headers({ 'X-CSRF-Token': 'current-csrf', 'X-Session-Reference': 'malformed-reference' }), json: async () => ({success:true,data:{id:42}}) }));
 await expect(verifyCloudSession('https://api.example.com', new AbortController().signal)).rejects.toThrow('unavailable');
 expect(localStorage.getItem('cloudCsrfToken')).toBeNull();
});

it('does not restore a canceled login or overwrite a newer session nonce', async () => {
 const controller = new AbortController();
 let finish: ((value: unknown) => void) | undefined;
 vi.stubGlobal('fetch', vi.fn(() => new Promise(resolve => { finish = resolve; })));
 const pending = verifyCloudSession('https://api.example.com', controller.signal);
 const rejection = expect(pending).rejects.toThrow('changed');
 localStorage.setItem('cloudCsrfToken', 'newer-csrf'); controller.abort();
 finish!({ ok: true, headers: new Headers({ 'X-CSRF-Token': 'old-csrf', 'X-Session-Reference': await digest('current') }), json: async () => ({success:true,data:{id:42}}) });
 await rejection;
 expect(localStorage.getItem('cloudCsrfToken')).toBe('newer-csrf');
});


it('strips every obsolete URL credential while retaining only device and role', () => {
 const connection = buildSignalingConnection('wss://api.example.com/client?id=device&token=one&token=two&sessionRef=old', 'user', true);
 expect(connection.getUrl()).toBe('wss://api.example.com/client?id=device&clientType=user');
});
