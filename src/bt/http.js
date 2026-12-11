// -----------------------------------------------------------------------------
// The one function the Smart Hub client uses to reach the network: a GET or a
// POST on node:http (node:https for a typed https:// address), redirects not
// followed.
//
// The client takes this function as a parameter: the tests replace it with an
// in-memory hub (test/helpers/fakeHub.js).
// -----------------------------------------------------------------------------

import http from 'node:http';
import https from 'node:https';

// The device page weighs about 400 bytes per device; the hub remembers a few
// hundred at most.
const MAX_BODY_BYTES = 4 * 1024 * 1024;

/**
 * @param {string} url absolute http:// or https:// URL
 * @param {object} [options]
 * @param {'GET'|'POST'} [options.method]
 * @param {string} [options.body] request body (POST, form-encoded)
 * @param {Record<string, string>} [options.headers]
 * @param {number} [options.timeoutMs]
 * @returns {Promise<{ status: number, headers: Record<string, string|string[]>, body: string }>}
 */
export function httpRequest(url, { method = 'GET', body, headers = {}, timeoutMs = 15_000 } = {}) {
  const target = new URL(url);
  const payload = body === undefined ? null : Buffer.from(body);
  const secure = target.protocol === 'https:';
  const transport = secure ? https : http;

  return new Promise((resolve, reject) => {
    const request = transport.request(
      target,
      {
        method,
        headers: {
          accept: '*/*',
          ...(payload
            ? {
                'content-type': 'application/x-www-form-urlencoded',
                'content-length': payload.length,
              }
            : {}),
          ...headers,
        },
        timeout: timeoutMs,
        agent: false,
        // A hub behind a proxy with a self-signed certificate.
        ...(secure ? { rejectUnauthorized: false } : {}),
      },
      (response) => {
        const chunks = [];
        let size = 0;
        response.on('data', (chunk) => {
          size += chunk.length;
          if (size > MAX_BODY_BYTES) {
            request.destroy(new Error('Response too large'));
            return;
          }
          chunks.push(chunk);
        });
        response.on('end', () =>
          resolve({
            status: response.statusCode ?? 0,
            headers: response.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          }),
        );
        response.on('error', reject);
      },
    );
    request.on('timeout', () => {
      const error = new Error(`Timed out after ${timeoutMs} ms`);
      error.code = 'ETIMEDOUT';
      request.destroy(error);
    });
    request.on('error', reject);
    request.end(payload ?? undefined);
  });
}
