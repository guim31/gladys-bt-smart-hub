// -----------------------------------------------------------------------------
// What is kept of the answers of the hub.
//
// Smart Hub 2: the web interface loads JavaScript pages that declare arrays of
// object literals, every value a single-quoted, percent-encoded string:
//
//   var known_device_list=[
//   {mac:'DC%3AA4%3A…',hostname:'…',ip:'192%2E0%2E2%2E201',name:'…',activity:'1',…},
//   null];
//
// (/cgi/cgi_basicMyDevice.js, the devices the hub remembers, `activity` '1'
// while connected; /cgi/cgi_owl.js, `owl_tplg`, the hub and its Wi-Fi discs.)
// They are read with a small tokenizer, never evaluated.
//
// Smart Hub 1 (Sagemcom): a JSON answer of /cgi/json-req, the hosts under
// reply.actions[0].callbacks[0].parameters.value, with the fields of the
// TR-181 Hosts table (PhysAddress, IPAddress, UserHostName, Active).
//
// The field names are those read by btsmarthub_devicelist (MIT), the library
// of the Home Assistant integration.
// -----------------------------------------------------------------------------

/** "DC:A4:…", "dc-a4-…" → "dc:a4:…"; null when not a MAC address. */
export function normalizeMac(raw) {
  if (typeof raw !== 'string') {
    return null;
  }
  const hex = raw.trim().toLowerCase().replace(/[-:.]/g, '');
  if (!/^[0-9a-f]{12}$/.test(hex) || /^0{12}$|^f{12}$/.test(hex)) {
    return null;
  }
  return hex.match(/../g).join(':');
}

/** Percent-decoding that never throws: a broken sequence ("fe80%") stays as is. */
export function decode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value.replace(/%[0-9a-f]{2}/gi, (sequence) => {
      try {
        return decodeURIComponent(sequence);
      } catch {
        return sequence;
      }
    });
  }
}

/**
 * The array literal assigned to `name` in a JavaScript page, as plain objects
 * of decoded strings (the trailing `null` dropped). null when absent.
 * @param {string} body
 * @param {string} name e.g. "known_device_list"
 * @returns {Array<Record<string, string>>|null}
 */
export function readJsArray(body, name) {
  if (typeof body !== 'string') {
    return null;
  }
  const start = new RegExp(`(?:^|[^\\w])${name}\\s*=\\s*\\[`).exec(body);
  if (!start) {
    return null;
  }
  // The end of the array: the first ']' outside a quoted string.
  let at = start.index + start[0].length;
  let quote = null;
  const begin = at;
  for (; at < body.length; at += 1) {
    const char = body[at];
    if (quote) {
      if (char === '\\') {
        at += 1;
      } else if (char === quote) {
        quote = null;
      }
    } else if (char === "'" || char === '"') {
      quote = char;
    } else if (char === ']') {
      break;
    }
  }
  if (at >= body.length) {
    return null;
  }
  const content = body.slice(begin, at);
  const objects = [];
  const objectPattern = /\{((?:'[^']*'|"[^"]*"|[^{}'"])*)\}/g;
  const pairPattern = /([A-Za-z_$][\w$]*)\s*:\s*(?:'([^']*)'|"([^"]*)"|([^,}\s]+))/g;
  for (const [, inner] of content.matchAll(objectPattern)) {
    const object = {};
    for (const [, key, single, double, bare] of inner.matchAll(pairPattern)) {
      object[key] = decode(single ?? double ?? bare);
    }
    objects.push(object);
  }
  return objects;
}

const clean = (value) => {
  if (typeof value !== 'string') {
    return null;
  }
  const text = value.trim();
  return text && !/^(NULL|NA|Unknown)$/i.test(text) ? text : null;
};

const isIp = (value) =>
  typeof value === 'string' && (/^\d{1,3}(\.\d{1,3}){3}$/.test(value) || value.includes(':'));

/**
 * One entry per MAC address: the hub may list a MAC twice (a disc seen on
 * two links); the connected entry wins.
 * @param {Array<{ mac: string, ip: string|null, name: string|null, connected: boolean }>} list
 */
function merge(list) {
  const byMac = new Map();
  for (const device of list) {
    const known = byMac.get(device.mac);
    if (!known || (device.connected && !known.connected)) {
      byMac.set(device.mac, {
        ...device,
        ip: device.ip ?? known?.ip ?? null,
        name: device.name ?? known?.name ?? null,
      });
    }
  }
  return [...byMac.values()];
}

/**
 * The devices of a Smart Hub 2 (/cgi/cgi_basicMyDevice.js).
 * @returns {Array<{ mac: string, ip: string|null, name: string|null, connected: boolean }>|null}
 *   null when the page has no device list (not a Smart Hub 2)
 */
export function parseHub2Devices(body) {
  const rows = readJsArray(body, 'known_device_list');
  if (!rows) {
    return null;
  }
  const devices = [];
  for (const row of rows) {
    const mac = normalizeMac(row.mac);
    if (!mac) {
      continue;
    }
    const ip = clean(row.ip);
    devices.push({
      mac,
      ip: isIp(ip) ? ip : null,
      // The name given in the hub, else the host name (as Home Assistant does).
      name: (clean(row.name) ?? clean(row.hostname))?.slice(0, 60) ?? null,
      connected: row.activity === '1',
    });
  }
  return merge(devices);
}

/**
 * The hub and its Wi-Fi discs (/cgi/cgi_owl.js, `owl_tplg`), Smart Hub 2.
 * @returns {{ model: string|null, firmware: string|null, uptimeSeconds: number|null,
 *   discs: Array<{ name: string, connected: boolean }> }|null}
 */
export function parseOwl(body) {
  const rows = readJsArray(body, 'owl_tplg');
  if (!rows || rows.length === 0) {
    return null;
  }
  const root =
    rows.find((row) => clean(row.parent_id) === null) ??
    rows.find((row) => row.ordering === '1') ??
    rows[0];
  const uptime = Number(root.uptime);
  return {
    model: clean(root.model_name),
    firmware: clean(root.sw_ver) ?? clean(root.fw_ver),
    uptimeSeconds: Number.isFinite(uptime) && uptime >= 0 ? Math.floor(uptime) : null,
    discs: rows
      .filter((row) => row !== root)
      .map((row) => ({
        name: (clean(row.device_name) ?? normalizeMac(row.device_id) ?? '?').slice(0, 40),
        connected: clean(row.hub_status) === null || row.hub_status === 'connected',
      })),
  };
}

const truthy = (value) => value === true || value === 1 || value === 'true' || value === '1';

/**
 * The hosts of a Smart Hub 1 (value of the getValue Device/Hosts/Hosts).
 * @param {unknown} value
 * @returns {Array<{ mac: string, ip: string|null, name: string|null, connected: boolean }>|null}
 */
export function parseHub1Hosts(value) {
  if (!Array.isArray(value)) {
    return null;
  }
  const devices = [];
  for (const host of value) {
    if (!host || typeof host !== 'object') {
      continue;
    }
    const mac = normalizeMac(host.PhysAddress);
    if (!mac) {
      continue;
    }
    const ip = clean(typeof host.IPAddress === 'string' ? host.IPAddress : null);
    const name =
      clean(host.UserFriendlyName) ?? clean(host.UserHostName) ?? clean(host.HostName) ?? null;
    devices.push({
      mac,
      ip: isIp(ip) ? ip : null,
      name: name?.slice(0, 60) ?? null,
      connected: truthy(host.Active),
    });
  }
  return merge(devices);
}
