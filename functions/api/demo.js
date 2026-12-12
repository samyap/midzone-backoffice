// Cloudflare Pages Function: /api/demo
// Publishes a prospect's demo website to the public demo repo on GitHub Pages.
// GET               -> { configured, repo, base }
// POST { slug, data, files:[{name, dataUrl}] } -> { url }   (one commit: <slug>/index.html + images)
// DELETE ?slug=x    -> { removed }                          (one commit removing the <slug>/ folder)
// Secrets / variables (Cloudflare Pages → Settings → Variables and Secrets):
//   GITHUB_TOKEN  (Secret)  fine-grained token: only the demo repo, "Contents: Read and write"
//   DEMO_REPO     (Text)    e.g. samyap/demo
//   DEMO_BASE_URL (Text, optional) e.g. https://samyap.github.io/demo/
// Behind Cloudflare Access: only the owner can call it.

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
});
const SLUG = /^[a-z0-9](?:[a-z0-9-]{1,58})[a-z0-9]$/;
const FILE = /^(logo|p[1-5])\.(jpg|png|webp)$/;

function guard(request, env) {
  if (!request.headers.get('Cf-Access-Jwt-Assertion') && env.REQUIRE_ACCESS !== 'false') {
    return json({ error: 'not_logged_in', message: 'Please log in through Cloudflare Access.' }, 401);
  }
  if (!env.GITHUB_TOKEN || !env.DEMO_REPO) {
    return json({ error: 'not_configured', message: 'Demo publishing is not set up yet: add GITHUB_TOKEN and DEMO_REPO in Cloudflare Pages → Settings → Variables and Secrets.' }, 503);
  }
  return null;
}
const baseUrl = env => {
  if (env.DEMO_BASE_URL) return env.DEMO_BASE_URL.replace(/\/?$/, '/');
  const [owner, repo] = env.DEMO_REPO.split('/');
  return `https://${owner}.github.io/${repo}/`;
};

