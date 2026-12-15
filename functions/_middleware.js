// Cloudflare Pages middleware: the short-link host for demo links.
// go.midzone.lifestyle (custom domain on this Pages project, NOT behind Cloudflare Access) serves ONLY:
//   /<demo code>        -> the prospect's personalised demo (bakery → mugi.cakeshop, workshop → demo-bengkel)
//   /api/public/...     -> demo details for personalize.js
//   /q/<key>            -> a quotation Sera sent on WhatsApp (functions/api/public/quote.js)
// Every other path on that host goes to midzone.lifestyle, so the back office itself is never reachable there.
// All other hosts (midzone-backoffice.pages.dev, office domain) pass through unchanged, behind the login.

import { quotePage } from './api/public/quote.js';

const G = 'https://samyap.github.io/';
const TEMPLATES = { bakery: G + 'mugi.cakeshop/', workshop: G + 'demo-bengkel/', cardealer: G + 'mrecondealer/', tea: G + 'jianen.teahouse/',
  accounting: G + 'ezy-innovation/', finance: G + 'banking-financial-advisor/', fashion: G + 'solenne-fashion/', baby: G + 'mmama-sharing/' };
const HOME = 'https://midzone.lifestyle/';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export async function onRequest(ctx) {
  const { request, env } = ctx, u = new URL(request.url);
  const shortHosts = String(env.SHORT_HOST || 'go.midzone.lifestyle').split(',').map(s => s.trim().toLowerCase());
  if (!shortHosts.includes(u.hostname.toLowerCase())) return ctx.next();

  if (u.pathname.startsWith('/api/public/')) return ctx.next();
  if (u.pathname.startsWith('/q/')) return quotePage(env, u.pathname.slice(3).replace(/\/$/, ''));
  if (u.pathname === '/robots.txt') return new Response('User-agent: *\nDisallow: /\n', { headers: { 'content-type': 'text/plain' } });
  const code = decodeURIComponent(u.pathname.slice(1)).toLowerCase().replace(/\/$/, '');
  if (!/^[a-z0-9](?:[a-z0-9-]{1,70})[a-z0-9]$/.test(code) || !env.DB) return Response.redirect(HOME, 302);

  let rec = null;
  try {
    const row = await env.DB.prepare("SELECT data FROM records WHERE coll IN ('prospects', 'clients') AND deleted = 0 AND json_extract(data, '$.demo.slug') = ? LIMIT 1").bind(code).first();
    rec = row ? JSON.parse(row.data || '{}') : null;
  } catch (e) {}
  if (!rec || !rec.demo) return Response.redirect(HOME, 302);
  const d = rec.demo, target = (TEMPLATES[d.template] || TEMPLATES.bakery) + '?d=' + encodeURIComponent(code) + (u.searchParams.has('me') ? '&me' : '');
  const name = d.name || rec.name || 'your business';
  // A small page instead of a plain redirect, so the WhatsApp link preview shows THEIR name, not the main demo's.
  const title = `${name} · sample website`;
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${esc(title)}</title>
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="A free sample website made for ${esc(name)} by Midzone Lifestyle. Tap to view.">
<meta property="og:site_name" content="Midzone Lifestyle"><meta property="og:type" content="website">
<meta http-equiv="refresh" content="0;url=${esc(target)}"><script>location.replace(${JSON.stringify(target)})</script></head>
<body style="font-family:sans-serif;text-align:center;margin-top:30vh"><a href="${esc(target)}">Open the sample website for ${esc(name)}</a></body></html>`;
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
}
