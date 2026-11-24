import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';

const source = readFileSync(new URL('../../src/components/Upload/useUpload.tsx', import.meta.url), 'utf8');
const start = source.indexOf('  const handleUploadWebRTC = useCallback(');
const end = source.indexOf('\n  // ── Start upload directly', start);
const body = ts.transpileModule(source.slice(start, end) + '\nreturn handleUploadWebRTC;', {
  compilerOptions: { target: ts.ScriptTarget.ES2022 },
}).outputText;

async function harness(fileOverrides = {}) {
  const noop = () => {};
  const ref = current => ({ current });
  const errors = [], persisted = [], states = [], timers = [];
  let successes = 0;
  let closes = 0, releases = 0;
  const channel = { readyState: 'open', bufferedAmount: 0, label: 'upload_test',
    close() { closes++; this.readyState = 'closed'; }, send: noop };
  const context = {
    useCallback: fn => fn, pausedFiles: new Set(), pcRef: ref({ createDataChannel: () => channel }),
    logger: { info: noop, warn: noop, error: noop }, toast: { error: noop },
    rtcDataChannelRef: ref(null), uploadChannelLabelRef: ref(''), lowWaterMark: 1024, highWaterMark: 2048,
    sendAsync: noop, setUploadController: noop, removeUploadController: noop, registerUpload: noop,
    unregisterUpload: noop, stopSpeedMeter: noop, releaseUploadLock: () => releases++,
    setUploadState: state => states.push(state), onErrorRef: ref(info => errors.push(info)),
    onSuccessRef: ref(() => successes++), onProgressRef: ref(noop), currentUploadedRef: ref(0),
    updateUploadTask: (id, update) => persisted.push({ id, ...update }),
    deleteUploadTask: noop, dequeueNextFile: () => null, CHUNK_SIZE: 4, CHUNKS_PER_TICK: 2,
    MAX_IN_FLIGHT_BYTES: 1024, FINALIZE_TIMEOUT: 30000, getAckStallTimeout: () => 60000,
    clearTimeout: noop, setTimeout: callback => timers.push(callback), window: { setTimeout: callback => timers.push(callback) }, requestAnimationFrame: noop,
    setCurrentUploadDetail: noop, calculateTransferStats: noop, prev: ref(null), onPause: noop,
  };
  const handle = new Function(...Object.keys(context), body)(...Object.values(context));
  await handle({ name: 'test.img', size: 100, slice: () => ({ arrayBuffer: async () => new ArrayBuffer(4) }), ...fileOverrides }, 32, 'upload_test');
  return { channel, errors, persisted, states, closes: () => closes, releases: () => releases, timers, successes: () => successes };
}

test('channel error closes the old channel and persists the device-confirmed offset once', async () => {
  const h = await harness();
  const error = h.channel.onerror;
  const close = h.channel.onclose;
  error({ error: { message: 'network interrupted' } });
  close();
  assert.equal(h.closes(), 1);
  assert.equal(h.releases(), 1);
  assert.equal(h.errors.length, 1);
  assert.equal(h.persisted.at(-1).uploadedBytes, 32);
  assert.equal(h.persisted.at(-1).status, 'failed');
});

test('unexpected close notifies the task list and preserves resumable progress', async () => {
  const h = await harness();
  h.channel.readyState = 'closed';
  h.channel.onclose();
  assert.equal(h.errors.length, 1);
  assert.equal(h.states.at(-1), 'failed');
  assert.equal(h.persisted.at(-1).uploadedBytes, 32);
});

test('a delayed file read cannot send after the channel has failed', async () => {
  let finishRead;
  const h = await harness({ slice: () => ({ arrayBuffer: () => new Promise(resolve => { finishRead = resolve; }) }) });
  let sends = 0;
  h.channel.send = () => sends++;
  h.channel.onopen();
  h.channel.onerror({ error: { message: 'network interrupted' } });
  // Even if the transport still reports open during a delayed close, terminal work is ignored.
  h.channel.readyState = 'open';
  finishRead(new ArrayBuffer(4));
  await Promise.resolve();
  assert.equal(sends, 0);
});

test('a channel closed after full device confirmation remains a successful upload', async () => {
  const h = await harness();
  h.channel.onmessage({ data: JSON.stringify({ AlreadyUploadedBytes: 100, Size: 100 }) });
  h.channel.readyState = 'closed';
  h.channel.onclose();
  h.timers.at(-1)();
  assert.equal(h.successes(), 1);
  assert.equal(h.errors.length, 0);
});

const dialogSource = readFileSync(new URL('../../src/components/ControlToolbar/VirtualMedia/StorageMountDialog.tsx', import.meta.url), 'utf8');
const resumeStart = dialogSource.indexOf('  const handleResumeUpload = useCallback(');
const resumeEnd = dialogSource.indexOf('\n  const storageCategoryActions', resumeStart);
const resumeBody = ts.transpileModule(dialogSource.slice(resumeStart, resumeEnd) + '\nreturn handleResumeUpload;', {
  compilerOptions: { target: ts.ScriptTarget.ES2022 },
}).outputText;

test('continue uses the real resume engine instead of a no-op controller', async () => {
  let resumed = '', noOpCalls = 0;
  const states = [];
  const context = {
    useCallback: fn => fn,
    getUploadController: () => ({ resume: () => noOpCalls++ }),
    setUploadRowState: (...args) => states.push(args),
    uploadDropZoneRef: { current: { resumeUpload: async id => { resumed = id; } } },
  };
  const resume = new Function(...Object.keys(context), resumeBody)(...Object.values(context));
  await resume({ id: 'task-1', name: 'test.img' });
  assert.equal(resumed, 'task-1');
  assert.equal(noOpCalls, 0);
  assert.deepEqual(states, []);
});

test('a stalled buffered channel has a watchdog instead of waiting forever for drain', async () => {
  const h = await harness();
  h.channel.send = () => { h.channel.bufferedAmount = 4096; };
  h.channel.onopen();
  await Promise.resolve();
  await Promise.resolve();
  h.timers.at(-1)(); // next batch observes a full buffer
  h.timers.at(-1)(); // no device ACK or buffer-drain event arrives before the deadline
  assert.equal(h.errors.length, 1);
  assert.equal(h.closes(), 1);
  assert.equal(h.persisted.at(-1).uploadedBytes, 32);
});
