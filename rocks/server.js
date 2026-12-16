'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { Game } = require('./game');
const { bank, photoDirectory } = require('./bank');
const { unpack } = require('./progress');
const roomName = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const reserved = new Set(['healthz', 'stream', 'action', 'bookmarks']);
function validRoom(name) {
  return !!name && roomName.test(name) && !reserved.has(name);
}
function readSettings(cookies = '') {
  const value = cookies.match(
    /(?:^|; *)rockSettings=([^;]{1,4096})(?:;|$)/,
  )?.[1];
  if (!value) return {};
  try {
    const settings = JSON.parse(decodeURIComponent(value));
    if (settings && typeof settings === 'object' && !Array.isArray(settings))
      return settings;
  } catch {
    // An unreadable cookie must not prevent joining a room.
  }
  return {};
}
const types = {
  '.html': 'text/html; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/png',
  '.woff': 'font/woff',
  '.wav': 'audio/wav',
};
const assets = new Map(
  [
    'app.js',
    'protobowl.css',
    'icons.css',
    'minerals.css',
    'favicon.ico',
    'fontawesome-webfont.woff',
    'img/icon-transparent.png',
    'img/touch-icon.png',
    'sound/ding.wav',
  ].map((file) => [
    '/' + file,
    path.join(__dirname, 'public', path.basename(file)),
  ]),
);
for (const q of bank)
  if (q.photo)
    assets.set('/photos/' + q.photo, path.join(photoDirectory, q.photo));
