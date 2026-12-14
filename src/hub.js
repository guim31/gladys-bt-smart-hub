// -----------------------------------------------------------------------------
// The Smart Hub reader: the hub read on a timer of the container (the interval
// chosen in the configuration), its states published to Gladys when they
// change, its scene events fired on transitions. Read only: nothing is ever
// written to the hub.
//
// Each reading is the device list (Smart Hub 2: one page; Smart Hub 1: the
// guest login and the host table), then, on a Smart Hub 2, the page of the hub
// and its discs (model, firmware, uptime), never a reason to fail.
//
// Gladys never polls these devices (should_poll: false): Gladys 5.2 does not
// reliably poll external devices (GladysAssistant/Gladys#3198), and the scene
// events must fire even for a hub whose device was not added.
// (Adapted from guim31/gladys-swisscom.)
// -----------------------------------------------------------------------------

import { DEVICE_TRANSPORTS, createLogger } from '@gladysassistant/integration-sdk';
import {
  DEVICE_TYPES,
  FEATURE_KEYS,
  buildClientDevice,
  buildHubDevice,
  clientIds,
  hubIds,
  hubName,
  paramOf,
  parseDeviceId,
} from './devices.js';
import { PresenceTracker } from './presence.js';
import { SmartHubClient } from './bt/client.js';
import { ERROR_KINDS, HubError } from './bt/errors.js';
import { normalizeMac } from './bt/model.js';
import { ActionFailure, CONNECTION_TEXT, REPORT_TEXT, errorMessage } from './texts.js';

const logger = createLogger({ name: 'bt-smart-hub' });

export const WIDGET_KEYS = Object.freeze({
  HUB: 'hub',
  PRESENCE: 'presence',
});

// Scene trigger keys (manifest `scene_triggers`): permanent once published.
export const TRIGGERS = Object.freeze({
  ARRIVED: 'device_arrived',
  LEFT: 'device_left',
  NEW_DEVICE: 'new_device',
});

export const HUB_TIMINGS = {
  // The discovery list follows the devices seen, at most this often.
  discoveryMs: 5 * 60_000,
  // A present device is published again this often: the "Check presence"
  // scene action of Gladys reads the date of the last value received.
  presentRefreshMs: 2 * 60_000,
  // Any other unchanged value is published again this often, so Gladys never
  // shows it as "no recent value".
  heartbeatMs: 6 * 60 * 60_000,
  // The page of the hub and its discs, refused once, is asked again this late.
  infoRetryMs: 60 * 60_000,
  // A device not listed by the hub this long leaves the discovery list.
  clientMemoryMs: 7 * 24 * 60 * 60_000,
};

const MAX_STATES_PER_REQUEST = 100;
const HUB_ID = 'smart-hub';
const MAX_DISCOVERED_CLIENTS = 250;

const clientSignature = (config) =>
  JSON.stringify([config.host, config.port, config.scheme, config.model]);

export class SmartHubReader {
  /**
   * @param {object} options
   * @param {object} options.gladys GladysIntegration (or the SDK's fake Gladys)
   * @param {object} [options.seams] { request, timeoutMs, cnonce } network seams (tests)
   * @param {boolean} [options.timers] periodic timer (off in tests)
   * @param {object} [options.timings] HUB_TIMINGS overrides
   * @param {() => number} [options.now]
   */
  constructor({ gladys, seams = {}, timers = true, timings, now }) {
    this.gladys = gladys;
    this.seams = seams;
    this.timersEnabled = timers;
    this.timings = { ...HUB_TIMINGS, ...timings };
    this.now = now ?? (() => Date.now());
    this.config = null;
    this.client = null;
    this.signature = null;
    this.hub = null;
    this.resumePending = false;
    this.resetReading();
    /** Last value published per feature external id: { key, at }. */
    this.published = new Map();
    this.transports = new Map();
    this.connection = null;
    this.discoveryKey = null;
    this.discoveryAt = 0;
    this.pollTimer = null;
    this.polling = null;
    this.stopped = false;
    /** Problems already logged, by key: repeats go to debug. */
    this.warned = new Set();
  }

