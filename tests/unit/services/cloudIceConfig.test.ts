import { beforeEach, expect, it, vi } from 'vitest';
import { loadCloudIceConfig } from '@/services/cloudIceConfig';
const calls = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('@/api', () => ({ request: calls }));
beforeEach(() => { vi.resetAllMocks(); });
it('waits for Cookie/CSRF bootstrap before issuing the protected POST', async () => {
 let complete!: (value: unknown) => void;
 calls.get.mockReturnValue(new Promise(resolve => { complete = resolve; }));
 calls.post.mockResolvedValue({ success: true, data: { iceServers: [] } });
 const pending = loadCloudIceConfig();
 expect(calls.post).not.toHaveBeenCalled();
 complete({ success: true, code: 200 });
 await expect(pending).resolves.toEqual({ success: true, iceServers: [] });
 expect(calls.get).toHaveBeenCalledWith('/me', { signal: undefined });
 expect(calls.post).toHaveBeenCalledWith('/webrtc/ice_config', {}, { signal: undefined });
});
it.each([401,403])('stops bootstrap on session failure %s', async code => {
 calls.get.mockResolvedValue({ success: false, code });
 await expect(loadCloudIceConfig()).resolves.toEqual({ success: false, code });
 expect(calls.post).not.toHaveBeenCalled();
});
it('returns 403 immediately without reading an error payload as ICE data', async () => {
 calls.get.mockResolvedValue({ success: true });
 calls.post.mockResolvedValue({ success: false, code: 403, data: '' });
 await expect(loadCloudIceConfig()).resolves.toEqual({ success: false, code: 403 });
 expect(calls.post).toHaveBeenCalledTimes(1);
});
it('does not connect after the page has been left', async () => {
 const controller = new AbortController(); controller.abort();
 calls.get.mockResolvedValue({ success: true });
 await expect(loadCloudIceConfig(controller.signal)).resolves.toMatchObject({ success: false });
 expect(calls.post).not.toHaveBeenCalled();
});
