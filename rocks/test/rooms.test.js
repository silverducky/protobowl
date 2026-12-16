'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('../server');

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
  return 'http://127.0.0.1:' + server.address().port;
}

async function visit(origin, room) {
  const page = await fetch(origin + '/' + room, { redirect: 'manual' });
  assert.equal(page.status, 200);
  assert.match(await page.text(), /<title>Rockbowl<\/title>/);
  return page.headers.get('set-cookie').split(';')[0];
}

async function join(origin, room) {
  const cookie = await visit(origin, room);
  const response = await fetch(origin + '/stream?room=' + room, {
    headers: { origin, cookie },
    signal: AbortSignal.timeout(10000),
  });
  assert.equal(response.status, 200);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  // A chunk may split a state, or contain several events including timer frames.
  async function nextState() {
    for (;;) {
      const end = buffer.indexOf('\n\n');
      if (end < 0) {
        const part = await reader.read();
        assert.ok(!part.done, 'room stream ended early');
        buffer += decoder.decode(part.value, { stream: true });
        continue;
      }
      const event = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      const prefix = 'event: state\ndata: ';
      if (event.startsWith(prefix))
        return JSON.parse(event.slice(prefix.length));
    }
  }
  async function post(action, value, target = room) {
    const result = await fetch(origin + '/action?room=' + target, {
      method: 'POST',
      headers: { origin, cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ action, value, serial: 0 }),
    });
    return result.status;
  }
  return { cookie, nextState, post, leave: () => reader.cancel() };
}

test('a named room shares a game and chat only with players on its link', async (t) => {
  const origin = await start(t);
  const host = await join(origin, 'quartz-team_1');
  const first = await host.nextState();
  assert.ok(first.host);
  assert.equal(first.roster.length, 1);

  const guest = await join(origin, 'quartz-team_1');
  assert.notEqual(host.cookie, guest.cookie);
  const joined = await guest.nextState();
  assert.equal(joined.host, false);
  assert.equal(joined.roster.length, 2);
  assert.equal((await host.nextState()).roster.length, 2);

  const other = await join(origin, 'quartz-team_2');
  assert.ok((await other.nextState()).host);
  assert.equal(await guest.post('chat', 'outside', 'quartz-team_2'), 409);
  assert.equal(await guest.post('next'), 204);
  assert.equal((await host.nextState()).phase, 'ready');
  assert.equal((await guest.nextState()).phase, 'ready');

  assert.equal(await guest.post('chat', 'ready to buzz'), 204);
  assert.equal((await host.nextState()).chat[0].value, 'ready to buzz');
  assert.equal((await guest.nextState()).chat.length, 1);
  assert.equal(await host.post('next'), 204);
  const question = await host.nextState();
  assert.equal(question.phase, 'read');
  assert.equal(question.remaining, first.total - 1);
  assert.deepEqual((await guest.nextState()).current, question.current);

  assert.equal(await other.post('chat', 'solo'), 204);
  const independent = await other.nextState();
  assert.equal(independent.phase, 'ready');
  assert.equal(independent.roster.length, 1);
  assert.equal(independent.remaining, first.total);
  assert.deepEqual(
    independent.chat.map((line) => line.value),
    ['solo'],
  );
  await host.leave();
  const alone = await guest.nextState();
  assert.ok(alone.host);
  assert.equal(alone.roster.length, 1);
  assert.equal(alone.chat.length, 1);
  await Promise.all([guest.leave(), other.leave()]);
});

test('reserved page and service names cannot open room streams', async (t) => {
  const origin = await start(t);
  const cookie = await visit(origin, 'quartz-club');
  for (const name of ['stream', 'action', 'bookmarks', 'healthz']) {
    const response = await fetch(origin + '/stream?room=' + name, {
      headers: { origin, cookie },
    });
    await response.body.cancel();
    assert.equal(response.status, 400, name);
  }
});
