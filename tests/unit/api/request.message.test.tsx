import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { request } from '@/api/request';
vi.mock('@/utils/env', () => ({ env: { target: 'cloud', apiBaseUrl: 'https://api.example.com' } }));
vi.mock('@/utils/common', () => ({ normalizeUrl: (value: string) => value }));
vi.mock('@/utils/version', () => ({ isDevelopment: () => false, isProduction: () => true }));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
it.each([undefined, null, { code: 'busy', message: 'details', value: -13003 }, ['bad'], 42, false])('normalizes HTTP envelope message %j without changing its payload', async message => {
  for (const success of [false, true]) {
    const data = { marker: 'preserved' };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ code: success ? 1 : 400, success, data, message }), { headers: { 'Content-Type': 'application/json' } })));
    const response = await request.get('/probe');
    expect(response.success).toBe(success);
    expect(response.data).toEqual(data);
    expect(typeof response.message).toBe('string');
    expect(response.message.trim()).not.toBe('');
    expect(() => renderToStaticMarkup(<div>{response.message}</div>)).not.toThrow();
  }
});
it('preserves server string messages', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ code: 400, success: false, message: 'Legacy message', data: false }), { headers: { 'Content-Type': 'application/json' } })));
  const response = await request.get('/probe');
  expect(response.message).toBe('Legacy message');
  expect(response.data).toBe(false);
});