  /** Forget what was read from the hub (a new hub, a new address). */
  resetReading() {
    this.snapshot = { reachable: null, error: null, hosts: null, info: null };
    this.clients = new Map();
    // A device list was read since the start: later newcomers are new devices.
    this.listedOnce = false;
    this.infoRefusedAt = null;
    this.seen = new Set();
    this.presence = new PresenceTracker({
      awayDelayMs: this.config?.awayDelayMs ?? 0,
      now: () => this.now(),
    });
  }

  // --- Logs ------------------------------------------------------------------
  // Info keeps the lifecycle only (hub connected, lost, back, new devices,
  // the commands). A problem that repeats every reading is logged once, then
  // at debug until it clears. LOG_LEVEL=debug shows everything.

  problem(key, message, level = 'warn') {
    if (this.warned.has(key)) {
      logger.debug(message);
      return;
    }
    this.warned.add(key);
    logger[level](message);
  }

  resolved(key, message) {
    if (this.warned.delete(key) && message) {
      logger.info(message);
    }
  }

  // --- Lifecycle -------------------------------------------------------------

  start(config) {
    return this.reconfigure(config);
  }

  /** Gladys reconnected (it restarted): send everything again. */
  async resync(config) {
    this.published.clear();
    this.transports.clear();
    this.connection = null;
    this.discoveryKey = null;
    await this.reconfigure(config);
  }

  async reconfigure(config) {
    const previous = this.config;
    this.config = config;
    const signature = clientSignature(config);
    if (signature !== this.signature) {
      this.signature = signature;
      await this.polling?.catch(() => {});
      this.client = config.host
        ? new SmartHubClient({
            host: config.host,
            port: config.port,
            scheme: config.scheme,
            model: config.model,
            request: this.seams.request,
            timeoutMs: this.seams.timeoutMs,
            cnonce: this.seams.cnonce,
          })
        : null;
      if (previous?.host !== config.host || previous?.port !== config.port) {
        this.hub = null;
        this.resetReading();
      }
      this.infoRefusedAt = null;
      this.warned.clear();
    }
    this.presence.awayDelayMs = config.awayDelayMs;
    // The names may have changed.
    this.discoveryKey = null;
    await this.pollAll();
    this.schedulePoll();
  }

  async stop() {
    this.stopped = true;
    clearTimeout(this.pollTimer);
    await this.polling?.catch(() => {});
  }

  ready() {
    return Boolean(this.config?.host && this.client);
  }

  schedulePoll() {
    clearTimeout(this.pollTimer);
    if (!this.timersEnabled || this.stopped || !this.ready()) {
      return;
    }
    this.pollTimer = setTimeout(async () => {
      try {
        await this.pollAll();
        this.resolved('poll');
      } catch (err) {
        this.problem('poll', `Reading failed: ${err.message}`, 'error');
      }
      this.schedulePoll();
    }, this.config.pollIntervalMs);
  }

  // --- Reading the hub ---------------------------------------------------------

  /** One reading; concurrent calls share it. */
  pollAll() {
    this.polling ??= this.poll().finally(() => {
      this.polling = null;
    });
    return this.polling;
  }

  /** Gladys asks for a refresh (onPoll): a reading covers every device. */
  async pollDevice() {
    if (!this.timersEnabled || !this.pollTimer) {
      await this.pollAll();
    }
  }

  async poll() {
    if (!this.ready()) {
      await this.publishConnectionStatus();
      return;
    }
    const now = this.now();
    let devices;
    try {
      devices = await this.client.devices();
    } catch (err) {
      if (!(err instanceof HubError)) {
        throw err;
      }
      // A detected model is detected again: the address may now be another hub.
      this.client.forget();
      await this.applyFailure(err);
      return;
    }
    const info = await this.readInfo();
    logger.debug(`${this.label()}: read (${devices.length} devices)`);
    await this.applyReading(devices, info, now);
  }

