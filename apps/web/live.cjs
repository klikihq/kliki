// Loaded with `node --require` before the app starts, like client-ip.cjs.
//
// Live editing runs in its own process, so a problem there can't take the app
// down. The first editor that asks for it starts it, and connections to /live
// are passed on. That way it needs no port, proxy rule or container of its own.
'use strict';

const { fork } = require('node:child_process');
const { existsSync } = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const { join } = require('node:path');

const PATH = '/live';
const MARK = Symbol.for('app.liveEditing');
/** Next to this file in the built app, or in its own package during development. */
const PLACES = ['live-server.cjs', '../collab/dist/live-server.cjs'];

let running = null;
let lastStart = 0;

function start() {
  const file = PLACES.map((p) => join(__dirname, p)).find((p) => existsSync(p));
  if (!file) return Promise.reject(new Error('live-server.cjs is missing'));
  // If it keeps failing, don't try more than once in two seconds.
  if (Date.now() - lastStart < 2000) return Promise.reject(new Error('it stopped just now'));
  lastStart = Date.now();
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    // This process's own start-up options are not for that one.
    delete env.NODE_OPTIONS;
    const child = fork(file, [], {
      env,
      execArgv: [],
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
    });
    child.once('message', (message) => resolve(message.port));
    child.once('error', reject);
    child.once('exit', (code) => {
      running = null;
      reject(new Error(`it stopped (${code})`));
    });
  });
}

/** The port it listens on. */
function port() {
  running ??= start().catch((error) => {
    running = null;
    throw error;
  });
  return running;
}

function pass(request, socket, head) {
  socket.on('error', () => socket.destroy());
  port().then(
    (to) => {
      const upstream = net.connect(to, '127.0.0.1', () => {
        let text = `${request.method} ${request.url} HTTP/1.1\r\n`;
        for (let i = 0; i < request.rawHeaders.length; i += 2)
          text += `${request.rawHeaders[i]}: ${request.rawHeaders[i + 1]}\r\n`;
        upstream.write(`${text}\r\n`);
        if (head.length) upstream.write(head);
        socket.pipe(upstream).pipe(socket);
      });
      upstream.on('error', () => socket.destroy());
      upstream.on('close', () => socket.destroy());
      socket.on('close', () => upstream.destroy());
    },
    (error) => {
      console.error('Live editing is not available:', error.message);
      socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
    },
  );
}

function install() {
  if (globalThis[MARK]) return;
  globalThis[MARK] = true;
  const emit = http.Server.prototype.emit;
  http.Server.prototype.emit = function patchedEmit(event, ...args) {
    if (event === 'upgrade' && String(args[0]?.url).split('?')[0] === PATH) {
      pass(...args);
      return true;
    }
    return emit.call(this, event, ...args);
  };
}

install();
