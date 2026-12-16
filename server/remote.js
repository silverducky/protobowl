'use strict';
// Question-only extension. Delegates unrelated callbacks to the local host
// module when present. The host passes filters but no room or user identifier.
const fs = require('node:fs');
const path = require('node:path');
const { randomInt } = require('node:crypto');
const questions = fs
  .readFileSync(path.join(__dirname, 'rocks.jsonl'), 'utf8')
  .split(/\r?\n/)
  .filter(Boolean)
  .map((line) => JSON.parse(line));
const categories = Array.from(new Set(questions.map((q) => q.category)));
const indexed = new Map(questions.map((q) => [q.qid, q]));
const clean = (s) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');
if (
  !questions.length ||
  indexed.size !== questions.length ||
  new Set(questions.map((q) => clean(q.question))).size !== questions.length ||
  questions.some(
    (q) =>
      !q.qid ||
      !q.question ||
      !q.answer ||
      q.type !== 'qb' ||
      q.round !== 'Rocks and Minerals',
  )
)
  throw Error('Invalid or repeated question in rocks.jsonl');

function openBank(historyFile, previous = []) {
  const seen = new Set(previous);
  if (historyFile && fs.existsSync(historyFile)) {
    const lines = fs.readFileSync(historyFile, 'utf8').split(/\r?\n/);
    for (const line of lines) if (line) seen.add(line);
  }
  function available(category) {
    return questions.filter(
      (q) => !seen.has(q.sourceId) && (!category || category === q.category),
    );
  }
  function groups(type, difficulty, category) {
    // The original site's preset rooms pass their original difficulty and subject.
    if (['MS', 'HS', 'College', 'Any'].includes(difficulty)) difficulty = '';
    if (
      [
        'Science',
        'Literature',
        'History',
        'Trash',
        'Fine Arts',
        'Philosophy',
      ].includes(category)
    )
      category = '';
    if ((type && type !== 'qb') || (difficulty && difficulty !== 'SciOly'))
      return [];
    if (!category || category === 'Everything')
      return [{ weight: 1, pool: available() }];
    if (typeof category === 'string')
      return [{ weight: 1, pool: available(category) }];
    return categories
      .map((name) => ({
        weight: Number(category[name]),
        pool: available(name),
      }))
      .filter(
        (g) => Number.isFinite(g.weight) && g.weight > 0 && g.pool.length,
      );
  }
  function copy(q) {
    if (!q) return null;
    const { sourceId, specimen, tags, ...fields } = q;
    return { ...fields, tags: tags.slice() };
  }
  return {
    initialize_remote(cb) {
      cb?.();
    },
    ready(cb) {
      cb();
    },
    get_types() {
      return ['qb'];
    },
    get_difficulties() {
      return ['SciOly'];
    },
    get_categories() {
      return categories.slice();
    },
    get_parameters(type, difficulty, cb) {
      cb(['SciOly'], categories.slice());
    },
    count_questions(type, difficulty, category, cb) {
      cb(
        groups(type, difficulty, category).reduce(
          (n, g) => n + g.pool.length,
          0,
        ),
      );
    },
    get_by_id(id, cb) {
      cb(copy(indexed.get(id)));
    },
    get_question(type, difficulty, category, cb) {
      const options = groups(type, difficulty, category).filter(
        (g) => g.pool.length,
      );
      if (!options.length) return cb(null);
      let ticket = Math.random() * options.reduce((n, g) => n + g.weight, 0);
      const selected =
        options.find((g) => (ticket -= g.weight) < 0) || options.at(-1);
      const q = selected.pool[randomInt(selected.pool.length)];
      if (historyFile) {
        fs.mkdirSync(path.dirname(historyFile), {
          recursive: true,
          mode: 0o700,
        });
        fs.appendFileSync(historyFile, q.sourceId + '\n', { mode: 0o600 });
      }
      seen.add(q.sourceId);
      cb(copy(q));
    },
  };
}

// Reuse the optional account helpers only when the legacy host loads this extension.
const host =
  require.extensions['.coffee'] &&
  fs.existsSync(path.join(__dirname, 'local.coffee'))
    ? require('./local')
    : {};
const history =
  process.env.ROCKS_HISTORY ||
  path.join(__dirname, '../rocks/.state/protobowl.seen');

module.exports = {
  ...host,
  ...openBank(history),
  openBank,
  records: questions,
  log_seen() {},
  ModLog: class ModLog {
    save() {}
  },
  notifyBen() {},
};