  /** Model, firmware, uptime and discs (Smart Hub 2): never a reason to fail. */
  async readInfo() {
    if (
      this.client.model !== 2 ||
      (this.infoRefusedAt !== null && this.now() - this.infoRefusedAt < this.timings.infoRetryMs)
    ) {
      return null;
    }
    try {
      const info = await this.client.hubInfo();
      this.infoRefusedAt = null;
      return info;
    } catch (err) {
      if (!(err instanceof HubError)) {
        throw err;
      }
      // Refused or not understood: this firmware does not give it. Unreachable:
      // maybe next time.
      if (err.kind !== ERROR_KINDS.UNREACHABLE) {
        this.infoRefusedAt = this.now();
      }
      logger.debug(`${this.label()}: hub page not read: ${err.message}`);
      return null;
    }
  }

  label() {
    return hubName(this.hub ?? { model: this.client?.model });
  }

  /** The name of the hub for the widgets: the one given in Gladys, once added. */
  displayName() {
    return this.createdDevices(DEVICE_TYPES.HUB)[0]?.name || this.label();
  }

  /**
   * The id of the hub is a constant: there is one hub per integration, and
   * neither its address nor a reading without its page may make a new device.
   */
  identify(info) {
    const model = this.client.model;
    if (this.hub && this.hub.model !== model) {
      // Another model at this address: another hub, its readings start over.
      this.resetReading();
      this.hub = null;
    }
    const has = this.hub?.has ?? { uptime: false };
    this.hub = {
      id: HUB_ID,
      host: this.config.host,
      model,
      firmware: info?.firmware ?? this.hub?.firmware ?? null,
      discs: info?.discs ?? this.hub?.discs ?? null,
      has,
    };
    // A feature, once seen, stays: a page missing in one reading never
    // removes it from the device.
    has.uptime ||= typeof info?.uptimeSeconds === 'number';
  }

  async applyFailure(err) {
    const wasError = this.snapshot.error?.kind;
    const wasReachable = this.snapshot.reachable;
    this.snapshot.error = { kind: err.kind, message: err.message };
    this.snapshot.reachable = false;
    // One warning when the problem starts (or changes), not one per reading.
    if (wasError !== err.kind) {
      logger.warn(`${this.label()}: ${err.message}`);
    } else {
      logger.debug(`${this.label()}: ${err.message} (again)`);
    }
    await this.publishTransports();
    await this.publishConnectionStatus();
    if (wasReachable !== false) {
      this.refreshWidgets();
    }
  }

  async applyReading(devices, info, now) {
    if (this.snapshot.error) {
      logger.info(`${this.label()}: connection restored`);
    }
    const first = this.snapshot.reachable !== true && !this.snapshot.error;
    // A hub restarted between two readings: its uptime went down.
    const previousUptime = this.snapshot.info?.uptimeSeconds;
    if (
      typeof previousUptime === 'number' &&
      typeof info?.uptimeSeconds === 'number' &&
      info.uptimeSeconds < previousUptime
    ) {
      this.resumePending = true;
    }
    const resumed = Boolean(this.snapshot.error) || this.resumePending;
    this.identify(info);
    if (first) {
      logger.info(`${this.label()}: connected (${devices.length} devices known)`);
    }
    if (resumed) {
      // Back after an outage or a restart: its device list is filling up again,
      // so the departure delay counts from now, not from before.
      this.presence.resume();
    }
    this.resumePending = false;
    this.snapshot.error = null;
    this.snapshot.reachable = true;
    if (info) {
      this.snapshot.info = info;
    }

    const widgetsChanged = new Set();
    this.seen = new Set(devices.filter((device) => device.connected).map((d) => d.mac));
    const newcomers = [];
    for (const device of devices) {
      const known = this.clients.get(device.mac);
      if (!known && this.listedOnce) {
        newcomers.push(device);
      }
      this.clients.set(device.mac, {
        mac: device.mac,
        ip: device.ip ?? known?.ip ?? null,
        name: device.name ?? known?.name ?? null,
        lastSeenAt: device.connected ? now : (known?.lastSeenAt ?? null),
        listedAt: now,
      });
    }
    for (const [mac, client] of this.clients) {
      if (now - (client.listedAt ?? 0) > this.timings.clientMemoryMs) {
        this.clients.delete(mac);
      }
    }
    const previousOnline = this.snapshot.hosts?.online;
    this.snapshot.hosts = { online: this.seen.size, total: devices.length };
    if (previousOnline !== this.seen.size) {
      widgetsChanged.add(WIDGET_KEYS.HUB);
    }
    const changes = this.presence.update(this.followedClients(), this.seen);
    if (changes.length > 0) {
      widgetsChanged.add(WIDGET_KEYS.PRESENCE);
    }
    await this.firePresence(changes);
    // A hub restarting lists its devices again: none of them is new. A
    // newcomer is a MAC address the hub had not listed since the start.
    if (!resumed) {
      for (const device of newcomers) {
        logger.info(`${this.label()}: new device on the network (${device.mac})`);
        await this.fire(TRIGGERS.NEW_DEVICE, {
          name: device.name ?? device.mac,
          mac: device.mac,
          ip: device.ip ?? '',
        });
      }
    }
    this.listedOnce = true;

    await this.publishDevices();
    await this.publishStates();
    await this.publishTransports();
    await this.publishConnectionStatus();
    for (const key of widgetsChanged) {
      this.gladys.requestWidgetRefresh(key);
    }
  }

