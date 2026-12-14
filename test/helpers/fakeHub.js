// -----------------------------------------------------------------------------
// A faithful in-memory BT Smart Hub, from the answers btsmarthub_devicelist
// (the library of the Home Assistant integration) reads and tests:
//
//   - Smart Hub 2: GET /cgi/cgi_basicMyDevice.js and /cgi/cgi_owl.js, served
//     only with the Referer of the "My devices" page, as JavaScript arrays of
//     percent-encoded single-quoted strings (test/fixtures/smarthub2/);
//   - Smart Hub 1: POST /cgi/json-req, form field `req`, the guest login then
//     a getValue on Device/Hosts/Hosts whose auth-key is checked against the
//     nonce of the login (test/fixtures/smarthub1/).
//
// Every other path answers 404, as the other model does. `down` refuses the
// connection. The same handler serves a real HTTP server
// (scripts/serve-fake-hub.js) for the Docker checks.
// -----------------------------------------------------------------------------

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const fixture = (path) => readFileSync(new URL(`../fixtures/${path}`, import.meta.url), 'utf8');

const md5 = (text) => createHash('md5').update(text).digest('hex');

// Values of the Smart Hub 2 pages: percent-encoding of everything but letters and digits.
const encode = (value) =>
  String(value).replace(/[^A-Za-z0-9]/g, (char) =>
    encodeURIComponent(char) === char
      ? `%${char.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`
      : encodeURIComponent(char),
  );

/** The objects of a fixture array, values decoded (independent of src/). */
function rowsOf(text, name) {
  const start = text.indexOf(`${name}=[`);
  const end = text.indexOf('null];', start);
  return [...text.slice(start, end).matchAll(/\{([^}]*)\}/g)].map(([, inner]) =>
    Object.fromEntries(
      [...inner.matchAll(/(\w+):'([^']*)'/g)].map(([, key, value]) => {
        let decoded;
        try {
          decoded = decodeURIComponent(value);
        } catch {
          decoded = value;
        }
        return [key, decoded];
      }),
    ),
  );
}

const jsArray = (name, rows) =>
  `var ${name}=[\n${rows
    .map(
      (row) =>
        `{${Object.entries(row)
          .map(([key, value]) => `${key}:'${encode(value)}'`)
          .join(',')}}`,
    )
    .join(',\n')},\nnull];\n`;

export class FakeHub {
  /**
   * @param {object} [options]
   * @param {1|2} [options.model]
   * @param {boolean} [options.owl] the Smart Hub 2 serves /cgi/cgi_owl.js
   */
  constructor({ model = 2, owl = true } = {}) {
    this.model = model;
    this.owl = owl;
    this.down = false;
    this.calls = [];
    this.sessions = new Map();
    this.counter = 0;
    if (model === 2) {
      const devicesPage = fixture('smarthub2/cgi_basicMyDevice.js');
      this.rows = rowsOf(devicesPage, 'known_device_list');
      this.tail = devicesPage.slice(devicesPage.indexOf('null];') + 'null];'.length);
      const owlPage = fixture('smarthub2/cgi_owl.js');
      this.topology = rowsOf(owlPage, 'owl_tplg');
      this.stations = rowsOf(owlPage, 'owl_station');
    } else {
      this.login = JSON.parse(fixture('smarthub1/login.json'));
      this.hostsReply = JSON.parse(fixture('smarthub1/hosts.json'));
    }
  }

  get hosts() {
    return this.hostsReply.reply.actions[0].callbacks[0].parameters.value;
  }

  /** Connect or disconnect a device ("aa:bb:…" or "AA:BB:…"); adds it when unknown. */
  setActive(mac, active, name = null) {
    const upper = mac.toUpperCase();
    if (this.model === 2) {
      let rows = this.rows.filter((row) => row.mac === upper);
      if (rows.length === 0) {
        const row = { ...this.rows[0], mac: upper, name: name ?? '', hostname: '' };
        this.rows.push(row);
        rows = [row];
      }
      for (const row of rows) {
        row.activity = active ? '1' : '0';
      }
      return;
    }
    let host = this.hosts.find((item) => item.PhysAddress === upper);
    if (!host) {
      host = { ...this.hosts[0], PhysAddress: upper, UserHostName: name ?? '', HostName: '' };
      this.hosts.push(host);
    }
    host.Active = active;
  }

