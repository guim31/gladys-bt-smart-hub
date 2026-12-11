// -----------------------------------------------------------------------------
// The reader against the fake hub and the SDK's fake Gladys: presence with the
// departure delay, scene events, a hub that goes away or restarts, the
// connection status, "Test the connection" and the "Read the Smart Hub now"
// scene action (green on success, red on failure).
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FakeHub, baseConfig, createAll, createWorld, ids, later } from './helpers/world.js';

async function world(t, options = {}) {
  const w = await createWorld(options);
  t.after(() => w.app.stop());
  return w;
}

const events = (w, key) => w.fake.sceneEvents.filter((event) => event.key === key);
const presenceOf = (w, mac) => w.fake.lastState(ids(w.gladys).client(mac).feature('presence'));

test('discovery: the hub and every device it remembers, nothing published before "Add"', async (t) => {
  const w = await world(t);
  const [hub, ...clients] = w.fake.discoveredDevices;
  assert.equal(hub.name, 'BT Smart Hub 2');
  assert.equal(hub.external_id, ids(w.gladys).hub().device);
  assert.equal(clients.length, 9);
  assert.ok(clients.every((device) => device.should_poll === false));
  assert.equal(w.fake.states.length, 0, 'no state for devices not added');
  assert.equal(w.fake.connectionStatus.connected, true);
});

test('states after "Add": devices connected, uptime in hours, firmware, presence', async (t) => {
  const w = await world(t);
  await createAll(w);
  const hub = ids(w.gladys).hub();
  assert.equal(w.fake.lastState(hub.feature('connected_devices')), 5);
  assert.equal(w.fake.lastState(hub.feature('uptime')), Math.floor(1254542 / 3600));
  assert.equal(w.fake.lastState(hub.feature('firmware_version')), 'v0.16.02.08304');
  assert.equal(presenceOf(w, 'a0:b1:c2:00:00:01'), 1);
  // Never seen since the start: unknown until the departure delay is over.
  assert.equal(presenceOf(w, 'a0:b1:c2:00:00:03'), undefined);
  await later(w, 5);
  assert.equal(presenceOf(w, 'a0:b1:c2:00:00:03'), 0);
});

test('presence: arrival at once, departure after the delay, with scene events', async (t) => {
  const w = await world(t, { config: baseConfig({ away_delay: 5 }) });
  await createAll(w);
  const mac = 'a0:b1:c2:00:00:01';
  w.box.setActive(mac, false);
  await later(w, 3);
  assert.equal(presenceOf(w, mac), 1, 'still present within the delay');
  await later(w, 3);
  assert.equal(presenceOf(w, mac), 0);
  const [left] = events(w, 'device_left');
  assert.deepEqual(left.data, {
    device: ids(w.gladys).client(mac).device,
    name: 'Alice phone',
    mac,
    ip: '192.0.2.201',
  });
  w.box.setActive(mac, true);
  await later(w, 1);
  assert.equal(presenceOf(w, mac), 1);
  assert.equal(events(w, 'device_arrived').length, 1);
});

test('a new device on the network fires new_device once; the first list fires nothing', async (t) => {
  const w = await world(t);
  assert.equal(events(w, 'new_device').length, 0);
  w.box.setActive('A0:B1:C2:00:00:99', true, 'Visitor phone');
  await later(w, 1);
  await later(w, 1);
  assert.deepEqual(
    events(w, 'new_device').map((event) => event.data),
    [{ name: 'Visitor phone', mac: 'a0:b1:c2:00:00:99', ip: '192.0.2.201' }],
  );
});

test('a hub that goes away: red status, unreachable transport, presence kept', async (t) => {
  const w = await world(t, { config: baseConfig({ away_delay: 1 }) });
  await createAll(w);
  w.box.down = true;
  await later(w, 10);
  assert.equal(w.fake.connectionStatus.connected, false);
  assert.match(w.fake.connectionStatus.message.fr, /ne répond pas/);
  assert.equal(presenceOf(w, 'a0:b1:c2:00:00:01'), 1, 'an outage sends nobody away');
  assert.deepEqual(w.fake.transports.at(-1), {
    device_external_id: ids(w.gladys).hub().device,
    transport: 'unreachable',
  });
  w.box.down = false;
  await later(w, 1);
  assert.equal(w.fake.connectionStatus.connected, true);
  assert.equal(events(w, 'device_left').length, 0);
});

