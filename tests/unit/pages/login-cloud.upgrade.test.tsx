import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import LoginCloudPage, { DeviceUpdateRequired } from '@/pages/login-cloud.page';
import en from '@/i18n/locales/en/common.json';
import zh from '@/i18n/locales/zh/common.json';
const m = vi.hoisted(() => ({ params: new URLSearchParams(), get: vi.fn(), language: 'en', regions: [] as { id: string; apiUrl: string; appUrl: string }[] }));
vi.mock('@/api', () => ({ request: { get: m.get } }));
vi.mock('@/api/ip', () => ({ getIPLocation: vi.fn().mockResolvedValue(null) }));
vi.mock('@/utils/env', () => ({ env: { target: 'cloud', loginCloudUrl: 'https://api.example.com' }, cloudRegions: m.regions }));
vi.mock('react-router-dom', () => ({ useSearchParams: () => [m.params] }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, args?: {version?:string}) => {
  const resource = m.language === 'en' ? en : zh;
  const value = key.split('.').reduce<unknown>((acc,k) => acc && typeof acc === 'object' ? (acc as Record<string,unknown>)[k] : undefined, resource);
  return typeof value === 'string' ? value.replace('{{version}}',args?.version || '') : key;
} }) }));
vi.mock('@/assets/icons', () => ({ IconAppleLogo:()=>null,IconGitHubLogo:()=>null,IconGoogleLogo:()=>null,IconMicrosoftLogo:()=>null,IconWeChatLogo:()=>null }));
vi.mock('@/components', () => ({ AuthLayout:()=> <div>login-form</div>,WelcomeBackground:({ title, subtitle, children }: { title?: React.ReactNode; subtitle?: React.ReactNode; children?: React.ReactNode })=><main><h1>{title}</h1><p>{subtitle}</p>{children}</main> }));
vi.mock('@/components/settings/LanguageSwitcher', () => ({ LanguageSwitcher:()=>null }));
let cleanup = async () => {};
afterEach(async () => { await cleanup(); vi.clearAllMocks(); sessionStorage.clear(); m.language='en'; m.regions.length=0; });
async function render(params: string, fullPage = false) {
  Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
  m.params=new URLSearchParams(params);
  m.get.mockImplementation(async (url: string) => url.includes('/status') ? { success: true, data: { status: 'ready' } } : { success:true,data:{providers:['google']} });
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
  cleanup=async()=> {await act(async()=>root.unmount());host.remove();};
  await act(async()=> root.render(fullPage?<LoginCloudPage/>:<DeviceUpdateRequired/>));
  return host;
}
it('shows the reference copy and enables the button for a device address',async()=>{
 const host=await render('returnTo=http%3A%2F%2F192.168.77.39%2Fad-login');
 expect(host.querySelector('h1')?.textContent).toBe('Update Required');
 expect(host.textContent).toContain('ArkKVM OS 0.7.26111611 or later is required for cloud access.');
 expect(host.querySelector('button')?.disabled).toBe(false);
});
it('provides Chinese copy and a local-update instruction when no address exists',async()=>{
 m.language='zh';const host=await render('');
 expect(host.querySelector('h1')?.textContent).toBe('需要更新');
 expect(host.querySelector('button')?.disabled).toBe(true);
 expect(host.textContent).toContain(zh.deviceUpdateRequired.openLocal);
});
it.each([
 ['0.6.26102610',false],['0.6.26102611',false],['0.7.1',false],['invalid',false]
])('gates OS %s without changing the supported threshold',async(version,blocked)=>{
 const host=await render(`deviceId=device-123&requestId=${'a'.repeat(64)}&systemVersion=${version}&fw=1.0.10132`,true);
 expect(host.textContent?.includes('Update Required')).toBe(blocked);
 expect(host.textContent?.includes('login-form')).toBe(!blocked);
});

it.each(['javascript:alert(1)', 'https://user:secret@example.com/ad-login'])('disables unsafe device destinations: %s',async destination=>{
 const host=await render(`returnTo=${encodeURIComponent(destination)}`);
 expect(host.querySelector('button')?.disabled).toBe(true);
});

