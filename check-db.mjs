// Checks the Neon connection in .dev.vars and creates the magic-sheet tables.  Run:  npm run check-db
import fs from 'node:fs';
import { neon } from '@neondatabase/serverless';
import * as core from './src/core.js';
const m = fs.readFileSync(new URL('./.dev.vars', import.meta.url), 'utf8').match(/^DATABASE_URL\s*=\s*"?([^"\n]+)"?/m);
if (!m) { console.error('DATABASE_URL not found in .dev.vars'); process.exit(1); }
const sql = neon(m[1]); const q = (t, p) => sql.query(t, p);
try {
  const v = await q('select now() as now', []); console.log('✔ Connected to Neon at', v[0].now);
  await core.ensureSchema(q);
  const t = await q(`select table_name from information_schema.tables where table_name like 'mc_%' order by 1`, []);
  console.log('✔ Tables ready:', t.map(x => x.table_name).join(', '));
  const n = await q('select count(*)::int as n from mc_sheets', []); console.log('✔ Sheets in database:', n[0].n);
} catch (e) { console.error('✘ Could not use the database:', e.message); process.exit(1); }
