// -----------------------------------------------------------------------------
// What the integration writes at the default level (info): the lifecycle
// only. A normal reading writes nothing, a failure that repeats is logged
// once, and its end once. Never the session id nor the nonce of a Smart Hub 1,
// even at debug. (Adapted from guim31/gladys-swisscom.)
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FakeHub, createAll, createWorld, later } from './helpers/world.js';

/** Capture the lines of the SDK logger at the given LOG_LEVEL. */
function captureLogs(t, level = 'info') {
  const previous = process.env.LOG_LEVEL;
  process.env.LOG_LEVEL = level;
  t.after(() => {
    process.env.LOG_LEVEL = previous;
  });
  const lines = [];
  const record =
    (stream) =>
    (...args) =>
      lines.push({
        stream,
        text: args.map((arg) => (arg instanceof Error ? arg.stack : String(arg))).join(' '),
      });
  t.mock.method(console, 'log', record('out'));
  t.mock.method(console, 'error', record('err'));
  return { lines, clear: () => lines.splice(0), texts: () => lines.map((line) => line.text) };
}

async function world(t, options = {}) {
  const w = await createWorld(options);
  t.after(() => w.app.stop());
  return w;
}

test('a normal reading cycle writes nothing at info', async (t) => {
  const logs = captureLogs(t);
  const w = await world(t);
  assert.ok(
    logs.texts().some((text) => text.includes('BT Smart Hub 2: connected (9 devices known)')),
    'the start is logged',
  );
  await createAll(w);
  logs.clear();
  for (let i = 0; i < 5; i += 1) {
    w.box.uptime = 1_300_000 + i * 60;
    w.box.setActive('A0:B1:C2:00:00:02', i % 2 === 0);
    await later(w, 1);
  }
  assert.deepEqual(logs.texts(), []);
});

test('a box that stays down is logged once, and once when it is back', async (t) => {
  const logs = captureLogs(t);
  const w = await world(t);
  logs.clear();
  w.box.down = true;
  for (let i = 0; i < 6; i += 1) {
    await later(w, 1);
  }
  assert.equal(logs.lines.length, 1, logs.texts().join('\n'));
  assert.equal(logs.lines[0].stream, 'err');
  logs.clear();
  w.box.down = false;
  await later(w, 1);
  await later(w, 1);
  assert.equal(logs.lines.length, 1, logs.texts().join('\n'));
  assert.match(logs.lines[0].text, /connection restored/);
});

test('Gladys refusing the states is logged once', async (t) => {
  const logs = captureLogs(t);
  const w = await world(t);
  await createAll(w);
  logs.clear();
  w.gladys.publishStates = async () => {
    throw new Error('HTTP 500');
  };
  for (let i = 0; i < 4; i += 1) {
    w.box.uptime = 1_300_000 + i * 3600;
    await later(w, 1);
  }
  assert.equal(logs.lines.length, 1, logs.texts().join('\n'));
  assert.match(logs.lines[0].text, /States refused/);
});

test('one line per new device', async (t) => {
  const logs = captureLogs(t);
  const w = await world(t);
  logs.clear();
  w.box.setActive('A0:B1:C2:00:00:97', true);
  await later(w, 1);
  await later(w, 1);
  assert.equal(logs.lines.length, 1, logs.texts().join('\n'));
  assert.match(logs.texts()[0], /new device on the network \(a0:b1:c2:00:00:97\)/);
});

test('LOG_LEVEL=debug: never the session id nor the nonce of a Smart Hub 1', async (t) => {
  const logs = captureLogs(t, 'debug');
  const w = await world(t, { device: new FakeHub({ model: 1 }) });
  await createAll(w);
  w.box.down = true;
  await later(w, 1);
  await later(w, 1);
  w.box.down = false;
  await later(w, 1);
  await w.fake.action('test_connection', {});
  await w.fake.sceneAction('read_hub', {});
  const text = logs.texts().join('\n');
  assert.match(text, /\[DEBUG\].*again/);
  assert.ok(w.box.counter >= 3, 'several guest sessions');
  for (const [id, nonce] of w.box.sessions) {
    assert.ok(!text.includes(String(id)), 'never a session id');
    assert.ok(!text.includes(nonce), 'never a nonce');
  }
});
