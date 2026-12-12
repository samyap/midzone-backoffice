// Cloudflare Pages Function: GET /api/track?s=<demo slug>
// Counts opens of a prospect's demo website. PUBLIC on purpose (the demo page on GitHub Pages calls it),
// so in Cloudflare Access this one path needs a "Bypass" policy (see README).
// Only counts demos that exist in the back office (on a prospect or a client). Same visitor within 30 minutes = 1 open.
// Writes into the same D1 "records" table as /api/sync (collection "demoviews"), so the back office
// picks the numbers up through normal sync.

const done = () => new Response(null, { status: 204, headers: { 'access-control-allow-origin': '*', 'cache-control': 'no-store' } });
const SLUG = /^[a-z0-9](?:[a-z0-9-]{1,58})[a-z0-9]$/;

async function hash(s) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].slice(0, 8).map(x => x.toString(16).padStart(2, '0')).join('');
}

export async function onRequestGet({ request, env }) {
  const slug = new URL(request.url).searchParams.get('s') || '';
  if (!SLUG.test(slug) || !env.DB) return done();
  try {
    const known = await env.DB.prepare("SELECT id FROM records WHERE coll IN ('prospects', 'clients') AND deleted = 0 AND json_extract(data, '$.demo.slug') = ? LIMIT 1").bind(slug).first();
    if (!known) return done();
    const ua = request.headers.get('user-agent') || '';
    if (/bot|crawl|spider|facebookexternalhit|whatsapp|preview/i.test(ua)) return done();
    const who = await hash((request.headers.get('cf-connecting-ip') || '') + '|' + ua);
    const row = await env.DB.prepare("SELECT data FROM records WHERE coll = 'demoviews' AND id = ?").bind(slug).first();
    const now = Date.now(), prev = row ? JSON.parse(row.data || '{}') : {};
    if (prev.lastWho === who && now - (prev.lastAt || 0) < 30 * 60 * 1000) return done();
    const data = { slug, prospectId: known.id, count: (prev.count || 0) + 1, firstAt: prev.firstAt || now, lastAt: now, lastWho: who };
    await env.DB.prepare(
      `INSERT INTO records (coll, id, data, u, deleted, ver) VALUES ('demoviews', ?1, ?2, ?3, 0, (SELECT COALESCE(MAX(ver), 0) + 1 FROM records))
       ON CONFLICT (coll, id) DO UPDATE SET data = excluded.data, u = excluded.u, deleted = 0, ver = excluded.ver`
    ).bind(slug, JSON.stringify(data), now).run();
  } catch (e) { /* never break the demo page */ }
  return done();
}

export const onRequest = () => done();
