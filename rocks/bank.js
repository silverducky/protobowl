'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { records } = require('../server/remote');
const sources = Object.create(null);
const photoDirectory = process.env.ROCKS_PHOTOS
  ? path.resolve(process.env.ROCKS_PHOTOS)
  : path.join(__dirname, 'bank/photos');
const categories = [
  'Specimen ID',
  'Properties',
  'Chemistry',
  'Resources',
  'Igneous',
  'Sedimentary',
  'Metamorphic',
  'Processes',
];
const digest = (value) =>
  crypto.createHash('sha256').update(value).digest('hex');
function normalize(value) {
  return value
    .normalize('NFKD')
    .toLowerCase()
    .replace(/\p{M}/gu, '')
    .replace(/\b(?:the|a|an)\s+/g, '')
    .replace(/&/g, 'and')
    .replace(/[’']/g, '')
    .replace(/[^\p{L}\p{N}.]+/gu, '')
    .replace(/\.$/, '');
}
function grade(q, response) {
  if (
    /^[−-]\s*\d/.test(response.trim()) &&
    !q.variants.some((v) => /^[−-]/.test(v))
  )
    return false;
  const input = normalize(response);
  if (!input) return false;
  if (q.accepted.includes(input)) return true;
  // A single edit or adjacent swap for long names only. Never approximate quantities/formulas.
  if (!/^[a-z]{6,}$/.test(input)) return false;
  return q.accepted.some((key) => {
    if (!/^[a-z]{6,}$/.test(key) || Math.abs(key.length - input.length) > 1)
      return false;
    const [a, b] = key.length >= input.length ? [key, input] : [input, key];
    let i = 0;
    while (i < b.length && a[i] === b[i]) i++;
    if (a.length !== b.length) return a.slice(i + 1) === b.slice(i);
    return (
      a.slice(i + 1) === b.slice(i + 1) ||
      (a[i] === b[i + 1] &&
        a[i + 1] === b[i] &&
        a.slice(i + 2) === b.slice(i + 2))
    );
  });
}
function loadBank() {
  const questions = [],
    ids = new Set(),
    prompts = new Set(),
    pictures = new Set(),
    labels = new Set();
  for (const record of records) {
    const {
      sourceId: id,
      num: ref,
      category,
      tournament: name,
      year: season,
      specimen,
    } = record;
    const source = id.split('-')[0];
    const known = (sources[source] ??= { name, season });
    if (
      !ref ||
      !name ||
      !season ||
      known.name !== name ||
      known.season !== season ||
      !categories.includes(category)
    ) {
      throw Error('Invalid test metadata for ' + id);
    }
    const variants = Array.from(record.answer.matchAll(/\{([^{}]+)\}/g), (m) =>
      m[1].trim(),
    );
    const accepted = variants.map(normalize);
    if (!accepted.length || accepted.some((v) => !v))
      throw Error('Missing answer for ' + id);
    let photo = null,
      question = record.question;
    if (specimen) {
      const { file, prompt } = specimen;
      if (
        !/^[a-z0-9-]+\.(png|jpg)$/.test(file) ||
        !prompt ||
        labels.has(accepted[0])
      ) {
        throw Error('Invalid specimen or duplicate identification ' + id);
      }
      labels.add(accepted[0]);
      const local = path.join(photoDirectory, file);
      // The public fork contains independent written clues for all specimens.
      // Private deployments can supply the original photos without committing them.
      if (fs.existsSync(local)) {
        const hash = digest(fs.readFileSync(local));
        if (pictures.has(hash)) throw Error('Duplicate photo for ' + id);
        pictures.add(hash);
        photo = file;
        question = prompt;
      } else if (process.env.ROCKS_PHOTOS)
        throw Error('Missing specimen ' + file);
    }
    const key = normalize(question);
    if (!key || ids.has(id) || prompts.has(key))
      throw Error('Repeated or empty question ' + id);
    ids.add(id);
    prompts.add(key);
    questions.push({
      id,
      source,
      ref,
      category,
      question,
      answer: variants[0],
      variants,
      accepted,
      photo,
    });
  }
  return questions;
}
const bank = loadBank();
const byId = new Map(bank.map((q) => [q.id, q]));
const topics = ['All topics', ...categories];
function available(seen, topic, questions = bank) {
  return questions.filter(
    (q) => !seen.has(q.id) && (topic === topics[0] || topic === q.category),
  );
}
module.exports = {
  bank,
  byId,
  topics,
  sources,
  photoDirectory,
  normalize,
  grade,
  available,
};
