// Cloudflare Worker: serves the app (public/) and the small API that checks magic sheets against Neon.
// Secrets (set with `npx wrangler secret put ...`, never in code): DATABASE_URL, ADMIN_PASSWORD
// Optional variables in wrangler.toml: RESCAN_USES (default 2), RESCAN_MINUTES (default 10)
import { neon } from '@neondatabase/serverless';
import * as core from './core.js';
import PAGES from './pages.js';

let schemaReady = null;
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

export default {
  async fetch(req, env) {
    const url = new URL(req.url), path = url.pathname;
    if (!path.startsWith('/api/')) return env.ASSETS ? env.ASSETS.fetch(req) : new Response('Not found', { status: 404 });
    try {
      const q = env.__q || (() => { if (!env.DATABASE_URL) throw new Error('DATABASE_URL is not set up on the server.'); const sql = neon(env.DATABASE_URL); return (t, p) => sql.query(t, p); })();
      schemaReady ??= core.ensureSchema(q).catch(e => { schemaReady = null; throw e; });
      await schemaReady;
      const ip = req.headers.get('cf-connecting-ip') || '';
      const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};

      if (path === '/api/redeem' && req.method === 'POST') {
        const r = await core.redeem(q, { ...body, ip }, { uses: Number(env.RESCAN_USES || 2), minutes: Number(env.RESCAN_MINUTES || 10) });
        return json(r, r.result === 'ok' || r.result === 'again' ? 200 : r.result === 'unknown' ? 404 : 409);
      }
      if (path === '/api/admin/login' && req.method === 'POST') {
        const r = await core.login(q, body.password, ip, env.ADMIN_PASSWORD);
        return json(r, r.token ? 200 : 401);
      }
      if (path.startsWith('/api/admin/')) {
        const tok = (req.headers.get('authorization') || '').replace(/^Bearer /, '');
        if (!(await core.checkToken(tok, env.ADMIN_PASSWORD))) return json({ error: 'Please sign in again.' }, 401);
        if (path === '/api/admin/batches' && req.method === 'GET') return json(await core.listBatches(q));
        if (path === '/api/admin/batches' && req.method === 'POST') {
          try { return json(await core.createBatch(q, body, PAGES)); } catch (e) { return json({ error: e.message }, 400); }
        }
        const m = path.match(/^\/api\/admin\/batches\/(\d+)(\/void|\/delete)?$/);
        if (m && !m[2] && req.method === 'GET') { const b = await core.batchSheets(q, +m[1]); return b ? json(b) : json({ error: 'Not found' }, 404); }
        if (m && m[2] === '/void' && req.method === 'POST') { await core.setVoid(q, +m[1], body.voided); return json({ ok: true }); }
        if (m && m[2] === '/delete' && req.method === 'POST') return json(await core.deleteBatch(q, +m[1]));
        if (path === '/api/admin/clear-scans' && req.method === 'POST') return json(await core.clearScans(q));
        if (path === '/api/admin/scans' && req.method === 'GET') return json(await core.recentScans(q, +(url.searchParams.get('limit') || 200)));
      }
      return json({ error: 'Not found' }, 404);
    } catch (e) {
      console.error(e);
      return json({ result: 'server', error: String(e.message || e) }, 500);
    }
  },
};
