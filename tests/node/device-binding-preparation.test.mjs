import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import ts from 'typescript';

const source = readFileSync('src/pages/devices/connect.page.tsx', 'utf8');
const ast = ts.createSourceFile('page.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let prepareNode;
let connectNode;
function visit(node) {
  if (!prepareNode && ts.isCallExpression(node) && node.expression.getText(ast) === 'useEffect') {
    prepareNode = node.arguments[0];
  }
  if (ts.isVariableDeclaration(node) && node.name.getText(ast) === 'connect') connectNode = node.initializer;
  ts.forEachChild(node, visit);
}
visit(ast);
function compile(node, context) {
  const code = ts.transpileModule(`return (${node.getText(ast)});`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return new Function(...Object.keys(context), code)(...Object.values(context));
}
const flush = () => new Promise(resolve => setImmediate(resolve));
function harness(response) {
  const state = { flow: '', error: '', conflict: null, posts: 0, redirects: [] };
  const context = { requestId: 'request-1', deviceReturnTo: 'https://device.test/ad-login', name: 'device', systemVersion: '1' };
  const noop = () => {};
  const scope = {
    deviceId: 'abc', completing: false, attempt: 0, name: 'device', flow: 'confirm',
    nameSaved: { current: false }, completionContext: { current: null },
    accountSession: { current: null }, confirmationEpoch: { current: 0 }, confirmationAbort: { current: null },
    submitLock: { current: false }, switchLock: { current: false },
    readCloudRegistrationContext: () => context, saveCloudRegistrationName: () => true,
    clearCloudRegistrationContext: noop, logCloudRegistration: noop,
    getUserInfo: async () => ({ id: 42, displayName: 'user' }),
    localStorage: { getItem: () => 'web-token' },
    request: { post: async () => { state.posts++; return response; } },
    setName: noop, setSystemVersion: noop, setAccount: noop,
    setError: value => { state.error = value; }, setFlow: value => { state.flow = value; },
    setBindingConflict: value => { state.conflict = value; },
    readDeviceBindingConflict: data => data?.reason === 'DEVICE_ALREADY_BOUND' ? { account: '', provider: '' } : null,
    t: key => key, navigate: noop, parseVersions: noop, URLSearchParams, URL, AbortController,
    window: { location: { replace: url => state.redirects.push(url) } },
  };
  return { state, scope, prepare: () => compile(prepareNode, scope)(), connect: () => compile(connectNode, scope)() };
}
const success = { success: true, data: { deviceId: 'abc', requestId: 'request-1', tempToken: 'confirmed-token', deviceReturnTo: 'https://device.test/ad-login' } };

test('preparation only shows the account; explicit confirmation binds once and uses a fragment', async () => {
  const h = harness(success);
  h.prepare(); await flush();
  assert.equal(h.state.posts, 0);
  assert.equal(h.state.flow, 'confirm');
  assert.equal(h.state.redirects.length, 0);
  await h.connect();
  assert.equal(h.state.posts, 1);
  const url = new URL(h.state.redirects[0]);
  assert.equal(url.origin, 'https://device.test');
  assert.equal(url.search, '');
  assert.equal(new URLSearchParams(url.hash.slice(1)).get('token'), 'confirmed-token');
  assert.equal(new URLSearchParams(url.hash.slice(1)).get('requestId'), 'request-1');
});
test('bound conflict at confirmation never hands off credentials', async () => {
  const h = harness({ success: false, data: { reason: 'DEVICE_ALREADY_BOUND', boundAccount: null } });
  h.prepare(); await flush(); await h.connect();
  assert.equal(h.state.flow, 'failed');
  assert.ok(h.state.conflict);
  assert.equal(h.state.redirects.length, 0);
});
test('malformed confirmation responses never hand off', async () => {
  for (const data of [{ ...success.data, deviceId: 'other' }, { ...success.data, tempToken: '' }, { ...success.data, requestId: 'other-request' }]) {
    const h = harness({ success: true, data });
    h.prepare(); await flush(); await h.connect();
    assert.equal(h.state.flow, 'failed');
    assert.equal(h.state.redirects.length, 0);
  }
});
test('effect replay and retry never bind before the user confirms', async () => {
  const h = harness(success);
  const cleanup = h.prepare(); cleanup(); h.prepare(); await flush();
  assert.equal(h.state.posts, 0);
  h.scope.attempt++; h.prepare(); await flush();
  assert.equal(h.state.posts, 0);
  await h.connect(); assert.equal(h.state.posts, 1);
});
test('cancelled account loading cannot activate confirmation', async () => {
  const h = harness(success);
  const cleanup = h.prepare(); cleanup(); await flush();
  assert.equal(h.scope.accountSession.current, null);
  assert.notEqual(h.state.flow, 'confirm');
});
test('changed login session blocks confirmation without a bind request', async () => {
  const h = harness(success);
  h.prepare(); await flush();
  h.scope.localStorage.getItem = () => 'different-session';
  await h.connect();
  assert.equal(h.state.flow, 'failed');
  assert.equal(h.state.posts, 0);
  assert.equal(h.state.redirects.length, 0);
});
