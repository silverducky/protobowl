// The upstream Jade page, LESS, Bootstrap, render.coffee and action-mode bindings
// run together. The room service supplies timed, already-revealed words over SSE.
const slug = location.pathname.slice(1);
const query = '?room=' + encodeURIComponent(slug);
const savedRoom = slug === 'bookmarks';
let state,
  me,
  stream,
  online = false,
  pendingBuzz = false;
const connected = () => online;
const sock = null;
const room = {
  name: slug,
  users: {},
  serverTime: Date.now,
  time: () => room.clock,
  clock: 0,
  begin_time: 0,
  end_time: 0,
  answer_duration: 0,
  scoring: { interrupt: true },
  active_count: () => Object.keys(room.users).length,
};
// The room host owns pacing. There is no public-room discovery or election.
render_lock = () => {};
check_alone = () => {};
const storage = {
  get(key, fallback) {
    try {
      return JSON.parse(localStorage.getItem(key) ?? 'null') ?? fallback;
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {}
  },
};
const prefs = {
  sounds: storage.get('strataSound', false),
  noir: storage.get('strataDark', false),
  distraction: storage.get('strataFocus', false),
  typing: storage.get('strataChat', true),
  movingwindow: storage.get('rocksWindow', false),
  timer_hide: storage.get('rocksTimer', false),
};
const ding = new Audio('/sound/ding.wav');
const status = $('<div class="alert alert-info rock-status" role="status">')
  .hide()
  .insertAfter('.buttonbar');
let statusTimeout;
function notice(text) {
  status.text(text).show();
  clearTimeout(statusTimeout);
  statusTimeout = setTimeout(() => status.hide(), 4500);
}
async function send(action, value = '') {
  if (!online || !state) return;
  try {
    const result = await fetch('/action' + query, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action,
        value: String(value),
        serial: state.serial,
      }),
    });
    if (!result.ok) throw Error();
  } catch {
    pendingBuzz = false;
    if (action === 'buzz' || action === 'submit') setActionMode('');
    notice('Could not reach the room. Please try again.');
  }
}
function roster() {
  const now = Date.now();
  room.users = {};
  for (const player of state.roster) {
    const user = {
      ...player,
      prefs: player.me ? prefs : {},
      created: now,
      last_session: now,
      last_action: now,
      team: '',
      authorized: (level) => !level,
      active: () => true,
      online: () => true,
      score: () => player.points,
      metrics: () => ({
        correct: player.right,
        wrong: player.wrong,
        interrupts: player.wrong,
        guesses: player.right + player.wrong,
        early: 0,
      }),
      earlyseen: 0,
      history: player.history || [],
    };
    room.users[user.id] = user;
    if (player.me) me = user;
  }
  if (!$('#username').is(':focus')) $('#username').val(me.name);
  $('#username').prop('disabled', false);
  renderUsers();
}
function refreshPreferences() {
  $('body')
    .toggleClass('noir', !!prefs.noir)
    .toggleClass('distraction', !!prefs.distraction)
    .toggleClass('hide-chat', !prefs.typing || !!prefs.distraction);
  $('.timer-widget').data('hidden', !!prefs.timer_hide);
  $('.timer, .progress').toggle(!prefs.timer_hide);
  $('.expand-timer').toggle(!!prefs.timer_hide);
  if (me) renderUsers();
}
for (const [selector, key, storeKey] of [
  ['.sounds', 'sounds', 'strataSound'],
  ['.dorkmode', 'noir', 'strataDark'],
  ['.adhd', 'distraction', 'strataFocus'],
  ['.livechat', 'typing', 'strataChat'],
  ['.movingwindow', 'movingwindow', 'rocksWindow'],
]) {
  $(selector)
    .prop('checked', !!prefs[key])
    .change(function () {
      prefs[key] = key === 'movingwindow' && this.checked ? 50 : this.checked;
      storage.set(storeKey, prefs[key]);
      refreshPreferences();
    });
}
$('.timer-widget').click(() => {
  prefs.timer_hide = !prefs.timer_hide;
  storage.set('rocksTimer', prefs.timer_hide);
  refreshPreferences();
});
$('.leaderboard tbody').on('click', 'tr', function (e) {
  const user = $(this).data('entity');
  if (!user) return;
  e.stopPropagation();
  $('.leaderboard tbody tr').not(this).popover('destroy');
  $(this)
    .popover({
      html: true,
      trigger: 'manual',
      placement: mobileLayout() ? 'bottom' : 'left',
      content: () => createStatSheet(user, true)[0].outerHTML,
    })
    .popover('toggle');
});
function settings() {
  const disabled = !state.host || !!state.current;
  $('.settings').show();
  $('.reset-score').toggle(!state.current && me.right + me.wrong > 0);
  $('.globalsettings select, .globalsettings input').disable(disabled);
  $('.speed')
    .val(state.speed)
    .attr('title', state.speed + ' wpm');
  const categories = $('.categories').empty();
  for (const [name, left] of Object.entries(state.counts))
    categories.append(
      new Option(
        (name === 'All topics' ? 'Everything' : name) + ' (' + left + ')',
        name,
      ),
    );
  categories.val(state.topic);
  const tests = $('.difficulties').empty().append(new Option('All', ''));
  for (const t of state.catalog)
    tests.append(
      new Option(t.season + ' ' + t.name + ' (' + t.left + ')', t.id),
    );
  tests
    .val(state.test)
    .attr(
      'title',
      state.test ? tests.find(':selected').text() : 'All 31 tests',
    );
  $('.multibuzz').prop('checked', state.multiBuzz);
  $('.allowskip').prop('checked', state.allowSkip);
  $('.allowpause').prop('checked', state.allowPause);
  $('#remaining').text(state.remaining + ' / ' + state.total + ' left');
  $('#reset').toggle(
    !state.current &&
      state.roster.length === 1 &&
      state.host &&
      state.remaining < state.total,
  );
  const canStart = state.counts[state.topic] > 0;
  $('#start')
    .disable(!state.host || !canStart)
    .text(
      !state.host
        ? 'Waiting for host'
        : canStart
          ? 'Start the Question'
          : 'No questions left',
    );
  if (canStart) status.hide();
  if (!canStart && !state.current)
    notice(
      state.remaining
        ? 'No questions left for this selection. Choose another category or test.'
        : 'All questions played. Reset Practice in Settings to start again.',
    );
  $(window).resize();
}
$('.categories').change(function () {
  send('topic', this.value);
  this.blur();
});
$('.difficulties').change(function () {
  send('test', this.value);
  this.blur();
});
$('.speed')
  .on('input', function () {
    this.title = this.value + ' wpm';
  })
  .change(function () {
    send('speed', this.value);
    this.blur();
  });
