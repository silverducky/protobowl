'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { bank, grade, normalize, topics, sources } = require('../bank');
const { Game } = require('../game');
const a = '00112233',
  b = '44556677';
function makeGame(db = { players: {}, rooms: {} }, room = 'practice', id = a) {
  const g = new Game(db, room);
  g.join(id);
  return g;
}
function doAction(g, action, value = '', id = a, now = 1000) {
  g.act(id, { action, serial: g.data.serial, value }, now);
}
test('unique prompts, source references, linked photos and answer forms', () => {
  assert.equal(bank.length, 5315);
  assert.equal(bank.filter((q) => q.category === 'Specimen ID').length, 90);
  if (process.env.ROCKS_PHOTOS)
    assert.equal(bank.filter((q) => q.photo).length, 90);
  assert.equal(
    new Set(bank.map((q) => normalize(q.question))).size,
    bank.length,
  );
  assert.equal(new Set(bank.map((q) => q.id)).size, bank.length);
  assert.ok(new Set(bank.map((q) => q.source)).size > 31);
  for (const q of bank) {
    assert.ok(sources[q.source]?.name);
    assert.ok(q.ref && sources[q.source].season);
    for (const answer of q.variants)
      assert.ok(grade(q, answer), q.id + ' ' + answer);
    assert.ok(!grade(q, '') && !grade(q, 'wrong'), q.id);
  }
  const find = (k) => bank.find((q) => q.id === k);
  assert.ok(grade(find('tes-12'), 'CaMg(CO3)2'));
  assert.ok(!grade(find('tes-12'), 'CaMg(CO3)3'));
  assert.ok(grade(find('ful-63'), 'DIOIRTE'));
  assert.ok(!grade(find('ful-63'), 'granite'));
  assert.ok(!grade(find('int-57'), '9'));
  assert.ok(!grade(find('solvi-S1.7'), '-3'));
  assert.ok(grade(find('ric-2'), 'KAlSi3O8'));
});
test('exhaust full set with interleaved categories, skips, reloads and saved restarts', () => {
  let g = makeGame();
  const seen = new Set();
  for (let i = 0; i < bank.length; i++) {
    if (i % 19 === 0) g = makeGame(JSON.parse(JSON.stringify(g.storage)));
    const category = topics[i % topics.length];
    doAction(g, 'topic', g.counts()[category] ? category : topics[0]);
    doAction(g, 'next');
    assert.equal(g.phase, 'read');
    assert.ok(!seen.has(g.q.id));
    seen.add(g.q.id);
    assert.equal(g.counts()[topics[0]], bank.length - i - 1);
    if (i % 2) doAction(g, 'skip');
    else {
      doAction(g, 'buzz');
      doAction(g, 'submit', g.q.answer);
    }
  }
  assert.equal(seen.size, bank.length);
  assert.equal(g.data.scores[a].points, Math.ceil(bank.length / 2) * 10);
  doAction(g, 'topic', topics[0]);
  doAction(g, 'next');
  assert.equal(g.phase, 'result');
  assert.equal(g.data.serial, bank.length);
  doAction(g, 'reset', 'confirm');
  assert.equal(g.counts()[topics[0]], bank.length);
});
test('first buzz, rebound, invalid second attempt and stale submit', () => {
  const g = makeGame();
  g.join(b);
  doAction(g, 'next');
  doAction(g, 'buzz');
  doAction(g, 'buzz', '', b);
  assert.equal(g.buzzer, a);
  doAction(g, 'submit', g.q.answer, b);
  assert.equal(g.phase, 'answer');
  doAction(g, 'submit', 'wrong');
  assert.equal(g.data.scores[a].points, -5);
  doAction(g, 'buzz');
  assert.equal(g.phase, 'read');
  doAction(g, 'buzz', '', b);
  doAction(g, 'submit', g.q.answer, b);
  assert.equal(g.data.scores[b].points, 10);
  assert.equal(g.phase, 'result');
  doAction(g, 'next');
  g.act(a, { serial: 1, action: 'skip' }, 1200);
  assert.equal(g.phase, 'read');
  assert.equal(g.snapshot(a, 1400).answer, undefined);
  assert.ok(g.snapshot(a, 1400).prompt.length < g.q.question.length);
});
test('pause, timeout, room and personal history, no automatic recycle', () => {
  const g = makeGame();
  doAction(g, 'next');
  doAction(g, 'pause');
  g.tick(50000);
  assert.equal(g.phase, 'paused');
  doAction(g, 'pause', '', a, 51000);
  doAction(g, 'buzz', '', a, 51100);
  g.tick(63101);
  assert.equal(g.phase, 'result');
  assert.equal(g.data.scores[a].wrong, 1);
  const h = makeGame(g.storage, 'other');
  assert.equal(h.counts()[topics[0]], bank.length - 1);
  doAction(h, 'next');
  assert.notEqual(h.q.id, g.q.id);
  h.tick(h.started + h.duration + 1);
  assert.equal(h.data.history[0].result, 'time');
  assert.equal(g.counts()[topics[0]], bank.length - 2);
  g.leave(a);
  g.join(b);
  assert.equal(g.counts()[topics[0]], bank.length - 1);
});
test('each test filter draws only unused items, with no repeats when filters change', () => {
  const g = makeGame();
  const ids = new Set();
  for (const t of g.snapshot(a).catalog) {
    doAction(g, 'test', t.id);
    for (let i = 0; i < t.quantity; i++) {
      const state = g.snapshot(a);
      assert.equal(state.remaining, bank.length - ids.size);
      assert.equal(state.counts[topics[0]], t.quantity - i);
      const choice = topics.slice(1).find((topic) => state.counts[topic]);
      doAction(g, 'topic', choice);
      doAction(g, 'next');
      assert.equal(g.q.source, t.id);
      assert.equal(g.q.category, choice);
      assert.ok(!ids.has(g.q.id));
      ids.add(g.q.id);
      doAction(g, 'skip');
      doAction(g, 'topic', topics[0]);
    }
    doAction(g, 'next');
    assert.equal(g.phase, 'result');
    doAction(g, 'test', '');
  }
  assert.equal(ids.size, bank.length);
  assert.equal(g.snapshot(a).remaining, 0);
});

