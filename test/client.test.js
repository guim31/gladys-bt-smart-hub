// -----------------------------------------------------------------------------
// The Smart Hub client and the parsing of its pages: the fixtures read as
// btsmarthub_devicelist reads them (name else host name, `activity` '1' =
// connected, the trailing null dropped, special characters decoded), the
// model detection, the Referer the hub requires, the signed guest session of
// the Smart Hub 1, and the errors the user can act on.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SmartHubClient, hub1AuthKey, quote } from '../src/bt/client.js';
import { ERROR_KINDS, HubError } from '../src/bt/errors.js';
import {
  decode,
  normalizeMac,
  parseHub1Hosts,
  parseHub2Devices,
  parseOwl,
  readJsArray,
} from '../src/bt/model.js';
import { FakeHub, createNetwork } from './helpers/fakeHub.js';

const fixture = (path) => readFileSync(new URL(`./fixtures/${path}`, import.meta.url), 'utf8');
const HOST = '192.0.2.254';

const client = (hub, options = {}) =>
  new SmartHubClient({
    host: HOST,
    request: createNetwork(hub ? { [HOST]: hub } : {}).request,
    ...options,
  });

test('the Smart Hub 2 device page, as the library reads it', () => {
  const devices = parseHub2Devices(fixture('smarthub2/cgi_basicMyDevice.js'));
  // 11 rows: one without MAC address, one MAC listed twice.
  assert.equal(devices.length, 9);
  assert.deepEqual(devices[0], {
    mac: 'a0:b1:c2:00:00:01',
    ip: '192.0.2.201',
    name: 'Alice phone', // the name given in the hub, trailing space trimmed
    connected: true,
  });
  const byMac = new Map(devices.map((device) => [device.mac, device]));
  assert.equal(byMac.get('a0:b1:c2:00:00:07').name, "Lounge TV's box", '%27 decoded');
  assert.equal(byMac.get('a0:b1:c2:00:00:08').name, 'DESKTOP-66', 'no name: the host name');
  assert.equal(byMac.get('a0:b1:c2:00:00:05').connected, true, 'the connected entry wins');
  assert.equal(byMac.get('a0:b1:c2:00:00:05').name, 'BT-WiFi-Disc-db5a');
  assert.deepEqual(
    devices.filter((device) => device.connected).map((device) => device.mac.slice(-2)),
    ['01', '02', '05', '06', '07'],
  );
});

test('the page of the hub and its discs (Smart Hub 2)', () => {
  assert.deepEqual(parseOwl(fixture('smarthub2/cgi_owl.js')), {
    model: 'SmartHub2',
    firmware: 'v0.16.02.08304',
    uptimeSeconds: 1254542,
    discs: [
      { name: 'Living room', connected: true },
      { name: 'Office', connected: false },
    ],
  });
  assert.equal(parseOwl('var other=[];'), null);
});

test('the JavaScript arrays are read, never evaluated, whatever the spacing', () => {
  const body = "var x = 1;\nvar list = [\n  { a: 'b%5D%27', n: 3 },\n  {c:'x]y'},\nnull];";
  assert.deepEqual(readJsArray(body, 'list'), [{ a: "b]'", n: '3' }, { c: 'x]y' }]);
  assert.equal(readJsArray(body, 'missing'), null);
  assert.equal(readJsArray('var list=[{a:1}', 'list'), null, 'unterminated');
  assert.equal(readJsArray('var other_list=[{a:1}];', 'list'), null, 'not a suffix');
  assert.equal(decode('fe80%'), 'fe80%');
  assert.equal(decode('100%25 %ZZ'), '100% %ZZ');
});

test('MAC addresses are normalized, junk is dropped', () => {
  assert.equal(normalizeMac('A0-B1-C2-00-00-0F'), 'a0:b1:c2:00:00:0f');
  for (const junk of ['NA', '', null, '00:00:00:00:00:00', 'FF:FF:FF:FF:FF:FF', 'a0:b1']) {
    assert.equal(normalizeMac(junk), null, String(junk));
  }
});

test('the Smart Hub 1 hosts: friendly name, else user host name, else host name', () => {
  const hosts = JSON.parse(fixture('smarthub1/hosts.json')).reply.actions[0].callbacks[0].parameters
    .value;
  assert.deepEqual(parseHub1Hosts(hosts), [
    { mac: 'b0:c1:d2:00:00:01', ip: '192.0.2.10', name: 'Alice phone', connected: true },
    { mac: 'b0:c1:d2:00:00:02', ip: '192.0.2.11', name: 'living-room-tv', connected: true },
    { mac: 'b0:c1:d2:00:00:03', ip: '192.0.2.12', name: 'Bob laptop', connected: false },
  ]);
  assert.equal(parseHub1Hosts({}), null);
});

