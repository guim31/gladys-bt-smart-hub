// -----------------------------------------------------------------------------
// Normalization of the configuration: addresses typed or pasted, the model,
// the interval and the departure delay as the form may send them.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONFIG, normalizeConfig, parseAddress } from '../src/config.js';

test('defaults: the usual address of a BT hub, detection, one minute, French', () => {
  const config = normalizeConfig({});
  assert.equal(config.host, '192.168.1.254');
  assert.equal(config.model, null);
  assert.equal(config.pollIntervalMs, 60_000);
  assert.equal(config.awayDelayMs, 5 * 60_000);
  assert.equal(config.language, 'fr');
  assert.equal(DEFAULT_CONFIG.language, 'fr');
});

test('addresses: bare, with a port, pasted from the browser, refused', () => {
  assert.deepEqual(parseAddress(' 192.168.1.254 '), {
    host: '192.168.1.254',
    port: null,
    scheme: 'http',
  });
  assert.deepEqual(parseAddress('http://bthub.home:8080/index.htm'), {
    host: 'bthub.home',
    port: 8080,
    scheme: 'http',
  });
  assert.equal(parseAddress('https://192.168.1.254').scheme, 'https');
  for (const bad of ['ftp://hub', 'http://user:pw@hub', 'http://', 42]) {
    assert.equal(parseAddress(bad), null, String(bad));
  }
  assert.equal(normalizeConfig({ host: 'ftp://hub' }).invalidHost, true);
  assert.equal(normalizeConfig({ host: 'ftp://hub' }).host, null);
});

test('model, interval, delay and language as the form may send them', () => {
  assert.equal(normalizeConfig({ model: '2' }).model, 2);
  assert.equal(normalizeConfig({ model: '1' }).model, 1);
  assert.equal(normalizeConfig({ model: '3' }).model, null);
  assert.equal(normalizeConfig({ poll_interval: '300' }).pollIntervalMs, 300_000);
  assert.equal(normalizeConfig({ poll_interval: '5' }).pollIntervalMs, 60_000);
  assert.equal(normalizeConfig({ away_delay: '2,6' }).awayDelayMs, 3 * 60_000);
  assert.equal(normalizeConfig({ away_delay: 500 }).awayDelayMs, 60 * 60_000);
  assert.equal(normalizeConfig({ away_delay: -1 }).awayDelayMs, 5 * 60_000);
  assert.equal(normalizeConfig({ language: 'it' }).language, 'fr');
});
