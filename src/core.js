// Magic sheet rules, kept in your Neon Postgres database.
// q(text, params) -> rows. Works with the Neon serverless driver (and with PGlite in the local tests).

export const SCHEMA = [
  `create table if not exists mc_batches (
     id serial primary key,
     school text not null,
     note text,
     created_at timestamptz not null default now(),
     voided boolean not null default false)`,
  `create table if not exists mc_sheets (
     code text primary key,
     page_key text not null,
     batch_id int not null references mc_batches(id),
     created_at timestamptz not null default now(),
     first_used_at timestamptz,
     last_used_at timestamptz,
     device text,
     scans int not null default 0)`,
  `create index if not exists mc_sheets_batch on mc_sheets(batch_id)`,
  `create table if not exists mc_scans (
     id bigserial primary key,
     at timestamptz not null default now(),
     code text, page_key text, result text not null, device text, ip text)`,
  `create index if not exists mc_scans_at on mc_scans(at desc)`,
  `create table if not exists mc_login_fails (ip text, at timestamptz not null default now())`,
];

export async function ensureSchema(q) { for (const s of SCHEMA) await q(s, []); }

// Crockford base32: no I, L, O, U, so codes are easy to read out over the phone.
const ALPHA = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const CODE_RE = /^[0-9A-Z]{10}$/;
export function newCode() {
  const b = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(b, v => ALPHA[v & 31]).join('');
}

// One sheet = one child. A sheet may be shown again on the SAME device for a short while
// (a blurry first try, or "do it again!"), up to `uses` times in total. Anything else is refused.
export async function redeem(q, { code, page, device, ip }, { uses = 2, minutes = 10 } = {}) {
  code = String(code || '').toUpperCase(); page = String(page || ''); device = String(device || '').slice(0, 64);
  let result;
  if (!CODE_RE.test(code)) result = 'unknown';
  else {
    const rows = await q(
      `update mc_sheets s set scans = s.scans + 1, last_used_at = now(),
              first_used_at = coalesce(s.first_used_at, now()), device = coalesce(s.device, $2)
         from mc_batches b
        where s.code = $1 and b.id = s.batch_id and not b.voided and s.page_key = $5
          and (s.scans = 0 or (s.device = $2 and s.scans < $3 and s.first_used_at > now() - make_interval(mins => $4)))
        returning s.scans`, [code, device, uses, minutes, page]);
    if (rows.length) result = rows[0].scans > 1 ? 'again' : 'ok';
    else {
      const r = (await q(`select s.page_key, s.scans, b.voided from mc_sheets s join mc_batches b on b.id = s.batch_id where s.code = $1`, [code]))[0];
      result = !r ? 'unknown' : r.voided ? 'void' : r.page_key !== page ? 'mismatch' : 'used';
    }
  }
  await q(`insert into mc_scans (code, page_key, result, device, ip) values ($1, $2, $3, $4, $5)`, [code.slice(0, 20), page.slice(0, 30), result, device, ip || null]);
  return { result };
}

export async function createBatch(q, { school, note, pages, copies }, validPages) {
  school = String(school || '').trim().slice(0, 120); note = String(note || '').trim().slice(0, 300);
  copies = Math.floor(Number(copies));
  if (!school) throw new Error('Please enter the school name.');
  if (!Array.isArray(pages) || !pages.length) throw new Error('Please choose at least one picture.');
  if (pages.some(p => !validPages.includes(p))) throw new Error('Unknown picture in the list.');
  if (!(copies >= 1 && copies <= 500)) throw new Error('Copies per picture must be between 1 and 500.');
  if (pages.length*copies > 3000) throw new Error('That is more than 3000 sheets. Please make smaller packs.');
  const codes = [], keys = [];
  for (let c = 0; c < copies; c++) for (const p of pages) { codes.push(newCode()); keys.push(p); }
  const rows = await q(
    `with b as (insert into mc_batches (school, note) values ($1, $2) returning id)
     insert into mc_sheets (code, page_key, batch_id)
     select t.code, t.page, (select id from b) from unnest($3::text[], $4::text[]) as t(code, page)
     on conflict (code) do nothing
     returning code, page_key, batch_id`, [school, note || null, codes, keys]);
  const order = new Map(codes.map((c, i) => [c, i]));
  rows.sort((a, b) => order.get(a.code) - order.get(b.code));
  return { id: rows[0]?.batch_id, school, sheets: rows.map(r => ({ code: r.code, page: r.page_key })) };
}

