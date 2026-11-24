import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, expect, it, vi } from 'vitest';
import AuthLayout from '@/components/auth/AuthLayout';

const m = vi.hoisted(() => ({ params: new URLSearchParams(), env: { target: 'cloud', appBaseUrl: 'https://app.example.com' } }));
vi.mock('@/utils/env', () => ({ env: m.env }));
vi.mock('react-router-dom', () => ({ useLocation: () => ({ state: null }), useSearchParams: () => [m.params] }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/components', () => ({ WelcomeBackground: ({ children }: { children: React.ReactNode }) => React.createElement('div', null, children) }));
vi.mock('@/components/ui/button', () => ({ Button: ({ children }: { children: React.ReactNode }) => React.createElement('button', null, children) }));
beforeEach(() => { m.params = new URLSearchParams(); m.env.target = 'cloud'; });
function callback() {
 const host = document.createElement('div');
 host.innerHTML = renderToStaticMarkup(React.createElement(AuthLayout, { title: 'Login', action: 'Login', actionUrl: 'https://api.example.com/oidc/google' }));
 return host.querySelector<HTMLInputElement>('input[name="returnTo"]')?.value;
}
it('ignores attacker returnTo for plain cloud login', () => {
 m.params.set('returnTo', 'https://attacker.example/ad-login');
 expect(callback()).toBe(`${window.location.origin}/ad-login`);
});
it('keeps arbitrary device addresses separate from the OAuth callback', () => {
 m.params = new URLSearchParams({ deviceId: 'device-123', returnTo: 'http://arbitrary-device.example:8080/ad-login' });
 expect(callback()).toBe(`${window.location.origin}/ad-login`);
});
it('preserves the MCP callback for the server grant-code-only path', () => {
 m.params = new URLSearchParams({ client: 'mcp', req: 'request-binding', returnTo: 'http://127.0.0.1:52190' });
 expect(callback()).toBe('http://127.0.0.1:52190/ad-login');
});

it('forwards S256 proof to every provider without exposing the verifier', () => {
 m.params = new URLSearchParams({ client: 'mcp', req: 'flow', returnTo: 'http://127.0.0.1:52190', code_challenge: 'challenge', code_challenge_method: 'S256', code_verifier: 'must-not-forward' });
 const host = document.createElement('div');
 host.innerHTML = renderToStaticMarkup(React.createElement(AuthLayout, { title: 'Login', action: 'Login', actionUrl: 'https://api.example.com/oidc/google' }));
 expect(host.querySelector<HTMLInputElement>('input[name="code_challenge"]')?.value).toBe('challenge');
 expect(host.querySelector<HTMLInputElement>('input[name="code_challenge_method"]')?.value).toBe('S256');
 expect(host.querySelector('input[name="code_verifier"]')).toBeNull();
});
