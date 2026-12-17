'use strict';
const { bank, byId, grade, topics, sources, available } = require('./bank');
const { randomInt, createHash } = require('node:crypto');
const { pack } = require('./progress');
// Keep the origin of every item explicit in the filter as well as the breadcrumb.
const collections = ['@tests', '@practice', '@protobowl'];
function collectionOf(source) {
  if (source.startsWith('pb')) return '@protobowl';
  if (source.startsWith('rb')) return '@practice';
  return '@tests';
}
function validSet(id) {
  return (
    typeof id === 'string' &&
    (id === '' || collections.includes(id) || Object.hasOwn(sources, id))
  );
}
function matchesSet(source, filter) {
  return !filter || source === filter || collectionOf(source) === filter;
}
function draw(seen, topic, test, history) {
  const pool = available(seen, topic).filter((q) => matchesSet(q.source, test));
  if (!pool.length) return null;
  // Space out related practice stations and answers without ever recycling a card.
  const recent = history
    .slice(0, 4)
    .map((h) => byId.get(h.id))
    .filter(Boolean);
  let q = pool[randomInt(pool.length)];
  for (let i = 0; i < 8 && pool.length > 1; i++) {
    if (
      !recent.some(
        (r) =>
          r.accepted[0] === q.accepted[0] ||
          (r.source === q.source &&
            collectionOf(r.source) === '@practice' &&
            (!test || test === '@practice')),
      )
    )
      break;
    q = pool[randomInt(pool.length)];
  }
  return q;
}
const names = [
  'Jade',
  'Flint',
  'Mica',
  'Beryl',
  'Onyx',
  'Opal',
  'Jasper',
  'Amber',
  'Pearl',
  'Jet',
];
// Do not expose the identity cookie as a public leaderboard or annotation ID.
const publicId = (id) =>
  'p' + createHash('sha256').update(id).digest('hex').slice(0, 16);
const stats = () => ({
  points: 0,
  right: 0,
  wrong: 0,
  history: [],
  streak: 0,
  streak_record: 0,
  negstreak: 0,
  negstreak_record: 0,
});
const rates = Array.from({ length: 541 }, (_, i) => 60 + i);
const catalog = Object.entries(sources)
  .map(([id, s]) => ({
    id,
    name: s.name,
    collection: collectionOf(id),
    practice: collectionOf(id) === '@practice',
    season: s.season,
    quantity: bank.filter((q) => q.source === id).length,
  }))
  .sort(
    (a, b) =>
      collections.indexOf(a.collection) - collections.indexOf(b.collection) ||
      b.season - a.season ||
      a.name.localeCompare(b.name),
  );
const guessTime = 12000,
  waitTime = 8000;
