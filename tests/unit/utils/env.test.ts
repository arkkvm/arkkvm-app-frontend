import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/**
 * env.ts reads import.meta.env at module scope, so every case re-imports a
 * fresh module after stubbing the build-time variables it consumes.
 */
const importEnv = async () => {
  vi.resetModules();
  return await import('@/utils/env');
};

describe('cloudRegions', () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('lists global and china when both are configured', async () => {
    vi.stubEnv('RSB_API_BASE_URL_CLOUD', 'https://api.arkkvm.com');
    vi.stubEnv('RSB_APP_BASE_URL_CLOUD', 'https://app.arkkvm.com');
    vi.stubEnv('RSB_API_BASE_URL_CLOUD_CN', 'https://api.arkkvm.cn');
    vi.stubEnv('RSB_APP_BASE_URL_CLOUD_CN', 'https://app.arkkvm.cn');

    const { cloudRegions, findCloudRegion } = await importEnv();

    expect(cloudRegions).toEqual([
      { id: 'global', apiUrl: 'https://api.arkkvm.com', appUrl: 'https://app.arkkvm.com' },
      { id: 'china', apiUrl: 'https://api.arkkvm.cn', appUrl: 'https://app.arkkvm.cn' },
    ]);
    expect(findCloudRegion('https://api.arkkvm.cn', 'https://app.arkkvm.cn')?.id).toBe('china');
  });

  it('hides china when its variables are unset', async () => {
    vi.stubEnv('RSB_API_BASE_URL_CLOUD', 'https://api.arkkvm.com');
    vi.stubEnv('RSB_APP_BASE_URL_CLOUD', 'https://app.arkkvm.com');
    vi.stubEnv('RSB_API_BASE_URL_CLOUD_CN', '');
    vi.stubEnv('RSB_APP_BASE_URL_CLOUD_CN', '');

    const { cloudRegions, findCloudRegion } = await importEnv();

    expect(cloudRegions.map(region => region.id)).toEqual(['global']);
    expect(
      findCloudRegion('https://api.arkkvm.cn', 'https://app.arkkvm.cn'),
    ).toBeUndefined();
  });

  it('matches a region only when both URLs agree', async () => {
    vi.stubEnv('RSB_API_BASE_URL_CLOUD', 'https://api.arkkvm.com');
    vi.stubEnv('RSB_APP_BASE_URL_CLOUD', 'https://app.arkkvm.com');
    vi.stubEnv('RSB_API_BASE_URL_CLOUD_CN', 'https://api.arkkvm.cn');
    vi.stubEnv('RSB_APP_BASE_URL_CLOUD_CN', 'https://app.arkkvm.cn');

    const { findCloudRegion } = await importEnv();

    expect(findCloudRegion('https://api.arkkvm.cn', 'https://app.arkkvm.com')).toBeUndefined();
    expect(findCloudRegion(undefined, 'https://app.arkkvm.com')).toBeUndefined();
  });
});