  /** "Device arrived" / "Device left", for the followed devices. */
  async firePresence(changes) {
    for (const { mac, before, present } of changes) {
      if (before === null) {
        continue; // the first state after the start is no arrival nor departure
      }
      const externalId = clientIds(this.gladys, mac).device;
      const device = this.createdDevices(DEVICE_TYPES.CLIENT).find(
        (item) => item.external_id === externalId,
      );
      const client = this.clients.get(mac);
      await this.fire(present === 1 ? TRIGGERS.ARRIVED : TRIGGERS.LEFT, {
        device: externalId,
        name: device?.name || client?.name || mac,
        mac,
        ip: client?.ip ?? '',
      });
    }
  }

  async fire(key, data) {
    try {
      await this.gladys.publishSceneEvent(key, data);
      this.resolved('scene-event');
    } catch (err) {
      this.problem('scene-event', `Scene event ${key} refused: ${err.message}`);
    }
  }

  // --- Devices -------------------------------------------------------------------

  /** The devices the user added to Gladys, by type. */
  createdDevices(type) {
    return (this.gladys.devices ?? []).filter(
      (device) => parseDeviceId(this.gladys, device.external_id)?.type === type,
    );
  }

  /** MAC addresses of the network devices added to Gladys. */
  followedClients() {
    const macs = [];
    for (const device of this.createdDevices(DEVICE_TYPES.CLIENT)) {
      const mac =
        normalizeMac(paramOf(device, 'MAC_ADDRESS')) ??
        normalizeMac(parseDeviceId(this.gladys, device.external_id).id);
      if (mac) {
        macs.push(mac);
      }
    }
    return macs;
  }

  discoveredClients() {
    const followed = new Set(this.followedClients());
    const list = [...this.clients.values()];
    // The followed ones first (always listed), then the named ones, then the
    // most recently seen.
    list.sort(
      (a, b) =>
        Number(followed.has(b.mac)) - Number(followed.has(a.mac)) ||
        Number(Boolean(b.name)) - Number(Boolean(a.name)) ||
        (b.lastSeenAt ?? 0) - (a.lastSeenAt ?? 0) ||
        a.mac.localeCompare(b.mac),
    );
    const result = list.slice(0, MAX_DISCOVERED_CLIENTS);
    for (const mac of followed) {
      if (!this.clients.has(mac)) {
        result.push({ mac, ip: null, name: null });
      }
    }
    return result;
  }

