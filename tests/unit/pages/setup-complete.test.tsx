import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '@/stores';
import SetupCompletePage from '@/pages/welcome/setup-complete.page';

const mocks = vi.hoisted(() => ({ post: vi.fn(), navigate: vi.fn(), success: vi.fn(), error: vi.fn() }));
vi.mock('@/api', () => ({ request: { post: mocks.post } }));
vi.mock('@/assets/icons', () => ({ IconRightSmall: () => null }));
vi.mock('@/components', () => ({
  Button: ({ children, ...props }: React.ComponentProps<'button'> & { variant?: string; size?: string }) => <button {...props}>{children}</button>,
  WelcomeBackground: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
}));
vi.mock('react-router-dom', () => ({ useNavigate: () => mocks.navigate }));
vi.mock('react-i18next', async () => ({ ...await vi.importActual<typeof import('react-i18next')>('react-i18next'), useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('sonner', () => ({ toast: { success: mocks.success, error: mocks.error } }));

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.useFakeTimers();
  vi.clearAllMocks();
  useAppStore.getState().resetSetup();
  useAppStore.setState({ password: 'setup-test-only', localAuthMode: 'password', microphone_emulation: false, file_transfer: false, audio_playback: false });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  useAppStore.getState().resetSetup();
  localStorage.clear();
  vi.useRealTimers();
});

async function submit() {
  await act(async () => root.render(<SetupCompletePage />));
  await act(async () => host.querySelector('button')!.click());
}

describe('setup password cleanup', () => {
  it('clears memory and persisted password immediately after successful setup', async () => {
    mocks.post.mockResolvedValue({ success: true, message: 'done' });
    await submit();
    expect(mocks.post).toHaveBeenCalledWith('/device/setup', expect.objectContaining({ password: 'setup-test-only' }));
    expect(useAppStore.getState().password).toBe('');
    expect(JSON.parse(localStorage.getItem('app-storage')!).state.password).toBe('');
    expect(mocks.navigate).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTime(1000));
    expect(mocks.navigate).toHaveBeenCalledWith('/', { replace: true });
  });

  it('keeps the password while submission is pending', async () => {
    let resolve!: (value: { success: boolean; message: string }) => void;
    mocks.post.mockReturnValue(new Promise(done => { resolve = done; }));
    await submit();
    expect(useAppStore.getState().password).toBe('setup-test-only');
    expect(JSON.parse(localStorage.getItem('app-storage')!).state.password).toBe('setup-test-only');
    await act(async () => resolve({ success: true, message: 'done' }));
    expect(useAppStore.getState().password).toBe('');
  });

  it('keeps the password available for retry when setup fails', async () => {
    mocks.post.mockResolvedValue({ success: false, message: 'failed' });
    await submit();
    expect(useAppStore.getState().password).toBe('setup-test-only');
    expect(JSON.parse(localStorage.getItem('app-storage')!).state.password).toBe('setup-test-only');
    expect(mocks.error).toHaveBeenCalledWith('failed');
    expect(mocks.navigate).not.toHaveBeenCalled();
  });
});
