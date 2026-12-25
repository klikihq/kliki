/**
 * Loaded into the app under test (NODE_OPTIONS), so what it sends to Zanoo goes
 * to the stand-in on this machine. The app itself has no such switch.
 */
const https = require('node:https');
const http = require('node:http');
const { syncBuiltinESMExports } = require('node:module');

const real = https.request;
https.request = (url, options, done) => {
  if (!(url instanceof URL) || !/^(api|mcp)\.zanoo\.in$/.test(url.hostname))
    return real(url, options, done);
  const { lookup: _pinned, ...rest } = options;
  return http.request(new URL(url.pathname + url.search, 'http://127.0.0.1:4330'), rest, done);
};
syncBuiltinESMExports();