test('room messages stay in memory, cannot change a buzz, and are bounded', () => {
  const g = makeGame();
  g.join(b);
  doAction(g, 'next');
  doAction(g, 'buzz');
  doAction(g, 'chat', 'hello', b);
  assert.equal(g.snapshot(a, 1000).chat[0].value, 'hello');
  assert.equal(g.buzzer, a);
  assert.equal(g.snapshot(b, 1000).tenths, 120);
  for (let i = 0; i < 50; i++) doAction(g, 'chat', 'message ' + i, b);
  assert.equal(g.chat.length, 30);
  assert.equal(g.chat[0].value, 'message 49');
  assert.doesNotMatch(JSON.stringify(g.storage), /message 49/);
  assert.equal(makeGame(g.storage, 'separate').chat.length, 0);
});

test('host switches, multiplayer buzzes and score reset preserve the played deck', () => {
  const g = makeGame();
  g.join(b);
  doAction(g, 'multiBuzz', 'true', b);
  assert.equal(g.data.multiBuzz, false);
  doAction(g, 'multiBuzz', 'true');
  doAction(g, 'allowSkip', 'false');
  doAction(g, 'speed', '205');
  doAction(g, 'next');
  doAction(g, 'pause', '', b);
  assert.equal(g.phase, 'paused');
  doAction(g, 'pause');
  doAction(g, 'skip', '', b);
  assert.equal(g.phase, 'read');
  doAction(g, 'buzz');
  doAction(g, 'submit', 'wrong');
  assert.ok(g.canBuzz(a));
  const state = g.snapshot(a, 1100);
  assert.equal(state.speed, 205);
  assert.equal(state.current.attempts[0].points, -5);
  assert.equal(state.current.answer, undefined);
  assert.equal(state.current.question, undefined);
  assert.ok(!JSON.stringify(state).includes(a));
  doAction(g, 'buzz');
  doAction(g, 'submit', g.q.answer);
  assert.equal(g.snapshot(a).roster.find((p) => p.me).points, 5);
  doAction(g, 'resetScore');
  assert.equal(g.snapshot(a).roster.find((p) => p.me).points, 0);
  assert.equal(g.snapshot(a).remaining, bank.length - 1);
});

test('a host can continue beyond a finished test without resetting the seen list', () => {
  const g = makeGame();
  const small = g
    .snapshot(a)
    .catalog.sort((x, y) => x.quantity - y.quantity)[0];
  doAction(g, 'test', small.id);
  doAction(g, 'nextAll');
  assert.equal(g.phase, 'ready');
  const played = [];
  for (let i = 0; i < small.quantity; i++) {
    doAction(g, 'next');
    played.push(g.q.id);
    doAction(g, 'skip');
  }
  assert.equal(g.counts()[topics[0]], 0);
  g.join(b);
  doAction(g, 'nextAll', '', b);
  assert.equal(g.phase, 'result');
  doAction(g, 'nextAll');
  assert.equal(g.phase, 'read');
  assert.equal(g.data.test, '');
  assert.equal(g.data.topic, topics[0]);
  assert.ok(!played.includes(g.q.id));
  assert.equal(g.snapshot(a).remaining, bank.length - small.quantity - 1);
});

test('Scioly, practice and Protobowl share one played list across filters', () => {
  const g = makeGame();
  let total = bank.length;
  const left = { '@tests': 1118, '@practice': 3882, '@protobowl': 315 };
  const groups = Object.keys(left);
  for (const subset of [...groups, ...groups]) {
    doAction(g, 'test', subset);
    const state = g.snapshot(a);
    assert.equal(state.test, subset);
    assert.equal(state.counts[topics[0]], left[subset]--);
    assert.equal(
      state.counts[topics[0]],
      state.catalog
        .filter((t) => t.collection === subset)
        .reduce((n, t) => n + t.left, 0),
    );
    doAction(g, 'next');
    assert.equal(g.q.source.startsWith('rb'), subset === '@practice');
    assert.equal(g.q.source.startsWith('pb'), subset === '@protobowl');
    doAction(g, 'skip');
    assert.equal(g.snapshot(a).remaining, --total);
  }
});
