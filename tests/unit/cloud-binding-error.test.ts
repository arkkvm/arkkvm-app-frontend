import { expect, it } from 'vitest';
import { getCloudBindingErrorKey } from '@/utils/cloudBindingError';

it('maps the HTTP wrapper without using its HTTP status as a business code', () => {
  expect(getCloudBindingErrorKey({ code: 400, error: {
    error: { code: 400, data: { code: 'cloudBindingRequestExpired', value: -15109 } },
  } })).toBe('errors:-15109');
});

it('maps normalized and direct business data by value or stable code', () => {
  expect(getCloudBindingErrorKey({ data: { value: -15108 } })).toBe('errors:-15108');
  expect(getCloudBindingErrorKey({ error: { data: { code: 'cloudBindingCloudChanged' } } }))
    .toBe('errors:-15110');
});

it.each([
  { code: 400, success: false, data: '', message: 'Cloud registration failed: Binding request expired or cloud changed' },
  { error: { error: { code: 400, brief: 'Bad Request' } } },
  { data: { value: -99999 } },
  { data: { code: 'unrecognized' } },
  null,
])('keeps the existing fallback for legacy, unknown or missing codes: %j', body => {
  expect(getCloudBindingErrorKey(body)).toBeUndefined();
});
