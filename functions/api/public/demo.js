// Cloudflare Pages Function: GET /api/public/demo?s=<demo code>[&me=1]
// PUBLIC on purpose: the main demo sites on GitHub Pages (mugi.cakeshop, demo-bengkel) call it to swap in
// one prospect's details (name, area, address, phone, logo) when opened with ?d=<demo code>.
// In Cloudflare Access, the path "api/public" needs a Bypass policy (see README).
// Returns only the demo fields, never notes or other back-office data. Each open is counted
// (collection "demoviews", synced to the back office) unless &me=1 or a link-preview bot.

const SLUG = /^[a-z0-9](?:[a-z0-9-]{1,70})[a-z0-9]$/;
const cors = { 'access-control-allow-origin': '*', 'cache-control': 'no-store', 'content-type': 'application/json; charset=utf-8' };
const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: cors });

async function hash(s) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].slice(0, 8).map(x => x.toString(16).padStart(2, '0')).join('');
}

export async function onRequestGet({ request, env, waitUntil }) {
  const u = new URL(request.url), slug = u.searchParams.get('s') || '';
  if (!SLUG.test(slug) || !env.DB) return json({ error: 'not_found' }, 404);
  let row;
  try {
    row = await env.DB.prepare("SELECT coll, id, data FROM records WHERE coll IN ('prospects', 'clients') AND deleted = 0 AND json_extract(data, '$.demo.slug') = ? LIMIT 1").bind(slug).first();
  } catch (e) { return json({ error: 'not_found' }, 404); }
  if (!row) return json({ error: 'not_found' }, 404);
  const rec = JSON.parse(row.data || '{}'), d = rec.demo || {};
  const out = { slug, template: d.template || '', name: d.name || rec.name || '', area: d.area || '', address: d.address || '', phone: d.phone || '',
    mapsUrl: d.mapsUrl || rec.mapsUrl || '', lang: d.lang || 'EN', logo: /^data:image\/(png|jpeg|webp);base64,/.test(d.logo || '') ? d.logo : '',
    rating: rec.rating ?? null, reviews: rec.reviews ?? 0, wa: (w => w === '60146551155' ? '601137500551' : w)(String(d.wa || '601137500551').replace(/\D/g, '')) };   // old demos: the WhatsApp button goes to the AI number now

  const ua = request.headers.get('user-agent') || '';
  if (!u.searchParams.has('me') && !/bot|crawl|spider|facebookexternalhit|whatsapp|preview/i.test(ua)) {
    const count = (async () => {
      const who = await hash((request.headers.get('cf-connecting-ip') || '') + '|' + ua);
      const v = await env.DB.prepare("SELECT data FROM records WHERE coll = 'demoviews' AND id = ?").bind(slug).first();
      const now = Date.now(), prev = v ? JSON.parse(v.data || '{}') : {};
      if (prev.lastWho === who && now - (prev.lastAt || 0) < 30 * 60 * 1000) return; // same visitor within 30 min = 1 open
      const data = { slug, recId: row.id, count: (prev.count || 0) + 1, firstAt: prev.firstAt || now, lastAt: now, lastWho: who };
      await env.DB.prepare(
        `INSERT INTO records (coll, id, data, u, deleted, ver) VALUES ('demoviews', ?1, ?2, ?3, 0, (SELECT COALESCE(MAX(ver), 0) + 1 FROM records))
         ON CONFLICT (coll, id) DO UPDATE SET data = excluded.data, u = excluded.u, deleted = 0, ver = excluded.ver`
      ).bind(slug, JSON.stringify(data), now).run();
    })().catch(() => {});
    if (waitUntil) waitUntil(count); else await count;
  }
  return json(out);
}

export const onRequestOptions = () => new Response(null, { status: 204, headers: { ...cors, 'access-control-allow-methods': 'GET' } });
export const onRequest = () => json({ error: 'method_not_allowed' }, 405);
