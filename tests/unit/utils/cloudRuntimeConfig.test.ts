import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CloudConfigError, deriveCloudRegions, resolveCloudRuntimeConfig } from '@/utils/cloudRuntimeConfig';

const site = (origin = 'https://app-test.example.cn') => new URL(origin);
const valid = { apiBaseUrl: 'https://custom-api.example.com', appBaseUrl: 'https://custom-app.example.com' };
const fetchMock = vi.fn();
beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); });

describe('cloud runtime configuration', () => {
  it.each(['app.arkkvm.com', 'app.arkkvm.cn', 'app-test.example.com', 'app-test.example.cn'])('uses the bundled region mapping for %s', hostname => {
    const prefix = hostname.startsWith('app-test.example.') ? 'app-test' : 'app';
    const regions = deriveCloudRegions({ appBaseUrl: `https://${hostname}`, apiBaseUrl: 'https://custom-api.example.com' });
    expect(regions.map(region => region.appUrl)).toEqual([`https://${prefix}.arkkvm.com`, `https://${prefix}.arkkvm.cn`]);
    expect(regions.find(region => region.appUrl === `https://${hostname}`)?.apiUrl).toBe('https://custom-api.example.com');
  });
  it('prefers valid runtime configuration and loads from site root without credentials', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify(valid)));
    expect(await resolveCloudRuntimeConfig(site())).toEqual({ ...valid, source: 'runtime' });
    expect(fetchMock).toHaveBeenCalledWith(new URL('/runtime-config.json', site().origin), expect.objectContaining({
      credentials: 'omit', cache: 'no-store', redirect: 'error', signal: expect.any(AbortSignal),
    }));
    expect(console.warn).not.toHaveBeenCalled();
  });
  it.each(['app.arkkvm.com', 'app-test.example.com', 'app.arkkvm.cn', 'app-test.example.cn'])('derives only the hostname for %s when missing', async hostname => {
    fetchMock.mockResolvedValue(new Response('', { status: 404 }));
    const location = site(`https://${hostname}:8443`);
    expect(await resolveCloudRuntimeConfig(location)).toEqual({
      source: 'hostname',
      apiBaseUrl: `https://${hostname.replace(/^app/, 'api')}:8443`, appBaseUrl: location.origin,
    });
    expect(console.warn).toHaveBeenCalled();
  });
  it.each(['text/html', 'application/json'])('falls back for SPA HTML with %s content type', async type => {
    fetchMock.mockResolvedValue(new Response('<!doctype html><html></html>', { headers: { 'Content-Type': type } }));
    expect((await resolveCloudRuntimeConfig(site())).apiBaseUrl).toBe('https://api-test.example.cn');
    expect(console.warn).toHaveBeenCalled();
  });
  it('falls back for network failure', async () => {
    fetchMock.mockRejectedValue(new TypeError('Network failure'));
    expect((await resolveCloudRuntimeConfig(site())).apiBaseUrl).toBe('https://api-test.example.cn');
  });
  it.each(['request', 'body'])('bounds stalled %s to three seconds', async stage => {
    vi.useFakeTimers();
    fetchMock.mockReturnValue(stage === 'request' ? new Promise(() => {}) : Promise.resolve({
      ok: true, text: () => new Promise(() => {}), headers: new Headers(),
    }));
    const pending = resolveCloudRuntimeConfig(site());
    await vi.advanceTimersByTimeAsync(3000);
    expect((await pending).apiBaseUrl).toBe('https://api-test.example.cn');
    expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
  });
  it.each([
    '{}', 'null', '[]', '{invalid json',
    JSON.stringify({ ...valid, apiBaseUrl: 123 }),
    JSON.stringify({ ...valid, appBaseUrl: '/login' }),
    JSON.stringify({ ...valid, apiBaseUrl: 'javascript:alert(1)' }),
    JSON.stringify({ ...valid, apiBaseUrl: 'https://user:secret@example.com' }),
    JSON.stringify({ ...valid, apiBaseUrl: 'https://api.example.com/?token=secret' }),
    JSON.stringify({ ...valid, appBaseUrl: 'https://app.example.com/path' }),
  ])('rejects invalid JSON configuration without silently deriving (%s)', async body => {
    fetchMock.mockResolvedValue(new Response(body, { headers: { 'Content-Type': 'application/json' } }));
    await expect(resolveCloudRuntimeConfig(site())).rejects.toBeInstanceOf(CloudConfigError);
    expect(console.warn).not.toHaveBeenCalled();
  });
  it.each(['app.arkkvm.com.evil.example', 'myapp.arkkvm.com', 'app-dev.arkkvm.cn', 'console.example.com'])('never defaults unknown host %s to official API', async hostname => {
    fetchMock.mockResolvedValue(new Response('', { status: 404 }));
    await expect(resolveCloudRuntimeConfig(site(`https://${hostname}`), {
      apiBaseUrl: 'https://api.arkkvm.com', appBaseUrl: 'https://app.arkkvm.com',
    })).resolves.toEqual({ source: 'origin', apiBaseUrl: `https://${hostname}`, appBaseUrl: `https://${hostname}` });
  });
  it.each(['https://www.jetkvm.cn', 'http://kvm.example.com:8080'])('uses current origin %s when runtime config is missing', async origin => {
    fetchMock.mockResolvedValue(new Response('', { status: 404 }));
    expect(await resolveCloudRuntimeConfig(site(origin))).toEqual({ source: 'origin', apiBaseUrl: origin, appBaseUrl: origin });
  });
  it('does not hide invalid self-hosted configuration with an origin fallback', async () => {
    fetchMock.mockResolvedValue(new Response('{}'));
    await expect(resolveCloudRuntimeConfig(site('https://www.jetkvm.cn'))).rejects.toBeInstanceOf(CloudConfigError);
  });
  it('preserves explicit self-hosted configuration including same-origin deployment', async () => {
    fetchMock.mockResolvedValue(new Response('', { status: 404 }));
    const legacy = { apiBaseUrl: 'https://self.example.com/api', appBaseUrl: 'https://self.example.com' };
    expect(await resolveCloudRuntimeConfig(site(legacy.appBaseUrl), legacy)).toEqual({ ...legacy, source: 'legacy' });
  });
});
