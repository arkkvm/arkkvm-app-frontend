import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '@/i18n/locales/en/common.json';
import zh from '@/i18n/locales/zh/common.json';
import { calculateBroadcastAddress, isValidIPv4Netmask, isValidWolIPv4, parseWakeOnLanDevices, parseWolPort } from '@/utils/wakeOnLan';

const mode = vi.hoisted(() => ({ connected: true, language: 'en' }));
const rpc = vi.hoisted(() => ({ send: vi.fn(), sendAsync: vi.fn() }));
const notifications = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@/hooks/useJsonRpc', () => ({ useJsonRpc: () => [rpc.send, mode.connected, rpc.sendAsync] }));
vi.mock('sonner', () => ({ toast: notifications }));
function translate(key) { return key.split('.').reduce((value, part) => value?.[part], mode.language === 'zh' ? zh : en) || key; }
vi.mock('react-i18next', async () => ({ ...await vi.importActual('react-i18next'), useTranslation: () => ({ t: translate }) }));
import WakeOnLAN from '@/components/ControlToolbar/WakeOnLAN';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let host;
let root;
let savedDevices;
const legacy = { name: 'Old device', macAddress: 'AA:BB:CC:DD:EE:FF' };

beforeEach(() => {
  vi.clearAllMocks();
  mode.connected = true;
  mode.language = 'en';
  savedDevices = [legacy];
  rpc.sendAsync.mockImplementation(async call => {
    if (call.method === 'getWakeOnLanDevices') return { success: true, result: savedDevices };
    if (call.method === 'setWakeOnLanDevices') {
      savedDevices = call.params.params.devices;
      return { success: true, result: null };
    }
    return { success: false, result: null };
  });
});
afterEach(async () => {
  if (root) await act(async () => root.unmount());
  host?.remove();
  vi.unstubAllGlobals();
  root = undefined;
});
async function mount(inPopover = false) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  const content = React.createElement(WakeOnLAN);
  await act(async () => root.render(inPopover
    ? React.createElement(Popover, { defaultOpen: true, modal: true },
      React.createElement(PopoverTrigger, null, 'WOL'),
      React.createElement(PopoverContent, { onOpenAutoFocus: event => event.preventDefault() }, content))
    : content));
}
function button(text, scope = document) {
  const element = [...scope.querySelectorAll('button')].find(item => item.textContent.trim() === text);
  expect(element, text).toBeTruthy();
  return element;
}
async function click(element) { await act(async () => element.click()); }
async function fill(id, value) {
  await act(async () => {
    const input = document.getElementById(id);
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
async function addForm() {
  await mount();
  await click(button(en.wol.addDeviceButton));
}
async function fillIdentity() {
  await fill('device-name', 'Home Server');
  await fill('mac-address', '11:22:33:44:55:66');
}
async function openCalculator() {
  await click(button(en.wol.advancedSettings));
  await click(button(en.wol.calculate));
  return document.querySelector('[role="alertdialog"]');
}

describe('WOL address and port rules', () => {
  it('calculates the supplied example and unsigned/boundary addresses', () => {
    expect(calculateBroadcastAddress('192.168.66.66', '255.255.248.0')).toBe('192.168.71.255');
    expect(calculateBroadcastAddress('200.1.2.3', '255.255.255.0')).toBe('200.1.2.255');
    expect(calculateBroadcastAddress('1.2.3.4', '0.0.0.0')).toBe('255.255.255.255');
    expect(calculateBroadcastAddress('255.255.255.255', '255.255.255.255')).toBe('255.255.255.255');
  });
  it('matches an independent arithmetic oracle for every prefix and signed-integer boundary', () => {
    // Division/modulo deliberately avoid the production implementation's bitwise operations.
    const dotted = value => [3, 2, 1, 0].map(power => Math.floor(value / 256 ** power) % 256).join('.');
    const addresses = [0, 1, 0x7ffffffe, 0x7fffffff, 0x80000000, 0x80000001, 0xc0a84242, 0xc0a84d27, 0xfffffffe, 0xffffffff];
    for (let prefix = 0; prefix <= 32; prefix++) {
      const blockSize = 2 ** (32 - prefix);
      const mask = dotted(2 ** 32 - blockSize);
      for (const address of addresses) {
        const expected = dotted((Math.floor(address / blockSize) + 1) * blockSize - 1);
        expect(calculateBroadcastAddress(dotted(address), mask), `${dotted(address)}/${prefix}`).toBe(expected);
      }
    }
  });
  it('cross-checks 4,224 reproducible random addresses and 1,024 arbitrary masks', () => {
    const dotted = value => [3, 2, 1, 0].map(power => Math.floor(value / 256 ** power) % 256).join('.');
    let seed = 20261030;
    const random = () => { seed = (seed * 1664525 + 1013904223) % 2 ** 32; return seed; };
    for (let prefix = 0; prefix <= 32; prefix++) {
      const blockSize = 2 ** (32 - prefix);
      const mask = dotted(2 ** 32 - blockSize);
      for (let sample = 0; sample < 128; sample++) {
        const address = random();
        expect(calculateBroadcastAddress(dotted(address), mask)).toBe(dotted((Math.floor(address / blockSize) + 1) * blockSize - 1));
      }
    }
    for (let sample = 0; sample < 1024; sample++) {
      const mask = random();
      expect(isValidIPv4Netmask(dotted(mask))).toBe(/^1*0*$/.test(mask.toString(2).padStart(32, '0')));
    }
  });
  it('rejects corrupt endpoints without dropping saved entries, and defaults null legacy fields', () => {
    for (const value of [[null], [legacy, null], [{ ...legacy, port: '9' }], [{ ...legacy, port: 65536 }], [{ ...legacy, broadcastAddress: '1.2.3.256' }]]) {
      expect(parseWakeOnLanDevices(value)).toBeNull();
    }
    expect(parseWakeOnLanDevices([{ ...legacy, broadcastAddress: null, port: null }])[0]).toMatchObject({ broadcastAddress: '255.255.255.255', port: 9 });
    expect(parseWolPort('9'.repeat(1000))).toBeNull();
    for (const ip of ['１.２.３.４', '1.2.3.4\0', '1.2.3.4\u200b', '1..3.4', '1.2.3.4.5']) expect(isValidWolIPv4(ip)).toBe(false);
  });
  it('accepts all 33 contiguous mask lengths and rejects holes', () => {
    for (let prefix = 0; prefix <= 32; prefix++) {
      const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
      const text = [24, 16, 8, 0].map(shift => (mask >>> shift) & 255).join('.');
      expect(isValidIPv4Netmask(text)).toBe(true);
    }
    for (const value of ['255.0.255.0', '255.255.248.1', '0.255.0.0', '255.255.255.256', '']) {
      expect(isValidIPv4Netmask(value)).toBe(false);
      expect(calculateBroadcastAddress('1.2.3.4', value)).toBeNull();
    }
  });
  it('rejects invalid IPv4 syntax, characters and out-of-range octets', () => {
    for (const value of ['', '1.2.3', '1.2.3.256', '-1.2.3.4', '1.2.3.a', '1.2.3.4\n', ' 1.2.3.4', '1.2.3.4/24']) {
      expect(isValidWolIPv4(value)).toBe(false);
    }
  });
  it('validates exact integer port boundaries', () => {
    expect(parseWolPort('1')).toBe(1);
    expect(parseWolPort('65535')).toBe(65535);
    for (const value of ['', '0', '65536', '-9', '9.5', '9e1', 'abc', '9\n', ' 9']) expect(parseWolPort(value)).toBeNull();
  });
  it('normalizes old devices and preserves new endpoint fields', () => {
    expect(parseWakeOnLanDevices([legacy])[0]).toMatchObject({ ...legacy, broadcastAddress: '255.255.255.255', port: 9 });
    expect(parseWakeOnLanDevices([{ ...legacy, broadcastAddress: '10.0.0.255', port: 7 }])[0].port).toBe(7);
  });
});

describe('WOL form and RPC integration', () => {
  it('prevents a destructive save while the initial device list is still loading', async () => {
    let resolveList;
    rpc.sendAsync.mockImplementationOnce(() => new Promise(resolve => { resolveList = resolve; }));
    await mount();
    expect(button(en.wol.addDeviceButton).disabled).toBe(true);
    await act(async () => resolveList({ success: true, result: [legacy] }));
    expect(button(en.wol.addDeviceButton).disabled).toBe(false);
  });
  it.each([null, {}, [null], [{ name: 'broken' }]].map(result => ({ result })))('prevents list overwrite after a malformed initial response $result', async ({ result }) => {
    rpc.sendAsync.mockResolvedValueOnce({ success: true, result });
    await mount();
    expect(button(en.wol.addDeviceButton).disabled).toBe(true);
    expect(rpc.sendAsync.mock.calls.every(([call]) => call.method !== 'setWakeOnLanDevices')).toBe(true);
  });
  it('blocks adding after list-load failure and while disconnected', async () => {
    rpc.sendAsync.mockResolvedValueOnce({ success: false, result: null });
    await mount();
    expect(button(en.wol.addDeviceButton).disabled).toBe(true);
    mode.connected = false;
    await act(async () => root.render(React.createElement(WakeOnLAN)));
    expect(button(en.wol.addDeviceButton).disabled).toBe(true);
  });
  it('sends only one save for two clicks in the same event batch', async () => {
    await addForm();
    await fillIdentity();
    let resolveSave;
    rpc.sendAsync.mockImplementationOnce(() => new Promise(resolve => { resolveSave = resolve; }));
    const add = button(en.wol.addDeviceButton);
    await act(async () => { add.click(); add.click(); });
    expect(rpc.sendAsync.mock.calls.filter(([call]) => call.method === 'setWakeOnLanDevices')).toHaveLength(1);
    await act(async () => resolveSave({ success: false, result: null }));
  });
  it('ignores a late save result after the WOL component is unmounted', async () => {
    await addForm();
    await fillIdentity();
    let resolveSave;
    rpc.sendAsync.mockImplementationOnce(() => new Promise(resolve => { resolveSave = resolve; }));
    await click(button(en.wol.addDeviceButton));
    const before = rpc.sendAsync.mock.calls.length;
    await act(async () => root.unmount());
    root = undefined;
    await act(async () => resolveSave({ success: true, result: null }));
    expect(rpc.sendAsync).toHaveBeenCalledTimes(before);
    expect(notifications.success).not.toHaveBeenCalled();
  });
  it('ignores a late initial list response after unmount', async () => {
    let resolveList;
    rpc.sendAsync.mockImplementationOnce(() => new Promise(resolve => { resolveList = resolve; }));
    await mount();
    await act(async () => root.unmount());
    root = undefined;
    await act(async () => resolveList({ success: true, result: [null] }));
    expect(notifications.error).not.toHaveBeenCalled();
  });
  it('ignores late readback after unmount and does not show a success toast', async () => {
    await addForm();
    await fillIdentity();
    let resolveReadback;
    rpc.sendAsync.mockResolvedValueOnce({ success: true, result: null })
      .mockImplementationOnce(() => new Promise(resolve => { resolveReadback = resolve; }));
    await click(button(en.wol.addDeviceButton));
    await act(async () => root.unmount());
    root = undefined;
    await act(async () => resolveReadback({ success: true, result: savedDevices }));
    expect(notifications.success).not.toHaveBeenCalled();
  });
  it('rejects malformed readback without losing the form or throwing', async () => {
    await addForm();
    await fillIdentity();
    rpc.sendAsync.mockResolvedValueOnce({ success: true, result: null })
      .mockResolvedValueOnce({ success: true, result: [null] });
    await click(button(en.wol.addDeviceButton));
    expect(notifications.error).toHaveBeenCalledWith(en.wol.toastVerifyFailed);
    expect(notifications.success).not.toHaveBeenCalled();
    expect(document.getElementById('device-name').value).toBe('Home Server');
  });
  it('rejects an existing MAC after canonical formatting', async () => {
    await addForm();
    await fillIdentity();
    await fill('mac-address', 'AABBCCDDEEFF');
    await click(button(en.wol.addDeviceButton));
    expect(host.textContent).toContain(en.wol.errorMacDuplicate);
    expect(rpc.sendAsync.mock.calls.every(([call]) => call.method !== 'setWakeOnLanDevices')).toBe(true);
  });
  it('renders Chinese validation and controls', async () => {
    mode.language = 'zh';
    await mount();
    await click(button(zh.wol.addDeviceButton));
    await click(button(zh.wol.advancedSettings));
    await fill('wol-port', '65536');
    await click(button(zh.wol.addDeviceButton));
    expect(host.textContent).toContain(zh.wol.errorPortInvalid);
    await click(button(zh.wol.calculate));
    const dialog = document.querySelector('[role="alertdialog"]');
    await click(button(zh.wol.calculate, dialog));
    expect(dialog.textContent).toContain(zh.wol.errorIPv4Required);
  });
  it.each(['112233445566', '11-22-33-44-55-66'])('preserves supported MAC input %s', async mac => {
    await addForm();
    await fillIdentity();
    await fill('mac-address', mac);
    await click(button(en.wol.addDeviceButton));
    expect(savedDevices.at(-1).macAddress).toBe('11:22:33:44:55:66');
  });
  it('preserves custom settings of existing devices when deleting another one', async () => {
    const custom = { name: 'Custom', macAddress: '11:22:33:44:55:66', broadcastAddress: '10.0.7.255', port: 65535 };
    savedDevices = [legacy, custom];
    await mount();
    const remove = [...host.querySelectorAll('button')].find(item => item.querySelector('svg'));
    await click(remove);
    expect(savedDevices).toEqual([custom]);
  });
  it('keeps the USB-style modal popover open when the remote screen takes focus', async () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    await mount(true);
    const outside = document.createElement('button');
    outside.textContent = 'Remote screen';
    document.body.append(outside);
    await act(async () => outside.focus());
    expect(document.querySelector('[data-slot="popover-content"]')).not.toBeNull();
    await act(async () => outside.dispatchEvent(new Event('pointermove', { bubbles: true })));
    expect(document.querySelector('[data-slot="popover-content"]')).not.toBeNull();
    outside.remove();
    vi.unstubAllGlobals();
  });
  it('keeps the calculator compact and above the actual WOL popover, preserving the draft on Cancel/Apply', async () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    await mount(true);
    await click(button(en.wol.addDeviceButton));
    await fillIdentity();
    let dialog = await openCalculator();
    expect(dialog.style.width).toBe('448px');
    expect(dialog.className).toContain('!max-w-[95vw]');
    expect(dialog.classList.contains('z-[201]')).toBe(true);
    expect(document.querySelector('[data-slot="alert-dialog-overlay"]').classList.contains('z-[200]')).toBe(true);
    expect(document.querySelector('[data-slot="popover-content"]').classList.contains('z-199')).toBe(true);
    await fill('wol-calc-ip', '192.168.66.66');
    await fill('wol-calc-netmask', '255.255.248.0');
    await click(button(en.wol.calculate, dialog));
    await click(button(en.wol.cancel, dialog));
    expect(document.getElementById('device-name').value).toBe('Home Server');
    expect(document.getElementById('wol-broadcast').value).toBe('255.255.255.255');
    await click(button(en.wol.calculate));
    dialog = document.querySelector('[role="alertdialog"]');
    await fill('wol-calc-ip', '192.168.66.66');
    await fill('wol-calc-netmask', '255.255.248.0');
    await click(button(en.wol.calculate, dialog));
    await click(button(en.wol.apply, dialog));
    expect(document.querySelector('[data-slot="popover-content"]')).not.toBeNull();
    expect(document.getElementById('wol-broadcast').value).toBe('192.168.71.255');
    vi.unstubAllGlobals();
  });
  it('starts collapsed with defaults and retains values when toggled', async () => {
    await addForm();
    expect(document.getElementById('wol-advanced-settings').hidden).toBe(true);
    expect(document.getElementById('wol-broadcast').value).toBe('255.255.255.255');
    expect(document.getElementById('wol-port').value).toBe('9');
    await click(button(en.wol.advancedSettings));
    await fill('wol-broadcast', '10.2.3.255');
    await fill('wol-port', '7');
    await click(button(en.wol.advancedSettings));
    await click(button(en.wol.advancedSettings));
    expect(document.getElementById('wol-broadcast').value).toBe('10.2.3.255');
    expect(document.getElementById('wol-port').value).toBe('7');
  });
  it('preserves Chinese device names when saving', async () => {
    await addForm();
    await fill('device-name', '办公室电脑');
    await fill('mac-address', '11:22:33:44:55:66');
    expect(document.getElementById('device-name').value).toBe('办公室电脑');
    await click(button(en.wol.addDeviceButton));
    const calls = rpc.sendAsync.mock.calls.filter(([call]) => call.method === 'setWakeOnLanDevices');
    expect(calls).toHaveLength(1);
    expect(calls[0][0].params.params.devices.at(-1).name).toBe('办公室电脑');
  });
  it('keeps name/MAC validation and rejects invalid advanced values even when collapsed', async () => {
    await addForm();
    await click(button(en.wol.addDeviceButton));
    expect(host.textContent).toContain(en.wol.errorNameRequired);
    expect(host.textContent).toContain(en.wol.errorMacRequired);
    await fillIdentity();
    await fill('wol-broadcast', '999.0.0.1');
    await fill('wol-port', '1.5');
    await click(button(en.wol.addDeviceButton));
    expect(document.getElementById('wol-advanced-settings').hidden).toBe(false);
    expect(host.textContent).toContain(en.wol.errorIPv4Invalid);
    expect(host.textContent).toContain(en.wol.errorPortInvalid);
    expect(rpc.sendAsync.mock.calls.filter(([call]) => call.method === 'setWakeOnLanDevices')).toHaveLength(0);
  });
  it('Cancel discards calculator state and Apply fills only the broadcast address', async () => {
    await addForm();
    let dialog = await openCalculator();
    expect(button(en.wol.apply, dialog).disabled).toBe(true);
    await fill('wol-calc-ip', '192.168.66.66');
    await fill('wol-calc-netmask', '255.255.248.0');
    await click(button(en.wol.calculate, dialog));
    expect(document.getElementById('wol-calc-result').value).toBe('192.168.71.255');
    await click(button(en.wol.cancel, dialog));
    expect(document.getElementById('wol-broadcast').value).toBe('255.255.255.255');
    await click(button(en.wol.calculate));
    dialog = document.querySelector('[role="alertdialog"]');
    expect(document.getElementById('wol-calc-ip').value).toBe('');
    await fill('wol-calc-ip', '192.168.66.66');
    await fill('wol-calc-netmask', '255.255.248.0');
    await click(button(en.wol.calculate, dialog));
    await click(button(en.wol.apply, dialog));
    expect(document.getElementById('wol-broadcast').value).toBe('192.168.71.255');
    expect(document.getElementById('wol-port').value).toBe('9');
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  });
  it('validates calculator inputs and replaces or clears results as input changes', async () => {
    await addForm();
    const dialog = await openCalculator();
    await click(button(en.wol.calculate, dialog));
    expect(dialog.textContent).toContain(en.wol.errorIPv4Required);
    expect(dialog.textContent).toContain(en.wol.errorNetmaskRequired);
    await fill('wol-calc-ip', '192.168.66.66');
    await fill('wol-calc-netmask', '255.0.255.0');
    await click(button(en.wol.calculate, dialog));
    expect(dialog.textContent).toContain(en.wol.errorNetmaskInvalid);
    await fill('wol-calc-netmask', '255.255.248.0');
    await click(button(en.wol.calculate, dialog));
    await fill('wol-calc-ip', '192.168.72.67');
    expect(button(en.wol.apply, dialog).disabled).toBe(false);
    expect(document.getElementById('wol-calc-result').value).toBe('192.168.79.255');
    await fill('wol-calc-netmask', '255.255.255.0');
    expect(document.getElementById('wol-calc-result').value).toBe('192.168.72.255');
    await fill('wol-calc-netmask', '255.255.0.255');
    expect(button(en.wol.apply, dialog).disabled).toBe(true);
    expect(document.getElementById('wol-calc-result').value).toBe('');
  });
  it('validates only the blurred calculator field without needing Calculate', async () => {
    await addForm();
    const dialog = await openCalculator();
    const blur = async id => act(async () => document.getElementById(id).dispatchEvent(new FocusEvent('focusout', { bubbles: true })));
    await blur('wol-calc-ip');
    expect(dialog.textContent).toContain(en.wol.errorIPv4Required);
    expect(dialog.textContent).not.toContain(en.wol.errorNetmaskRequired);
    await fill('wol-calc-ip', '999.168.77.250');
    await blur('wol-calc-ip');
    expect(dialog.textContent).toContain(en.wol.errorIPv4Invalid);
    await fill('wol-calc-ip', '192.168.77.250');
    await blur('wol-calc-ip');
    expect(document.getElementById('wol-calc-ip-error')).toBeNull();
    await fill('wol-calc-netmask', '1111');
    await blur('wol-calc-netmask');
    expect(dialog.textContent).toContain(en.wol.errorNetmaskInvalid);
    await fill('wol-calc-netmask', '255.255.255.0');
    await blur('wol-calc-netmask');
    expect(document.getElementById('wol-calc-netmask-error')).toBeNull();
    expect(document.getElementById('wol-calc-result').value).toBe('192.168.77.255');
    await fill('wol-calc-netmask', '');
    await blur('wol-calc-netmask');
    expect(dialog.textContent).toContain(en.wol.errorNetmaskRequired);
    expect(button(en.wol.apply, dialog).disabled).toBe(true);
  });
  it.each(['ip-first', 'netmask-first'])('automatically calculates and applies without Calculate (%s)', async order => {
    await addForm();
    const dialog = await openCalculator();
    if (order === 'ip-first') {
      await fill('wol-calc-ip', '192.168.66.66');
      expect(document.getElementById('wol-calc-result').value).toBe('');
      await fill('wol-calc-netmask', '255.255.248.0');
    } else {
      await fill('wol-calc-netmask', '255.255.248.0');
      expect(document.getElementById('wol-calc-result').value).toBe('');
      await fill('wol-calc-ip', '192.168.66.66');
    }
    expect(document.getElementById('wol-calc-result').value).toBe('192.168.71.255');
    expect(button(en.wol.apply, dialog).disabled).toBe(false);
    await click(button(en.wol.apply, dialog));
    expect(document.getElementById('wol-broadcast').value).toBe('192.168.71.255');
  });
  it('shows a selectable read-only result without a copy button', async () => {
    await addForm();
    const dialog = await openCalculator();
    await fill('wol-calc-ip', '192.168.66.66');
    await fill('wol-calc-netmask', '255.255.248.0');
    await click(button(en.wol.calculate, dialog));
    const input = document.getElementById('wol-calc-result');
    expect(input.readOnly).toBe(true);
    expect(input.value).toBe('192.168.71.255');
    input.select();
    expect(input.selectionEnd - input.selectionStart).toBe(input.value.length);
    expect([...dialog.querySelectorAll('button')].some(item => item.textContent === en.copyToClipboard)).toBe(false);
  });
  it('retains the form and avoids success when saving fails or readback is unavailable', async () => {
    await addForm();
    await fillIdentity();
    rpc.sendAsync.mockResolvedValueOnce({ success: false, result: null });
    await click(button(en.wol.addDeviceButton));
    expect(notifications.error).toHaveBeenCalledWith(en.wol.toastSaveFailed);
    expect(document.getElementById('device-name').value).toBe('Home Server');
    rpc.sendAsync.mockResolvedValueOnce({ success: true, result: null })
      .mockResolvedValueOnce({ success: false, result: null });
    await click(button(en.wol.addDeviceButton));
    expect(notifications.error).toHaveBeenCalledWith(en.wol.toastVerifyFailed);
    expect(notifications.success).not.toHaveBeenCalled();
  });
  it('saves exact documented fields with nested params and reads back before success', async () => {
    await addForm();
    await fillIdentity();
    await click(button(en.wol.advancedSettings));
    await fill('wol-broadcast', '192.168.71.255');
    await fill('wol-port', '7');
    await click(button(en.wol.addDeviceButton));
    const call = rpc.sendAsync.mock.calls.find(([call]) => call.method === 'setWakeOnLanDevices')[0];
    expect(call.params.params.devices).toEqual([
      { ...legacy, broadcastAddress: '255.255.255.255', port: 9 },
      { name: 'Home Server', macAddress: '11:22:33:44:55:66', broadcastAddress: '192.168.71.255', port: 7 },
    ]);
    expect(notifications.success).toHaveBeenCalledWith(en.wol.toastAddSuccess);
    expect(host.textContent).toContain('Home Server');
  });
  it('does not claim advanced settings were saved if firmware silently drops them', async () => {
    rpc.sendAsync.mockImplementation(async call => {
      if (call.method === 'setWakeOnLanDevices') {
        savedDevices = call.params.params.devices.map(({ name, macAddress }) => ({ name, macAddress }));
        return { success: true, result: null };
      }
      return { success: true, result: savedDevices };
    });
    await addForm();
    await fillIdentity();
    await fill('wol-broadcast', '192.168.71.255');
    await click(button(en.wol.addDeviceButton));
    expect(notifications.success).not.toHaveBeenCalled();
    expect(notifications.error).toHaveBeenCalledWith(en.wol.toastSettingsNotSaved);
  });
  it('default addition remains compatible with firmware returning legacy devices', async () => {
    rpc.sendAsync.mockImplementation(async call => {
      if (call.method === 'setWakeOnLanDevices') {
        savedDevices = call.params.params.devices.map(({ name, macAddress }) => ({ name, macAddress }));
        return { success: true, result: null };
      }
      return { success: true, result: savedDevices };
    });
    await addForm();
    await fillIdentity();
    await click(button(en.wol.addDeviceButton));
    expect(notifications.success).toHaveBeenCalledWith(en.wol.toastAddSuccess);
  });
  it.each([
    [{ code: -32603, message: 'Internal error', data: { code: 'wolInvalidMac', value: -15018, message: 'diagnostic' } }, 'The MAC address format is invalid. Use the format AA:BB:CC:DD:EE:FF.'],
    [{ code: -32603, message: 'Internal error', data: 'legacy failure' }, 'legacy failure'],
    [{ code: -32602, message: 'Invalid params', data: { field: 'macAddress' } }, 'Invalid params'],
  ])('presents WOL error formats without treating objects as strings', async (error, message) => {
    await mount();
    await click(button(en.wol.wakeButton));
    const call = rpc.send.mock.calls.find(([request]) => request.method === 'sendWOLMagicPacket')[0];
    await act(async () => call.onResponse({ jsonrpc: '2.0', id: 1, error }));
    expect(notifications.error).toHaveBeenCalledTimes(1);
    expect(notifications.error).toHaveBeenCalledWith(message);
    expect(notifications.success).not.toHaveBeenCalled();
  });

  it('lists legacy devices, sends Wake with MAC only, and deletes through the existing setter', async () => {
    await mount();
    expect(host.textContent).toContain(legacy.name);
    await click(button(en.wol.wakeButton));
    expect(rpc.send.mock.calls[0][0]).toMatchObject({ method: 'sendWOLMagicPacket', params: { macAddress: legacy.macAddress } });
    const deleteButton = [...host.querySelectorAll('button')].find(item => item.querySelector('svg'));
    await click(deleteButton);
    expect(savedDevices).toEqual([]);
    expect(notifications.success).toHaveBeenCalledWith(en.wol.toastDeleteSuccess);
  });
});