  async publishDevices({ force = false } = {}) {
    const language = this.config.language;
    const devices = [];
    if (this.hub) {
      devices.push(buildHubDevice(this.gladys, this.hub, language));
    }
    const clients = this.discoveredClients();
    devices.push(...clients.map((client) => buildClientDevice(this.gladys, client, language)));

    // The hub publishes at once; the device list at most every few minutes.
    const structure = JSON.stringify(devices.slice(0, devices.length - clients.length));
    const members = clients
      .map((client) => `${client.mac}=${client.name ?? ''}`)
      .sort()
      .join(',');
    const key = `${structure}|${members}`;
    if (!force && key === this.discoveryKey) {
      return;
    }
    const structureChanged = !this.discoveryKey?.startsWith(`${structure}|`);
    if (!force && !structureChanged && this.now() - this.discoveryAt < this.timings.discoveryMs) {
      return;
    }
    try {
      await this.gladys.publishDiscoveredDevices(devices);
      this.discoveryKey = key;
      this.discoveryAt = this.now();
      this.resolved('discovery');
    } catch (err) {
      this.problem('discovery', `Discovered devices refused: ${err.message}`);
    }
  }

  /** "Search" in the Discovery tab: read the hub, publish everything again. */
  async rediscover() {
    await this.pollAll();
    await this.publishDevices({ force: true });
  }

  /** The user added a device: its states sent before were dropped by Gladys. */
  async onDeviceCreated(device) {
    for (const feature of device.features ?? []) {
      this.published.delete(feature.external_id);
    }
    const parsed = parseDeviceId(this.gladys, device.external_id);
    if (parsed?.type === DEVICE_TYPES.CLIENT && this.snapshot.hosts) {
      // Follow it at once, from the last reading (no event: it is its first state).
      const mac = normalizeMac(paramOf(device, 'MAC_ADDRESS')) ?? normalizeMac(parsed.id);
      if (mac) {
        this.presence.update([mac], this.seen);
      }
    }
    await this.publishStates();
    this.refreshWidgets();
  }

  // --- Publishing to Gladys ------------------------------------------------------------

  /** Every value to publish: { externalId, value, heartbeat }. */
  stateEntries() {
    const entries = [];
    const add = (externalId, value, heartbeat = this.timings.heartbeatMs) => {
      if (value === null || value === undefined) {
        return;
      }
      entries.push({ externalId, value, heartbeat });
    };
    const { hosts, info } = this.snapshot;
    if (this.hub && this.snapshot.reachable) {
      const ids = hubIds(this.gladys, this.hub.id);
      add(ids.feature(FEATURE_KEYS.CONNECTED), hosts?.online);
      if (typeof info?.uptimeSeconds === 'number') {
        add(ids.feature(FEATURE_KEYS.UPTIME), Math.floor(info.uptimeSeconds / 3600));
      }
      if (this.hub.firmware) {
        add(ids.feature(FEATURE_KEYS.FIRMWARE), { text: this.hub.firmware });
      }
    }
    for (const mac of this.followedClients()) {
      const present = this.presence.presence(mac);
      add(
        clientIds(this.gladys, mac).feature(FEATURE_KEYS.PRESENCE),
        present,
        // Refreshed only while the hub answers: "Check presence" must not
        // take a stale presence for a fresh one.
        present === 1 && this.snapshot.reachable
          ? this.timings.presentRefreshMs
          : this.timings.heartbeatMs,
      );
    }
    return entries;
  }

