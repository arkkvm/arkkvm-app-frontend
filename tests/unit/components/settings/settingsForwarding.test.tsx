// @no-export
import React from 'react';
import { createInstance } from 'i18next';
import { setI18n } from 'react-i18next';
import { ConfirmDialogProvider } from '@/components/ui/confirm-dialog';
import en from '@/i18n/locales/en/settings.json';
import zh from '@/i18n/locales/zh/settings.json';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JsonRpcHandle } from '@/hooks/useJsonRpc';
import { useSettingsStore } from '@/stores/devicesStore';
import SettingAdvanced from '@/components/settings/SettingAdvanced';
import SettingDevice from '@/components/settings/Device';
import { parseUsbDevices, readUsbForwardingSnapshot } from '@/services/deviceSettings';

const mocks = vi.hoisted(() => ({
  send: vi.fn(),
  confirm: vi.fn(),
  info: vi.fn(),
  error: vi.fn(),
  ready: true,
  realDialog: false,
  t: (key: string, options?: { returnObjects?: boolean }) =>
    options?.returnObjects ? en.advanced.forwarding.confirmDescription : key,
}));
vi.mock('react-i18next', async () => ({
  ...await vi.importActual<typeof import('react-i18next')>('react-i18next'),
  useTranslation: () => ({ t: mocks.t }),
}));
vi.mock('sonner', () => ({
  toast: { error: mocks.error, success: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));
vi.mock('@/utils/env', () => ({ env: { target: 'device' } }));
vi.mock('@/hooks/useFileDownload', () => ({ useFileDownload: () => [vi.fn()] }));
vi.mock('@/api/localFile', () => ({ triggerLocalFileDownload: vi.fn() }));
vi.mock('@/components/ui/confirm-dialog', async () => {
  const actual = await vi.importActual<typeof import('@/components/ui/confirm-dialog')>('@/components/ui/confirm-dialog');
  return { ...actual, useConfirmDialog: () => mocks.realDialog ? actual.useConfirmDialog() : ({ confirm: mocks.confirm, info: mocks.info }) };
});
vi.mock('@/stores', () => ({
  useAppStore: Object.assign(
    (selector: (state: object) => unknown) =>
      selector({ mouseInputMode: 'absolute', setMouseInputMode: vi.fn() }),
    { getState: () => ({}) }
  ),
}));
vi.mock('@/hooks/useJsonRpc', () => ({ useJsonRpc: () => [vi.fn(), mocks.ready, mocks.send] }));
vi.mock('@/components/ui/switch', () => ({
  Switch: ({
    checked,
    onCheckedChange,
    disabled,
    ...props
  }: {
    checked: boolean;
    onCheckedChange: (v: boolean) => void;
    disabled?: boolean;
  }) => (
    <input
      {...props}
      type="checkbox"
      role="switch"
      checked={checked}
      disabled={disabled}
      onChange={(e) => onCheckedChange(e.target.checked)}
    />
  ),
}));
vi.mock('@/components/ui/select', () => ({
  Select: ({
    value,
    onChange,
    disabled,
    options,
  }: {
    value: string;
    onChange: (v: string) => void;
    disabled?: boolean;
    options: { value: string; label: string }[];
  }) => (
    <select value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  ),
}));
vi.mock('@/components', async () => ({
  ...(await import('@/components/ui/switch')),
  ...(await import('@/components/ui/select')),
  SettingBlock: (await import('@/components/settings/SettingBlock')).default,
  UsbConfigForm: () => null,
  UsbDeviceSetting: (await import('@/components/settings/Device/UsbDeviceSetting')).default,
  SettingPageContainer: (await import('@/components/settings/SettingPageContainer')).default,
  UsbDeviceSwitchGroup: (await import('@/components/settings/Device/UsbDeviceSwitchGroup')).default,
}));

let mcp: boolean, forwarding: boolean, failWrite: boolean, speed: boolean;
let devices: ReturnType<typeof usbFixture>;
function usbFixture(enabled = false) {
  return {
    keyboard: true,
    absolute_mouse: true,
    relative_mouse: true,
    mass_storage: true,
    microphone: true,
    network_adapter: {
      enable: enabled,
      adapter_type: 'ncm',
      l3_config: { ip_address: '172.16.0.1', subnet_mask: '255.255.255.0' },
    },
  };
}
let root: Root, host: HTMLDivElement;
async function render(page: 'advanced' | 'device') {
  await React.act(async () =>
    root.render(
      page === 'advanced' ? (
        <SettingAdvanced rpc={[() => undefined, mocks.ready, mocks.send] satisfies JsonRpcHandle} />
      ) : (
        <SettingDevice />
      )
    )
  );
}
function switchFor(key: string): HTMLInputElement {
  const named = host.querySelector<HTMLInputElement>(`input[aria-label="${key}"]`);
  if (named) return named;
  const label = Array.from(host.querySelectorAll('div')).find((el) => el.textContent === key);
  const input = label?.parentElement?.parentElement?.querySelector<HTMLInputElement>('input');
  if (!input) throw new Error(`Missing switch: ${key}`);
  return input;
}
async function click(el: HTMLElement) {
  await React.act(async () => el.click());
}
function writes(method: string) {
  return mocks.send.mock.calls.filter(([call]) => call.method === method);
}
function deviceSelect() {
  return Array.from(host.querySelectorAll('select')).find((el) =>
    Array.from(el.options).some((o) => o.value === 'keyboard_only')
  )!;
}
async function preset(value: string) {
  const el = deviceSelect();
  await React.act(async () => {
    el.value = value;
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
}
function action(text: string) {
  return Array.from(host.querySelectorAll('button')).find((el) => el.textContent === text)!;
}

beforeEach(async () => {
  const i18n = createInstance();
  await i18n.init({ lng: 'en', resources: { en: { settings: en } }, defaultNS: 'settings' });
  setI18n(i18n);
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  mocks.send.mockReset();
  mocks.confirm.mockReset();
  mocks.info.mockReset();
  mocks.error.mockReset();
  mocks.ready = true;
  mocks.realDialog = false;
  mcp = false;
  forwarding = false;
  failWrite = false;
  speed = false;
  devices = usbFixture();
  mocks.confirm.mockImplementation(async options => { await options.onConfirm?.(); return true; });
  mocks.send.mockImplementation(async call => {
    let result: unknown = null;
    if (call.method.startsWith('set') && failWrite)
      return { success: false, result: null, error: { code: -1, message: 'failed' } };
    switch (call.method) {
      case 'getMcpEnabled':
        result = mcp;
        break;
      case 'getSshForwarding':
        result = forwarding;
        break;
      case 'getUsbDevices':
        result = devices;
        break;
      case 'getUsbFullSpeed':
        result = speed;
        break;
      case 'setUsbFullSpeed':
        speed = call.params.enabled;
        break;
      case 'setMcpEnabled':
        mcp = call.params.enabled;
        if (!mcp) {
          forwarding = false;
          devices.network_adapter.enable = false;
        }
        break;
      case 'setSshForwarding':
        forwarding = call.params.enabled;
        devices.network_adapter.enable = forwarding;
        break;
      case 'setUsbDevices':
        devices = call.params.devices;
        break;
      case 'getGuiSettings':
        result = {};
        break;
      case 'getDevModeState':
        result = { enabled: false };
        break;
      case 'getSSHKeyState':
        result = '';
        break;
      default:
        result = false;
    }
    return { success: true, result };
  });
  useSettingsStore.setState({ devices: {}, activeDeviceId: null });
  useSettingsStore.getState().createDevice('test-device');
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await React.act(async () => root.unmount());
  host.remove();
});

describe('Advanced MCP and forwarding', () => {
  it.each([false, true])('the real Enable button sends the forwarding RPC and handles failure=%s', async failed => {
    failWrite = failed;
    mocks.realDialog = true;
    mcp = true;
    await React.act(async () => root.render(<ConfirmDialogProvider><SettingAdvanced rpc={[() => undefined, true, mocks.send]} /></ConfirmDialogProvider>));
    await click(switchFor('settings:advanced.forwarding.title'));
    expect(writes('setSshForwarding')).toHaveLength(0);
    const enable = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')).find(button => button.textContent === 'settings:advanced.forwarding.enable')!;
    expect(enable).toBeTruthy();
    await click(enable);
    expect(writes('setSshForwarding')).toHaveLength(1);
    expect(writes('setSshForwarding')[0][0]).toEqual({ method: 'setSshForwarding', params: { enabled: true } });
    expect(switchFor('settings:advanced.forwarding.title').checked).toBe(!failed);
    expect(writes('setSshForwarding')[0][1].showUnhandledErrorToast).toBe(true);
  });

  it('the real Cancel button sends no write', async () => {
    mocks.realDialog = true;
    mcp = true;
    await React.act(async () => root.render(<ConfirmDialogProvider><SettingAdvanced rpc={[() => undefined, true, mocks.send]} /></ConfirmDialogProvider>));
    await click(switchFor('settings:advanced.forwarding.title'));
    const cancel = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')).find(button => button.textContent === 'settings:advanced.forwarding.cancel')!;
    await click(cancel);
    expect(writes('setSshForwarding')).toHaveLength(0);
    expect(switchFor('settings:advanced.forwarding.title').checked).toBe(false);
    expect(switchFor('settings:advanced.forwarding.title').disabled).toBe(false);
  });

  it('keeps the switch locked while the real Enable request is pending', async () => {
    mocks.realDialog = true;
    mcp = true;
    const original = mocks.send.getMockImplementation()!;
    let complete!: (result: unknown) => void;
    mocks.send.mockImplementation((call, options) => call.method === 'setSshForwarding' ? new Promise(resolve => { complete = resolve; }) : original(call, options));
    await React.act(async () => root.render(<ConfirmDialogProvider><SettingAdvanced rpc={[() => undefined, true, mocks.send]} /></ConfirmDialogProvider>));
    await click(switchFor('settings:advanced.forwarding.title'));
    const enable = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')).find(button => button.textContent === 'settings:advanced.forwarding.enable')!;
    expect(host.querySelector('[role="status"]')).toBeNull();
    await click(enable);
    expect(host.querySelector('[role="status"]')?.textContent).toBe('settings:advanced.forwarding.saving');
    expect(switchFor('settings:advanced.forwarding.title').getAttribute('aria-busy')).toBe('true');
    expect(switchFor('settings:advanced.forwarding.title').disabled).toBe(true);
    expect(switchFor('settings:advanced.forwarding.title').checked).toBe(false);
    await click(switchFor('settings:advanced.forwarding.title'));
    expect(writes('setSshForwarding')).toHaveLength(1);
    forwarding = true;
    await React.act(async () => complete({ success: true, result: null }));
    expect(switchFor('settings:advanced.forwarding.title').checked).toBe(true);
    expect(switchFor('settings:advanced.forwarding.title').disabled).toBe(false);
    expect(host.querySelector('[role="status"]')).toBeNull();
    expect(switchFor('settings:advanced.forwarding.title').getAttribute('aria-busy')).toBe('false');
  });

  it('renders the supplied forwarding copy with both affected features in bold', async () => {
    const i18n = createInstance();
    await i18n.init({ lng: 'en', resources: { en: { settings: en } }, defaultNS: 'settings' });
    setI18n(i18n);
    mcp = true;
    await render('advanced');
    await click(switchFor('settings:advanced.forwarding.title'));
    await React.act(async () => root.render(mocks.confirm.mock.calls[0][0].content));
    const paragraphs = Array.from(host.querySelectorAll('p'));
    expect(paragraphs).toHaveLength(3);
    expect(Array.from(host.querySelectorAll('strong')).map(el => el.textContent)).toEqual(['Relative Mouse', 'Microphone Emulation']);
    expect(paragraphs[0].textContent).toBe(en.advanced.forwarding.confirmDescription[0]);
    expect(paragraphs[2].textContent).toBe(en.advanced.forwarding.confirmDescription[2]);
    expect(host.textContent).not.toContain('<strong>');
    expect(en.advanced.forwarding.confirmTitle).toBe('Enable Network Service Forwarding?');
  });

  it('enables and disables MCP directly without a confirmation', async () => {
    await render('advanced');
    await click(switchFor('settings:advanced.mcp.title'));
    expect(mocks.confirm).not.toHaveBeenCalled();
    expect(writes('setMcpEnabled')).toHaveLength(1);
    expect(switchFor('settings:advanced.mcp.title').checked).toBe(true);
    await click(switchFor('settings:advanced.mcp.title'));
    expect(mocks.confirm).not.toHaveBeenCalled();
    expect(writes('setMcpEnabled')).toHaveLength(2);
    expect(switchFor('settings:advanced.mcp.title').checked).toBe(false);
  });

  it('locks forwarding until MCP is enabled and follows MCP shutdown cascade', async () => {
    await render('advanced');
    expect(switchFor('settings:advanced.forwarding.title').disabled).toBe(true);
    await click(switchFor('settings:advanced.mcp.title'));
    expect(switchFor('settings:advanced.forwarding.title').disabled).toBe(false);
    await click(switchFor('settings:advanced.forwarding.title'));
    expect(mocks.confirm).toHaveBeenCalledOnce();
    expect(mocks.confirm).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'settings:advanced.forwarding.confirmTitle' }));
    expect(switchFor('settings:advanced.forwarding.title').checked).toBe(true);
    await click(switchFor('settings:advanced.mcp.title'));
    expect(switchFor('settings:advanced.forwarding.title').checked).toBe(false);
    expect(writes('setUsbDevices')).toHaveLength(0);
  });
  it('Cancel sends no write; failed Enable retains OFF', async () => {
    mcp = true;
    await render('advanced');
    mocks.confirm.mockResolvedValue(false);
    await click(switchFor('settings:advanced.forwarding.title'));
    expect(writes('setSshForwarding')).toHaveLength(0);
    mocks.confirm.mockImplementation(async options => { await options.onConfirm?.(); return true; });
    failWrite = true;
    await click(switchFor('settings:advanced.forwarding.title'));
    expect(writes('setSshForwarding')).toHaveLength(1);
    expect(switchFor('settings:advanced.forwarding.title').checked).toBe(false);
    expect(writes('setSshForwarding')[0][1].showUnhandledErrorToast).toBe(true);
  });
  it('disables forwarding without a confirmation and handles failed MCP writes', async () => {
    mcp = true;
    forwarding = true;
    devices.network_adapter.enable = true;
    await render('advanced');
    await click(switchFor('settings:advanced.forwarding.title'));
    expect(mocks.confirm).not.toHaveBeenCalled();
    expect(switchFor('settings:advanced.forwarding.title').checked).toBe(false);
    failWrite = true;
    await click(switchFor('settings:advanced.mcp.title'));
    expect(switchFor('settings:advanced.mcp.title').checked).toBe(true);
  });
  it('ignores a late initialization result after switching pages', async () => {
    const original = mocks.send.getMockImplementation()!;
    let resolve!: (value: unknown) => void;
    mocks.send.mockImplementation((call, options) =>
      call.method === 'getMcpEnabled'
        ? new Promise((r) => {
            resolve = r;
          })
        : original(call, options)
    );
    await render('advanced');
    await React.act(async () => root.render(null));
    await React.act(async () => resolve({ success: true, result: true }));
    expect(useSettingsStore.getState().devices['test-device'].settings.mcpEnabled).toBeUndefined();
  });
  it('prevents duplicate clicks while the confirmation is pending', async () => {
    mcp = true;
    await render('advanced');
    mocks.confirm.mockReturnValue(new Promise(() => {}));
    await click(switchFor('settings:advanced.forwarding.title'));
    await click(switchFor('settings:advanced.forwarding.title'));
    expect(mocks.confirm).toHaveBeenCalledOnce();
    expect(writes('setSshForwarding')).toHaveLength(0);
  });
});

describe('Device USB restrictions', () => {
  it('locks effective mouse/microphone, blocks modes and Restore Defaults, but preserves saved preferences', async () => {
    mcp = true;
    forwarding = true;
    devices.network_adapter.enable = true;
    await render('device');
    expect(deviceSelect().value).toBe('custom');
    const relative = switchFor('settings:hardware.usb.devices.relativeMouse.title');
    expect(relative.disabled).toBe(true);
    expect(relative.checked).toBe(false);
    expect(switchFor('settings:hardware.usb.devices.usbMicrophone.title').disabled).toBe(true);
    await preset('keyboard_only');
    await click(action('settings:common.refresh'));
    expect(mocks.info).toHaveBeenCalledTimes(2);
    expect(writes('setUsbDevices')).toHaveLength(0);
    expect(devices.relative_mouse).toBe(true);
    expect(devices.microphone).toBe(true);
    await click(action('settings:common.update'));
    expect(writes('setUsbDevices')).toHaveLength(1);
    expect(writes('setUsbDevices')[0][0].params.devices.network_adapter).toEqual(
      usbFixture(true).network_adapter
    );
  });
  it('blocks a draft that would enable restricted functions if forwarding changed externally', async () => {
    await render('device');
    await preset('custom');
    forwarding = true;
    mcp = true;
    devices = { ...usbFixture(true), relative_mouse: false, microphone: false };
    await click(action('settings:common.update'));
    expect(mocks.info).toHaveBeenCalledOnce();
    expect(writes('setUsbDevices')).toHaveLength(0);
  });
  it('refreshes device preferences on return, and leaves failed USB writes unchanged', async () => {
    mcp = true;
    forwarding = true;
    devices.network_adapter.enable = true;
    await render('advanced');
    await click(switchFor('settings:advanced.forwarding.title'));
    await render('device');
    await preset('custom');
    expect(switchFor('settings:hardware.usb.devices.relativeMouse.title').disabled).toBe(false);
    failWrite = true;
    await preset('keyboard_only');
    expect(deviceSelect().value).toBe('custom');
    expect(devices.relative_mouse).toBe(true);
  });
  it('shows the conflict prompt when a locked control is activated', async () => {
    mcp = true;
    forwarding = true;
    devices.network_adapter.enable = true;
    await render('device');
    await click(
      host.querySelector<HTMLButtonElement>(
        'button[aria-label="settings:hardware.usb.devices.relativeMouse.title"]'
      )!
    );
    expect(mocks.info).toHaveBeenCalledWith(
      expect.objectContaining({
        content: 'settings:advanced.forwarding.blocked',
        confirmText: 'settings:advanced.forwarding.ok',
      })
    );
    expect(writes('setUsbDevices')).toHaveLength(0);
  });
  it('preserves network metadata when applying a preset with forwarding OFF', async () => {
    await render('device');
    await preset('keyboard_only');
    expect(writes('setUsbDevices')[0][0].params.devices.network_adapter).toEqual(
      usbFixture().network_adapter
    );
    expect(deviceSelect().value).toBe('keyboard_only');
  });
  it('locks USB writes when the initial status query fails', async () => {
    const original = mocks.send.getMockImplementation()!;
    mocks.send.mockImplementation((call, options) =>
      call.method === 'getSshForwarding'
        ? Promise.resolve({ success: false, result: null, error: { code: -1 } })
        : original(call, options)
    );
    await render('device');
    expect(deviceSelect().disabled).toBe(true);
    expect(mocks.error).toHaveBeenCalled();
    expect(writes('setUsbDevices')).toHaveLength(0);
  });
  it('reads fresh status on remount and does not trust persisted forwarding', async () => {
    useSettingsStore.getState().setDeviceSetting('sshForwarding', true);
    await render('device');
    expect(deviceSelect().value).toBe('default');
    await preset('custom');
    expect(switchFor('settings:hardware.usb.devices.relativeMouse.title').disabled).toBe(false);
  });
  it('retains Full Speed on failure and updates only after successful write', async () => {
    await render('device');
    expect(host.textContent!.indexOf('settings:hardware.usb.identifiers.title')).toBeLessThan(host.textContent!.indexOf('settings:hardware.usb.fullSpeed.title'));
    failWrite = true;
    await click(switchFor('settings:hardware.usb.fullSpeed.title'));
    expect(switchFor('settings:hardware.usb.fullSpeed.title').checked).toBe(false);
    failWrite = false;
    await click(switchFor('settings:hardware.usb.fullSpeed.title'));
    expect(switchFor('settings:hardware.usb.fullSpeed.title').checked).toBe(true);
  });
});

describe('USB response validation', () => {
  it('retains adapter metadata and refuses malformed data', () => {
    expect(parseUsbDevices(usbFixture())?.network_adapter).toEqual(usbFixture().network_adapter);
    expect(parseUsbDevices({ ...usbFixture(), microphone: 'true' })).toBeNull();
    expect(parseUsbDevices({ ...usbFixture(), network_adapter: { enable: 'false' } })).toBeNull();
  });
  it('rejects a snapshot with an inconsistent adapter state', async () => {
    forwarding = true;
    expect(await readUsbForwardingSnapshot(mocks.send)).toBeNull();
  });
});

describe('Settings translation resources', () => {
  it('defines the new copy at the component lookup paths in both languages', () => {
    for (const locale of [en, zh]) {
      expect(locale.advanced.mcp.title).toBe('MCP');
      expect(locale.advanced.forwarding.confirmDescription).toHaveLength(3);
      expect(locale.advanced.forwarding.blocked).toBeTruthy();
      expect(locale.hardware.usb.fullSpeed.warning).toBeTruthy();
      expect(locale.hardware.usb.applied).toBeTruthy();
    }
    expect(Object.keys(en.advanced.forwarding)).toEqual(Object.keys(zh.advanced.forwarding));
  });
});
