'use strict';
const $ = (id) => document.getElementById(id);
const slug = location.pathname.slice(1);
const shapes = {
  close: 'M6 6l12 12M6 18L18 6',
  link: 'M10 13a5 5 0 0 0 7 .5l4-4A5 5 0 0 0 14 2.6L11.7 5M14 11a5 5 0 0 0-7-.5l-4 4A5 5 0 0 0 10 21.4l2.3-2.4',
  play: 'M6 4l13 8-13 8z',
  bell: 'M5 16v-5a7 7 0 1 1 14 0v5M3 16h18v3H3zM10 2h4M9 11q0-3 3-3',
  pause: 'M8 5v14M16 5v14',
  skip: 'M5 5l10 7-10 7zM19 5v14',
  zoom: 'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0M16 16l6 6M7 10h6M10 7v6',
  chat: 'M3 4h18v12H10l-5 4v-4H3zM7 8h10M7 12h6',
};
function icon(name) {
  return (
    '<svg viewBox="0 0 24 24" aria-hidden="true" fill="' +
    (name === 'play' ? 'currentColor' : 'none') +
    '" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' +
    shapes[name] +
    '"/></svg>'
  );
}
for (const el of document.querySelectorAll('[data-icon]'))
  el.innerHTML = icon(el.dataset.icon);
const escapeHtml = (v) =>
  String(v)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
const initials = (name) => escapeHtml(Array.from(name)[0].toUpperCase());
const set = (id, value) => ($(id).textContent = value);
const show = (id, value) => ($(id).hidden = !value);
const modal = $('modal');
let state,
  connected = false,
  toastId,
  audio;