test('the guest session is signed like the hub page does (library values)', () => {
  // md5(md5("guest:<nonce>:" + md5("")) + ":1:<cnonce>:JSON:/cgi/json-req")
  assert.equal(hub1AuthKey('12345', 1, 678), '6dcb40a6132038df55e7dee786f0bec7');
  assert.equal(quote('{"xpath":"Device/Hosts"}'), '%7B%22xpath%22%3A%22Device/Hosts%22%7D');
  assert.equal(quote("a!'()*~"), 'a%21%27%28%29%2A~');
});

test('auto: a Smart Hub 2 is detected from its device page, read once', async () => {
  const hub = new FakeHub();
  const c = client(hub);
  const devices = await c.devices();
  assert.equal(c.model, 2);
  assert.equal(devices.length, 9);
  assert.deepEqual(
    hub.calls.map((call) => call.path),
    ['/cgi/cgi_basicMyDevice.js'],
  );
  const info = await c.hubInfo();
  assert.equal(info.firmware, 'v0.16.02.08304');
});

test('auto: a Smart Hub 1 is detected from its guest login, and read signed', async () => {
  const hub = new FakeHub({ model: 1 });
  const c = client(hub, { cnonce: () => 42 });
  const devices = await c.devices();
  assert.equal(c.model, 1);
  assert.equal(devices.length, 3);
  assert.equal(await c.hubInfo(), null, 'no hub page on a Smart Hub 1');
  // The second reading logs in again: one guest session per reading.
  await c.devices();
  assert.equal(hub.counter, 3);
});

test('a wrong auth-key is refused by the fake hub, as by the real one', async () => {
  const hub = new FakeHub({ model: 1 });
  const login = await hub.handle('POST', `http://${HOST}/cgi/json-req`, {
    body: `req=${quote(JSON.stringify({ request: { actions: [{ method: 'logIn', parameters: { user: 'guest' } }] } }))}`,
    headers: { cookie: `session=${quote('{}')}` },
  });
  const { id, nonce } = JSON.parse(login.body).reply.actions[0].callbacks[0].parameters;
  const request = {
    id: 1,
    'session-id': id,
    cnonce: 7,
    'auth-key': 'wrong',
    actions: [{ method: 'getValue', xpath: 'Device/Hosts/Hosts' }],
  };
  const answer = hub.handle('POST', `http://${HOST}/cgi/json-req`, {
    body: `req=${quote(JSON.stringify({ request }))}`,
    headers: { cookie: `session=${quote(JSON.stringify({ sess_id: id, nonce }))}` },
  });
  assert.equal(answer.status, 401);
});

test('the Smart Hub 2 pages are asked with the Referer of the "My devices" page', async () => {
  const seen = [];
  const hub = new FakeHub();
  const c = new SmartHubClient({
    host: HOST,
    port: 8080,
    model: 2,
    request: async (url, options) => {
      seen.push([url, options.headers.referer]);
      return hub.handle(options.method, url.replace(':8080', ''), {
        headers: { referer: options.headers.referer.replace(':8080', '') },
      });
    },
  });
  await c.devices();
  assert.deepEqual(seen, [
    [
      'http://192.0.2.254:8080/cgi/cgi_basicMyDevice.js',
      'http://192.0.2.254:8080/basic_-_my_devices.htm',
    ],
  ]);
  // Without it, the hub refuses the page.
  assert.equal(hub.handle('GET', `http://${HOST}/cgi/cgi_basicMyDevice.js`).status, 403);
});

test('errors: nothing at the address, another device, a forced model that is wrong', async () => {
  await assert.rejects(client(null).devices(), (err) => {
    assert.ok(err instanceof HubError);
    assert.equal(err.kind, ERROR_KINDS.UNREACHABLE);
    return true;
  });
  const other = { handle: () => ({ status: 404, headers: {}, body: 'nope' }) };
  await assert.rejects(client(other).devices(), { kind: ERROR_KINDS.NOT_HUB });
  await assert.rejects(client(new FakeHub(), { model: 1 }).devices(), {
    kind: ERROR_KINDS.NOT_HUB,
  });
  await assert.rejects(client(new FakeHub({ model: 1 }), { model: 2 }).devices(), {
    kind: ERROR_KINDS.NOT_HUB,
  });
  // A page without the list (a login page of another firmware).
  const login = { handle: () => ({ status: 200, headers: {}, body: '<html></html>' }) };
  await assert.rejects(client(login, { model: 2 }).devices(), { kind: ERROR_KINDS.NOT_HUB });
  // A hub that answers a page without its description.
  const noOwl = new FakeHub({ owl: false });
  await assert.rejects(client(noOwl).hubInfo(), { kind: ERROR_KINDS.NOT_HUB });
});

test('a detected model is detected again after forget(); a forced one is kept', async () => {
  const c = client(new FakeHub());
  await c.devices();
  c.forget();
  assert.equal(c.model, null);
  const forced = client(new FakeHub(), { model: 2 });
  forced.forget();
  assert.equal(forced.model, 2);
});