export async function listBatches(q) {
  return q(`select b.id, b.school, b.note, b.created_at, b.voided,
                   count(s.code)::int as total, count(s.first_used_at)::int as used, max(s.last_used_at) as last_used
              from mc_batches b left join mc_sheets s on s.batch_id = b.id
             group by b.id order by b.id desc`, []);
}
export async function batchSheets(q, id) {
  const b = (await q(`select id, school, note, created_at, voided from mc_batches where id = $1`, [id]))[0];
  if (!b) return null;
  b.sheets = await q(`select code, page_key as page, scans, first_used_at from mc_sheets where batch_id = $1 order by created_at, code`, [id]);
  return b;
}
// Permanently delete a pack: its sheets (codes stop working) and their scan history.
export async function deleteBatch(q, id) {
  const r = await q(`with s as (delete from mc_sheets where batch_id = $1 returning code),
       sc as (delete from mc_scans where code in (select code from s)),
       b as (delete from mc_batches where id = $1 returning id)
     select (select count(*) from s)::int as sheets, (select count(*) from b)::int as packs`, [id]);
  return r[0];
}
export async function clearScans(q) { const r = await q(`with d as (delete from mc_scans returning 1) select count(*)::int as n from d`, []); return { deleted: r[0].n }; }
export async function setVoid(q, id, voided) { await q(`update mc_batches set voided = $2 where id = $1`, [id, !!voided]); }
export async function recentScans(q, limit = 200) {
  return q(`select c.at, c.code, c.page_key, c.result, b.school from mc_scans c
              left join mc_sheets s on s.code = c.code left join mc_batches b on b.id = s.batch_id
             order by c.id desc limit $1`, [Math.min(1000, Math.max(1, limit | 0))]);
}

// ---- owner sign-in: a signed token that lasts 12 hours; too many wrong passwords locks the address for 15 minutes
const enc = new TextEncoder();
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function hmac(secret, msg) {
  const k = await crypto.subtle.importKey('raw', enc.encode('magic-sheets:' + secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(await crypto.subtle.sign('HMAC', k, enc.encode(msg)));
}
function same(a, b) { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }

export async function login(q, password, ip, secret) {
  if (!secret || secret.length < 8) throw new Error('ADMIN_PASSWORD is not set up on the server (it needs at least 8 characters).');
  const fails = (await q(`select count(*)::int as n from mc_login_fails where ip = $1 and at > now() - interval '15 minutes'`, [ip || '']))[0].n;
  if (fails >= 8) return { error: 'Too many wrong passwords. Please wait 15 minutes.' };
  const [x, y] = [await hmac('pw', String(password || '')), await hmac('pw', secret)];
  if (!same(x, y)) { await q(`insert into mc_login_fails (ip) values ($1)`, [ip || '']); return { error: 'Wrong password.' }; }
  await q(`delete from mc_login_fails where at < now() - interval '1 day'`, []);
  const body = b64u(enc.encode(JSON.stringify({ exp: Date.now() + 12*3600e3 })));
  return { token: body + '.' + await hmac(secret, body) };
}
export async function checkToken(token, secret) {
  if (!token || !secret) return false;
  const [body, sig] = String(token).split('.');
  if (!body || !sig || !same(sig, await hmac(secret, body))) return false;
  try { return JSON.parse(atob(body.replace(/-/g, '+').replace(/_/g, '/'))).exp > Date.now(); } catch (e) { return false; }
}
