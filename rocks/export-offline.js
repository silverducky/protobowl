'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { records } = require('../server/remote');
function offlinePackage() {
  const qb = records.map(({ sourceId, specimen, ...record }) => ({
    ...record,
    _id: { $oid: record.qid },
  }));
  return 'var QUESTION_DB = ' + JSON.stringify({ qb }) + ';\n';
}
if (require.main === module) {
  const file = path.join(__dirname, '../client/static/rocks-questions.js');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, offlinePackage());
  console.log('Exported ' + records.length + ' Rocks and Minerals questions.');
}
module.exports = { offlinePackage };
