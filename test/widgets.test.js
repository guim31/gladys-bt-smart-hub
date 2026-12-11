// -----------------------------------------------------------------------------
// The dashboard widgets (src/widgets.js): every content passes the SDK
// validator (vocabulary and budget of the core) in every language and state,
// every optional block can be hidden, and there is no button: the
// integration never writes to the hub.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { shortDuration } from '../src/widgets.js';
import { FakeHub, baseConfig, createAll, createWorld, later } from './helpers/world.js';

const LANGS = ['en', 'fr', 'de', 'es'];

async function world(t, options = {}) {
  const w = await createWorld(options);
  t.after(() => w.app.stop());
  return w;
}

async function content(w, key, { settings = {}, language = 'en' } = {}) {
  const ack = await w.fake.widgetGet(key, { settings, language, units: 'metric' });
  assert.equal(ack.success, true, ack.error);
  const result = ack.data.content;
  assert.deepEqual(validateWidgetContent(result), [], `${key} (${language}) is valid`);
  assert.ok(result.components.length <= 8);
  assert.ok(result.components.filter((c) => c.type === 'text').length <= 2);
  assert.ok(!result.components.some((c) => c.type === 'button'), 'no button');
  return result;
}

const types = (result) => result.components.map((component) => component.type);
const rows = (result) =>
  result.components.find((c) => c.type === 'status').items.map((item) => [item.label, item.value]);

test('hub: devices connected, uptime, firmware, discs; each block can be hidden', async (t) => {
  const w = await world(t);
  for (const language of LANGS) {
    assert.deepEqual(types(await content(w, 'hub', { language })), ['value', 'status']);
  }
  const full = await content(w, 'hub');
  assert.equal(full.components[0].value, 5);
  assert.equal(full.components[0].unit, '/ 9');
  assert.deepEqual(rows(full), [
    ['Hub running for', '14 d 12 h'],
    ['Firmware', 'v0.16.02.08304'],
    ['Living room', 'Connected'],
    ['Office', 'Disconnected'],
  ]);
  const discsOnly = await content(w, 'hub', { settings: { show_details: false } });
  assert.deepEqual(
    rows(discsOnly).map(([label]) => label),
    ['Living room', 'Office'],
  );
  const bare = await content(w, 'hub', { settings: { show_details: false, show_discs: false } });
  assert.deepEqual(types(bare), ['value']);
});

test('hub: a Smart Hub 1 shows the count only; an unreachable hub says so', async (t) => {
  const w = await world(t, { device: new FakeHub({ model: 1 }) });
  assert.deepEqual(types(await content(w, 'hub')), ['value']);
  w.box.down = true;
  await later(w, 1);
  for (const language of LANGS) {
    const down = await content(w, 'hub', { language });
    assert.deepEqual(types(down), ['text', 'status']);
  }
  assert.deepEqual(rows(await content(w, 'hub')), [['BT Smart Hub', 'Unreachable']]);
});

test('presence: the followed devices with their Gladys names, present first', async (t) => {
  const w = await world(t, { config: baseConfig({ away_delay: 0 }) });
  assert.match((await content(w, 'presence')).components[0].text, /No device followed/);
  await createAll(w, (device) => /00:0[13]$/.test(device.external_id));
  w.gladys.devices.find((d) => d.external_id.endsWith('00:01')).name = 'Phone of Alice';
  for (const language of LANGS) {
    await content(w, 'presence', { language });
  }
  const result = await content(w, 'presence');
  assert.equal(result.components[0].value, 1);
  assert.deepEqual(rows(result), [
    ['Phone of Alice', 'Present'],
    ['HarmonyHub', 'Away'],
  ]);
  const present = await content(w, 'presence', { settings: { show: 'present' } });
  assert.deepEqual(rows(present), [['Phone of Alice', 'Present']]);
});

test('every widget waits for the first reading, or names a wrong address', async (t) => {
  const w = await world(t, { config: baseConfig({ host: 'ftp://x' }) });
  for (const key of ['hub', 'presence']) {
    assert.match((await content(w, key)).components[0].text, /Address not understood/);
  }
});

test('short durations in every language', () => {
  assert.equal(shortDuration(59, 'en'), '0 min');
  assert.equal(shortDuration(3600 * 5, 'fr'), '5 h');
  assert.equal(shortDuration(3600 * 49, 'fr'), '2 j 1 h');
  assert.equal(shortDuration(3600 * 48, 'de'), '2 T');
});
