import { webcrypto } from 'node:crypto';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import AdLoginRoute from '@/pages/ad-login.page';
import { readCloudRegistrationContext } from '@/utils/cloudRegistrationContext';

const m = vi.hoisted(() => ({
  get: vi.fn(), post: vi.fn(), navigate: vi.fn(), setToken: vi.fn(),
  params: new URLSearchParams(), t: (key: string) => key,
  env: { target: 'cloud', apiBaseUrl: 'https://api.example.com', signalingUrl: 'wss://api.example.com/webrtc/signaling/client' }, replace: vi.fn(),
}));
vi.mock('@/api', () => ({ request: { get: m.get, post: m.post } }));
vi.mock('@/stores', () => ({ useAppStore: (select: (state: unknown) => unknown) => select(m) }));
vi.mock('@/components', () => ({ TopNavbar: ({ showLoggedIn }: { showLoggedIn?: boolean }) => <header data-authenticated={String(showLoggedIn)} />, WelcomeBackground: ({ children }: { children?: React.ReactNode }) => <div>{children}</div> }));
vi.mock('@/components/ui/button', () => ({ Button: (props: React.ButtonHTMLAttributes<HTMLButtonElement>) => React.createElement('button', props) }));
vi.mock('@/utils/env', () => ({ env: m.env }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: m.t }) }));
vi.mock('react-router-dom', () => ({ useNavigate: () => m.navigate, useSearchParams: () => [m.params] }));

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  vi.stubGlobal('crypto', { randomUUID: () => webcrypto.randomUUID(), subtle: { digest: vi.fn().mockResolvedValue(new ArrayBuffer(32)) } });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, headers: new Headers({ 'X-CSRF-Token': 'synthetic-csrf', 'X-Session-Reference': '00'.repeat(32) }), json: async () => ({success:true,data:{id:42}}) }));
  vi.clearAllMocks(); localStorage.clear(); sessionStorage.clear(); m.env.target = 'cloud';
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); window.history.replaceState(null, '', '/');
});
async function mount(query: URLSearchParams) {
  m.params = query;
  window.history.replaceState({ idx: 1 }, '', `/ad-login?${query}`);
  await act(async () => { root.render(React.createElement(AdLoginRoute)); });
}


