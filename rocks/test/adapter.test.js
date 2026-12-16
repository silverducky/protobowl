'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { openBank, records } = require('../../server/remote');
const { offlinePackage } = require('../export-offline');
const { bank } = require('../bank');
test('original question callbacks draw the full deck and stop without repeating', () => {
  const db = openBank(null);
  const ids = new Set();
  db.count_questions('qb', 'HS', 'Science', (n) =>
    assert.equal(n, bank.length),
  );
  db.count_questions('qb', 'SciOly', { 'Specimen ID': 1, Properties: 0 }, (n) =>
    assert.equal(n, 90),
  );
  db.get_parameters('qb', '', (diff, topics) => {
    assert.deepEqual(diff, ['SciOly']);
    assert.equal(topics.length, 8);
  });
  for (let i = 0; i < bank.length; i++) {
    db.get_question('qb', '', i < 90 ? { 'Specimen ID': 1 } : '', (q) => {
      assert.ok(q && q.answer && q.question);
      assert.equal(q.round, 'Rocks and Minerals');
      assert.ok(!ids.has(q.qid));
      if (i < 90) assert.equal(q.category, 'Specimen ID');
      ids.add(q.qid);
    });
  }
  assert.equal(ids.size, bank.length);
  db.get_question('qb', '', '', (q) => assert.equal(q, null));
  db.count_questions('qb', '', '', (n) => assert.equal(n, 0));
});
test('offline and live IDs cover exactly the same questions', () => {
  const data = JSON.parse(
    offlinePackage().slice('var QUESTION_DB = '.length, -2),
  );
  assert.equal(data.qb.length, bank.length);
  for (const [i, rec] of records.entries()) {
    assert.equal(rec.sourceId, bank[i].id);
    assert.equal(data.qb[i]._id.$oid, rec.qid);
    assert.equal(data.qb[i].question, rec.question);
    assert.equal(data.qb[i].answer, rec.answer);
    assert.doesNotMatch(
      rec.question,
      /\b(pictured|shown here|in this (image|photo|picture)|see figure)\b/i,
    );
  }
  assert.equal(records.filter((r) => r.specimen).length, 90);
  assert.doesNotMatch(
    JSON.stringify(data),
    /drive\.google|docs\.google|\/Users\//,
  );
});