async function gh(env, method, path, body) {
  const r = await fetch(`https://api.github.com/repos/${env.DEMO_REPO}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28', 'user-agent': 'midzone-backoffice', 'content-type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(r.status === 409 && /empty/i.test(j.message || '') ? 'The demo repo is empty. Create it with "Add a README file" ticked.' : `GitHub ${r.status}: ${j.message || 'error'}`);
    e.status = r.status; throw e;
  }
  return j;
}

function b64utf8(text) {
  const bytes = new TextEncoder().encode(text); let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

// One commit that adds/changes/removes many files.
async function commit(env, message, entries /* [{path, b64}|{path, remove:true}] */) {
  const ref = await gh(env, 'GET', '/git/ref/heads/main').catch(async e => { if (e.status === 404) return gh(env, 'GET', '/git/ref/heads/master'); throw e; });
  const branch = ref.ref.replace('refs/heads/', '');
  const head = await gh(env, 'GET', `/git/commits/${ref.object.sha}`);
  const tree = [];
  for (const e of entries) {
    if (e.remove) { tree.push({ path: e.path, mode: '100644', type: 'blob', sha: null }); continue; }
    const blob = await gh(env, 'POST', '/git/blobs', { content: e.b64, encoding: 'base64' });
    tree.push({ path: e.path, mode: '100644', type: 'blob', sha: blob.sha });
  }
  const newTree = await gh(env, 'POST', '/git/trees', { base_tree: head.tree.sha, tree });
  const c = await gh(env, 'POST', '/git/commits', { message, tree: newTree.sha, parents: [head.sha] });
  await gh(env, 'PATCH', `/git/refs/heads/${branch}`, { sha: c.sha });
  return { headTree: head.tree.sha };
}

async function template(request, env) {
  let r = await env.ASSETS.fetch(new URL('/demo-template/bakery.html', request.url));
  if (r.status >= 300 && r.status < 400 && r.headers.get('location')) r = await env.ASSETS.fetch(new URL(r.headers.get('location'), request.url));
  if (!r.ok) throw new Error('Demo template not found (demo-template/bakery.html).');
  return r.text();
}
const attr = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export async function onRequestGet({ request, env }) {
  const g = guard(request, env);
  if (g) { const j = await g.json(); return json({ configured: false, ...j }); }
  return json({ configured: true, repo: env.DEMO_REPO, base: baseUrl(env) });
}

export async function onRequestPost({ request, env }) {
  const g = guard(request, env); if (g) return g;
  let body; try { body = await request.json(); } catch { return json({ error: 'bad_request', message: 'Invalid JSON.' }, 400); }
  const slug = String(body.slug || '');
  if (!SLUG.test(slug)) return json({ error: 'bad_request', message: 'Bad demo name (use a-z, 0-9 and -).' }, 400);
  const d = body.data || {};
  const keep = ['name', 'category', 'tagline', 'address', 'area', 'mapsUrl', 'phone', 'rating', 'reviews', 'hours', 'lang', 'color', 'offer'];
  const data = Object.fromEntries(keep.filter(k => d[k] != null && d[k] !== '').map(k => [k, typeof d[k] === 'string' ? d[k].slice(0, 600) : d[k]]));
  data.slug = slug; data.wa = String(d.wa || '60146551155').replace(/\D/g, '').slice(0, 15);
  data.track = new URL('/api/track', request.url).href;

  const entries = []; const photos = [];
  for (const f of (Array.isArray(body.files) ? body.files.slice(0, 6) : [])) {
    const name = String(f.name || ''), m = /^data:image\/(?:jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(f.dataUrl || ''));
    if (!FILE.test(name) || !m || m[1].length > 1_500_000) continue;
    entries.push({ path: `${slug}/${name}`, b64: m[1] });
    if (name.startsWith('logo')) data.logo = name; else photos.push(name);
  }
  // Files uploaded on an earlier publish stay in the folder; the page can keep using them.
  if (!data.logo && FILE.test(String(d.keepLogo || '')) && String(d.keepLogo).startsWith('logo')) data.logo = String(d.keepLogo);
  if (!photos.length && Array.isArray(d.keepPhotos)) d.keepPhotos.map(String).filter(n => FILE.test(n) && n.startsWith('p')).slice(0, 5).forEach(n => photos.push(n));
  photos.sort(); if (photos.length) data.photos = photos;

  try {
    let html = await template(request, env);
    const blob = JSON.stringify(data).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, '');
    html = html.replace(/\/\*__DEMO_DATA__\*\/[\s\S]*?\/\*__END__\*\//, () => blob)
      .replaceAll('__TITLE__', attr(`${data.name} | ${data.category || 'Bakery'}`))
      .replaceAll('__DESC__', attr(`${data.name}${data.area ? ' · ' + data.area : ''}. Website preview by Midzone Lifestyle.`));
    entries.unshift({ path: `${slug}/index.html`, b64: b64utf8(html) });

    // First publish: make the repo root private-ish (no search engines, no listing page).
    const root = await gh(env, 'GET', '/contents/').catch(() => []);
    const have = new Set((Array.isArray(root) ? root : []).map(x => x.name));
    if (!have.has('robots.txt')) entries.push({ path: 'robots.txt', b64: b64utf8('User-agent: *\nDisallow: /\n') });
    if (!have.has('.nojekyll')) entries.push({ path: '.nojekyll', b64: '' });
    if (!have.has('index.html')) entries.push({ path: 'index.html', b64: b64utf8('<!DOCTYPE html><meta charset="utf-8"><meta name="robots" content="noindex"><title>Midzone Lifestyle</title><p style="font-family:sans-serif;text-align:center;margin-top:20vh"><a href="https://midzone.lifestyle">Midzone Lifestyle</a></p>') });

    await commit(env, `Demo: ${data.name} (${slug})`, entries);
    return json({ url: `${baseUrl(env)}${slug}/`, slug });
  } catch (e) {
    return json({ error: 'publish_failed', message: e.message }, 502);
  }
}

export async function onRequestDelete({ request, env }) {
  const g = guard(request, env); if (g) return g;
  const slug = new URL(request.url).searchParams.get('slug') || '';
  if (!SLUG.test(slug)) return json({ error: 'bad_request', message: 'Bad demo name.' }, 400);
  try {
    const list = await gh(env, 'GET', `/contents/${slug}`).catch(e => { if (e.status === 404) return []; throw e; });
    const files = (Array.isArray(list) ? list : []).filter(x => x.type === 'file').map(x => ({ path: x.path, remove: true }));
    if (files.length) await commit(env, `Remove demo ${slug}`, files);
    return json({ removed: files.length });
  } catch (e) {
    return json({ error: 'remove_failed', message: e.message }, 502);
  }
}

export const onRequest = () => json({ error: 'method_not_allowed' }, 405);