test('a hub that restarted (uptime down): no new_device, departure delay from now', async (t) => {
  const w = await world(t, { config: baseConfig({ away_delay: 5 }) });
  await createAll(w);
  // The hub restarts and lists only part of its devices for a few minutes.
  w.box.uptime = 60;
  w.box.setActive('a0:b1:c2:00:00:01', false);
  w.box.setActive('A0:B1:C2:00:00:98', true);
  await later(w, 4);
  assert.equal(events(w, 'new_device').length, 0, 'a restart lists nobody new');
  await later(w, 3);
  assert.equal(presenceOf(w, 'a0:b1:c2:00:00:01'), 1, 'the delay counts from the restart');
});

test('the hub page refused (older firmware) is asked again an hour later only', async (t) => {
  const w = await world(t, { deviceOptions: { owl: false } });
  const owlCalls = () => w.box.calls.filter((call) => call.path === '/cgi/cgi_owl.js').length;
  assert.equal(owlCalls(), 1);
  await later(w, 30);
  assert.equal(owlCalls(), 1);
  await later(w, 31);
  assert.equal(owlCalls(), 2);
  assert.equal(w.fake.connectionStatus.connected, true, 'never a reason to fail');
});

test('Smart Hub 1: guest reading, presence, no uptime nor firmware', async (t) => {
  const w = await world(t, {
    device: new FakeHub({ model: 1 }),
    config: baseConfig({ away_delay: 0 }),
  });
  await createAll(w);
  const [hub] = w.fake.discoveredDevices;
  assert.equal(hub.name, 'BT Smart Hub');
  assert.deepEqual(
    hub.features.map((feature) => feature.external_id.split(':').pop()),
    ['connected_devices'],
  );
  assert.equal(w.fake.lastState(ids(w.gladys).hub().feature('connected_devices')), 2);
  w.box.setActive('b0:c1:d2:00:00:03', true);
  await later(w, 1);
  assert.equal(presenceOf(w, 'b0:c1:d2:00:00:03'), 1);
  assert.equal(events(w, 'device_arrived').length, 1);
});

test('"Test the connection": green report on success, red error on failure', async (t) => {
  const w = await world(t);
  let ack = await w.fake.action('test_connection', {});
  assert.equal(ack.success, true);
  assert.match(ack.data?.message?.fr ?? JSON.stringify(ack), /Connecté au BT Smart Hub 2/);
  w.box.down = true;
  ack = await w.fake.action('test_connection', {});
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /ne répond pas/);
});

test('"Read the Smart Hub now": outputs on success, red error on failure', async (t) => {
  const w = await world(t);
  await createAll(w);
  let ack = await w.fake.sceneAction('read_hub', {});
  assert.equal(ack.success, true);
  assert.deepEqual(ack.data.outputs, { connected_devices: 5, present_devices: 5 });
  w.box.down = true;
  ack = await w.fake.sceneAction('read_hub', {});
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /Smart Hub/);
});

test('an address that is not understood: a status to fix, no reading', async (t) => {
  const w = await world(t, { config: baseConfig({ host: 'ftp://hub' }) });
  assert.equal(w.fake.connectionStatus.connected, false);
  assert.match(w.fake.connectionStatus.message.en, /Address not understood/);
  assert.equal(w.box.calls.length, 0);
  const ack = await w.fake.action('test_connection', {});
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /Adresse incomprise/);
});

test('a device added later receives its state at once (onDeviceCreated)', async (t) => {
  const w = await world(t);
  const phone = w.fake.discoveredDevices.find((d) => d.name === 'Alice phone');
  await w.fake.deviceCreated(phone);
  assert.equal(presenceOf(w, 'a0:b1:c2:00:00:01'), 1);
  assert.equal(events(w, 'device_arrived').length, 0, 'its first state is no arrival');
});

test('a value that does not change is published again before Gladys calls it stale', async (t) => {
  const w = await world(t);
  await createAll(w);
  const count = ids(w.gladys).hub().feature('connected_devices');
  const sent = () =>
    w.fake.states.filter((state) => state.device_feature_external_id === count).length;
  const before = sent();
  await later(w, 60);
  assert.equal(sent(), before, 'unchanged: not sent again within the heartbeat');
  await later(w, 6 * 60);
  assert.equal(sent(), before + 1);
});
