'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createServer } = require('../server');
const { bank } = require('../bank');

test('progress survives actual HTTP server restart, including a skipped specimen', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'strata-test-'));
  let server, url, cookie, stream;
  const start = async () => {
    server = createServer(tmp);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    url = 'http://127.0.0.1:' + server.address().port;
    if (!cookie) {
      const home = await fetch(url + '/practice');
      cookie = home.headers.get('set-cookie').split(';')[0];
      const html = await home.text();
      assert.match(html, /<title>Rockbowl<\/title>/);
      assert.match(html, /class="logo"><strong>Proto<\/strong>bowl<\/span>/);
      assert.doesNotMatch(html, /Strata/);
    }
    const response = await fetch(url + '/stream?room=practice', {
      headers: { cookie },
    });
    stream = response.body.getReader();
    let data = '';
    while (!data.includes('event: state') || !data.endsWith('\n\n')) {
      const packet = await stream.read();
      if (packet.done) throw Error('Stream closed');
      data += Buffer.from(packet.value).toString();
    }
    return JSON.parse(data.split('data: ')[1].split('\n')[0]);
  };
  const stop = async () => {
    await stream?.cancel();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  };
  const action = async (action, serial, value = '') => {
    const response = await fetch(url + '/action?room=practice', {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, serial, value }),
    });
    assert.equal(response.status, 204);
  };
  try {
    const first = await start();
    assert.equal(first.counts['All topics'], bank.length);
    await action('topic', 0, 'Specimen ID');
    await action('next', 0);
    await action('skip', 1);
    await stop();
    const after = await start();
    assert.equal(after.counts['All topics'], bank.length - 1);
    assert.equal(after.counts['Specimen ID'], 89);
    assert.equal(after.history[0].result, 'skipped');
    if (after.history[0].photo) {
      const picture = await fetch(url + '/photos/' + after.history[0].photo);
      assert.equal(picture.status, 200);
      assert.ok((await picture.arrayBuffer()).byteLength > 1000);
    } else {
      assert.ok(after.history[0].question.length > 15);
      assert.equal(after.history[0].category, 'Specimen ID');
    }
    for (const file of [
      'bank/text.txt',
      '.state/progress.json',
      'game.js',
      'server/rocks.jsonl',
      'server/remote.js',
    ]) {
      assert.equal((await fetch(url + '/' + file)).status, 404);
    }
  } finally {
    if (server?.listening) await stop();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('a browser deck survives a free service sleep without server files', async () => {
  const { pack, unpack } = require('../progress');
  const all = bank.map((q) => q.id);
  assert.deepEqual(
    unpack('strataPlayed=' + pack(all)).sort(),
    all.slice().sort(),
  );
  assert.deepEqual(unpack('strataPlayed=bad'), []);
  const server = createServer('memory');
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const origin = 'http://127.0.0.1:' + server.address().port;
    const landing = await fetch(origin, { redirect: 'manual' });
    const room = landing.headers.get('location').slice(1);
    assert.match(room, /^rocks-[a-f0-9-]{12}$/);
    const home = await fetch(origin + '/' + room);
    const cookie =
      home.headers.get('set-cookie').split(';')[0] +
      '; strataPlayed=' +
      pack(all.slice(0, -1));
    const stream = await fetch(origin + '/stream?room=' + room, {
      headers: { cookie },
    });
    const reader = stream.body.getReader();
    async function next() {
      let s = '';
      while (!s.includes('event: state\n') || !s.endsWith('\n\n'))
        s += Buffer.from((await reader.read()).value).toString();
      assert.doesNotMatch(s, /drive\.google|docs\.google|offline keys/i);
      return JSON.parse(s.split('event: state\ndata: ')[1].split('\n')[0]);
    }
    const first = await next();
    assert.equal(first.remaining, 1);
    assert.equal(first.catalog.length, new Set(bank.map((q) => q.source)).size);
    const response = await fetch(origin + '/action?room=' + room, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json', origin },
      body: JSON.stringify({ serial: first.serial, action: 'next' }),
    });
    assert.equal(response.status, 204);
    const last = await next();
    assert.equal(last.played, pack(all));
    assert.equal(last.remaining, 0);
    await reader.cancel();
    assert.equal((await fetch(origin + '/healthz')).status, 200);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('old 500- and 5,000-question cookies still exclude the original items after expansion', () => {
  const { pack, unpack } = require('../progress');
  const index = require('../bank/order.json');
  const legacy = Buffer.alloc(63);
  for (const position of [0, 87, 241, 499])
    legacy[position >> 3] |= 1 << position % 8;
  const original = unpack('strataPlayed=v1_' + legacy.toString('base64url'));
  assert.deepEqual(original, ['isl-S1-A', index[87], index[241], index[499]]);
  // A player who finished the previous release has exactly the archive left.
  const complete = Buffer.alloc(5000 / 8, 0xff).toString('base64url');
  const played = unpack('strataPlayed=v1_' + complete);
  assert.equal(played.length, 5000);
  assert.deepEqual(played, index.filter((id) => !id.startsWith('pb')));
  const all = pack(index);
  assert.ok(all.length < 1024);
  assert.deepEqual(unpack('strataPlayed=' + all), index);
});
