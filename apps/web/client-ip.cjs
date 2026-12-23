// Loaded with `node --require` before the app starts.
//
// Login rate limits are keyed on the visitor's address. Next.js keeps any
// X-Forwarded-For header the visitor sends, so that header cannot be trusted
// on its own. This module writes the address into its own header on every
// request, replacing whatever the visitor sent:
//
// - TRUST_PROXY=false (default): the address of the network connection.
// - TRUST_PROXY=true: the last X-Forwarded-For entry, which is the address
//   your reverse proxy saw. Only turn this on when a proxy you run sits in
//   front and the app port is not reachable any other way.
'use strict';

const http = require('node:http');

const HEADER = 'x-client-ip';
const MARK = Symbol.for('app.clientIpGuard');

function isOn(value) {
  return ['true', '1', 'yes', 'on'].includes(
    String(value ?? '')
      .trim()
      .toLowerCase(),
  );
}

function tidy(address) {
  const value = String(address ?? '').trim();
  return value.startsWith('::ffff:') && value.includes('.') ? value.slice(7) : value;
}

/**
 * @param {{ headers: Record<string, string | string[] | undefined>, socket?: { remoteAddress?: string } }} req
 * @param {boolean} trustProxy
 */
function clientIp(req, trustProxy) {
  if (trustProxy) {
    const raw = req.headers['x-forwarded-for'];
    const joined = Array.isArray(raw) ? raw.join(',') : raw;
    const last = joined
      ?.split(',')
      .map((part) => part.trim())
      .filter(Boolean)
      .at(-1);
    if (last) return tidy(last);
  }
  return tidy(req.socket?.remoteAddress);
}

function install() {
  if (globalThis[MARK]) return;
  const trustProxy = isOn(process.env.TRUST_PROXY);
  const emit = http.Server.prototype.emit;
  http.Server.prototype.emit = function patchedEmit(event, ...args) {
    if (event === 'request' && args[0]) {
      const req = args[0];
      const ip = clientIp(req, trustProxy);
      if (ip) req.headers[HEADER] = ip;
      else delete req.headers[HEADER];
    }
    return emit.call(this, event, ...args);
  };
  globalThis[MARK] = true;
}

if (require.main !== module && !process.env.VITEST) install();

module.exports = { HEADER, MARK, clientIp, install };
