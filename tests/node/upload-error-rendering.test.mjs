import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const source = readFileSync(new URL('../../src/components/Upload/useUpload.tsx', import.meta.url), 'utf8');
const ast = ts.createSourceFile('useUpload.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
function failureHandler(condition) {
  let block;
  function visit(node) {
    if (!block && ts.isIfStatement(node) && node.expression.getText(ast) === condition) block = node.thenStatement;
    ts.forEachChild(node, visit);
  }
  visit(ast);
  assert.ok(block, `missing failure branch ${condition}`);
  return ts.transpileModule(block.getText(ast), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
}
const errorSource = readFileSync(new URL('../../src/i18n/errors.ts', import.meta.url), 'utf8');
const errorAst = ts.createSourceFile('errors.ts', errorSource, ts.ScriptTarget.Latest, true);
const errorBody = errorAst.statements.filter(node => !ts.isImportDeclaration(node)).map(node => node.getFullText(errorAst)).join('\n');
const compiledErrors = ts.transpileModule(errorBody, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const errorExports = {};
new Function('i18n', 'exports', compiledErrors)({ t: key => `translated:${key}`, exists: () => true }, errorExports);

for (const responseName of ['startResp', 'rpcResp']) {
  for (const error of [
    { code: -32603, message: 'Internal error', data: { code: 'uploadRejected', message: 'details', value: -19001 } },
    { code: -32603, message: 'Internal error', data: 'legacy upload error' },
    { code: -32602, message: 'Invalid params' },
  ]) {
    test(`${responseName} failure renders a message and preserves failure cleanup: ${typeof error.data}`, () => {
      const messages = [], callbacks = [], states = [];
      let releases = 0, removals = 0;
      const startingRef = { current: true };
      const context = {
        [responseName]: { success: false, error },
        getRpcErrorMessage: errorExports.getRpcErrorMessage,
        toast: { error: message => {
          assert.equal(typeof message, 'string');
          assert.doesNotThrow(() => renderToStaticMarkup(React.createElement('div', null, message)));
          messages.push(message);
        } },
        file: { name: 'logs.zip' }, startingRef,
        stopSpeedMeter: () => {}, releaseUploadLock: () => releases++,
        setUploadState: value => states.push(value), removeUploadController: () => removals++,
        onErrorRef: { current: value => callbacks.push(value) }, dequeueNextFile: () => null,
      };
      new Function(...Object.keys(context), failureHandler(`${responseName}.success === false`))(...Object.values(context));
      assert.equal(messages[0], errorExports.getRpcErrorMessage(error));
      assert.deepEqual(callbacks, [{ name: 'logs.zip', error: messages[0] }]);
      assert.deepEqual(states, ['failed']);
      if (responseName === 'startResp') assert.equal(startingRef.current, false);
      else { assert.equal(releases, 1); assert.equal(removals, 1); }
    });
  }
}
