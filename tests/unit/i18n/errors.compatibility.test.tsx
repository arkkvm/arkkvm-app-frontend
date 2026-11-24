import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, expect, it } from 'vitest';
import i18n from '@/i18n';
import { getRpcErrorMessage } from '@/i18n/errors';

beforeEach(async () => { await i18n.changeLanguage('en'); });
it.each([
  null, undefined, false, 42, [], {},
  { code: -32602, message: { code: 'invalid', value: -13003 } },
  { code: -32603, message: ['not', 'text'] },
  { code: -32603, message: 123, data: null },
  { code: -32603, message: 'Internal error', data: { code: 'unknown', message: { nested: true }, value: -99999 } },
])('renders malformed or unknown RPC error safely: %j', error => {
  const message = getRpcErrorMessage(error);
  expect(typeof message).toBe('string');
  expect(message.trim()).not.toBe('');
  expect(message).not.toContain('[object Object]');
  expect(() => renderToStaticMarkup(<div>{message}</div>)).not.toThrow();
});
it('preserves old string data, control errors and ordinary Error messages', () => {
  expect(getRpcErrorMessage({ code: -32603, message: 'Internal error', data: 'legacy message' })).toBe('legacy message');
  expect(getRpcErrorMessage({ code: -32001, message: 'denied', data: { code: 'controlBusy', message: 'old control reason' } })).toBe('old control reason');
  expect(getRpcErrorMessage(new Error('request timed out'))).toBe('request timed out');
});
it('localizes known business values and never exposes unknown structured diagnostics', async () => {
  for (const language of ['en', 'zh']) {
    await i18n.changeLanguage(language);
    expect(getRpcErrorMessage({ code: -32603, message: 'Internal error', data: { code: 'storageUploadInProgress', message: 'private diagnostic', value: -13003 } })).toBe(i18n.t('errors:-13003'));
    expect(getRpcErrorMessage({ code: -32603, message: 'Internal error', data: { code: 'future', message: 'private diagnostic', value: -99999 } })).toBe(i18n.t('errors:-19001'));
  }
});