  set uptime(seconds) {
    this.topology[0].uptime = String(seconds);
  }

  /**
   * @param {string} method
   * @param {string} url
   * @param {{ headers?: Record<string,string>, body?: string }} [request]
   */
  handle(method, url, { headers = {}, body } = {}) {
    const { pathname, host } = new URL(url);
    this.calls.push({ method, path: pathname });
    const notFound = { status: 404, headers: {}, body: '<html>Not found</html>' };
    const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
    if (this.model === 2 && method === 'GET' && pathname.startsWith('/cgi/')) {
      // The hub serves its pages only to its own "My devices" page.
      if (lower.referer !== `http://${host}/basic_-_my_devices.htm`) {
        return { status: 403, headers: {}, body: '' };
      }
      if (pathname === '/cgi/cgi_basicMyDevice.js') {
        return {
          status: 200,
          headers: {},
          body: jsArray('known_device_list', this.rows) + this.tail,
        };
      }
      if (pathname === '/cgi/cgi_owl.js' && this.owl) {
        return {
          status: 200,
          headers: {},
          body: jsArray('owl_tplg', this.topology) + jsArray('owl_station', this.stations),
        };
      }
      return notFound;
    }
    if (this.model === 1 && method === 'POST' && pathname === '/cgi/json-req') {
      return this.jsonRequest(body ?? '', lower.cookie ?? '');
    }
    return notFound;
  }

  jsonRequest(body, cookie) {
    const error = (status = 400) => ({ status, headers: {}, body: '' });
    const field = /^req=(.*)$/s.exec(body);
    const session = /session=([^;]*)/.exec(cookie);
    if (!field || !session) {
      return error();
    }
    let request;
    let cookieSession;
    try {
      request = JSON.parse(decodeURIComponent(field[1])).request;
      cookieSession = JSON.parse(decodeURIComponent(session[1]));
    } catch {
      return error();
    }
    const action = request.actions?.[0];
    if (action?.method === 'logIn' && action.parameters?.user === 'guest') {
      this.counter += 1;
      const reply = structuredClone(this.login);
      const parameters = reply.reply.actions[0].callbacks[0].parameters;
      parameters.id += this.counter;
      parameters.nonce = String(Number(parameters.nonce) + this.counter);
      this.sessions.set(parameters.id, parameters.nonce);
      return { status: 200, headers: {}, body: JSON.stringify(reply) };
    }
    if (action?.method === 'getValue' && action.xpath === 'Device/Hosts/Hosts') {
      const nonce = this.sessions.get(request['session-id']);
      if (
        !nonce ||
        cookieSession.nonce !== nonce ||
        cookieSession.sess_id !== request['session-id']
      ) {
        return error(401);
      }
      const hash = md5(`guest:${nonce}:${md5('')}`);
      const expected = md5(`${hash}:${request.id}:${request.cnonce}:JSON:/cgi/json-req`);
      if (request['auth-key'] !== expected) {
        return error(401);
      }
      return { status: 200, headers: {}, body: JSON.stringify(this.hostsReply) };
    }
    return error();
  }
}

/**
 * A fake network: the request seam of the client, routed by host.
 * @param {Record<string, FakeHub>} hubs
 */
export function createNetwork(hubs) {
  return {
    async request(url, { method = 'GET', headers = {}, body } = {}) {
      const { hostname } = new URL(url);
      const hub = hubs[hostname];
      if (!hub || hub.down) {
        const error = new Error(`connect ECONNREFUSED ${hostname}:80`);
        error.code = 'ECONNREFUSED';
        throw error;
      }
      return hub.handle(method, url, { headers, body });
    },
  };
}