it.each([
 ['', false], ['1.0.10132', false],
])('uses the shared update page for China firmware %s', async (firmware, blocked) => {
 m.regions.push({ id: 'china', apiUrl: 'https://api.example.com', appUrl: 'https://cn.example.com' });
 const host = await render(`deviceId=device-123&requestId=${'a'.repeat(64)}&systemVersion=0.6.26102611&fw=${firmware}`, true);
 expect(host.textContent?.includes('Update Required')).toBe(blocked);
 expect(host.textContent?.includes('login-form')).toBe(!blocked);
});

it('rejects a missing binding request without claiming an OS upgrade is needed', async () => {
 const host = await render('deviceId=device-123&systemVersion=99.0.0', true);
 expect(host.textContent).toContain(en.deviceConnect.bindingExpiredTitle);
 expect(host.textContent).not.toContain('login-form');
 expect(host.textContent).not.toContain('Update Required');
});

it.each(['0.6.26102611', ''])('shows upgrade for legacy OS %s without a binding request', async version => {
 const host = await render(`deviceId=device-123&systemVersion=${version}&fw=0.6.261026295`, true);
 expect(host.textContent).toContain('Update Required');
 expect(host.textContent).not.toContain(en.deviceConnect.bindingExpiredTitle);
 expect(host.textContent).not.toContain('login-form');
});

it('keeps the exact supported OS on the expired-request prompt when its request is missing', async () => {
 const host = await render('deviceId=device-123&systemVersion=0.7.26111611', true);
 expect(host.textContent).toContain(en.deviceConnect.bindingExpiredTitle);
 expect(host.textContent).not.toContain('Update Required');
});

it.each([['', false], ['https://app.arkkvm.cn/login', false], ['https://github.com/login', false], ['http://192.168.77.35/settings', true]])('only enables return for a known device referrer: %s', async (referrer, enabled) => {
 Object.defineProperty(document, 'referrer', { configurable: true, value: referrer });
 try {
  const host = await render('deviceId=device-123&systemVersion=0.7.26111611', true);
  const button = Array.from(host.querySelectorAll('button')).find(button => button.textContent === en.deviceUpdateRequired.checkUpdates);
  expect(button).toBeTruthy();
  expect(button?.disabled).toBe(!enabled);
 } finally { Object.defineProperty(document, 'referrer', { configurable: true, value: '' }); }
});

it('retains the device address across a cloud reload and isolates other devices', async () => {
 Object.defineProperty(document, 'referrer', { configurable: true, value: 'http://192.168.77.39/settings' });
 await render('deviceId=device-123&requestId=' + 'a'.repeat(64), true);
 expect(sessionStorage.getItem('arkkvm:device-return:device-123')).toBe('http://192.168.77.39');
 await cleanup();
 Object.defineProperty(document, 'referrer', { configurable: true, value: 'https://app.arkkvm.cn/login' });
 try {
  const host = await render('deviceId=device-123&requestId=invalid&systemVersion=0.7.26111611', true);
  const button = host.querySelector('button');
  expect(button?.disabled).toBe(false);
  await cleanup();
  const other = await render('deviceId=device-456&requestId=invalid&systemVersion=0.7.26111611', true);
  expect(other.querySelector('button')?.disabled).toBe(true);
 } finally { Object.defineProperty(document, 'referrer', { configurable: true, value: '' }); }
});

it.each(['https://evil.example/phish', 'http://evil.example', 'https://192.168.1.2.evil.example'])('rejects public device return addresses and cached values: %s', async url => {
 sessionStorage.setItem('arkkvm:device-return:device-123', url);
 const host = await render('deviceId=device-123&requestId=invalid&returnTo=' + encodeURIComponent(url), true);
 expect(host.querySelector('button')?.disabled).toBe(true);
 expect(sessionStorage.getItem('arkkvm:device-return:device-123')).toBe(url);
});
