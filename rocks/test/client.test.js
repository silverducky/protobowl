'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { createServer } = require('../server');
test('the live page serves the original Protobowl controls, icons and audio locally', async () => {
  const server = createServer('memory');
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const home = 'http://127.0.0.1:' + server.address().port;
    const html = await (await fetch(home + '/practice')).text();
    for (const mark of [
      '<title>Rockbowl</title>',
      '<strong>Proto</strong>bowl',
      'Start the Question',
      'id="room-dialog"',
      'id="room-input"',
      'Create Room',
      'Copy Room Link',
      'timer-widget',
      'mobile-actionbar',
      'chat_form',
      'guess_form',
      '/favicon.ico',
      '/img/touch-icon.png',
      '/img/icon-transparent.png',
      '/protobowl.css',
      '/app.js',
    ])
      assert.ok(html.includes(mark), mark);
    assert.ok(
      !/design\.css|room\.js|mark\.svg|<script[^>]+src="(?:https?:)?\/\//.test(
        html,
      ),
    );
    for (const [url, type, hash] of [
      ['/favicon.ico', 'image/png', 'afe5fde00433ecd03e18f11977922f709f392a4f'],
      [
        '/img/touch-icon.png',
        'image/png',
        '8d7ad8eb9fd120f723ab38b7375f411bc11fd7db',
      ],
      [
        '/img/icon-transparent.png',
        'image/png',
        '7a3a9bcd71a1991d13c5732896cde48837a3c96b',
      ],
      ['/sound/ding.wav', 'audio/wav'],
      ['/protobowl.css', 'text/css'],
      ['/app.js', 'text/javascript'],
      ['/fontawesome-webfont.woff', 'font/woff'],
    ]) {
      const res = await fetch(home + url);
      assert.equal(res.status, 200, url);
      assert.ok(res.headers.get('content-type').startsWith(type));
      const body = Buffer.from(await res.arrayBuffer());
      assert.ok(body.length > 10000, url);
      if (hash)
        assert.equal(createHash('sha1').update(body).digest('hex'), hash);
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