for (const [sel, key] of [
  ['.allowskip', 'allowSkip'],
  ['.allowpause', 'allowPause'],
  ['.multibuzz', 'multiBuzz'],
])
  $(sel).change(function () {
    send(key, this.checked);
    this.blur();
  });
$('#username')
  .attr('maxlength', 22)
  .on('change', function () {
    if (this.value.trim()) send('name', this.value);
    else this.value = me.name;
  })
  .keydown(function (e) {
    if (e.key === 'Enter') this.blur();
  });
$('.generate-name').click(() =>
  $('#username')
    .val(
      ['Mica', 'Jade', 'Beryl', 'Flint', 'Opal', 'Onyx'][
        Math.floor(Math.random() * 6)
      ] +
        ' ' +
        Math.floor(Math.random() * 100),
    )
    .change(),
);
$('#reset').click((e) => {
  e.preventDefault();
  if (confirm('Clear your played questions, scores and history for this room?'))
    send('reset', 'confirm');
});
$('.reset-score button').click(() => {
  if (confirm('Reset your score and keep your played questions?'))
    send('resetScore');
});
// A room is created by the first player to open its stream. Reusing its URL
// joins that same room without overwriting anyone's score or question history.
const dialog = $('#room-dialog');
const roomInput = $('#room-input');
const systemNames = new Set(['action', 'stream', 'healthz', 'bookmarks']);
let randomName, opener;
function roomChoice() {
  let name = roomInput.val().trim();
  if (!name) return { name: randomName, generated: true };
  if (/^https?:\/\//i.test(name) || name.startsWith('/')) {
    try {
      const link = new URL(name, location.origin);
      const legacyRoom =
        location.origin === 'https://rockbowl.onrender.com' &&
        link.origin === 'https://scioly-rocks-quiz.onrender.com';
      if (
        (link.origin !== location.origin && !legacyRoom) ||
        link.username ||
        link.password
      )
        throw Error();
      name = decodeURIComponent(link.pathname.slice(1).replace(/\/$/, ''));
    } catch {
      return { error: 'Use a room link from this site.' };
    }
  }
  name = name.trim().toLowerCase().replace(/\s+/g, '-');
  if (name.length > 40)
    return { error: 'Choose a name up to 40 characters long.' };
  if (!/^[a-z0-9][a-z0-9_-]*$/.test(name))
    return {
      error:
        'Start with a letter or number. Use letters, numbers, spaces, hyphens or underscores.',
    };
  if (systemNames.has(name))
    return { error: 'That name is reserved. Try another.' };
  if (name === slug) return { error: 'You’re already in this room.' };
  return { name };
}
function previewRoom() {
  const choice = roomChoice();
  $('#open-room')
    .prop('disabled', !!choice.error)
    .text(choice.generated ? 'Create Room' : 'Create or Join');
  roomInput.attr('aria-invalid', String(!!choice.error));
  $('#room-preview')
    .toggleClass('text-error', !!choice.error)
    .text(choice.error || location.origin + '/' + choice.name);
  return choice;
}
$('.new-room').on('click', function (event) {
  event.preventDefault();
  opener = this;
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  randomName =
    'rocks-' +
    Array.from(bytes, (n) => n.toString(16).padStart(2, '0')).join('');
  roomInput.val('');
  previewRoom();
  dialog.modal('show');
  roomInput.focus();
});
dialog.on('hidden', () => opener?.focus());
roomInput.on('input', previewRoom);
$('#room-form').submit((event) => {
  event.preventDefault();
  const choice = previewRoom();
  if (choice.error) {
    roomInput.focus();
    return;
  }
  $('#open-room').prop('disabled', true);
  try {
    sessionStorage.setItem('openedRockRoom', choice.name);
  } catch {}
  location.assign('/' + choice.name);
});
try {
  if (sessionStorage.getItem('openedRockRoom') === slug) {
    sessionStorage.removeItem('openedRockRoom');
    $('#room-invite').show();
  }
} catch {}
if (savedRoom) $('.copy-room').parent('li').hide();
$('.copy-room').click(async (e) => {
  e.preventDefault();
  const url = location.origin + '/' + slug;
  try {
    await navigator.clipboard.writeText(url);
    const button = $('#room-invite:visible .copy-room');
    if (button.length) {
      button.text('Link copied!');
      setTimeout(() => button.text('Copy Room Link'), 2000);
    } else notice('Room link copied.');
  } catch {
    prompt('Copy this room link', url);
  }
});

