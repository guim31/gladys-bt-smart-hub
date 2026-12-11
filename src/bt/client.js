// -----------------------------------------------------------------------------
// Read-only client of the BT Smart Hub web interface, the way
// btsmarthub_devicelist (MIT, the library of the Home Assistant integration)
// reads it. No password: only what the hub shows without one.
//
// Smart Hub 2 (Home Hub 6B and later): plain GET of JavaScript pages, with the
// Referer of the "My devices" page (the hub checks it):
//   /cgi/cgi_basicMyDevice.js  the devices it remembers, connected or not
//   /cgi/cgi_owl.js            the hub (model, firmware, uptime) and its discs
//
// Smart Hub 1 (Home Hub 6A, Sagemcom): two POSTs on /cgi/json-req as the
// built-in "guest" user (empty password), a login that gives a nonce and a
// session id, then getValue on Device/Hosts/Hosts signed with that nonce.
//
// The model is set in the configuration, or detected once: a hub answering
// the Smart Hub 2 device page is a Smart Hub 2, one answering the guest login
// a Smart Hub 1.
// -----------------------------------------------------------------------------

import { createHash, randomInt } from 'node:crypto';
import { httpRequest } from './http.js';
import { ERROR_KINDS, HubError, networkError } from './errors.js';
import { parseHub1Hosts, parseHub2Devices, parseOwl } from './model.js';

export const PATHS = Object.freeze({
  DEVICES: '/cgi/cgi_basicMyDevice.js',
  OWL: '/cgi/cgi_owl.js',
  REFERER: '/basic_-_my_devices.htm',
  JSON_REQ: '/cgi/json-req',
});

const md5 = (text) => createHash('md5').update(text, 'utf8').digest('hex');

/** Python's urllib.parse.quote(text, safe="/~"), as the library encodes. */
export const quote = (text) =>
  encodeURIComponent(text)
    .replace(/%2F/g, '/')
    .replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);

const compactJson = (value) => JSON.stringify(value);

// --- Smart Hub 1: the guest login of the Sagemcom web interface -------------------

const GUEST = 'guest';
// MD5 of the empty password of the guest user.
const GUEST_PASSWORD_HASH = md5('');
const NAMESPACES = [{ name: 'gtw', uri: 'http://sagemcom.com/gateway-data' }];

const sessionCookie = ({ requestId, sessionId, ha1, nonce }) =>
  `lang=en; session=${quote(
    compactJson({
      req_id: requestId,
      sess_id: sessionId,
      basic: false,
      user: GUEST,
      dataModel: { name: 'Internal', nss: NAMESPACES },
      ha1,
      nonce,
    }),
  )}`;

// The first request of the login is constant (same values as the library and
// the hub's own page): its keys are not checked before a session exists.
const LOGIN_COOKIE = {
  requestId: 1,
  sessionId: 0,
  ha1: 'ca6e4940afd41d8cd98f00b204e9800998ecf8427e830e7a046fd8d92ecec8e4',
  nonce: '',
};
const LOGIN_REQUEST = {
  request: {
    id: 0,
    'session-id': 0,
    priority: true,
    actions: [
      {
        id: 0,
        method: 'logIn',
        parameters: {
          user: GUEST,
          persistent: true,
          'session-options': {
            nss: NAMESPACES,
            language: 'ident',
            'context-flags': { 'get-content-name': true, 'local-time': true },
            'capability-depth': 2,
            'capability-flags': {
              name: true,
              'default-value': false,
              restriction: true,
              description: false,
            },
            'time-format': 'ISO_8601',
          },
        },
      },
    ],
    cnonce: 745670196,
    'auth-key': '06a19e589dc848a89675748aa2d509b3',
  },
};
const LIST_HA1 = '2d9a6f39b6d41d8cd98f00b204e9800998ecf8427eba8d73fbd3de28879da7dd';

/** The key a request of the session is signed with (the hub checks it). */
export function hub1AuthKey(nonce, requestId, cnonce) {
  const hash = md5(`${GUEST}:${nonce}:${GUEST_PASSWORD_HASH}`);
  return md5(`${hash}:${requestId}:${cnonce}:JSON:${PATHS.JSON_REQ}`);
}

const firstCallback = (json) => json?.reply?.actions?.[0]?.callbacks?.[0]?.parameters;

export class SmartHubClient {
  /**
   * @param {object} options
   * @param {string} options.host
   * @param {number|null} [options.port]
   * @param {'http'|'https'} [options.scheme]
   * @param {1|2|null} [options.model] null: detect it
   * @param {Function} [options.request] httpRequest (tests: an in-memory hub)
   * @param {number} [options.timeoutMs]
   * @param {() => number} [options.cnonce] client nonce of the Smart Hub 1 session
   */
  constructor({ host, port = null, scheme = 'http', model = null, request, timeoutMs, cnonce }) {
    this.host = host;
    this.base = `${scheme}://${host.includes(':') ? `[${host}]` : host}${port ? `:${port}` : ''}`;
    this.forcedModel = model;
    this.model = model;
    this.request = request ?? httpRequest;
    this.timeoutMs = timeoutMs ?? 15_000;
    this.cnonce = cnonce ?? (() => randomInt(0, 2 ** 32 - 1));
    this.detected = null;
  }

