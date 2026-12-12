// Cloudflare Pages Function: /api/sync
// Cloud sync for the back office, stored in Cloudflare D1 (binding name: DB).
// GET  /api/sync?since=N  -> { ver, changes:[{coll,id,data,u,deleted,ver}] }  (records changed after version N)
// POST /api/sync { changes:[{coll,id,data,u,deleted}] } -> { ver }
// Per record "last write wins" by u (the time the record was last changed in a browser).
// Behind Cloudflare Access: only the owner's email can reach it.

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
});
const COLLS = new Set(['settings', 'services', 'clients', 'quotes', 'invoices', 'receipts', 'prospects', 'demoviews']);

async function guard(request, env) {
  if (!request.headers.get('Cf-Access-Jwt-Assertion') && env.REQUIRE_ACCESS !== 'false') {
    return json({ error: 'not_logged_in', message: 'Please log in through Cloudflare Access.' }, 401);
  }
  if (!env.DB) return json({ error: 'not_configured', message: 'Cloud sync database (DB) is not connected yet.' }, 503);
  if (!globalThis.__mzTable) {
    await env.DB.batch([
      env.DB.prepare('CREATE TABLE IF NOT EXISTS records (coll TEXT NOT NULL, id TEXT NOT NULL, data TEXT, u INTEGER NOT NULL DEFAULT 0, deleted INTEGER NOT NULL DEFAULT 0, ver INTEGER NOT NULL, PRIMARY KEY (coll, id))'),
      env.DB.prepare('CREATE INDEX IF NOT EXISTS records_ver ON records (ver)'),
    ]);
    globalThis.__mzTable = true;
  }
  return null;
}

export async function onRequestGet({ request, env }) {
  const g = await guard(request, env); if (g) return g;
  const since = Math.max(0, parseInt(new URL(request.url).searchParams.get('since') || '0', 10) || 0);
  const { results } = await env.DB.prepare('SELECT coll, id, data, u, deleted, ver FROM records WHERE ver > ? ORDER BY ver LIMIT 2000').bind(since).all();
  const top = await env.DB.prepare('SELECT COALESCE(MAX(ver), 0) AS v FROM records').first();
  const changes = results.map(r => ({ coll: r.coll, id: r.id, u: r.u, deleted: !!r.deleted, ver: r.ver, data: r.deleted ? null : JSON.parse(r.data) }));
  const more = results.length === 2000;
  return json({ ver: more ? results.at(-1).ver : top.v, more, changes });
}

export async function onRequestPost({ request, env }) {
  const g = await guard(request, env); if (g) return g;
  let body; try { body = await request.json(); } catch { return json({ error: 'bad_request' }, 400); }
  const changes = Array.isArray(body.changes) ? body.changes.slice(0, 500) : [];
  const stmts = [];
  for (const c of changes) {
    const coll = String(c.coll || ''), id = String(c.id || '').slice(0, 200);
    if (!COLLS.has(coll) || !id) continue;
    const data = c.deleted ? null : JSON.stringify(c.data ?? null);
    if (data && data.length > 200000) continue;
    stmts.push(env.DB.prepare(
      `INSERT INTO records (coll, id, data, u, deleted, ver) VALUES (?1, ?2, ?3, ?4, ?5, (SELECT COALESCE(MAX(ver), 0) + 1 FROM records))
       ON CONFLICT (coll, id) DO UPDATE SET data = excluded.data, u = excluded.u, deleted = excluded.deleted, ver = excluded.ver
       WHERE excluded.u >= records.u`
    ).bind(coll, id, data, Number(c.u) || 0, c.deleted ? 1 : 0));
  }
  if (stmts.length) await env.DB.batch(stmts);
  const top = await env.DB.prepare('SELECT COALESCE(MAX(ver), 0) AS v FROM records').first();
  return json({ ver: top.v, saved: stmts.length });
}

export const onRequest = () => json({ error: 'method_not_allowed' }, 405);
