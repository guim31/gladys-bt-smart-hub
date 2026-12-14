// -----------------------------------------------------------------------------
// The errors of the Smart Hub client, sorted into a few kinds the rest of the
// code (and the user) can act on. A message is built from an HTTP status or
// a socket code: it never carries a session id nor a nonce.
// -----------------------------------------------------------------------------

export const ERROR_KINDS = Object.freeze({
  // Nothing answers at this address (refused, timeout, no route).
  UNREACHABLE: 'unreachable',
  // Something answers, but not the pages of a BT Smart Hub.
  NOT_HUB: 'not_hub',
  // The hub answered something unexpected.
  PROTOCOL: 'protocol',
});

export class HubError extends Error {
  /**
   * @param {string} kind one of ERROR_KINDS
   * @param {string} message safe to log
   * @param {object} [extra] { code, status }
   */
  constructor(kind, message, { code = null, status = null } = {}) {
    super(message);
    this.name = 'HubError';
    this.kind = kind;
    // The socket code (ECONNRESET…), when the network failed.
    this.code = code;
    // The HTTP status, when the hub answered one.
    this.status = status;
  }
}

// Node error codes of a peer that does not answer (or no longer does).
const UNREACHABLE_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'EHOSTDOWN',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EPIPE',
  'ECONNABORTED',
]);

/**
 * Turn a socket error into a HubError.
 * @param {Error & { code?: string }} err
 * @param {string} where e.g. "GET /cgi/cgi_basicMyDevice.js"
 */
export function networkError(err, where) {
  if (err instanceof HubError) {
    return err;
  }
  const code = err?.code ?? '';
  if (UNREACHABLE_CODES.has(code)) {
    return new HubError(ERROR_KINDS.UNREACHABLE, `${where}: no answer (${code})`, { code });
  }
  if (/^HPE_/.test(code) || /^ERR_SSL|^EPROTO$/.test(code)) {
    return new HubError(ERROR_KINDS.NOT_HUB, `${where}: not an HTTP answer (${code})`, { code });
  }
  return new HubError(
    ERROR_KINDS.UNREACHABLE,
    `${where}: ${code || err?.message || 'connection failed'}`,
    { code: code || null },
  );
}
