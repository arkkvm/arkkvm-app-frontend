import { afterEach, expect, it, vi } from 'vitest';
import { initMobileDebug } from '@/utils/mobileDebug';
afterEach(() => {
  document.head.querySelectorAll('script').forEach(script => script.remove());
  delete window.eruda;
  delete window.__eruda_loading;
  localStorage.removeItem('eruda');
  vi.restoreAllMocks();
});
it('limits the diagnostic panel to console without network, DOM, or storage tools', () => {
  localStorage.setItem('eruda', 'true');
  const init = vi.fn();
  window.eruda = { init, show: vi.fn() };
  // Allow initialization rather than treating it as already loaded.
  delete window.eruda;
  initMobileDebug();
  window.eruda = { init, show: vi.fn() };
  const script = document.head.querySelector('script')!;
  script.dispatchEvent(new Event('load'));
  expect(init).toHaveBeenCalledWith({ tool: ['console'] });
});
