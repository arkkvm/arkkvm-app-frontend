import { beforeEach, afterEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ initialize: vi.fn(), render: vi.fn(), createRoot: vi.fn() }));
vi.mock('@/utils/env', () => ({ initializeCloudEnvironment: mocks.initialize }));
vi.mock('react-dom/client', () => ({ default: { createRoot: mocks.createRoot } }));
vi.mock('@/App', () => ({ default: () => null }));
vi.mock('@/i18n', () => ({ default: { t: () => 'Cloud configuration error' } }));
vi.mock('@/utils/mobileDebug', () => ({ initMobileDebug: vi.fn() }));
vi.mock('@/utils/logger', () => ({ LogLevel: {}, configureLogger: vi.fn(), createLogger: () => ({ warn: vi.fn() }) }));

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  mocks.createRoot.mockReturnValue({ render: mocks.render });
  document.body.innerHTML = '<div id="root"></div>';
});
afterEach(() => { vi.restoreAllMocks(); });

it('does not initialize the application before configuration resolves', async () => {
  let resolve: () => void = () => {};
  mocks.initialize.mockReturnValue(new Promise<void>(done => { resolve = done; }));
  await import('@/index');
  expect(mocks.createRoot).not.toHaveBeenCalled();
  resolve();
  await vi.waitFor(() => expect(mocks.render).toHaveBeenCalledOnce());
  expect(mocks.initialize.mock.invocationCallOrder[0]).toBeLessThan(mocks.createRoot.mock.invocationCallOrder[0]);
});
it('shows configuration error and does not initialize the app for illegal JSON configuration', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  mocks.initialize.mockRejectedValue(new Error('Invalid cloud configuration'));
  await import('@/index');
  await vi.waitFor(() => expect(document.querySelector('[role="alert"]')?.textContent).toBe('Cloud configuration error'));
  expect(mocks.createRoot).not.toHaveBeenCalled();
});
