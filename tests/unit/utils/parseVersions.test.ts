import { expect, it } from 'vitest';
import { parseVersions } from '@/utils/parse';

it.each([
  ['0.7.261121322', '0.7.261121322'],
  [' 0.7.261121322 ', '0.7.261121322'],
  ['0.7.261121322-dev', '0.7.261121322'],
  [{ webVersion: '0.7.261121322', appVersion: '1.0.10132' }, '0.7.261121322'],
  [JSON.stringify({ webVersion: '0.7.261121322' }), '0.7.261121322'],
  [JSON.stringify(JSON.stringify({ webVersion: '0.7.261121322' })), '0.7.261121322'],
])('extracts valid web versions from supported response formats: %j', (input, expected) => {
  expect(parseVersions(input)).toBe(expected);
});

it.each([
  null, undefined, '', ' ', 'v-default', false, 123, {}, [],
  '<!doctype html><html><head><title>ArkKVM</title></head></html>',
  { webVersion: '<!doctype html><html>ArkKVM</html>' },
  JSON.stringify({ webVersion: '<html>not a version</html>' }),
  { appVersion: '1.0.10132' }, { webVersion: 123 },
  '../login', '//example.com', '1.2.3/../login', '1.2.3?x=1', '1.2.3#fragment',
  '1.2', '1.2.3.4', 'v1.2.3', '1.2.3-beta', '1.2.3-dev/evil', '1.2.NaN',
])('falls back to v-default for malformed or unsafe versions: %j', input => {
  expect(parseVersions(input)).toBe('v-default');
});