set('slug', slug);
function toast(value) {
  set('toast', value);
  show('toast', true);
  clearTimeout(toastId);
  toastId = setTimeout(() => show('toast', false), 2700);
}
function tone(freq = 550) {
  if (!$('sounds').checked || !window.AudioContext) return;
  audio ??= new AudioContext();
  const osc = audio.createOscillator(),
    amp = audio.createGain();
  osc.frequency.value = freq;
  amp.gain.value = 0.065;
  amp.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.19);
  osc.connect(amp).connect(audio.destination);
  osc.start();
  osc.stop(audio.currentTime + 0.2);
}
async function act(action, value = '') {
  if (!state || !connected) return toast('Reconnecting to the room…');
  if (action === 'buzz' && !state.canBuzz) return;
  if (action === 'buzz') tone(465);
  const body = JSON.stringify({ action, value, serial: state.serial });
  try {
    const r = await fetch('/action?room=' + slug, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    });
    if (!r.ok) toast('Room changed. Please try again.');
  } catch {
    toast('Connection lost. Reconnecting…');
  }
}
function source(h) {
  return (
    escapeHtml(h.source.name) +
    ' · ' +
    h.source.season +
    ' · Item ' +
    escapeHtml(h.ref)
  );
}
function paintFrame(s) {
  set('prompt', s.prompt);
  $('prompt').className = s.phase === 'read' && !s.complete ? 'reading' : '';
  const clock = (s.tenths / 10).toFixed(1);
  set('timer', clock);
  set('mobileTime', clock);
  $('timer').className = s.seconds <= 4 ? 'urgent' : '';
  set(
    'timeLabel',
    s.phase === 'paused'
      ? 'Paused'
      : s.phase === 'answer'
        ? 'Answering'
        : s.complete
          ? 'Buzz now'
          : 'Reading',
  );
  for (const el of ['progress', 'mobileProgress'])
    $(el).style.width = 100 * s.fraction + '%';
}
function options(id, items, selected, allowed) {
  const el = $(id),
    key = JSON.stringify(items);
  if (el.dataset.key !== key) {
    el.replaceChildren(...items.map(([key, label]) => new Option(label, key)));
    el.dataset.key = key;
  }
  el.value = selected;
  el.disabled = !allowed;
}
function paint() {
  const s = state,
    ready = s.phase === 'ready',
    result = s.phase === 'result',
    between = ready || result;
  const mine = s.roster.find((p) => p.me),
    count = s.counts[s.topic],
    allowed = s.host && between;
  const answering = s.phase === 'answer',
    paused = s.phase === 'paused';
  if (document.activeElement !== $('username')) $('username').value = mine.name;
  set(
    'intro',
    s.topic === 'All topics' && !s.test
      ? s.total +
          ' questions · ' +
          (s.pictures ? s.pictures + ' specimen photos · ' : '') +
          s.catalog.length +
          ' tests'
      : [
          s.topic,
          s.catalog.find((t) => t.id === s.test)?.name,
          count + ' remaining',
        ]
          .filter(Boolean)
          .join(' · '),
  );
  set(
    'bankSummary',
    s.catalog.length +
      ' tests · ' +
      s.total +
      ' questions · ' +
      new Set(s.catalog.map((t) => t.season)).size +
      ' seasons',
  );
  set('joined', '(' + s.roster.length + ')');
  $('roster').innerHTML = s.roster
    .map(
      (p) =>
        '<div class="person"><span class="avatar">' +
        initials(p.name) +
        '</span><b>' +
        escapeHtml(p.name) +
        (p.me ? ' (you)' : '') +
        '</b><small>' +
        (p.host ? 'Host' : '') +
        '</small>' +
        (s.roster.length > 1 ? '<strong>' + p.points + '</strong>' : '') +
        '</div>',
    )
    .join('');
  $('stats').innerHTML = [
    [mine.points, 'Score'],
    [mine.right, 'Correct'],
    [mine.wrong, 'Misses'],
    [s.number, 'Seen'],
  ]
    .map(([n, t]) => '<div><b>' + n + '</b><small>' + t + '</small></div>')
    .join('');
  show('welcome', ready);
  show('game', !ready);
  set('remaining', s.remaining + ' left');
  options(
    'topics',
    Object.entries(s.counts).map(([name, n]) => [name, name + ' (' + n + ')']),
    s.topic,
    allowed,
  );
  options(
    'tests',
    [
      ['', 'All tests (' + s.catalog.reduce((a, b) => a + b.left, 0) + ')'],
      ...s.catalog.map((t) => [
        t.id,
        t.season + ' · ' + t.name + ' (' + t.left + ')',
      ]),
    ],
    s.test,
    allowed,
  );
  set(
    'deckNotice',
    !between
      ? ''
      : !s.remaining
        ? 'All questions played. Reset practice to play again.'
        : !count
          ? 'No unseen questions match. Choose another test or category.'
          : '',
  );
  $('speed').disabled = !allowed;
  $('speed').value = s.speed;
  set('rate', s.speed + ' wpm');
  set(
    'onlyHost',
    !s.host
      ? 'The host sets the pace, test and category.'
      : !between
        ? 'Change speed, test and category between questions.'
        : '',
  );
  $('reset').disabled =
    !allowed || s.roster.length > 1 || s.remaining === s.total;
  $('start').disabled = !allowed || !count;
  $('start').querySelector('span').textContent = !s.host
    ? 'Waiting for host'
    : !count
      ? 'No questions left'
      : s.number
        ? 'Next question'
        : 'Start';
  $('next').disabled = !s.host || answering || (between && !count);
  $('next').querySelector('span').textContent = between ? 'Next' : 'Skip';
  $('next').title = between ? 'Next question (J)' : 'Skip this question (J)';
  $('buzz').disabled = !s.canBuzz;
  $('chat').disabled = !!s.guessing;
  $('pause').disabled = !s.host || between || answering;
  $('pause').innerHTML =
    icon(paused ? 'play' : 'pause') + (paused ? 'Resume' : 'Pause');
  if (s.guessing) closeChat();
  show('guess', !!s.guessing && answering);
  show('ruling', result);
  const h = s.history[0];
  if (between) {
    set('timer', '0.0');
    set('mobileTime', '');
    set('timeLabel', result ? 'Finished' : 'Ready');
    $('timer').className = '';
    for (const el of ['progress', 'mobileProgress']) $(el).style.width = '0%';
  }
  if (!ready) {
    set('category', result ? h.category : s.category);
    set('questionNo', 'Question ' + s.number);
    const pic = result ? h.photo : s.photo;
    show('inspect', pic);
    if (pic) $('specimen').src = '/photos/' + pic;
    else $('specimen').removeAttribute('src');
    if (result) {
      set('prompt', h.question);
      $('prompt').className = '';
      set('solution', h.answer);
      set('message', '');
      $('verdict').innerHTML =
        h.attempts
          .map(
            (a) =>
              '<div class="' +
              (a.points > 0 ? 'right' : 'miss') +
              '">' +
              (a.me ? 'You' : escapeHtml(a.name)) +
              ' · ' +
              (escapeHtml(a.value) || 'No answer') +
              ' · ' +
              (a.points > 0 ? 'Correct (+10)' : 'Incorrect (−5)') +
              '</div>',
          )
          .join('') +
        ({ time: 'Time’s up', skipped: 'Skipped' }[h.result] || '');
      $('source').innerHTML = source(h);
    } else {
      paintFrame(s);
      set(
        'message',
        s.guessing
          ? 'You buzzed. Press Enter to submit.'
          : answering
            ? s.buzzer + ' is answering…'
            : paused
              ? 'Reading paused'
              : s.lastMiss
                ? s.lastMiss +
                  ' missed (−5). ' +
                  (s.canBuzz ? 'Buzz now.' : 'Waiting for other players…')
                : '',
      );
      if (s.guessing && !modal.open && document.activeElement !== $('answer'))
        $('answer').focus();
    }
  }
  $('chatLog').innerHTML = s.chat
    .map(
      (m) =>
        '<div><b>' +
        escapeHtml(m.name) +
        '</b>' +
        escapeHtml(m.value) +
        '</div>',
    )
    .join('');
  const history = s.history.slice(result ? 1 : 0);
  show('log', history.length > 0);
  if ($('history').dataset.key !== JSON.stringify(history)) {
    $('history').dataset.key = JSON.stringify(history);
    $('history').innerHTML = history
      .map(
        (h) =>
          '<details><summary><b>' +
          escapeHtml(h.answer) +
          '</b>' +
          escapeHtml(h.question) +
          '</summary>' +
          (h.photo
            ? '<img alt="Specimen" src="/photos/' +
              h.photo +
              '" loading="lazy">'
            : '') +
          '<p>' +
          escapeHtml(
            h.attempts
              .map(
                (a) =>
                  a.name +
                  ' · ' +
                  (a.value || 'No answer') +
                  ' (' +
                  a.points +
                  ')',
              )
              .join(' / ') || h.result,
          ) +
          '</p>' +
          source(h) +
          '</details>',
      )
      .join('');
  }
}
const events = new EventSource('/stream?room=' + slug);
events.addEventListener('state', (ev) => {
  const prev = state;
  state = JSON.parse(ev.data);
  if (state.played && state.played !== prev?.played) {
    document.cookie =
      'strataPlayed=' +
      state.played +
      '; Path=/; SameSite=Lax; Max-Age=31536000' +
      (location.protocol === 'https:' ? '; Secure' : '');
  }
  if (prev?.phase !== 'result' && state.phase === 'result' && prev)
    tone(state.history[0].result === 'correct' ? 850 : 255);
  if (state.guessing && !prev?.guessing) {
    $('answer').value = '';
    if (modal.open) modal.close();
  }
  connected = true;
  set('connection', '');
  paint();
});
events.addEventListener('frame', (ev) => {
  const frame = JSON.parse(ev.data);
  if (state?.serial === frame.serial && state.phase === frame.phase)
    paintFrame(frame);
});
events.onerror = () => {
  connected = false;
  set('connection', 'Reconnecting…');
};
function primary() {
  if (!state || modal.open) return;
  if (state.phase === 'ready' || state.phase === 'result') {
    if (state.host && state.counts[state.topic]) act('next');
  } else if (state.phase === 'paused' && state.host) act('pause');
  else if (state.canBuzz) act('buzz');
}
function advance() {
  if (!state?.host) return;
  if (['ready', 'result'].includes(state.phase)) {
    if (state.counts[state.topic]) act('next');
  } else if (['read', 'paused'].includes(state.phase)) act('skip');
}
$('start').onclick = primary;
$('buzz').onclick = () => act('buzz');
$('next').onclick = advance;
$('guess').onsubmit = (e) => {
  e.preventDefault();
  if (state.guessing) act('submit', $('answer').value);
};
$('pause').onclick = () => act('pause');
function closeChat() {
  show('chatForm', false);
  $('chatInput').value = '';
}
function toggleChat() {
  if (state?.guessing) return;
  if (!$('chatForm').hidden) return closeChat();
  if (!$('chatOn').checked) $('chatOn').click();
  if ($('focus').checked) $('focus').click();
  show('chatForm', true);
  $('chatInput').focus();
}
$('chat').onclick = toggleChat;
$('cancelChat').onclick = closeChat;
$('chatForm').onsubmit = (e) => {
  e.preventDefault();
  const value = $('chatInput').value.trim();
  if (value) act('chat', value);
  closeChat();
};
const rename = () => {
  const mine = state?.roster.find((p) => p.me);
  if (!mine) return;
  const value = $('username').value.trim();
  if (value && value !== mine.name) act('name', value);
  else $('username').value = mine.name;
};
$('username').onchange = rename;
$('username').onkeydown = (e) => {
  if (e.key === 'Escape')
    $('username').value = state.roster.find((p) => p.me).name;
  if (e.key === 'Enter' || e.key === 'Escape') {
    $('username').blur();
    e.preventDefault();
  }
};
document.addEventListener('keydown', (e) => {
  if (
    modal.open &&
    modal.classList.contains('photo') &&
    e.code === 'Space' &&
    state?.canBuzz
  ) {
    e.preventDefault();
    modal.close();
    act('buzz');
    return;
  }
  if (modal.open || e.ctrlKey || e.metaKey || e.altKey || !state) return;
  if (e.key === 'Escape' && !$('chatForm').hidden) {
    closeChat();
    return;
  }
  if (e.target.matches('input:not([type=range]),textarea,select')) return;
  if (e.key === 'Enter' && e.target.closest('button,summary,a')) return;
  if (
    [
      'Space',
      'Slash',
      'Enter',
      'KeyJ',
      'KeyP',
      'KeyN',
      'KeyS',
      'KeyR',
      'KeyC',
    ].includes(e.code)
  )
    e.preventDefault();
  if (e.repeat) return;
  if (e.code === 'Space') primary();
  else if (e.code === 'Slash' || e.code === 'Enter' || e.code === 'KeyC')
    toggleChat();
  else if (['KeyJ', 'KeyN', 'KeyS'].includes(e.code)) advance();
  else if (['KeyP', 'KeyR'].includes(e.code) && state.host) act('pause');
});
for (const [id, action] of [
  ['topics', 'topic'],
  ['tests', 'test'],
])
  $(id).onchange = (e) => {
    act(action, e.target.value);
    e.target.blur();
  };
