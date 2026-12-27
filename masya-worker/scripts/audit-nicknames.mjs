import { readFileSync, writeFileSync } from 'node:fs';
import { moderateNickname } from '../src/nickname.mjs';

const [input, output] = process.argv.slice(2);
if (!input || !output) throw new Error('Usage: node scripts/audit-nicknames.mjs <D1 JSON export> <SQL output>');
const payload = JSON.parse(readFileSync(input, 'utf8').replace(/^\uFEFF/, ''));
const rows = payload.flatMap(result => result.results);
const sql = [];
const reasons = {};
let alreadyHidden = 0;
for (const row of rows) {
  const checked = moderateNickname(row.nickname);
  if (!checked.error) continue;
  reasons[checked.error] = (reasons[checked.error] ?? 0) + 1;
  if (row.nickname_review !== null) {
    alreadyHidden++;
    continue;
  }
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(row.id) ||
      !Number.isSafeInteger(row.nickname_revision) || row.nickname_revision < 0) throw new Error('Unexpected D1 export');
  // The revision guards a concurrent rename. Keep the saved game and manual player status.
  sql.push(`UPDATE players SET nickname_review = '${checked.error}' WHERE id = '${row.id}' AND nickname_revision = ${row.nickname_revision} AND nickname_review IS NULL;`);
}
writeFileSync(output, sql.length ? sql.join('\n') + '\n' : '');
console.log(JSON.stringify({ checked: rows.length, flagged: alreadyHidden + sql.length, alreadyHidden, toHide: sql.length, reasons }));