  /** Publish the values that changed (or whose heartbeat is due), for the added devices only. */
  async publishStates() {
    const created = new Set(
      (this.gladys.devices ?? []).flatMap((device) =>
        (device.features ?? []).map((feature) => feature.external_id),
      ),
    );
    const now = this.now();
    const keyOf = (value) => (typeof value === 'object' ? `text:${value.text}` : value);
    const due = this.stateEntries().filter(({ externalId, value, heartbeat }) => {
      if (!created.has(externalId)) {
        return false; // Gladys would drop it, and count it in its quota
      }
      const last = this.published.get(externalId);
      return !last || last.key !== keyOf(value) || now - last.at >= heartbeat;
    });
    for (let at = 0; at < due.length; at += MAX_STATES_PER_REQUEST) {
      const batch = due.slice(at, at + MAX_STATES_PER_REQUEST);
      try {
        await this.gladys.publishStates(
          batch.map(({ externalId, value }) =>
            typeof value === 'object'
              ? { device_feature_external_id: externalId, text: value.text }
              : { device_feature_external_id: externalId, state: value },
          ),
        );
        for (const { externalId, value } of batch) {
          this.published.set(externalId, { key: keyOf(value), at: now });
        }
        this.resolved('states');
      } catch (err) {
        this.problem('states', `States refused by Gladys: ${err.message}`);
      }
    }
  }

  async publishTransports() {
    if (this.snapshot.reachable === null || !this.hub) {
      return;
    }
    const transport = this.snapshot.reachable
      ? DEVICE_TRANSPORTS.LOCAL
      : DEVICE_TRANSPORTS.UNREACHABLE;
    const id = hubIds(this.gladys, this.hub.id).device;
    if (this.transports.get(id) === transport) {
      return;
    }
    try {
      await this.gladys.publishTransports([{ external_id: id, transport }]);
      this.transports.set(id, transport);
      this.resolved('transports');
    } catch (err) {
      this.problem('transports', `Transports refused: ${err.message}`);
    }
  }

  /** The status under the integration name. */
  connectionStatus() {
    if (!this.config.host) {
      return { connected: false, message: CONNECTION_TEXT.invalidHost };
    }
    if (this.snapshot.error) {
      return { connected: false, message: errorMessage(this.snapshot.error.kind) };
    }
    if (!this.snapshot.reachable) {
      return { connected: false, message: CONNECTION_TEXT.connecting };
    }
    return { connected: true };
  }

  async publishConnectionStatus() {
    const status = this.connectionStatus();
    const key = JSON.stringify(status);
    if (key === this.connection) {
      return;
    }
    try {
      await this.gladys.setConnectionStatus(status.connected, status.message);
      this.connection = key;
      this.resolved('connection-status');
    } catch (err) {
      this.problem('connection-status', `Connection status refused: ${err.message}`);
    }
  }

  refreshWidgets() {
    for (const key of Object.values(WIDGET_KEYS)) {
      this.gladys.requestWidgetRefresh(key);
    }
  }

  // --- Scene action and report --------------------------------------------------------

  /** A fresh reading (after the one in progress, if any), or an ActionFailure. */
  async freshReading() {
    await this.polling?.catch(() => {});
    await this.pollAll();
    if (!this.ready() || !this.snapshot.reachable) {
      throw new ActionFailure(
        this.connectionStatus().message ?? errorMessage(ERROR_KINDS.UNREACHABLE),
      );
    }
  }

  /** "Read the Smart Hub now": a fresh reading, its figures as outputs. */
  async readNow() {
    await this.freshReading();
    const followed = this.followedClients();
    return {
      connected_devices: this.snapshot.hosts?.online ?? 0,
      present_devices: followed.filter((mac) => this.presence.presence(mac) === 1).length,
    };
  }

  /** "Test the connection": detect the model again and read everything. */
  async testConnection() {
    await this.polling?.catch(() => {});
    this.client?.forget();
    this.infoRefusedAt = null;
    await this.freshReading();
    logger.info(`${this.label()}: connection tested`);
    const message = {};
    for (const language of Object.keys(REPORT_TEXT)) {
      message[language] = this.report(language);
    }
    return message;
  }

  report(language) {
    const text = REPORT_TEXT[language];
    const { hosts } = this.snapshot;
    const lines = [text.connected(hubName(this.hub))];
    if (this.hub.firmware) {
      lines.push(text.firmware(this.hub.firmware));
    }
    lines.push(text.devices(hosts.online, hosts.total));
    if (this.hub.discs?.length) {
      lines.push(text.discs(this.hub.discs.length));
    }
    return lines.join('\n').slice(0, 400);
  }
}