  async call(method, path, { body, headers = {}, timeoutMs = this.timeoutMs } = {}) {
    const where = `${method} ${path}`;
    let response;
    try {
      response = await this.request(`${this.base}${path}`, {
        method,
        body,
        headers,
        timeoutMs,
      });
    } catch (err) {
      throw networkError(err, where);
    }
    if (response.status !== 200) {
      throw new HubError(ERROR_KINDS.NOT_HUB, `${where}: HTTP ${response.status}`, {
        status: response.status,
      });
    }
    return response.body;
  }

  get(path) {
    return this.call('GET', path, { headers: { referer: `${this.base}${PATHS.REFERER}` } });
  }

  // --- Smart Hub 2 ---------------------------------------------------------------------

  async hub2Devices() {
    const devices = parseHub2Devices(await this.get(PATHS.DEVICES));
    if (!devices) {
      throw new HubError(ERROR_KINDS.NOT_HUB, `GET ${PATHS.DEVICES}: no device list in the page`);
    }
    return devices;
  }

  /** Model, firmware, uptime and Wi-Fi discs (Smart Hub 2 only). */
  async hubInfo() {
    if ((await this.detect()) !== 2) {
      return null;
    }
    const info = parseOwl(await this.get(PATHS.OWL));
    if (!info) {
      throw new HubError(ERROR_KINDS.PROTOCOL, `GET ${PATHS.OWL}: no hub description`);
    }
    return info;
  }

  // --- Smart Hub 1 ---------------------------------------------------------------------

  async postJson(cookie, request) {
    const body = await this.call('POST', PATHS.JSON_REQ, {
      body: `req=${quote(compactJson(request))}`,
      headers: { cookie: sessionCookie(cookie) },
    });
    try {
      return JSON.parse(body);
    } catch {
      throw new HubError(ERROR_KINDS.NOT_HUB, `POST ${PATHS.JSON_REQ}: not a JSON answer`);
    }
  }

  /** The guest login: { nonce, sessionId }. */
  async hub1Login() {
    const parameters = firstCallback(await this.postJson(LOGIN_COOKIE, LOGIN_REQUEST));
    if (typeof parameters?.nonce !== 'string' || parameters?.id === undefined) {
      throw new HubError(ERROR_KINDS.NOT_HUB, `POST ${PATHS.JSON_REQ}: no guest session`);
    }
    return { nonce: parameters.nonce, sessionId: parameters.id };
  }

  async hub1Devices() {
    const { nonce, sessionId } = await this.hub1Login();
    const requestId = 1;
    const cnonce = this.cnonce();
    const json = await this.postJson(
      { requestId, sessionId, ha1: LIST_HA1, nonce },
      {
        request: {
          id: requestId,
          'session-id': sessionId,
          priority: false,
          actions: [
            {
              id: 1,
              method: 'getValue',
              xpath: 'Device/Hosts/Hosts',
              options: { 'capability-flags': { interface: true } },
            },
          ],
          cnonce,
          'auth-key': hub1AuthKey(nonce, requestId, cnonce),
        },
      },
    );
    const devices = parseHub1Hosts(firstCallback(json)?.value);
    if (!devices) {
      throw new HubError(ERROR_KINDS.PROTOCOL, `POST ${PATHS.JSON_REQ}: no host list`);
    }
    return devices;
  }

  // --- Both ----------------------------------------------------------------------------

  /** The model of the hub, detected at the first reading when not configured. */
  async detect() {
    if (this.model) {
      return this.model;
    }
    let first;
    try {
      // Kept for the reading that asked: the page is not fetched twice.
      this.detected = await this.hub2Devices();
      this.model = 2;
      return 2;
    } catch (err) {
      first = err;
    }
    try {
      await this.hub1Login();
      this.model = 1;
      return 1;
    } catch (err) {
      // Nothing answers at all: say so; otherwise it is not a Smart Hub.
      if (first.kind === ERROR_KINDS.UNREACHABLE && err.kind === ERROR_KINDS.UNREACHABLE) {
        throw first;
      }
      throw new HubError(
        ERROR_KINDS.NOT_HUB,
        `no BT Smart Hub at this address (${first.message}; ${err.message})`,
      );
    }
  }

  /** A detected model is detected again after a failure (another hub, a new address). */
  forget() {
    this.model = this.forcedModel;
  }

  /** The devices the hub knows: { mac, ip, name, connected }[]. */
  async devices() {
    this.detected = null;
    const model = await this.detect();
    if (this.detected) {
      const devices = this.detected;
      this.detected = null;
      return devices;
    }
    return model === 1 ? this.hub1Devices() : this.hub2Devices();
  }
}
