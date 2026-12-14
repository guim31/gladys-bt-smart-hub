// -----------------------------------------------------------------------------
// The Gladys devices of the integration (category/type couples of the core
// table, see test/gladys-rules.test.js):
//
// The BT Smart Hub (one device, constant id), each feature only when the hub
// gives it:
//   connected_devices   counter-sensor/integer, devices connected now
//   uptime              duration/integer in hours since the hub started (Smart Hub 2)
//   firmware_version    text/text (Smart Hub 2)
//
// A network device the user chose (one device per MAC address):
//   presence            presence-sensor/binary, 1 = connected to the hub
//
// Nothing is controllable: the integration never writes to the hub. Every
// device is published with should_poll: false: the integration reads the hub
// on its own timer (src/hub.js).
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_FEATURE_UNITS,
} from '@gladysassistant/integration-sdk';

export const DEVICE_TYPES = Object.freeze({
  HUB: 'hub',
  CLIENT: 'client',
});

// Suffixes of the feature external ids: permanent once published.
export const FEATURE_KEYS = Object.freeze({
  CONNECTED: 'connected_devices',
  UPTIME: 'uptime',
  FIRMWARE: 'firmware_version',
  PRESENCE: 'presence',
});

// Feature names, in the language chosen in the configuration (Gladys does not
// tell a device integration the user's language). Frozen at creation in Gladys.
export const NAMES = {
  en: {
    [FEATURE_KEYS.CONNECTED]: 'Connected devices',
    [FEATURE_KEYS.UPTIME]: 'Hub running for',
    [FEATURE_KEYS.FIRMWARE]: 'Firmware version',
    [FEATURE_KEYS.PRESENCE]: 'Presence',
    client: (mac) => `Device ${mac}`,
  },
  fr: {
    [FEATURE_KEYS.CONNECTED]: 'Appareils connectés',
    [FEATURE_KEYS.UPTIME]: 'Box allumée depuis',
    [FEATURE_KEYS.FIRMWARE]: 'Version du firmware',
    [FEATURE_KEYS.PRESENCE]: 'Présence',
    client: (mac) => `Appareil ${mac}`,
  },
  de: {
    [FEATURE_KEYS.CONNECTED]: 'Verbundene Geräte',
    [FEATURE_KEYS.UPTIME]: 'Hub läuft seit',
    [FEATURE_KEYS.FIRMWARE]: 'Firmware-Version',
    [FEATURE_KEYS.PRESENCE]: 'Anwesenheit',
    client: (mac) => `Gerät ${mac}`,
  },
  es: {
    [FEATURE_KEYS.CONNECTED]: 'Dispositivos conectados',
    [FEATURE_KEYS.UPTIME]: 'Router encendido desde hace',
    [FEATURE_KEYS.FIRMWARE]: 'Versión del firmware',
    [FEATURE_KEYS.PRESENCE]: 'Presencia',
    client: (mac) => `Dispositivo ${mac}`,
  },
};

export const names = (language) => NAMES[language] ?? NAMES.en;

// Display bounds (the core never applies them on write).
const MAX_HOURS = 100_000;
const MAX_CLIENTS = 1000;

const sensor = (definition) => ({
  read_only: true,
  has_feedback: false,
  keep_history: true,
  ...definition,
});

export const hubIds = (gladys, hubId) => gladys.externalIds(DEVICE_TYPES.HUB, hubId);
export const clientIds = (gladys, mac) => gladys.externalIds(DEVICE_TYPES.CLIENT, mac);

/**
 * What kind of device an external id is, and its platform id.
 * @returns {{ type: string, id: string }|null}
 */
export function parseDeviceId(gladys, externalId) {
  if (typeof externalId !== 'string') {
    return null;
  }
  for (const type of Object.values(DEVICE_TYPES)) {
    const prefix = gladys.externalIds(type, '').device;
    if (externalId.startsWith(prefix) && externalId.length > prefix.length) {
      return { type, id: externalId.slice(prefix.length) };
    }
  }
  return null;
}

/** "BT Smart Hub 2", from the model detected or configured. */
export const hubName = (hub) => (hub?.model === 2 ? 'BT Smart Hub 2' : 'BT Smart Hub');

/**
 * The features of the hub device, from what it exposes.
 * @param {object} hub { id, firmware, has: { uptime } }
 */
export function hubFeatures(gladys, hub, language) {
  const ids = hubIds(gladys, hub.id);
  const n = names(language);
  const feature = (key, definition) => ({
    ...definition,
    name: n[key],
    external_id: ids.feature(key),
  });
  const features = [
    feature(
      FEATURE_KEYS.CONNECTED,
      sensor({
        category: DEVICE_FEATURE_CATEGORIES.COUNTER_SENSOR,
        type: DEVICE_FEATURE_TYPES.SENSOR.INTEGER,
        min: 0,
        max: MAX_CLIENTS,
      }),
    ),
  ];
  if (hub.has.uptime) {
    features.push(
      feature(
        FEATURE_KEYS.UPTIME,
        sensor({
          category: DEVICE_FEATURE_CATEGORIES.DURATION,
          type: DEVICE_FEATURE_TYPES.DURATION.INTEGER,
          unit: DEVICE_FEATURE_UNITS.HOURS,
          min: 0,
          max: MAX_HOURS,
          // A counter that only grows: its history says nothing a drop would not.
          keep_history: false,
        }),
      ),
    );
  }
  if (hub.firmware) {
    features.push(
      feature(
        FEATURE_KEYS.FIRMWARE,
        sensor({
          category: DEVICE_FEATURE_CATEGORIES.TEXT,
          type: DEVICE_FEATURE_TYPES.TEXT.TEXT,
          keep_history: false,
          min: 0,
          max: 0,
        }),
      ),
    );
  }
  return features;
}

/** The discovery payload of the hub. */
export function buildHubDevice(gladys, hub, language) {
  return {
    name: hubName(hub),
    external_id: hubIds(gladys, hub.id).device,
    model: hubName(hub),
    should_poll: false,
    params: [
      { name: 'HUB_ADDRESS', value: hub.host },
      { name: 'MODEL', value: String(hub.model) },
    ],
    features: hubFeatures(gladys, hub, language),
  };
}

/** The name proposed for a network device: its name in the hub, else its MAC. */
export const clientName = (client, language) => client.name ?? names(language).client(client.mac);

/** The discovery payload of a network device. */
export function buildClientDevice(gladys, client, language) {
  const ids = clientIds(gladys, client.mac);
  return {
    name: clientName(client, language).slice(0, 60),
    external_id: ids.device,
    should_poll: false,
    params: [
      { name: 'MAC_ADDRESS', value: client.mac },
      ...(client.ip ? [{ name: 'IP_ADDRESS', value: client.ip }] : []),
    ],
    features: [
      {
        name: names(language)[FEATURE_KEYS.PRESENCE],
        external_id: ids.feature(FEATURE_KEYS.PRESENCE),
        ...sensor({
          category: DEVICE_FEATURE_CATEGORIES.PRESENCE_SENSOR,
          type: DEVICE_FEATURE_TYPES.SENSOR.BINARY,
          min: 0,
          max: 1,
        }),
      },
    ],
  };
}

/** The value of a param of a device received from Gladys. */
export const paramOf = (device, name) =>
  (device?.params ?? []).find((param) => param.name === name)?.value ?? null;