$('speed').oninput = (e) => set('rate', e.target.value + ' wpm');
$('speed').onchange = (e) => act('speed', e.target.value);
for (const [id, key] of [
  ['sounds', 'strataSound'],
  ['dark', 'strataDark'],
  ['focus', 'strataFocus'],
  ['chatOn', 'strataChat'],
]) {
  const el = $(id);
  el.checked = localStorage[key] ? localStorage[key] === 'on' : id === 'chatOn';
  const apply = () => {
    if (id === 'focus' || id === 'dark')
      document.documentElement.classList.toggle(id, el.checked);
    if (id === 'chatOn') {
      show('chatLog', el.checked);
      show('chat', el.checked);
      if (!el.checked) closeChat();
    }
  };
  el.onchange = () => {
    localStorage[key] = el.checked ? 'on' : 'off';
    apply();
    if (id === 'sounds') tone();
    el.blur();
  };
  apply();
}
function pop(title, html, photo = false) {
  modal.className = photo ? 'photo' : '';
  $('content').innerHTML = (title ? '<h2>' + title + '</h2>' : '') + html;
  modal.showModal();
}
$('close').onclick = () => modal.close();
modal.onclick = (e) => {
  if (e.target === modal) modal.close();
};
modal.onclose = () => {
  if (state?.guessing) $('answer').focus();
};
$('inspect').onclick = () =>
  pop(
    '',
    '<img alt="Enlarged specimen" src="' + $('specimen').src + '">',
    true,
  );