function createServer(
  directory = process.env.ROCKS_STATE || path.join(__dirname, '.state'),
) {
  const ephemeral = directory === 'memory';
  if (!ephemeral) fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const filename = path.join(directory, 'progress.json');
  const data =
    !ephemeral && fs.existsSync(filename)
      ? JSON.parse(fs.readFileSync(filename, 'utf8'))
      : { rooms: {}, players: {} };
  Object.setPrototypeOf(data.rooms, null);
  function save() {
    if (ephemeral) return;
    fs.writeFileSync(filename + '.tmp', JSON.stringify(data), { mode: 0o600 });
    fs.renameSync(filename + '.tmp', filename);
  }
  const rooms = new Map();
  // On the free service, limit retention for inactive rooms and offline players.
  const lastVisit = new Map();
  const lastPlayer = new Map();
  function expire() {
    if (!ephemeral) return;
    const now = Date.now();
    const active = new Set(
      [...rooms.values()].flatMap((c) => [...c.game.online]),
    );
    for (const [name, t] of lastVisit)
      if (!rooms.has(name) && (now - t > 3600000 || lastVisit.size > 250)) {
        delete data.rooms[name];
        lastVisit.delete(name);
      }
    for (const [id, t] of lastPlayer)
      if (!active.has(id) && (now - t > 3600000 || lastPlayer.size > 1000)) {
        delete data.players[id];
        lastPlayer.delete(id);
      }
  }
  function channel(room) {
    if (!rooms.has(room))
      rooms.set(room, {
        name: room,
        game: new Game(data, room, save),
        streams: new Map(),
      });
    return rooms.get(room);
  }
  function send(res, event, payload) {
    if (res.writableLength > 1024 * 256) return res.destroy();
    if (!res.destroyed)
      res.write(
        'event: ' + event + '\ndata: ' + JSON.stringify(payload) + '\n\n',
      );
  }
  function sync(ch) {
    for (const [res, id] of ch.streams)
      send(res, 'state', ch.game.snapshot(id));
  }
  const pulse = setInterval(() => {
    const now = Date.now();
    for (const ch of rooms.values()) {
      const g = ch.game;
      if (!g.active || g.phase === 'paused') continue;
      const before = g.phase;
      g.tick(now);
      if (!ch.streams.size && !g.active) {
        rooms.delete(ch.name);
        continue;
      }
      if (before !== g.phase) sync(ch);
      else
        for (const [res, id] of ch.streams)
          send(res, 'frame', g.frame(id, now));
    }
  }, 100);
  const heartbeat = setInterval(() => {
    expire();
    for (const ch of rooms.values())
      for (const res of ch.streams.keys()) res.write(': ping\n\n');
  }, 15000);
  const server = http.createServer(async (req, res) => {
    const end = (status, body = '') => {
      res.writeHead(status);
      res.end(body);
    };
    res.setHeader('Cache-Control', 'no-store, no-transform');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
    );
    try {
      const url = new URL(req.url, 'http://localhost');
      const p = url.pathname;
      if (p === '/healthz') return end(200, 'ok');
      const secure =
        req.headers['x-forwarded-proto'] === 'https' ||
        process.env.RENDER === 'true';
      const id = req.headers.cookie?.match(
        /(?:^|; *)strata=([a-f0-9-]{36})(?:;|$)/,
      )?.[1];
      if (p === '/stream' || p === '/action') {
        const room = url.searchParams.get('room');
        if (!id || !validRoom(room)) return end(400);
        if (
          req.headers.origin &&
          new URL(req.headers.origin).host !== req.headers.host
        )
          return end(403);
        if (p === '/stream' && req.method === 'GET') {
          if (!rooms.has(room) && rooms.size >= 100) return end(503);
          const ch = channel(room);
          if (ch.streams.size >= 48) return end(429);
          if (ephemeral) {
            lastVisit.set(room, Date.now());
            lastPlayer.set(id, Date.now());
            expire();
          }
          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'X-Accel-Buffering': 'no',
          });
          res.write('retry: 1500\n\n');
          ch.streams.set(res, id);
          if (!ch.game.online.has(id))
            ch.game.join(
              id,
              unpack(req.headers.cookie),
              readSettings(req.headers.cookie),
            );
          sync(ch);
          res.once('close', () => {
            ch.streams.delete(res);
            if (ephemeral) {
              lastVisit.set(room, Date.now());
              lastPlayer.set(id, Date.now());
            }
            if (![...ch.streams.values()].includes(id)) ch.game.leave(id);
            sync(ch);
            if (!ch.streams.size && !ch.game.active) rooms.delete(room);
          });
          return;
        }
        if (
          p !== '/action' ||
          req.method !== 'POST' ||
          req.headers['content-type'] !== 'application/json'
        )
          return end(405);
        const ch = rooms.get(room);
        if (!ch?.game.online.has(id)) return end(409);
        const player = data.players[id];
        if (!player) return end(409);
        const now = Date.now();
        if (!player.windowStart || now - player.windowStart >= 5000) {
          player.windowStart = now;
          player.actionCount = 0;
        }
        if (++player.actionCount > 50) return end(429);
        let raw = '';
        for await (const chunk of req) {
          raw += chunk;
          if (raw.length > 1500) return end(413);
        }
        const msg = JSON.parse(raw);
        if (!msg || typeof msg.action !== 'string') return end(400);
        ch.game.act(id, msg);
        for (const other of rooms.values()) {
          if (ch === other || other.game.online.has(id)) sync(other);
        }
        return end(204);
      }
      if (!['GET', 'HEAD'].includes(req.method)) return end(405);
      if (p === '/') {
        res.setHeader('Location', '/rocks-' + randomUUID().slice(0, 12));
        return end(302);
      }
      let file = assets.get(p);
      if (!file && (p === '/bookmarks' || validRoom(p.slice(1)))) {
        if (!id)
          res.setHeader(
            'Set-Cookie',
            'strata=' +
              randomUUID() +
              '; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000' +
              (secure ? '; Secure' : ''),
          );
        file = path.join(__dirname, 'public/index.html');
      }
      if (!file || !fs.existsSync(file)) return end(404, 'Not found');
      const ext = path.extname(file);
      res.setHeader('Content-Type', types[ext]);
      res.setHeader('Content-Length', fs.statSync(file).size);
      if (p.startsWith('/photos/'))
        res.setHeader('Cache-Control', 'private,max-age=86400');
      if (req.method === 'HEAD') return end(200);
      fs.createReadStream(file)
        .on('error', () => res.destroy())
        .pipe(res);
    } catch (err) {
      if (err instanceof SyntaxError || err instanceof TypeError)
        return end(400);
      console.error(err.message);
      if (!res.headersSent) end(500);
      else res.destroy();
    }
  });
  server.once('close', () => {
    clearInterval(pulse);
    clearInterval(heartbeat);
  });
  return server;
}
module.exports = { createServer };
if (require.main === module) {
  const host = process.env.ROCKS_HOST || '127.0.0.1';
  const port = Number(process.env.PORT || 5566);
  createServer().listen(port, host, () =>
    console.log(
      'Protobowl • Rocks and Minerals • ' +
        bank.length +
        ' questions • http://' +
        host +
        ':' +
        port +
        '/practice',
    ),
  );
}
