import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';

const failure = { jsonrpc: '2.0', id: 1, error: { code: -32603, message: 'Internal error', data: { value: -13003, code: 'storageUploadInProgress' } } };
const success = { jsonrpc: '2.0', id: 1, result: null };
const noop = () => {};
function callbacks(path, method, callbackName = 'onResponse') {
  const source = readFileSync(new URL(`../../src/${path}`, import.meta.url), 'utf8');
  const ast = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found = [];
  function visit(node) {
    if (ts.isObjectLiteralExpression(node) && node.properties.some(p => ts.isPropertyAssignment(p) && p.name.getText(ast) === 'method' && p.initializer.getText(ast) === `'${method}'`)) {
      for (const p of node.properties) if (p.name?.getText(ast) === callbackName) {
        const fn = ts.isMethodDeclaration(p) ? `function ${p.getText(ast)}` : p.initializer.getText(ast);
        found.push(ts.transpileModule(`const callback = ${fn}; return callback;`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
  return found;
}
function run(code, context, response) {
  return new Function(...Object.keys(context), code)(...Object.values(context))(response);
}

for (const response of [failure, success]) {
  test(`storage delete callbacks only show success and reload for successful responses: ${'error' in response ? 'error' : 'success'}`, () => {
    let toasts = 0, reloads = 0;
    const context = { toast: { success: () => toasts++ }, t: key => key,
      load: () => reloads++, listStorageFilesAsync: () => reloads++, fetchStorageDetails: () => reloads++ };
    const found = callbacks('components/ControlToolbar/VirtualMedia/StorageMountDialog.tsx', 'deleteStorageFile');
    assert.equal(found.length, 2);
    for (const code of found) run(code, context, response);
    assert.equal(toasts, 'error' in response ? 0 : 2);
    assert.equal(reloads, 'error' in response ? 0 : 3);
  });
  test(`mouse selection follows only successful configuration: ${'error' in response ? 'error' : 'success'}`, () => {
    let selected = 'old';
    for (const code of callbacks('components/settings/SettingMouse.tsx', 'setJigglerConfig')) {
      run(code, { setSelectedJiggleValue: value => { selected = value; }, newSelectedJiggleValue: 'new' }, response);
    }
    assert.equal(selected, 'error' in response ? 'old' : 'new');
  });
}

test('deregister errors stop loading without success navigation or a duplicate error toast', () => {
  let loading = true, errorToasts = 0;
  const context = { setDeregisterLoading: value => { loading = value; }, getRpcErrorMessage: () => 'mapped',
    toast: { error: () => errorToasts++, success: () => assert.fail('unexpected success') },
    navigate: () => assert.fail('unexpected navigation'), send: () => assert.fail('unexpected follow-up') };
  for (const code of callbacks('components/settings/SettingAccessibility.tsx', 'deregisterDevice')) run(code, context, failure);
  assert.equal(loading, false);
  assert.equal(errorToasts, 0);
});

test('deregister immediate send errors stop loading', () => {
  let loading = true;
  const found = callbacks('components/settings/SettingAccessibility.tsx', 'deregisterDevice', 'onError');
  assert.equal(found.length, 1);
  run(found[0], { setDeregisterLoading: value => { loading = value; } }, failure.error);
  assert.equal(loading, false);
});

test('deregister success retains navigation and clears loading', () => {
  let loading = true, navigated = '';
  for (const code of callbacks('components/settings/SettingAccessibility.tsx', 'deregisterDevice')) {
    run(code, { setDeregisterLoading: value => { loading = value; }, toast: { success: noop },
      env: { target: 'cloud' }, navigate: value => { navigated = value; } }, success);
  }
  assert.equal(loading, false);
  assert.equal(navigated, '/devices/list');
});

test('download task uses a readable mapped error and preserves failure queue cleanup', () => {
  const source = readFileSync(new URL('../../src/hooks/useFileDownload.ts', import.meta.url), 'utf8');
  const ast = ts.createSourceFile('useFileDownload.ts', source, ts.ScriptTarget.Latest, true);
  let block;
  function visit(node) {
    if (ts.isIfStatement(node) && node.expression.getText(ast) === '!success' && node.thenStatement.getText(ast).includes('task.errorMessage')) block = node.thenStatement;
    ts.forEachChild(node, visit);
  }
  visit(ast); assert.ok(block);
  const code = ts.transpileModule(`for (let attempt=0;attempt<1;attempt++) ${block.getText(ast)}`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const task = {}, runningCountRef = { current: 1 };
  let queued = 0, notified = 0;
  const context = { task, runningCountRef, error: failure.error, getRpcErrorMessage: () => 'readable localized error',
    onError: (received, error) => { assert.equal(received, task); assert.equal(error, failure.error); notified++; }, processQueue: () => queued++ };
  new Function(...Object.keys(context), code)(...Object.values(context));
  assert.equal(task.errorMessage, 'readable localized error');
  assert.equal(task.state, 'failed'); assert.equal(runningCountRef.current, 0);
  assert.equal(queued, 1); assert.equal(notified, 1);
});

for (const response of [failure, success]) {
  test(`USB mount only queries the mounted filesystem after success: ${'error' in response ? 'error' : 'success'}`, () => {
    let stopped = 0, queries = 0;
    const found = callbacks('components/ControlToolbar/VirtualUsbDrive/useVirtualUsbDrive.tsx', 'mountWithFileImg');
    assert.equal(found.length, 1);
    run(found[0], { stopLoading: () => stopped++, target: 'Kvm',
      getFtFileSystemInfo: () => queries++, getFtStorageDetails: () => queries++,
      getCompletedList: () => queries++, syncGetFileTransferState: () => queries++ }, response);
    assert.equal(stopped, 1);
    assert.equal(queries, 'error' in response ? 0 : 4);
  });
}