$('share').onclick = async () => {
  try {
    await navigator.clipboard.writeText(location.href);
    toast('Room link copied');
  } catch {
    pop('Room link', '<input aria-label="Room link" readonly id="copy">');
    $('copy').value = location.href;
    $('copy').select();
  }
};
$('room').onclick = () => {
  pop(
    'New or existing room',
    '<p>Open the same room in another browser to play together. Anyone with the room link can play and see recent answers. Use a nickname.</p><form id="join"><input aria-label="Room name" id="place" pattern="[a-z0-9][a-z0-9_\\-]{0,39}" required maxlength="40" placeholder="Room name"><button class="primary">Join</button></form><p class="small muted">Use lowercase letters, numbers, underscores or hyphens.</p>',
  );
  $('place').value =
    'rocks-' + crypto.getRandomValues(new Uint32Array(2)).join('').slice(0, 12);
  $('place').select();
  $('join').onsubmit = (e) => {
    e.preventDefault();
    const room = $('place').value;
    if (['stream', 'action', 'healthz'].includes(room))
      return toast('Choose another room name');
    location.href = '/' + room;
  };
};
$('help').onclick = () =>
  pop(
    'Protobowl',
    '<p>Independent Rocks &amp; Minerals practice for Science Olympiad, based on the <a href="https://github.com/silverducky/protobowl/tree/codex/rocks-and-minerals" target="_blank" rel="noopener">Protobowl fork</a>.</p><p>Select a test or category and press <b>Space</b> to start. The prompt appears word by word. Click a specimen to enlarge it.</p><p>Press <b>Space</b> to buzz, type a short answer and press <b>Enter</b> within 12 seconds. Correct answers earn 10 points. A miss costs 5 points and lets other players buzz.</p><p>Use <b>P</b> to pause or resume and <b>J</b> to skip or advance. Press <b>/</b> to chat in this room. The first player controls pacing. Use a different browser profile for each player.</p><p>Change tests or categories between questions. Each question is used once. Skips count too. Played questions are remembered in this browser. Room scores and recent answers can reset after inactivity.</p>',
  );
$('bankInfo').onclick = () =>
  pop(
    'SciOly Test Bank',
    '<p>Rocks and Minerals questions adapted from Science Olympiad practice tests. Season labels follow the SciOly Test Bank. Different questions can share an answer.</p><div class="catalog">' +
      (state?.catalog || [])
        .map(
          (s) =>
            '<div class="row"><span>' +
            escapeHtml(s.name) +
            ' · ' +
            s.season +
            '</span><small>' +
            s.quantity +
            '</small></div>',
        )
        .join('') +
      '</div><p class="small muted">An independent practice game inspired by <a href="https://github.com/neotenic/protobowl" target="_blank" rel="noopener">Protobowl</a>. Test and specimen photo credits belong to their original creators.</p>',
  );
$('reset').onclick = () => {
  pop(
    'Reset practice?',
    '<p>This clears this room’s history and scores, and your personal played list across rooms. Previously seen questions will be eligible again.</p><button class="primary" id="confirm">Reset practice</button>',
  );
  $('confirm').onclick = () => {
    act('reset', 'confirm');
    modal.close();
  };
};
