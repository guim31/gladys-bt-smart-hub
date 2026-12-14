// -----------------------------------------------------------------------------
// Dashboard widgets (manifest `widgets`, Gladys 5.1+):
//
//   - `hub`: the devices connected, then (Smart Hub 2) the time since the hub
//     started, its firmware and its Wi-Fi discs. Every block but the count
//     has a setting to hide it. No button: the integration never writes to
//     the hub;
//   - `presence`: the devices followed as presence sensors, present first,
//     with the names given in Gladys.
//
// Every figure is sent as a value, not bound to a device feature: the widgets
// work before the devices are added to Gladys. Budget of the core: 8
// components, 2 texts. (Adapted from guim31/gladys-swisscom.)
// -----------------------------------------------------------------------------

import { WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { DEVICE_TYPES, paramOf, parseDeviceId } from './devices.js';
import { WIDGET_KEYS } from './hub.js';
import { ERROR_KINDS } from './bt/errors.js';
import { normalizeMac } from './bt/model.js';
import { CONNECTION_TEXT, ERROR_TEXT, pick } from './texts.js';

const MAX_ROWS = 10;
const MAX_DISCS = 6;

export const TEXT = {
  waiting: {
    en: 'Waiting for the first reading of the Smart Hub…',
    fr: 'En attente de la première lecture du Smart Hub…',
    de: 'Warte auf die erste Abfrage des Smart Hub…',
    es: 'Esperando la primera lectura del Smart Hub…',
  },
  noClient: {
    en: 'No device followed: add them from the Discovery tab of the integration.',
    fr: "Aucun appareil suivi : ajoutez-les depuis l'onglet Découverte de l'intégration.",
    de: 'Kein Gerät verfolgt: Füge sie im Tab „Entdecken“ der Integration hinzu.',
    es: 'Ningún dispositivo seguido: añádalos desde la pestaña Descubrir de la integración.',
  },
  nobody: {
    en: 'No followed device is present.',
    fr: "Aucun appareil suivi n'est présent.",
    de: 'Kein verfolgtes Gerät ist anwesend.',
    es: 'Ningún dispositivo seguido está presente.',
  },
  more: {
    en: 'more devices',
    fr: 'autres appareils',
    de: 'weitere Geräte',
    es: 'dispositivos más',
  },
  devices: { en: 'Devices', fr: 'Appareils', de: 'Geräte', es: 'Dispositivos' },
  present: { en: 'Present', fr: 'Présents', de: 'Anwesend', es: 'Presentes' },
  uptime: {
    en: 'Hub running for',
    fr: 'Box allumée depuis',
    de: 'Hub läuft seit',
    es: 'Encendido desde',
  },
  firmware: { en: 'Firmware', fr: 'Firmware', de: 'Firmware', es: 'Firmware' },
  connected: { en: 'Connected', fr: 'Connecté', de: 'Verbunden', es: 'Conectado' },
  disconnected: { en: 'Disconnected', fr: 'Déconnecté', de: 'Getrennt', es: 'Desconectado' },
  unreachable: { en: 'Unreachable', fr: 'Injoignable', de: 'Nicht erreichbar', es: 'Inaccesible' },
  error: { en: 'Error', fr: 'Erreur', de: 'Fehler', es: 'Error' },
  isPresent: { en: 'Present', fr: 'Présent', de: 'Anwesend', es: 'Presente' },
  isAway: { en: 'Away', fr: 'Absent', de: 'Abwesend', es: 'Ausente' },
  unknown: { en: 'Unknown', fr: 'Inconnu', de: 'Unbekannt', es: 'Desconocido' },
};

// Short time units, for "Away · 2 h" and the time online.
const UNITS = {
  en: { m: 'min', h: 'h', d: 'd' },
  fr: { m: 'min', h: 'h', d: 'j' },
  de: { m: 'min', h: 'h', d: 'T' },
  es: { m: 'min', h: 'h', d: 'd' },
};

const t = (table, language) => pick(table, language);
export const fit = (value, max) =>
  value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value;

/** "2 h", "3 j 4 h", "12 min". */
export function shortDuration(seconds, language) {
  const units = UNITS[language] ?? UNITS.en;
  const minutes = Math.max(0, Math.floor(seconds / 60));
  if (minutes < 60) {
    return `${minutes} ${units.m}`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours} ${units.h}`;
  }
  const days = Math.floor(hours / 24);
  const rest = hours % 24;
  return rest ? `${days} ${units.d} ${rest} ${units.h}` : `${days} ${units.d}`;
}

const shown = (value) => value !== false && value !== 'false';

function message(table, language, ttl = 300) {
  return {
    ttl_seconds: ttl,
    components: [{ type: 'text', variant: 'body', text: t(table, language) }],
  };
}

const ttlOf = (reader) =>
  Math.max(10, Math.min(3600, Math.round(reader.config.pollIntervalMs / 1000)));

// --- hub ---------------------------------------------------------------------------

async function getHub(reader, { settings = {}, language = 'en' }) {
  if (!reader.config.host) {
    return message(CONNECTION_TEXT.invalidHost, language);
  }
  if (reader.snapshot.reachable === null) {
    return message(TEXT.waiting, language, 30);
  }
  if (!reader.snapshot.reachable) {
    const kind = reader.snapshot.error?.kind ?? ERROR_KINDS.UNREACHABLE;
    return {
      ttl_seconds: ttlOf(reader),
      components: [
        { type: 'text', variant: 'body', text: fit(pick(ERROR_TEXT[kind], language), 300) },
        {
          type: 'status',
          items: [
            {
              label: fit(reader.displayName(), 40),
              icon: 'alert-triangle',
              value: t(kind === ERROR_KINDS.UNREACHABLE ? TEXT.unreachable : TEXT.error, language),
              color: WIDGET_COLORS.DANGER,
            },
          ],
        },
      ],
    };
  }

  const { hosts, info } = reader.snapshot;
  const components = [
    {
      type: 'value',
      value: hosts?.online ?? 0,
      unit: `/ ${hosts?.total ?? 0}`.slice(0, 6),
      label: t(TEXT.devices, language),
      icon: 'monitor',
      color: WIDGET_COLORS.PRIMARY,
    },
  ];
  const items = [];
  if (shown(settings.show_details)) {
    if (typeof info?.uptimeSeconds === 'number') {
      items.push({
        label: t(TEXT.uptime, language),
        icon: 'clock',
        value: shortDuration(info.uptimeSeconds, language),
        color: WIDGET_COLORS.NEUTRAL,
      });
    }
    if (reader.hub?.firmware) {
      items.push({
        label: t(TEXT.firmware, language),
        icon: 'package',
        value: fit(reader.hub.firmware, 40),
        color: WIDGET_COLORS.NEUTRAL,
      });
    }
  }
  if (shown(settings.show_discs)) {
    for (const disc of (reader.hub?.discs ?? []).slice(0, MAX_DISCS)) {
      items.push({
        label: fit(disc.name, 40),
        icon: disc.connected ? 'wifi' : 'wifi-off',
        value: t(disc.connected ? TEXT.connected : TEXT.disconnected, language),
        color: disc.connected ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.DANGER,
      });
    }
  }
  if (items.length) {
    components.push({ type: 'status', items });
  }
  return { ttl_seconds: ttlOf(reader), components };
}

async function noAction(_reader, { actionKey }) {
  throw new Error(`Unknown action ${actionKey}`);
}

// --- presence ----------------------------------------------------------------------

/** The followed devices, with their Gladys name and their presence. */
export function presenceRows(reader) {
  const now = reader.now();
  return reader
    .createdDevices(DEVICE_TYPES.CLIENT)
    .map((device) => {
      const mac =
        normalizeMac(paramOf(device, 'MAC_ADDRESS')) ??
        normalizeMac(parseDeviceId(reader.gladys, device.external_id).id);
      const record = mac ? reader.presence.get(mac) : null;
      return {
        name: device.name || mac || '?',
        present: record?.present ?? null,
        // Away since it was last seen (nothing when never seen since the start).
        since: record?.present === 0 ? (record.lastSeen ?? null) : null,
        now,
      };
    })
    .sort(
      (a, b) =>
        (b.present === 1) - (a.present === 1) ||
        (b.present === 0) - (a.present === 0) ||
        a.name.localeCompare(b.name),
    );
}

async function getPresence(reader, { settings = {}, language = 'en' }) {
  if (!reader.config.host) {
    return message(CONNECTION_TEXT.invalidHost, language);
  }
  const all = presenceRows(reader);
  if (all.length === 0) {
    return message(TEXT.noClient, language);
  }
  const rows = settings.show === 'present' ? all.filter((row) => row.present === 1) : all;
  const presentCount = all.filter((row) => row.present === 1).length;
  const components = [
    {
      type: 'value',
      value: presentCount,
      unit: `/ ${all.length}`.slice(0, 6),
      label: t(TEXT.present, language),
      icon: 'users',
      color: presentCount ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.NEUTRAL,
    },
  ];
  if (reader.snapshot.reachable === false) {
    components.push({
      type: 'text',
      variant: 'caption',
      text: fit(`${t(TEXT.unreachable, language)} · ${reader.displayName()}`, 80),
    });
  }
  if (rows.length === 0) {
    components.push({ type: 'text', variant: 'body', text: t(TEXT.nobody, language) });
    return { ttl_seconds: 60, components };
  }
  components.push({
    type: 'status',
    items: rows.slice(0, MAX_ROWS).map((row) => {
      if (row.present === 1) {
        return {
          label: fit(row.name, 40),
          icon: 'user-check',
          value: t(TEXT.isPresent, language),
          color: WIDGET_COLORS.SUCCESS,
        };
      }
      if (row.present === 0) {
        const ago = row.since ? ` · ${shortDuration((row.now - row.since) / 1000, language)}` : '';
        return {
          label: fit(row.name, 40),
          icon: 'user-x',
          value: fit(`${t(TEXT.isAway, language)}${ago}`, 40),
          color: WIDGET_COLORS.NEUTRAL,
        };
      }
      return {
        label: fit(row.name, 40),
        icon: 'help-circle',
        value: t(TEXT.unknown, language),
        color: WIDGET_COLORS.NEUTRAL,
      };
    }),
  });
  const texts = components.filter((component) => component.type === 'text').length;
  if (rows.length > MAX_ROWS && texts < 2) {
    components.push({
      type: 'text',
      variant: 'caption',
      text: `+${rows.length - MAX_ROWS} ${t(TEXT.more, language)}`,
    });
  }
  return { ttl_seconds: 60, components };
}

export const WIDGETS = {
  [WIDGET_KEYS.HUB]: { get: getHub, action: noAction },
  [WIDGET_KEYS.PRESENCE]: { get: getPresence, action: noAction },
};