// The original bookmark stars store only revealed question records on this device.
const saved = new Map(
  storage
    .get('rocksBookmarks', [])
    .filter((row) => Array.isArray(row) && row.length === 2),
);
function stars() {
  $('.bundle').each(function () {
    const id = $(this).data('rockId');
    $(this)
      .toggleClass('bookmarked', saved.has(id))
      .find('.bookmark')
      .toggleClass('icon-star', saved.has(id))
      .toggleClass('icon-star-empty', !saved.has(id));
  });
}
function find_question(id, cb) {
  cb({ bookmarked: saved.has(id) ? 1 : 0 });
}
function set_bookmark(id, on) {
  $('.bookmark:focus').blur();
  const item = state?.history.find((q) => q.id === id);
  if (on && !item) {
    notice('You can bookmark this question when the answer appears.');
    return;
  }
  if (on) saved.set(id, { ...item, attempts: [] });
  else saved.delete(id);
  storage.set('rocksBookmarks', Array.from(saved));
  stars();
  if (savedRoom) showSaved();
}
function metadata(q) {
  return {
    year: q.source.season,
    tournament: q.source.name,
    difficulty: 'SciOly',
    category: q.category,
    tags: ['Item ' + q.ref],
  };
}
function photo(bundle, file) {
  if (!file || bundle.find('.rock-specimen').length) return;
  const pic = $(
    '<img class="rock-specimen" tabindex="0" role="button" alt="Specimen for identification" title="Click to enlarge">',
  )
    .attr('src', '/photos/' + encodeURIComponent(file))
    .on('click', function () {
      $(this).toggleClass('enlarged');
    })
    .keydown(function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        this.click();
      }
    });
  pic.prependTo(bundle.find('.readout .well'));
}
function attempts(bundle, items, buzzer) {
  const area = bundle.find('.annotations');
  area.find('.guess').remove();
  for (const a of [...items, ...(buzzer ? [{ name: buzzer }] : [])]) {
    const line = $('<p class="guess">')
      .append('<span class="label label-important">Buzz</span> ')
      .append($('<span class="username">').text(a.name))
      .append(' ')
      .append($('<span class="comment">').text(a.value ?? '…'));
    if (a.points != null)
      line.append(' ').append(
        $('<span class="label ruling">')
          .addClass(a.points > 0 ? 'label-success' : 'label-warning')
          .text(a.points > 0 ? 'Correct' : 'Wrong'),
      );
    line.prependTo(area);
  }
}
function questionText(bundle, text, items = []) {
  const well = bundle.find('.readout .well');
  if (well.data('value') === text && well.data('marks') === items.length)
    return;
  well.data('value', text).data('marks', items.length);
  const img = well.find('img').detach();
  well.empty().append(img);
  const words = text.split(' ');
  words.forEach((word, i) => {
    well.append(document.createTextNode((i ? ' ' : '') + word));
    if (items.some((a) => Math.min(a.word, words.length - 1) === i))
      well.append(
        ' <span class="inline-icon"><i class="label icon-white icon-bell label-important"></i></span>',
      );
  });
}
function completed(q) {
  const bundle = create_bundle({
    ...metadata(q),
    qid: q.id,
    question: q.question,
    answer: q.answer,
  });
  bundle.data('rockId', q.id).addClass('revealed');
  questionText(bundle, q.question, q.attempts);
  photo(bundle, q.photo);
  attempts(bundle, q.attempts);
  return bundle;
}
function showSaved() {
  const query = $('#whale input').val().toLowerCase().trim();
  const list = $('#bookmarks').empty();
  let count = 0;
  for (const q of Array.from(saved.values()).reverse()) {
    if (
      ![q.question, q.answer, q.category, q.source.name]
        .join(' ')
        .toLowerCase()
        .includes(query)
    )
      continue;
    const b = completed(q);
    b.find('.readout').toggle(!count);
    list.append(b);
    count++;
  }
  $('#whale .status').text(count + ' saved questions');
  if (!count)
    list.append(
      $('<div class="well">').text(
        query
          ? 'No matches.'
          : 'Use the star on a completed question to save it here.',
      ),
    );
  update_visibility();
  stars();
}
let displayed = -1,
  lastChat = 0;
