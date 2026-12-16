'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createServer } = require('../server');
const { Game } = require('../game');
const { bank, topics } = require('../bank');
const { pack } = require('../progress');

const defaults = {
  speed: 180,
  topic: topics[0],
  test: '',
  allowSkip: true,
  allowPause: true,
  multiBuzz: false,
};
const custom = {
  speed: 265,
  topic: bank[0].category,
  test: bank[0].source,
  allowSkip: false,
  allowPause: false,
  multiBuzz: true,
};
function checkSettings(state, expected) {
  for (const key of Object.keys(defaults))
    assert.equal(state[key], expected[key], key);
}

async function start(t) {
  const server = createServer('memory');
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(
    () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      }),
  );
  const origin = 'http://127.0.0.1:' + server.address().port;
  return async (room, settings, id = randomUUID()) => {
    const encoded =
      typeof settings === 'string'
        ? settings
        : encodeURIComponent(JSON.stringify(settings));
    const cookie =
      'strata=' +
      id +
      '; rockSettings=' +
      encoded +
      '; strataPlayed=' +
      pack([bank[1].id]);
    const res = await fetch(origin + '/stream?room=' + room, {
      headers: { origin, cookie },
      signal: AbortSignal.timeout(5000),
    });
    assert.equal(res.status, 200);
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '';
    // Hold the stream open so a later visitor joins the same live room.
    for (;;) {
      const { value, done } = await reader.read();
      assert.ok(!done);
      buffer += value;
      const match = buffer.match(/event: state\ndata: (.+)\n\n/);
      if (match) return JSON.parse(match[1]);
    }
  };
}

test('creator settings and progress survive a fresh server, and guest settings stay separate', async (t) => {
  const join = await start(t);
  const id = randomUUID();
  const first = await join(
    'quartz',
    { ...custom, name: '  Red\nJasper  ' },
    id,
  );
  assert.equal(first.roster[0].name, 'Red Jasper');
  assert.equal(first.remaining, bank.length - 1);
  checkSettings(first, custom);

  const second = await join('quartz', { ...defaults, name: '💎'.repeat(30) });
  assert.equal(second.host, false);
  assert.equal(second.roster.find((p) => p.host).name, 'Red Jasper');
  assert.equal(second.roster.find((p) => p.me).name, '💎'.repeat(22));
  checkSettings(second, custom);

  const another = await join('crystal', { name: 'Stale', speed: 600 }, id);
  assert.equal(another.roster[0].name, 'Red Jasper');
  checkSettings(another, { ...defaults, speed: 600 });
  const restart = await start(t);
  const restored = await restart(
    'quartz',
    { ...custom, name: 'Red Jasper' },
    id,
  );
  assert.equal(restored.roster[0].name, 'Red Jasper');
  assert.equal(restored.remaining, bank.length - 1);
  checkSettings(restored, custom);
});

test('invalid cookies are ignored and settings are validated independently', async (t) => {
  const join = await start(t);
  for (const settings of [
    '%GG',
    '%7B',
    'null',
    '[]',
    {
      name: ['not a name'],
      speed: '300',
      topic: [topics[1]],
      test: [bank[0].source],
      allowSkip: 0,
      allowPause: 'false',
      multiBuzz: 1,
    },
    {
      name: '\n\t',
      speed: 601,
      topic: 'unknown',
      test: '__proto__',
    },
  ]) {
    const state = await join(randomUUID(), settings);
    assert.match(state.roster[0].name, /^[A-Za-z]+ \d+$/);
    checkSettings(state, defaults);
  }
  const partial = await join('mica', { speed: 59, allowPause: false });
  checkSettings(partial, { ...defaults, allowPause: false });
});

test('opening an existing empty room preserves its previous host settings', () => {
  const storage = { rooms: {}, players: {} };
  const room = new Game(storage, 'topaz');
  const host = randomUUID();
  room.join(host, [], custom);
  room.leave(host);
  const reopened = new Game(storage, 'topaz');
  reopened.join(randomUUID(), [], defaults);
  checkSettings(reopened.data, custom);
});
