// -----------------------------------------------------------------------------
// Texts the integration sends to Gladys outside the widgets (src/widgets.js):
// connection status, errors, the report of the configuration action. Four
// languages, the four of the Gladys interface; German says "du", Spanish
// "usted". test/i18n.test.js checks every table. Brand names (BT, Smart Hub)
// stay as is.
// -----------------------------------------------------------------------------

import { ERROR_KINDS } from './bt/errors.js';

/**
 * An action failure: Gladys shows the thrown message in red, the returned one
 * in green. The message is the multi-language object.
 */
export class ActionFailure extends Error {
  constructor(text) {
    super(text.en);
    this.message = text;
  }
}

export const INIT_FAILED = {
  en: 'Initialization failed, check the integration logs.',
  fr: "L'initialisation a échoué, consultez les logs de l'intégration.",
  de: 'Initialisierung fehlgeschlagen, sieh dir die Protokolle der Integration an.',
  es: 'La inicialización ha fallado, consulte los registros de la integración.',
};

export const CONNECTION_TEXT = {
  invalidHost: {
    en: 'Address not understood (local address of the Smart Hub), e.g. 192.168.1.254',
    fr: 'Adresse incomprise (adresse locale du Smart Hub), ex. 192.168.1.254',
    de: 'Adresse nicht verstanden (lokale Adresse des Smart Hub), z. B. 192.168.1.254',
    es: 'Dirección no válida (dirección local del Smart Hub), p. ej. 192.168.1.254',
  },
  connecting: {
    en: 'Connecting to the Smart Hub…',
    fr: 'Connexion au Smart Hub…',
    de: 'Verbindung zum Smart Hub…',
    es: 'Conectando con el Smart Hub…',
  },
};

// One short explanation per error kind (src/bt/errors.js).
export const ERROR_TEXT = {
  [ERROR_KINDS.UNREACHABLE]: {
    en: 'the Smart Hub does not answer at this address',
    fr: 'le Smart Hub ne répond pas à cette adresse',
    de: 'der Smart Hub antwortet unter dieser Adresse nicht',
    es: 'el Smart Hub no responde en esta dirección',
  },
  [ERROR_KINDS.NOT_HUB]: {
    en: 'no BT Smart Hub of this model at this address',
    fr: 'pas de BT Smart Hub de ce modèle à cette adresse',
    de: 'kein BT Smart Hub dieses Modells unter dieser Adresse',
    es: 'no hay ningún BT Smart Hub de este modelo en esta dirección',
  },
  [ERROR_KINDS.PROTOCOL]: {
    en: 'unexpected answer from the Smart Hub, see the logs',
    fr: 'réponse inattendue du Smart Hub, voir les logs',
    de: 'unerwartete Antwort des Smart Hub, sieh in den Protokollen nach',
    es: 'respuesta inesperada del Smart Hub, consulte los registros',
  },
};

// The "Test the connection" report.
export const REPORT_TEXT = {
  en: {
    connected: (name) => `Connected to ${name}.`,
    firmware: (version) => `Firmware: ${version}.`,
    devices: (online, total) => `Devices: ${online} connected, ${total} known by the hub.`,
    discs: (count) => `Wi-Fi discs: ${count}.`,
  },
  fr: {
    connected: (name) => `Connecté au ${name}.`,
    firmware: (version) => `Firmware : ${version}.`,
    devices: (online, total) => `Appareils : ${online} connectés, ${total} connus de la box.`,
    discs: (count) => `Disques Wi-Fi : ${count}.`,
  },
  de: {
    connected: (name) => `Verbunden mit ${name}.`,
    firmware: (version) => `Firmware: ${version}.`,
    devices: (online, total) => `Geräte: ${online} verbunden, ${total} dem Hub bekannt.`,
    discs: (count) => `WLAN-Discs: ${count}.`,
  },
  es: {
    connected: (name) => `Conectado a ${name}.`,
    firmware: (version) => `Firmware: ${version}.`,
    devices: (online, total) =>
      `Dispositivos: ${online} conectados, ${total} conocidos por el router.`,
    discs: (count) => `Discos Wi-Fi: ${count}.`,
  },
};

export const LANGUAGE_FALLBACK = 'en';

/** The error text of a kind, as a sentence. */
export const errorMessage = (kind) => {
  const table = ERROR_TEXT[kind] ?? ERROR_TEXT[ERROR_KINDS.PROTOCOL];
  return Object.fromEntries(
    Object.entries(table).map(([language, text]) => [
      language,
      `${text.charAt(0).toUpperCase()}${text.slice(1)}.`,
    ]),
  );
};

export const pick = (table, language) => table?.[language] ?? table?.[LANGUAGE_FALLBACK] ?? '';