function renderRoom() {
  if (state.current) $('#room-invite').hide();
  const latest = state.history[0];
  if (state.phase === 'ready' || (!state.current && !latest)) {
    if (displayed !== state.serial) {
      $('#history .bundle').remove();
      $('#history').append(
        '<div class="bundle active"><div class="sticky"></div><div class="annotations"></div></div>',
      );
      if (!$('.start-page').length)
        $('#history').prepend(
          '<div class="start-page"><div class="well"><button id="start" class="btn btn-success btn-large">Start the Question</button></div></div>',
        );
      if (!latest) lastChat = 0;
    }
  } else {
    $('.start-page').remove();
    if (displayed < 0) {
      $('#history').empty();
      for (const h of state.history.slice(
        state.current ? 0 : 1,
        mobileLayout() ? 3 : 15,
      )) {
        const b = completed(h);
        b.find('.readout').hide();
        $('#history').append(b);
      }
    }
    if (state.current) {
      if (
        displayed !== state.serial ||
        !$('#history .bundle.active .well').length
      ) {
        room.question = state.prompt;
        room.generated_time = Date.now();
        room.qid = 'live-' + state.serial;
        room.info = metadata({ ...state.current, category: state.category });
        room.answer = '';
        changeQuestion();
      }
      const b = $('#history .bundle.active');
      photo(b, state.photo);
      attempts(b, state.current.attempts, state.buzzer);
      questionText(b, state.prompt, state.current.attempts);
    } else if ($('#history .bundle.active').data('rockId') !== latest.id) {
      const b = completed(latest).addClass('active');
      const active = $('#history .bundle.active');
      if (active.length) {
        active.find('.annotations .chat').appendTo(b.find('.annotations'));
        active.replaceWith(b);
      } else $('#history').prepend(b);
    }
    update_visibility();
    stars();
  }
  displayed = state.serial;
  for (const message of state.chat.slice().reverse()) {
    if (message.seq <= lastChat) continue;
    lastChat = message.seq;
    $('<p class="chat">')
      .append($('<span class="username author">').text(message.name))
      .append(' ')
      .append($('<span class="comment">').text(message.value))
      .prependTo('#history .bundle:first .annotations');
  }
  $('#history .chat').slice(30).remove();
}
function frame(data) {
  if (data.serial !== state.serial || data.phase !== state.phase) return;
  Object.assign(state, data);
  const a = state.current;
  const guessing = state.phase === 'answer';
  room.time_freeze = guessing || state.phase === 'paused';
  room.no_pause = state.watching || !state.allowPause;
  room.no_skip = state.watching || !state.allowSkip;
  room.begin_time = a ? 1 : 0;
  room.end_time = a ? a.duration + 1 : 0;
  room.clock = a ? Math.max(1, state.elapsed + 1) : 1;
  room.answer_duration = a ? a.grace : 0;
  room.attempt = guessing
    ? { duration: 12000, realTime: Date.now() - (12000 - state.tenths * 100) }
    : null;
  if (a) questionText($('#history .bundle.active'), state.prompt, a.attempts);
  renderTimer();
  $('.buzzbtn').disable(!state.canBuzz || pendingBuzz || !online);
  $('.pausebtn').disable(!a || state.watching || !state.allowPause || guessing);
  $('.nextbtn').disable(!state.host || !!a || !state.counts[state.topic]);
  if (!a) {
    $('.primary-bar,.aux-bar').css('width', '0%');
    $('.label.finished').toggle(state.phase === 'result');
  }
}
function receive(ev) {
  const previous = state;
  state = JSON.parse(ev.data);
  online = true;
  $('#slow,.offline-badge').hide();
  $('#cachestatus').text('Connected');
  if (state.played !== previous?.played)
    document.cookie =
      'strataPlayed=' +
      state.played +
      '; Path=/; SameSite=Lax; Max-Age=31536000' +
      (location.protocol === 'https:' ? '; Secure' : '');
  roster();
  renderRoom();
  settings();
  pendingBuzz = false;
  if (state.guessing) {
    if (!previous?.guessing && prefs.sounds) ding.play().catch(() => {});
    if (actionMode !== 'guess') openInput('guess');
  } else if (actionMode === 'guess') setActionMode('');
  frame(state);
}
function openInput(mode) {
  setActionMode(mode);
  const input = $('.' + mode + '_input')
    .val('')
    .focus();
  if (mobileLayout())
    setTimeout(() => {
      if (actionMode === mode) input.focus();
    }, 90);
}
function advance() {
  if (!state || !online || state.watching) return;
  if (state.current) {
    if (state.allowSkip && state.phase !== 'answer') send('skip');
  } else if (!state.host) return;
  else if (state.counts[state.topic]) send('next');
  else notice('No questions left. Change filters or reset practice.');
}
$('#history').on('click', '#start', advance);
$('.skipbtn, .nextbtn').click(advance);
$('.buzzbtn').click(() => {
  if (state?.canBuzz && !pendingBuzz && online) {
    pendingBuzz = true;
    openInput('guess');
    send('buzz');
  }
});
$('.pausebtn').click(() => send('pause'));
$('.chatbtn').click(() => {
  if (prefs.distraction)
    return notice('Turn off distraction free mode to use chat.');
  if (online && !state.guessing) openInput('chat');
});
$('.guess_form,.chat_form').submit(function (e) {
  e.preventDefault();
  const value = $(this).find('input').val().trim();
  if (actionMode === 'guess') send('submit', value);
  else if (actionMode === 'chat' && value) send('chat', value);
  setActionMode('');
});
$('.textbar-submit').click(function () {
  $(this).closest('form').submit();
});
$(document).keydown((e) => {
  if (e.key === 'Escape' && actionMode === 'chat') {
    setActionMode('');
    return;
  }
  if (
    !online ||
    e.target.closest('input,textarea,select,[contenteditable]') ||
    (['Enter', ' '].includes(e.key) &&
      e.target.closest('a,button:not([tabindex="-1"])')) ||
    actionMode ||
    e.metaKey ||
    e.altKey ||
    e.ctrlKey ||
    e.repeat ||
    $('.modal.in').length
  )
    return;
  const key = e.key.toLowerCase();
  if (
    ![' ', 'j', 'n', 's', 'p', 'r', '/', 'enter', 'c', 'b', 'k'].includes(key)
  )
    return;
  e.preventDefault();
  if (key === ' ') state.current ? $('.buzzbtn').first().click() : advance();
  else if (['j', 'n', 's'].includes(key)) advance();
  else if (['p', 'r'].includes(key)) $('.pausebtn').first().click();
  else if (key === 'b') $('.bundle.active .bookmark').click();
  else if (key === 'k') $('.bundle:not(.active):first .readout').slideToggle();
  else $('.chatbtn').first().click();
});
$('.room-name').text(slug).attr('title', slug);
$('.chat_input,.guess_input').attr({ autocomplete: 'off', maxlength: 100 });
$('#version').text(document.lastModified.split(' ')[0]);
refreshPreferences();
if (savedRoom) {
  $('.buttonbar,.mobile-actionbar,.sidebar,#history').hide();
  $('#whale')
    .show()
    .find('form')
    .submit((e) => e.preventDefault());
  $('#whale input').on('input', showSaved);
  showSaved();
} else {
  stream = new EventSource('/stream' + query);
  stream.addEventListener('state', receive);
  stream.addEventListener('frame', (ev) => {
    if (state) frame(JSON.parse(ev.data));
  });
  stream.onerror = () => {
    online = false;
    if (stream.readyState === EventSource.CLOSED) {
      $('#slow').text(
        'This room is unavailable. Reload to retry or choose New Room.',
      );
    }
    $('#slow,.offline-badge').show();
    $('#cachestatus').text(
      stream.readyState === EventSource.CLOSED
        ? 'Disconnected'
        : 'Reconnecting',
    );
    $('.actionbar button,.mobile-actionbar button,#start').disable(true);
  };
  async function latency() {
    const time = performance.now();
    try {
      const result = await fetch('/healthz', { cache: 'no-store' });
      if (result.ok) {
        const ms = Math.round(performance.now() - time);
        $('#latency').text(ms + ' ms');
        $('#sync_offset').text('Server timed');
      }
    } catch {}
  }
  latency();
}