function cleanText(value) {
  return typeof value === 'string'
    ? value
        .replace(/[\x00-\x1F]/g, ' ')
        .trim()
        .slice(0, 100)
    : '';
}
function displayName(value) {
  return Array.from(cleanText(value)).slice(0, 22).join('');
}
function membership(state, id) {
  if (!state.players[id])
    state.players[id] = {
      name:
        names[parseInt(id.slice(0, 4), 16) % names.length] +
        ' ' +
        (parseInt(id.slice(4, 8), 16) % 100),
      seen: [],
    };
  return state.players[id];
}
class Game {
  constructor(storage, room, save = () => {}) {
    this.storage = storage;
    this.newRoom = storage.rooms[room] == null;
    this.data = storage.rooms[room] ??= {
      seen: [],
      scores: {},
      history: [],
      speed: 180,
      topic: topics[0],
      serial: 0,
    };
    this.save = save;
    this.chat = [];
    this.data.test ??= '';
    this.data.allowPause ??= true;
    this.data.allowSkip ??= true;
    this.data.multiBuzz ??= false;
    this.chatSequence = 0;
    this.online = new Set();
    this.phase = 'ready';
    this.attempts = [];
    this.participants = new Set();
  }
  join(id, remembered = [], settings = {}) {
    const returning = Object.hasOwn(this.storage.players, id);
    const player = membership(this.storage, id);
    if (!returning) {
      player.seen = remembered;
      player.name = displayName(settings.name) || player.name;
    }
    // An empty room may already have settings from an earlier session.
    if (this.newRoom) {
      this.newRoom = false;
      if (rates.includes(settings.speed)) this.data.speed = settings.speed;
      if (topics.includes(settings.topic)) this.data.topic = settings.topic;
      if (validSet(settings.test)) this.data.test = settings.test;
      for (const key of ['allowPause', 'allowSkip', 'multiBuzz'])
        if (typeof settings[key] === 'boolean') this.data[key] = settings[key];
    }
    this.data.scores[id] ??= stats();
    this.online.add(id);
    if (this.active && !player.seen.includes(this.q.id)) {
      this.participants.add(id);
      player.seen.push(this.q.id);
    }
    this.save();
  }
  leave(id) {
    this.online.delete(id);
    if (this.phase === 'answer' && this.buzzer === id)
      this.resolve(id, '', Date.now());
    if (this.phase === 'paused' && !this.online.has(this.pausedBy))
      this.resume(Date.now());
    if (
      this.phase === 'read' &&
      this.attempts.length &&
      ![...this.online].some((uid) => this.canBuzz(uid))
    )
      this.finish('missed');
  }
  get active() {
    return ['read', 'paused', 'answer'].includes(this.phase);
  }
  get host() {
    return this.online.values().next().value;
  }
  get excluded() {
    const seen = new Set(this.data.seen);
    for (const id of this.online)
      for (const qid of this.storage.players[id].seen) seen.add(qid);
    return seen;
  }
  counts(seen = this.excluded) {
    const result = Object.fromEntries(topics.map((t) => [t, 0]));
    for (const q of bank)
      if (!seen.has(q.id) && matchesSet(q.source, this.data.test)) {
        result[topics[0]]++;
        result[q.category]++;
      }
    return result;
  }
  next(now) {
    const q = draw(
      this.excluded,
      this.data.topic,
      this.data.test,
      this.data.history,
    );
    if (!q) return;
    this.q = q;
    this.data.serial++;
    this.data.seen.push(q.id);
    this.participants = new Set(this.online);
    for (const id of this.online) this.storage.players[id].seen.push(q.id);
    this.attempts = [];
    for (const player of this.online) {
      const score = this.data.scores[player];
      score.history ??= [];
      score.history.push(score.points);
      if (score.history.length > 50) score.history.shift();
    }
    this.words = q.question.split(' ');
    this.interval = 60000 / this.data.speed;
    this.duration =
      (this.words.length - 1) * this.interval + waitTime + (q.photo ? 4000 : 0);
    this.started = now;
    this.phase = 'read';
    this.buzzer = null;
    this.save();
  }
  finish(result) {
    this.phase = 'result';
    this.buzzer = null;
    this.data.history.unshift({
      id: this.q.id,
      result,
      attempts: this.attempts.map((a) => ({
        ...a,
        name: this.storage.players[a.id].name,
      })),
    });
    this.data.history.length = Math.min(25, this.data.history.length);
    this.save();
  }
  resume(now) {
    this.started += now - this.frozen;
    this.phase = 'read';
    this.buzzer = null;
  }
  canBuzz(id) {
    return (
      this.phase === 'read' &&
      this.participants.has(id) &&
      (this.data.multiBuzz || !this.attempts.some((a) => a.id === id))
    );
  }
  resolve(id, value, now) {
    const right = grade(this.q, value);
    const points = right ? 10 : -5;
    const score = this.data.scores[id];
    score.points += points;
    score[right ? 'right' : 'wrong']++;
    score.streak = right ? (score.streak || 0) + 1 : 0;
    score.negstreak = right ? 0 : (score.negstreak || 0) + 1;
    score.streak_record = Math.max(score.streak_record || 0, score.streak);
    score.negstreak_record = Math.max(
      score.negstreak_record || 0,
      score.negstreak,
    );
    this.attempts.push({
      id,
      value,
      points,
      word: Math.floor((this.frozen - this.started) / this.interval),
    });
    this.resume(now);
    if (right) this.finish('correct');
    else if (this.attempts.length >= 50) this.finish('missed');
    else if (![...this.online].some((uid) => this.canBuzz(uid)))
      this.finish('missed');
    else this.save();
  }
  tick(now) {
    if (this.phase === 'answer' && now >= this.frozen + guessTime)
      this.resolve(this.buzzer, '', now);
    if (this.phase === 'read' && now >= this.started + this.duration)
      this.finish('time');
  }
  act(id, msg, now = Date.now()) {
    if (!this.online.has(id)) return;
    this.tick(now);
    if (msg.action === 'name') {
      const name = displayName(msg.value);
      if (name) {
        this.storage.players[id].name = name;
        this.save();
      }
      return;
    }
    const value = cleanText(msg.value);
    if (msg.action === 'chat' && value) {
      this.chat.unshift({
        seq: ++this.chatSequence,
        name: this.storage.players[id].name,
        value,
        serial: this.data.serial,
      });
      this.chat.length = Math.min(this.chat.length, 30);
      return;
    }
    if (msg.serial !== this.data.serial) return;
    if (msg.action === 'resetScore' && !this.active) {
      this.data.scores[id] = stats();
      this.save();
      return;
    }
    if (this.canBuzz(id) && msg.action === 'buzz') {
      this.frozen = now;
      this.phase = 'answer';
      this.buzzer = id;
    } else if (
      msg.action === 'submit' &&
      this.phase === 'answer' &&
      this.buzzer === id
    ) {
      this.resolve(id, value, now);
    } else if (id === this.host || (this.active && this.participants.has(id))) {
      if (
        msg.action === 'pause' &&
        this.data.allowPause &&
        this.phase === 'read'
      ) {
        this.phase = 'paused';
        this.frozen = now;
        this.pausedBy = id;
      } else if (msg.action === 'pause' && this.phase === 'paused')
        this.resume(now);
      else if (
        msg.action === 'skip' &&
        this.data.allowSkip &&
        ['read', 'paused'].includes(this.phase)
      )
        this.finish('skipped');
      else if (!this.active) {
        if (msg.action === 'next') this.next(now);
        if (msg.action === 'nextAll') {
          const seen = this.excluded;
          if (
            this.counts(seen)[this.data.topic] === 0 &&
            bank.some((q) => !seen.has(q.id))
          ) {
            this.data.topic = topics[0];
            this.data.test = '';
            this.next(now);
          }
        }
        if (
          ['allowPause', 'allowSkip', 'multiBuzz'].includes(msg.action) &&
          ['true', 'false'].includes(value)
        )
          this.data[msg.action] = value === 'true';
        if (msg.action === 'test' && validSet(value)) this.data.test = value;
        if (msg.action === 'topic' && topics.includes(value))
          this.data.topic = value;
        if (msg.action === 'speed' && rates.includes(Number(value)))
          this.data.speed = Number(value);
        if (
          msg.action === 'reset' &&
          this.online.size === 1 &&
          value === 'confirm'
        ) {
          this.data.seen = [];
          this.data.history = [];
          this.data.scores = { [id]: stats() };
          this.data.topic = topics[0];
          this.data.test = '';
          this.chat = [];
          this.data.serial++;
          this.storage.players[id].seen = [];
          this.phase = 'ready';
          this.q = null;
          this.attempts = [];
        }
        this.save();
      }
    }
  }
  snapshot(id, now = Date.now()) {
    const player = (uid) => this.storage.players[uid].name;
    const roster = [...this.online]
      .map((uid) => ({
        name: player(uid),
        id: publicId(uid),
        seen: this.storage.players[uid].seen.length,
        me: uid === id,
        host: uid === this.host,
        ...this.data.scores[uid],
      }))
      .sort((a, b) => b.points - a.points);
    const seen = this.excluded;
    const leftByTest = Object.fromEntries(catalog.map((t) => [t.id, 0]));
    let remaining = 0;
    for (const q of bank)
      if (!seen.has(q.id)) {
        remaining++;
        if (this.data.topic === topics[0] || q.category === this.data.topic)
          leftByTest[q.source]++;
      }
    const view = {
      allowPause: this.data.allowPause,
      allowSkip: this.data.allowSkip,
      multiBuzz: this.data.multiBuzz,
      current: this.active
        ? {
            ref: this.q.ref,
            source: sources[this.q.source],
            duration: this.duration,
            grace: waitTime + (this.q.photo ? 4000 : 0),
            attempts: this.attempts.map((a) => ({
              name: player(a.id),
              value: a.value,
              points: a.points,
              word: a.word,
            })),
          }
        : null,
      test: this.data.test,
      remaining,
      played: pack(this.storage.players[id].seen),
      chat: this.chat,
      phase: this.phase,
      serial: this.data.serial,
      host: id === this.host,
      roster,
      topic: this.data.topic,
      speed: this.data.speed,
      number: this.data.seen.length,
      counts: this.counts(seen),
      total: bank.length,
      pictures: bank.filter((q) => q.photo).length,
      catalog: catalog.map((t) => ({ ...t, left: leftByTest[t.id] })),
      history: this.data.history
        .map((h) => {
          const q = byId.get(h.id);
          if (!q) return null;
          return {
            id: q.id,
            question: q.question,
            photo: q.photo,
            answer: q.answer,
            category: q.category,
            source: sources[q.source],
            ref: q.ref,
            result: h.result,
            attempts: h.attempts.map(
              ({ id: uid, name, value, points, word }) => ({
                word,
                me: id === uid,
                name,
                value,
                points,
              }),
            ),
          };
        })
        .filter(Boolean),
    };
    return { ...view, ...this.frame(id, now) };
  }
  frame(id, now) {
    if (!this.active) return {};
    const elapsed = (this.phase === 'read' ? now : this.frozen) - this.started;
    const length = Math.min(
      this.words.length,
      Math.max(1, 1 + Math.floor(elapsed / this.interval)),
    );
    const reading = this.phase !== 'answer';
    const remaining = reading
      ? this.duration - elapsed
      : this.frozen + guessTime - now;
    const watching = !this.participants.has(id);
    return {
      serial: this.data.serial,
      phase: this.phase,
      watching,
      canBuzz: this.canBuzz(id),
      category: this.q.category,
      elapsed: Math.max(0, elapsed),
      photo: watching ? null : this.q.photo,
      prompt: watching
        ? 'You’ve played this one. Join on the next question.'
        : this.words.slice(0, length).join(' '),
      complete: length === this.words.length,
      guessing: this.buzzer === id,
      buzzer: this.buzzer ? this.storage.players[this.buzzer].name : null,
      lastMiss: this.attempts.length
        ? this.storage.players[this.attempts.at(-1).id].name
        : null,
      tenths: Math.max(0, Math.ceil(remaining / 100)),
      seconds: Math.max(0, Math.ceil(remaining / 1000)),
      fraction: Math.max(0, remaining / (reading ? this.duration : guessTime)),
    };
  }
}
module.exports = { Game, rates };
