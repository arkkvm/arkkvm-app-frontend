import React, { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import DeviceList from '@/pages/devices/list.page';

const m = vi.hoisted(() => ({ get: vi.fn(), ice: vi.fn(), rtc: vi.fn(), interval: vi.fn() }));
vi.mock('@/api', () => ({ request: { get: m.get } }));
vi.mock('@/services/cloudIceConfig', () => ({ loadCloudIceConfig: m.ice }));
vi.mock('@/hooks/useDesktopRtc', () => ({ useDesktopRtc: m.rtc }));
vi.mock('@/utils', () => ({ cn: (...values: unknown[]) => values.filter(Boolean).join(' ') }));
vi.mock('@/assets/icons', () => ({ IconCloud: () => null, IconSettingConfig: () => null, IconLinkTo: () => null }));
vi.mock('@/components', () => ({ AspectRatioContainer: ({ children }: { children?: ReactNode }) => <div>{children}</div> }));
vi.mock('@/components/TopNavbar/TopNavbar', () => ({ default: () => null }));
vi.mock('@/components/Dialog', () => ({ Dialog: () => null }));
vi.mock('@/components/ui/confirm-dialog', () => ({ useConfirmDialog: () => ({ confirm: vi.fn() }) }));
vi.mock('@/utils/env', () => ({ env: { target: 'cloud', signalingUrl: 'wss://api.example.com/webrtc/signaling/client' } }));
vi.mock('usehooks-ts', () => ({ useInterval: m.interval }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.stubGlobal('IntersectionObserver', class {
    constructor(private callback: (entries: { isIntersecting: boolean }[]) => void) {}
    observe() { this.callback([{ isIntersecting: true }]); }
    disconnect() {}
  });
  m.ice.mockResolvedValue({ success: true, iceServers: [] });
  m.get.mockResolvedValue({ success: true, data: [{ id: 'device-1', name: 'test device', online: true, cloudVersion: '0.7.123' }] });
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount()); host.remove(); sessionStorage.clear(); vi.unstubAllGlobals();
});

it('lists devices without ICE configuration or a live WebRTC preview, including after polling', async () => {
  await act(async () => root.render(<DeviceList />));
  const poll = m.interval.mock.calls.at(-1)?.[0];
  await act(async () => poll());
  expect(m.get.mock.calls.every(([path]) => path === '/devices')).toBe(true);
  expect(m.get.mock.calls.length).toBeGreaterThan(1);
  expect(m.ice).not.toHaveBeenCalled();
  expect(m.rtc).not.toHaveBeenCalled();
  expect(host.querySelector('video')).toBeNull();
  expect(host.querySelector('a')?.getAttribute('href')).toBe('/0.7.123/device/device-1?deviceName=test%20device');
});

it('shows an existing snapshot for an online device', async () => {
  const snapshot = 'data:image/jpeg;base64,c25hcHNob3Q=';
  sessionStorage.setItem('device_snapshot_device-1', snapshot);
  await act(async () => root.render(<DeviceList />));
  expect(host.querySelector('img')?.getAttribute('src')).toBe(snapshot);
  expect(m.rtc).not.toHaveBeenCalled();
});

it('shows no-preview text rather than offline for an online device with no snapshot', async () => {
  await act(async () => root.render(<DeviceList />));
  expect(host.textContent).toContain('deviceCard.previewUnavailable');
  expect(host.textContent).not.toContain('deviceCard.status.offline');
});

it('keeps an offline device offline even when an old snapshot exists', async () => {
  sessionStorage.setItem('device_snapshot_device-1', 'data:image/jpeg;base64,c25hcHNob3Q=');
  m.get.mockResolvedValue({ success: true, data: [{ id: 'device-1', name: 'test device', online: false }] });
  await act(async () => root.render(<DeviceList />));
  expect(host.textContent).toContain('deviceCard.status.offline');
  expect(host.querySelector('img')).toBeNull();
  expect(m.rtc).not.toHaveBeenCalled();
});
