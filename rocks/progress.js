'use strict';
// Keep this order append-only so later question edits never reinterpret a saved deck.
const index = require('./bank/order.json');
const { byId } = require('./bank');
const known = new Set(index);
if (
  known.size !== index.length ||
  [...byId.keys()].some((id) => !known.has(id))
)
  throw Error('Check bank/order.json before deploying');
function pack(ids) {
  const bits = Buffer.alloc(Math.ceil(index.length / 8));
  const set = new Set(ids);
  for (let i = 0; i < index.length; i++)
    if (set.has(index[i])) bits[i >> 3] |= 1 << i % 8;
  return 'v1_' + bits.toString('base64url');
}
function unpack(cookies = '') {
  const value = cookies.match(
    /(?:^|; *)strataPlayed=v1_([A-Za-z0-9_-]{1,1024})(?:;|$)/,
  )?.[1];
  if (!value) return [];
  const bits = Buffer.from(value, 'base64url');
  return index.filter((id, i) => byId.has(id) && bits[i >> 3] & (1 << i % 8));
}
module.exports = { pack, unpack };