it('ignores credentials in the URL and restores only the authenticated Cookie session', async () => {
 await mount(new URLSearchParams({token:'attacker-token',oidcGoogle:'raw-google'}));
 expect(m.setToken).toHaveBeenCalledWith('cookie-session:'+'00'.repeat(32));
 expect(m.navigate).toHaveBeenCalledWith('/devices/list',{replace:true});
 expect(window.location.search).toBe('');
 expect(fetch).toHaveBeenCalledWith('https://api.example.com/me',expect.objectContaining({credentials:'include',redirect:'error'}));
});
it('loads the immutable binding request without approving it',async()=>{
 sessionStorage.setItem('arkkvm:binding-request',JSON.stringify({requestId:'request-1',firmwareVersion:'0.7',systemVersion:'1.0'}));
 m.get.mockResolvedValue({success:true,data:{deviceId:'dev',deviceReturnTo:'http://192.168.77.39/ad-login'}});
 await mount(new URLSearchParams());
 expect(m.get).toHaveBeenCalledWith('/device-bindings/request-1',expect.anything());
 expect(readCloudRegistrationContext('dev')?.requestId).toBe('request-1');
 expect(readCloudRegistrationContext('dev')?.firmwareVersion).toBe('0.7');
 expect(m.post).not.toHaveBeenCalled();
 expect(m.navigate).toHaveBeenCalledWith('/devices/dev/connect',{replace:true});
});
it('does not trust URL tokens when Cookie authentication fails',async()=>{
 vi.stubGlobal('fetch',vi.fn().mockResolvedValue({ok:false,headers:new Headers()}));
 await mount(new URLSearchParams({token:'injected'}));
 expect(m.setToken).not.toHaveBeenCalled();expect(m.navigate).not.toHaveBeenCalled();
 expect(host.querySelector('header')?.dataset.authenticated).toBe('false');
 expect(host.textContent).toContain('adLoginError.description');
 expect(host.querySelector('[role=alert] h1')?.textContent).toBe('connectionFailed');
 expect(host.textContent).toContain('adLoginError.pairingHint');
});
it('submits the captured device token once across StrictMode replay, without sending a verifier or login token',async()=>{
 m.env.target='device';
 window.history.replaceState(null,'','/ad-login#requestId=request-1&deviceId=dev&token=temporary');
 const realWindow=window;
 vi.stubGlobal('window',new Proxy(realWindow,{get(target,key){
  if(key==='location') return {pathname:target.location.pathname,hash:target.location.hash,replace:m.replace};
  return Reflect.get(target,key,target);
 }}));
 m.post.mockResolvedValue({success:true});
 m.get.mockResolvedValue({success:true,data:{appUrl:'https://app.example.com'}});
 await act(async()=>root.render(React.createElement(React.StrictMode,null,React.createElement(AdLoginRoute))));
 expect(m.post).toHaveBeenCalledTimes(1);
 expect(m.post).toHaveBeenCalledWith('/cloud/register',{requestId:'request-1',token:'temporary'},{timeout:30000});
 expect(realWindow.location.hash).toBe('');
 expect(m.replace).toHaveBeenCalledWith('https://app.example.com/devices/dev/connect?complete=1');
});
it('rejects the old device callback without a binding request',async()=>{
 m.env.target='device';await mount(new URLSearchParams({deviceId:'dev',token:'old-token'}));
 expect(m.post).not.toHaveBeenCalled();expect(host.textContent).toContain('deviceConnect.restartBinding');
 expect(host.querySelector('h1')?.textContent).toBe('deviceConnect.bindingExpiredTitle');
 expect([...host.querySelectorAll('button')].map(button => button.textContent)).toEqual(['deviceConnect.returnToDevice']);
});

it('keeps the signed-in navbar when the binding request is unavailable', async () => {
 sessionStorage.setItem('arkkvm:binding-request', JSON.stringify({requestId:'expired-request'}));
 m.get.mockResolvedValue({success:false});
 await mount(new URLSearchParams());
 expect(host.querySelector('header')?.dataset.authenticated).toBe('true');
 expect(host.textContent).toContain('adLoginError.pairingHint');
 expect(m.navigate).not.toHaveBeenCalled();
});

it('returns to the device with the accessibility settings selected', async () => {
 m.env.target = 'device';
 const realWindow = window;
 vi.stubGlobal('window', new Proxy(realWindow, { get(target, key) {
  if (key === 'location') return { pathname: target.location.pathname, hash: '', replace: m.replace };
  return Reflect.get(target, key, target);
 } }));
 await mount(new URLSearchParams());
 await act(async () => host.querySelector('button')?.click());
 expect(m.replace).toHaveBeenCalledWith('/?settings=accessibility');
 expect(m.post).not.toHaveBeenCalled();
});


it.each([
  [{ success: false, code: 400, data: '', error: { error: { data: { value: -15109 } } } }, 'errors:-15109'],
  [{ success: false, code: 400, data: { code: 'cloudBindingCloudChanged' } }, 'errors:-15110'],
  [{ success: false, code: 400, data: '', message: 'Cloud registration failed: Binding request expired or cloud changed' }, 'deviceConnect.restartBinding'],
  [{ success: false, code: 400, data: { value: -99999 } }, 'deviceConnect.restartBinding'],
])('maps recognized registration codes and preserves the existing fallback: %j', async (response, expected) => {
  m.env.target = 'device';
  window.history.replaceState(null, '', '/ad-login#requestId=request-1&deviceId=dev&token=temporary');
  m.post.mockResolvedValue(response);
  await act(async () => root.render(React.createElement(AdLoginRoute)));
  expect(host.textContent).toContain(expected);
  expect(m.get).not.toHaveBeenCalled();
  expect([...host.querySelectorAll('button')].map(button => button.textContent)).toEqual(['deviceConnect.returnToDevice']);
});
