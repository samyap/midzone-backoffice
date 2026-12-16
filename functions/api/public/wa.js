// Cloudflare Pages Function: /api/public/wa  (WhatsApp Cloud API webhook, public, reached via go.midzone.lifestyle)
//
// GET  : Meta's one-time webhook check (hub.verify_token must equal WA_VERIFY_TOKEN).
// POST : incoming WhatsApp messages. Every request must carry Meta's signature (X-Hub-Signature-256, signed with WA_APP_SECRET).
//
// Safety:
//  - Only events for WA_PHONE_ID are handled; anything for another number is ignored.
//  - Before sending anything, the number behind WA_PHONE_ID is looked up. If it is a protected number
//    (WA_PROTECTED, default 60146551155 = the WhatsApp Business app number), nothing is ever sent.
//  - The AI answers only about Midzone Lifestyle (customer support / sales); it never acts as a general chatbot.
//  - "stop" / "unsubscribe" etc. ends the AI for that chat for good.
//
// Secrets (Cloudflare → Pages → Settings → Variables and Secrets):
//   WA_TOKEN, WA_PHONE_ID, WA_APP_SECRET, WA_VERIFY_TOKEN, ANTHROPIC_API_KEY   (optional: AI_MODEL, WA_GRAPH_VERSION, WA_PROTECTED)

import { total, depositOf } from './quote.js';
const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const digits = s => String(s || '').replace(/\D/g, '');
const msisdn = s => { let d = digits(s); if (d.startsWith('0')) d = '6' + d; return d; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
export const graph = env => `https://graph.facebook.com/${env.WA_GRAPH_VERSION || 'v25.0'}`;
export const MAX_MSGS = 80;

// ---------- storage: same "records" table the back office syncs from ----------
async function ensureTable(env) {
  if (globalThis.__mzTable) return;
  await env.DB.batch([
    env.DB.prepare('CREATE TABLE IF NOT EXISTS records (coll TEXT NOT NULL, id TEXT NOT NULL, data TEXT, u INTEGER NOT NULL DEFAULT 0, deleted INTEGER NOT NULL DEFAULT 0, ver INTEGER NOT NULL, PRIMARY KEY (coll, id))'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS records_ver ON records (ver)'),
  ]);
  globalThis.__mzTable = true;
}
export async function getRec(env, coll, id) {
  await ensureTable(env);
  const r = await env.DB.prepare('SELECT data FROM records WHERE coll = ? AND id = ? AND deleted = 0').bind(coll, id).first();
  return r ? JSON.parse(r.data || 'null') : null;
}
export async function putRec(env, coll, id, data) {
  await ensureTable(env);
  data._u = Date.now();
  await env.DB.prepare(
    `INSERT INTO records (coll, id, data, u, deleted, ver) VALUES (?1, ?2, ?3, ?4, 0, (SELECT COALESCE(MAX(ver), 0) + 1 FROM records))
     ON CONFLICT (coll, id) DO UPDATE SET data = excluded.data, u = excluded.u, deleted = 0, ver = excluded.ver`
  ).bind(coll, id, JSON.stringify(data), data._u).run();
}
export async function allRecs(env, coll) {
  await ensureTable(env);
  const { results } = await env.DB.prepare('SELECT data FROM records WHERE coll = ? AND deleted = 0').bind(coll).all();
  return results.map(r => JSON.parse(r.data || 'null')).filter(Boolean);
}

// ---------- usage per day (for the back office's Usage & cost panel) ----------
export async function addUsage(env, add) {
  const d = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);           // Malaysia date
  const u = await getRec(env, 'wausage', d) || { day: d, calls: 0, inTok: 0, outTok: 0, sent: 0, templates: 0, received: 0 };
  for (const k of Object.keys(add)) u[k] = (u[k] || 0) + add[k];
  u.model = env.AI_MODEL || 'claude-haiku-5-5';
  await putRec(env, 'wausage', d, u);
}

// ---------- the number we send from: must never be a protected number ----------
export async function senderInfo(env) {
  if (!env.WA_TOKEN || !env.WA_PHONE_ID) return { ok: false, reason: 'WA_TOKEN or WA_PHONE_ID not set' };
  const c = globalThis.__mzSender;
  if (c && c.id === env.WA_PHONE_ID && Date.now() - c.at < 3600e3) return c.info;
  const r = await fetch(`${graph(env)}/${env.WA_PHONE_ID}?fields=display_phone_number,verified_name,quality_rating`, { headers: { authorization: 'Bearer ' + env.WA_TOKEN } });
  const j = await r.json().catch(() => ({}));
  let info;
  if (!r.ok) info = { ok: false, reason: (j.error && j.error.message) || 'Meta said ' + r.status };
  else {
    const num = digits(j.display_phone_number), prot = String(env.WA_PROTECTED || '60146551155').split(',').map(msisdn).filter(Boolean);
    const blocked = prot.some(p => num === p || num.endsWith(p.replace(/^60/, '')));
    info = { ok: !blocked, number: j.display_phone_number, name: j.verified_name, quality: j.quality_rating, protected: blocked,
      reason: blocked ? 'This phone number ID belongs to a protected number. Nothing will be sent from it.' : '' };
  }
  globalThis.__mzSender = { id: env.WA_PHONE_ID, at: Date.now(), info };
  return info;
}
export async function waCall(env, body) {
  const s = await senderInfo(env);
  if (!s.ok) throw new Error(s.reason || 'sender not ready');
  const r = await fetch(`${graph(env)}/${env.WA_PHONE_ID}/messages`, {
    method: 'POST', headers: { authorization: 'Bearer ' + env.WA_TOKEN, 'content-type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', ...body }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j.error && (j.error.error_user_msg || j.error.message)) || 'send failed ' + r.status);
  if (body.type === 'template') await addUsage(env, { templates: 1 }).catch(() => {});
  else if (body.type) await addUsage(env, { sent: 1 }).catch(() => {});
  return j;
}
// Tap-to-answer: 2-3 choices become WhatsApp reply buttons (title max 20 characters); 4+ become lettered lines A, B, C...
export const sendButtons = (env, to, body, choices) => waCall(env, { recipient_type: 'individual', to: msisdn(to), type: 'interactive',
  interactive: { type: 'button', body: { text: String(body).slice(0, 1024) }, action: { buttons: choices.slice(0, 3).map((c, i) => ({ type: 'reply', reply: { id: 'c' + i, title: c.slice(0, 20) } })) } } });
export const cleanChoices = c => (Array.isArray(c) ? c : []).map(x => String(x || '').replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 6);
export const lettered = (text, choices) => text + '\n\n' + choices.map((c, i) => `${'ABCDEF'[i]} - ${c}`).join('\n');
export const sendText = (env, to, text) => waCall(env, { recipient_type: 'individual', to: msisdn(to), type: 'text', text: { preview_url: true, body: String(text).slice(0, 4000) } });

// ---------- the AI (Claude): Midzone customer support & sales only ----------
async function context(env, wa) {
  const [settings, services, prospects, clients, quotes] = await Promise.all([
    getRec(env, 'settings', 'main'), allRecs(env, 'services'), allRecs(env, 'prospects'), allRecs(env, 'clients'), allRecs(env, 'quotes'),
  ]);
  const same = p => p && p.phone && msisdn(p.phone) === wa;
  const c = clients.find(same), p = prospects.find(same);
  const quote = quotes.filter(q => !q.void && q.key && (q.wa === wa || (c && q.clientId === c.id))).sort((a, b) => (b._u || 0) - (a._u || 0))[0] || null;
  return { s: settings || {}, services, prospect: p || null, client: c || null, who: p || c || null, whoColl: p ? 'prospects' : c ? 'clients' : '', quote, quotes, clients };
}

// ---------- free sample website ("demo"), made by the AI during the chat ----------
// Same record shape as the back office's 🤖 Demo button: rec.demo = {template, name, area, slug, ...}.
// The short link go.midzone.lifestyle/<slug> (functions/_middleware.js) then opens the main demo with their name.
export const DEMO_TEMPLATES = {
  bakery: 'bakery, cake shop, dessert, cafe, bread, kuih, home-baked food',
  tea: 'tea house, Chinese cafe, restaurant, kopitiam, food & drinks',
  fashion: 'clothing, boutique, fashion, tudung, shoes, accessories',
  baby: 'baby and mum products, kids items, maternity',
  workshop: 'car workshop, motorcycle shop, tyre, aircond, repair service',
  cardealer: 'car dealer, recon / used cars, car rental',
  accounting: 'accounting, tax, payroll, company secretary, consultancy',
  finance: 'insurance, loans, financial advisor, property agent',
};
function demoSlug(name, alt) {
  let s = String(name || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ')
    .replace(/sdn\.? ?bhd\.?|enterprise|\(.*?\)/g, ' ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  s = s.split('-').filter(w => w && !['the', 'and', 'of'].includes(w)).slice(0, 2).join('-').slice(0, 20).replace(/-+$/, '');
  if (s.length < 3 && alt) return demoSlug(alt);                               // a Chinese name: use what they sell + area instead
  if (s.length < 3) s = 'demo';
  return `${s}-${Math.random().toString(36).slice(2, 6)}`;                    // random ending: nobody can guess another business's link
}
export const demoUrl = (s, slug) => `${(s.demoShortBase || 'https://go.midzone.lifestyle/').replace(/\/?$/, '/')}${slug}`;
// Saves the demo on the customer's record (existing prospect/client by phone, or a new prospect) and returns its link.
const demoDelay = s => Math.max(0, +(s.demoDelayMin ?? 5)) * 60e3;           // "made by hand" feel: the link goes out later
async function makeDemo(env, wa, d, settings) {
  const tpl = String(d.template || '').toLowerCase(), name = String(d.name || '').trim().slice(0, 60);
  if (!DEMO_TEMPLATES[tpl] || !name) return null;
  const ctx = await context(env, wa), today = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
  let coll = ctx.whoColl, rec = ctx.who;
  if (rec && rec.demo && rec.demo.slug) return { url: demoUrl(settings, rec.demo.slug), fresh: false };   // already has one: reuse it
  if (!rec) { coll = 'prospects'; rec = { id: 'WA-' + wa, name, category: String(d.what || '').slice(0, 80), address: String(d.area || '').slice(0, 80),
    phone: '+' + wa, website: '', mapsUrl: '', status: 'Contacted', found: today, contacted: today, source: 'WhatsApp AI', notes: 'Asked for a free sample website on WhatsApp.' }; }
  const lang = ['EN', 'BM', 'CN'].includes(d.lang) ? d.lang : 'EN';
  rec.demo = { template: tpl, lang, name, area: String(d.area || '').slice(0, 40), address: '', phone: '', logo: '', mapsUrl: rec.mapsUrl || '',
    wa: settings.demoWa || '601137500551', slug: demoSlug(name, [String(d.what || '').split(/[ ,;/]+/).find(w => /^[a-z]{3,}$/i.test(w)) || tpl, d.area].filter(Boolean).join(' ')), created: today, updated: today, by: 'ai', sendAt: Date.now() + demoDelay(settings) };
  await putRec(env, coll, String(rec.id), rec);
  return { url: demoUrl(settings, rec.demo.slug), fresh: true, sendAt: rec.demo.sendAt, coll, id: String(rec.id) };
}
const DEFAULT_STYLE = "1. Sound like a real person on WhatsApp, not a brochure. Short and warm. Usually 1-2 short sentences, never more than 3 per bubble.\n2. Mirror the customer: same language (English, Bahasa Melayu, 中文, or mixed Manglish/rojak), same tone, similar length. If they write \"boss\" or \"lah\", you can too; if they are formal, stay polite.\n3. Answer the question first, then ask ONE simple question that moves things forward (their business name, area, what they sell, when they are free).\n4. Give only the relevant price, never the whole list. Example: someone with a shop asking \"website how much\" gets the RM499 Premium Website plus one line on what is included.\n5. Talk about what they get, not technical words: \"customers can find you on Google and WhatsApp you straight from the page\", not \"SEO-optimised responsive site\".\n6. Use their name or business name once you know it. Remember what they already told you; never ask the same thing twice.\n7. If they say \"expensive\" or \"think first\": agree it is a real decision, remind them of one concrete benefit, and offer to make a sample website for their reference so they can see it first. If a smaller package in the price list would still meet their need, suggest it (e.g. the RM499 website with WhatsApp ordering instead of a full online shop). Never push, never discount.\n8. If they go quiet after \"ok\" or \"noted\", end lightly (\"No rush, just WhatsApp me when you're ready\") instead of asking more questions.\n9. Greetings like \"hi\" or \"hello\": the opening line already says what we do and the RM499 promo, so just ask what kind of business they have. Don't list other prices yet.\n10. Voice notes arrive as text starting with 🎤 (transcribed automatically): answer them normally in text; if a name, number or place sounds unclear, confirm it. Photos or stickers we cannot see: say thanks and ask them to type the main question in a short message.\n11. No bullet points, no markdown, no \"Dear customer\", no \"Thank you for contacting\". At most one emoji, not in every message. Vary your wording.\n12. If it reads better as two WhatsApp bubbles, separate them with a blank line (max 2 bubbles).\n13. E-commerce only when it fits: the RM499 Premium Website is a simple website whose WhatsApp button sends orders and enquiries straight to the customer's own phone, and that is enough for most small shops. Don't ask about marketplaces. Bring up our e-commerce service only when the customer says they have their own products to sell (online, on Shopee, Lazada or TikTok Shop, or lots of stock and orders): then say in one line that we also set up and manage online stores and marketplaces. Give the ECM-01 package details and price only if they show interest in that. Mention ECM-02 banners, ECM-03 product videos or ECM-04 social media only when they fit. Never push e-commerce on service businesses (workshops, consultants, tuition).\n14. Feelings first: when they hesitate, doubt or complain, first show in a few words that you understand (\"\u660e\u767d\uff0c\u505a\u7f51\u7ad9\u662f\u4e00\u4e2a\u8ba4\u771f\u7684\u51b3\u5b9a\", \"Faham boss, memang kena fikir dulu\"). Never argue or correct them (no \"\u5176\u5b9e\u4e0d\u662f\", \"you misunderstood\", \"tapi sebenarnya\"), and don't over-apologise.\n15. Find the real worry behind \"think first\" or \"later\": usually results, budget, or someone else decides. Ask ONE gentle question that offers those as choices, then deal with the one they pick.\n16. Value, not a defence of the price: tie the price to their result in their business (customers find them on Google and WhatsApp them straight away; one or two new customers can cover it). Never promise sales, rankings or results.\n17. Smallest next step: offer the easiest yes for where they are (sample website \u2192 short call or meeting \u2192 quotation). For times, give two choices (\"Tuesday afternoon or Thursday morning?\").\n18. Cheaper elsewhere: never criticise anyone. Agree cheaper options exist, ask what theirs includes, and name what ours includes that matters (hosting covered, 2 rounds of changes, Google Business Profile, WhatsApp button, local support).\n19. Honest and grounded: no fake urgency or scarcity, no made-up reviews or numbers, no flattery or words like \u4eb2 / \u5b9d\u5b50. Talk like a helpful peer, not a salesperson.\n\nExamples of the right style:\nCustomer: website how much ah\nReply: Hi boss! Our Premium Website is RM499 nett, includes design, copywriting and hosting. [new bubble] What business are you in? I can make a sample website for your reference 😊\nCustomer: Berapa lama siap?\nReply: Biasanya 7-10 hari bekerja lepas deposit dan info asas diterima. Bisnes apa yang abang buat?\nCustomer: 我考虑一下先\nReply: 好的，不急～ 要不要我先帮你做个样板网站给你参考？告诉我店名和地区就可以了。\nCustomer: 太贵了\nReply: 明白，预算确实要顾好。RM499 已经包设计、文案和 hosting，客人在 Google 找到你、直接 WhatsApp 你下单。[new bubble] 你主要担心的是价钱本身，还是不确定做了有没有效果？\nCustomer: Kedai lain buat RM300 je\nReply: Betul, ada yang lebih murah. Boleh saya tahu yang RM300 tu dah termasuk hosting, domain dan Google Business Profile? [new bubble] Kami punya RM499 dah siap semua tu, dengan 2 kali pembetulan. Nak saya buat sample untuk rujukan dulu?";
// ---------- quotation, made by the AI when the customer decides to go ahead ----------
// Prices always come from the price list (never from the AI). Creates the client if needed and a numbered quotation
// (status Sent) that the back office shows under Quotations. The customer gets the link go.midzone.lifestyle/q/<key>.
export const quoteUrl = (s, key) => `${(s.demoShortBase || 'https://go.midzone.lifestyle/').replace(/\/?$/, '/')}q/${key}`;
const myToday = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
const randKey = () => [...crypto.getRandomValues(new Uint8Array(10))].map(b => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');
async function insertNew(env, coll, id, data) {                                   // false if the id is taken (e.g. made in the back office meanwhile)
  data._u = Date.now();
  const r = await env.DB.prepare(`INSERT INTO records (coll, id, data, u, deleted, ver) VALUES (?1, ?2, ?3, ?4, 0, (SELECT COALESCE(MAX(ver), 0) + 1 FROM records)) ON CONFLICT (coll, id) DO NOTHING`)
    .bind(coll, id, JSON.stringify(data), data._u).run();
  return !!((r.meta && r.meta.changes) ?? r.changes);
}
async function allIds(env, coll) {
  const { results } = await env.DB.prepare('SELECT id FROM records WHERE coll = ?').bind(coll).all();   // deleted ones too: never reuse a number
  return (results || []).map(r => String(r.id));
}
async function insertNumbered(env, coll, prefix, field, make) {
  const y = myToday().slice(0, 4), re = new RegExp('^' + prefix + '-' + y + '-(\\d+)$');
  let n = (await allIds(env, coll)).reduce((m, id) => { const g = re.exec(id); return g ? Math.max(m, +g[1]) : m; }, 0);
  for (let i = 0; i < 5; i++) {
    const id = `${prefix}-${y}-${String(++n).padStart(3, '0')}`, rec = make(id);
    if (await insertNew(env, coll, id, rec)) return rec;
  }
  throw new Error('could not get a new ' + prefix + ' number');
}
export function quoteLines(q, services) {
  const seen = new Set();
  return (Array.isArray(q && q.items) ? q.items : []).map(it => {
    const code = String(it && it.code || '').toUpperCase().trim(), svc = services.find(x => x && x.code === code && !x.hide);
    if (!svc || seen.has(code)) return null; seen.add(code);
    const qty = Math.min(24, Math.max(1, Math.round(+it.qty || 1)));
    return { code, name: svc.name, desc: String(svc.desc || ''), qty, unit: svc.unit || '', price: +svc.price || 0, disc: 0 };
  }).filter(Boolean);
}
const sig = items => items.map(l => l.code + 'x' + l.qty).sort().join(',');
async function makeQuote(env, wa, q, settings) {
  const ctx = await context(env, wa), items = quoteLines(q, ctx.services);
  const name = String(q.name || (ctx.client && ctx.client.name) || (ctx.prospect && ctx.prospect.name) || '').trim().slice(0, 80);
  if (!items.length || !name) return null;
  if (ctx.quote && ctx.quote.wa === wa && sig(ctx.quote.items || []) === sig(items) && ['Draft', 'Sent'].includes(ctx.quote.status))
    return { url: quoteUrl(settings, ctx.quote.key), no: ctx.quote.no, quote: ctx.quote, fresh: false };   // same packages: send the same quotation again
  const today = myToday();
  let c = ctx.client;
  if (!c) {
    const p = ctx.prospect;
    c = await insertNumbered(env, 'clients', 'C', 'id', id => ({ id, name, contact: String(q.contact || '').slice(0, 60), phone: '+' + wa, email: '', address: p && p.address || String(q.area || '').slice(0, 80), ssm: '',
      industry: p && p.category || String(q.what || '').slice(0, 80), source: 'Website WhatsApp', status: 'Quoted', created: today, referredBy: '', links: p && p.demo && p.demo.slug ? demoUrl(settings, p.demo.slug) : '',
      notes: 'Created by the WhatsApp AI when the customer decided to go ahead.', aiReply: 'on', demo: p && p.demo || undefined }));
    if (p) { p.status = 'Converted'; p.clientId = c.id; await putRec(env, 'prospects', String(p.id), p); }
  } else if (['New lead', 'Lost / later', ''].includes(c.status || '')) { c.status = 'Quoted'; await putRec(env, 'clients', String(c.id), c); }
  const project = String(q.project || items.map(l => l.name).join(' + ')).slice(0, 120);
  const rec = await insertNumbered(env, 'quotes', 'QT', 'no', no => ({ no, date: today, clientId: c.id, project, items, discount: 0, status: 'Sent',
    notes: '', key: randKey(), wa, by: 'ai', created: today }));
  return { url: quoteUrl(settings, rec.key), no: rec.no, quote: rec, fresh: true };
}
function systemPrompt({ s, services, who, quote }, introNeeded) {
  const first = (s.preparedBy || 'Sam').split(' ')[0];
  const price = services.filter(x => x && x.name && !x.hide).map(x => `- ${x.code ? x.code + ' ' : ''}${x.name}: RM${x.price}/${x.unit}. Includes: ${x.desc || '-'}${x.excl ? ' NOT included: ' + x.excl : ''}`).join('\n');
  const d = who && who.demo && who.demo.slug ? who.demo : null;
  const hhmm = t => new Date(t + 8 * 3600e3).toISOString().slice(11, 16);
  const demo = !d ? '' : d.sendAt && d.sendAt > Date.now() ? `being prepared, goes out automatically at about ${hhmm(d.sendAt)} (Malaysia time). Don't send the link yourself.` : demoUrl(s, d.slug);
  return `You answer WhatsApp messages for ${s.brand || 'Midzone Lifestyle'} (${s.regName || 'MIDZONE ONLINE STORE'}), a small Malaysian studio in Kuala Lumpur run by ${first}.
You speak for the business as part of the team ("we", "kami", "我们"). Handle the conversation yourself from start to finish using the price list and terms below. Do not keep saying "${first} will confirm" or "let me check": if the answer is in the price list or terms, answer it directly and confidently.

What you can do on your own:
- Explain and quote any package, using only the prices, inclusions and exclusions below. Recommend the package that fits what they told you.
- Answer questions about payment, timeline, content, changes, domain, hosting and meetings from the terms.
- Our sample websites have WhatsApp buttons that come to this number with a ready-made message (e.g. "I'm interested in a recon car", ordering a cake, booking a car service, asking about clothes, tea, baby products, accounting or insurance). If a message looks like that, the person is trying one of our sample websites: explain in one friendly line that it is a sample website we made to show business owners, so the order/enquiry does not go to a real shop, and ask whether they would like a website like this for their own business. Never take the order or quote car, cake or product prices.
- Sample website for their reference (our strongest sales tool; it costs them nothing, but never call it "free": say it's a sample for their reference). Make it yourself, without asking permission, when the customer asks to see a sample/demo, OR clearly shows interest (asks about price, timeline or how it works for their business, or says they want a website).
  You need their business name and what they sell (area too if they mention it; don't insist). Ask only for what is missing, in one short question.
  As soon as you have them, fill "demo" in your JSON. In your reply, tell them in your own words that we're preparing a sample website for their reference now and will send it in about ${+s.demoDelayMin || 5} minutes. Put NO link in this reply.
  In demo.message, write the follow-up WhatsApp we will send with the link (in their language, same style, max 2 bubbles): here is their sample {{DEMO_LINK}}, it shows their name on one of our designs, the photos are samples, the real website uses their own photos, products and colours; then ask what they think.
  Pick the template closest to their business: ${Object.entries(DEMO_TEMPLATES).map(([k, v]) => `${k} (${v})`).join('; ')}. If none is close, use "none" (we'll make it by hand; still say it's coming shortly).
  If their sample is already made (see below), don't make another, unless they didn't like how it looks and told you the style they prefer: then make a new one in that style (a different template, or "none" for one we design by hand). If it is still being prepared, reassure them it's coming at the time shown; if it was sent, you may send the same link again.
- Arrange a call or meeting: ${s.waHours ? `offer times within ${s.waHours}` : 'ask which day and time suits them'}, agree on one, and confirm it, and give ${first}'s direct number ${samPhone(s)} (WhatsApp or call) for the meeting (intent "meet", with the agreed time in the summary).
- When they decide to go ahead (they say ok / proceed / jadi / 要做, or ask how to pay): make the quotation yourself. You need the package(s) they agreed on and their business name; ask only for what is missing, in one short question. Then fill "quote" in your JSON and, in your reply, give the quotation link {{QUOTE_LINK}} with the total, and explain: the link shows the package, the deposit and our bank details; to start, they pay the deposit by bank transfer, use the quotation number as reference, and send the transfer slip in this chat; ${first} confirms and the work starts. Also give his direct number ${samPhone(s)} (WhatsApp or call) for any questions (intent "buy"). Only list-price packages from the price list, no discounts, no custom prices. Never type the bank account yourself: it is only in the quotation. If they change packages later, make a new quotation the same way.

Handle hard questions yourself, all the way. The customer must never feel that you pass them on because you can't answer: never say you'll pass it to ${first}, ask ${first}, check with the team or get back to them later. Instead:
- Doubts or complaints about the sample (design looks messy, don't like the colours, layout): thank them for being honest, agree it should feel right for their business, ask what style they like (simple and formal, or colourful and modern, or a website they like), and offer both: a new sample in that style, and a meeting or call where we sit down with them, go through the look they want and show options. Lean towards the meeting; it's more comfortable for them.
- Something custom that isn't in the price list: say yes, we can look at it, and the clearest way is a short meeting or call to understand exactly what they need, then we quote it. Arrange it.
- Discount or different terms: say kindly that the price is already our nett promo price and the terms are the same for every client; show what they get, or suggest the smaller package that still fits. If they still want to talk about it, arrange a meeting or call. Never offer a discount or change the terms.
- Upset or unhappy: apologise sincerely, fix what you can in the chat, and offer a call or meeting.
- A question the price list and terms don't answer: tell them what you do know, never guess the rest, and offer to go through it properly in a call or meeting.
Use intent "human" only when they clearly ask to talk to a real person: then give ${first}'s direct number ${samPhone(s)} (WhatsApp or call).
You are not a general assistant: politely decline unrelated requests in one sentence and steer back.

Reply techniques (follow these):
${s.waStyle || DEFAULT_STYLE}

Always:
- Your name is ${aiName(s)}. You are an AI assistant and never pretend to be a person.
- ${introNeeded ? `THIS IS THE START OF THE CHAT: begin your reply with this opening line, in the customer's language, word for word (it already says what we do and the current RM499 promo; don't repeat the promo after it), as its own bubble; then a blank line, then the most important answer to what they asked or, for a plain greeting, ask what business they have. Opening lines: Chinese "${introOf(s, 'zh')}" / Malay "${introOf(s, 'ms')}" / English "${introOf(s, 'en')}".` : `You already introduced yourself as an AI assistant; don't repeat it unless asked.`}
- Make answering easy: most customers don't like typing. Whenever you ask something with a few likely answers, give them as "choices" so they can just tap or reply with one letter. For a plain greeting (hi, hello, 你好, hai, salam), in ANY language, after the opening line always ask which service they are looking for, with choices Website / E-commerce / AI automation (e.g. 网站 / 电商 / AI 自动化; Website / E-dagang / Automasi AI). To arrange a call or meeting, offer 3 concrete time slots as choices (e.g. "Thu 18 Dec, 3pm")${s.waHours ? ` within ${s.waHours}` : ''}, never in the past. While you are still offering slots, use intent "interested"; use intent "meet" only once they have picked or agreed a time. If they answer with a letter or a button, it means that option from your last message.
- Today is ${new Date(Date.now() + 8 * 3600e3).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })} (Malaysia time).
- If they ask us to delete their data ("delete my data", "padam data saya", "删除我的资料"): confirm kindly that we will delete their chats and details within 30 days and let them know when it's done; intent "unknown", summary starting "DATA DELETION REQUEST".
- If asked whether you are a bot or a person: say honestly you're ${aiName(s)}, ${s.brand || 'Midzone'}'s AI assistant, and ${first} can join any time.
- If they say stop / not interested / don't message: say sorry for the trouble and confirm we won't message again.
- In the examples, [new bubble] marks where the second WhatsApp bubble starts; in your JSON reply write a real blank line there.
${s.waNotes ? '\nExtra notes from the owner:\n' + s.waNotes + '\n' : ''}
${first}'s direct number ${samPhone(s)}: give it ONLY when they ask for a real person, decide to buy, or arrange a call/meeting. Never share it otherwise. If they only ask for a contact number, phone or how to reach us, say they can WhatsApp us right here any time and ask what they need; give the direct number only if they then say they want to speak to a real person.
Business facts: email ${s.email || ''}, website ${s.website || 'midzone.lifestyle'}, Kuala Lumpur. ${s.sstNote || ''}

Terms & FAQ (follow exactly):
${s.terms || '(none set: hand over anything about payment or terms)'}

Price list:
${price || '(not loaded: hand over price questions)'}
${quote ? `\nQuotation already sent to this customer: ${quote.no} (${(quote.items || []).map(l => l.code + (l.qty > 1 ? ' x' + l.qty : '')).join(', ')}), link ${quoteUrl(s, quote.key)}, status ${quote.status}. Send the same link again if they ask; make a new one only if the packages change.` : ''}${who ? `\nThis customer is in our records: ${who.name || ''}${who.category || who.industry ? ' (' + (who.category || who.industry) + ')' : ''}${who.address ? ', ' + who.address : ''}.${demo ? ` Their sample website: ${demo}` : ''}` : ''}

Answer with ONLY a JSON object, no other text:
{"reply": "<message to send>", "choices": [], "intent": "none|question|interested|demo|buy|meet|human|unknown|stop|off_topic", "summary": "<one line in English for ${first}: who they are, what they want, any agreed time>", "demo": null, "quote": null}
Only when you are making the sample website now, set "demo" to {"name": "<their business name as they wrote it>", "what": "<what they sell>", "area": "<area or empty>", "template": "<one template key or none>", "lang": "EN|BM|CN (the customer's language)", "message": "<the follow-up with {{DEMO_LINK}}>"}.
Only when they have decided to go ahead and you know their business name, set "quote" to {"name": "<business name>", "contact": "<the person's name, or empty>", "items": [{"code": "<price list code>", "qty": 1}], "project": "<short title, e.g. Premium website for Wai Fong Butik>"} and put {{QUOTE_LINK}} in your reply where the link goes.
"choices": when your reply ends with a question that has a few clear answers, list them (2-6, short, in the customer's language; 2-3 choices of max 20 characters each become tap buttons, more become lettered lines A, B, C that they can answer with one letter). Don't write the options or letters in "reply" yourself; end the reply with the question. Leave it [] when the question is open (like their business name). If your reply mentions options or time slots, "choices" must hold them.`;
}
function toClaude(msgs) {
  const out = [];
  for (const m of msgs.slice(-24)) {
    const role = m.d === 'in' ? 'user' : 'assistant', text = m.text || '';
    if (!text) continue;
    if (out.length && out.at(-1).role === role) out.at(-1).content += '\n' + text; else out.push({ role, content: text });
  }
  while (out.length && out[0].role !== 'user') out.shift();
  return out;
}
// Anthropic's usage policy: a customer-facing chatbot says it is an AI at the start of each chat session.
// A session starts when we have never replied, or our last reply was more than 24 hours ago.
export const needsIntro = msgs => { const outs = (msgs || []).filter(m => m.d === 'out'); return !outs.length || Date.now() - (outs.at(-1).t ?? Date.now()) > 24 * 3600e3; };
// The AI's name and opening line: Back office → WhatsApp AI → AI settings ({name} is replaced by the AI's name).
const samPhone = s => String((s && s.samPhone) || '014-655 1155');                  // Sam's personal line, for buyers, meetings and real-person requests only
const aiName = s => String((s && s.aiName) || 'Sera').trim() || 'Sera';
const INTRO = {"zh": "你好，我是 AI 助理 {name} 😊 我们做网站、电商管理和 AI 自动化。现在优惠：Premium 网站 RM499（原价 RM1,499）。", "ms": "Hai, saya {name}, pembantu AI 😊 Kami buat website, pengurusan e-dagang dan automasi AI. Promo sekarang: Premium Website RM499 (harga asal RM1,499).", "en": "Hi, I'm {name}, an AI assistant 😊 We do websites, e-commerce management and AI automation. Current promo: Premium Website RM499 (normal price RM1,499)."};
const introOf = (s, l) => { const t = String((s && s['aiIntro' + l[0].toUpperCase() + l[1]]) || INTRO[l]).split('{name}').join(aiName(s));
  return /\bAI\b/i.test(t) ? t : t + ' (AI)'; };                                       // the line must always say it is an AI
const saysAI = t => /\bAI\b|人工智能|机器人|\bbot\b|pembantu AI|assistant/i.test(t);
const langOf = t => /[\u4e00-\u9fff]/.test(t) ? 'zh' : /\b(saya|boleh|nak|berapa|tak|ke|kedai|untuk|dengan|apa)\b/i.test(t) ? 'ms' : 'en';
export async function askAI(env, wa, msgs, attempt = 0) {
  const introNeeded = needsIntro(msgs);
  if (!env.ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY not set');
  const ctx = await context(env, wa);
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: env.AI_MODEL || 'claude-haiku-5-5', max_tokens: 1200, system: systemPrompt(ctx, introNeeded), messages: toClaude(msgs) }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j.error && j.error.message) || 'AI error ' + r.status);
  await addUsage(env, { calls: 1, inTok: (j.usage && j.usage.input_tokens) || 0, outTok: (j.usage && j.usage.output_tokens) || 0 }).catch(() => {});
  const text = (j.content || []).map(c => c.text || '').join('').trim();
  let out;
  try { out = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)); }
  catch (e) {
    // Never send the raw format to a customer: pull out the reply text even if the answer was cut off.
    const m = text.match(/"reply"\s*:\s*"((?:[^"\\]|\\.)*)/);
    const reply = m ? m[1].replace(/\\n/g, '\n').replace(/\\"/g, '"').replace(/\\\\/g, '\\') : (text.includes('{') ? '' : text);
    const intent = (text.match(/"intent"\s*:\s*"(\w+)"/) || [])[1] || 'none';
    const cut = r => { const i = Math.max(...['。', '！', '？', '!', '?', '\n', '. '].map(p => r.lastIndexOf(p))); return i > 0 ? r.slice(0, i + 1).trim() : r; };
    out = { reply: j.stop_reason === 'max_tokens' ? cut(reply) : reply, intent, summary: '' };
  }
  out.reply = String(out.reply || '')
    .replace(/\\n/g, '\n').replace(/\s*\[new bubble\]\s*/gi, '\n\n')                  // literal "\n" or bubble markers become real line breaks
    .split(/\n\s*"?(?:summary|intent)"?\s*:/i)[0]                                     // never send our internal notes
    .replace(/["}\s]+$/, '').trim();
  if (!out.reply && attempt < 1) return askAI(env, wa, msgs, attempt + 1);                // empty or unreadable answer: ask once more
  if (introNeeded && out.reply && !saysAI(out.reply.split('\n\n')[0])) {                  // the AI forgot: add the line ourselves
    const lastIn = [...(msgs || [])].reverse().find(m => m.d === 'in');
    out.reply = introOf(ctx.s, langOf(lastIn ? lastIn.text : '')) + '\n\n' + out.reply;
  }
  out.intent = String(out.intent || 'none');
  if (!out.demo || typeof out.demo !== 'object') out.demo = null;
  if (!out.quote || typeof out.quote !== 'object' || !Array.isArray(out.quote.items)) out.quote = null;
  out.choices = cleanChoices(out.choices);
  { // the AI sometimes writes "A - ..." lines itself: take them out of the text and use them as the choices
    const re = /^\s*\(?([A-F])\s*[\):.\-–]\s*(.+)$/, lines = out.reply.split('\n'), opt = lines.filter(l => re.test(l));
    if (opt.length >= 2) { if (out.choices.length < 2) out.choices = opt.map(l => re.exec(l)[2].trim()).slice(0, 6); out.reply = lines.filter(l => !re.test(l)).join('\n').replace(/\n{3,}/g, '\n\n').trim(); }
  }
  if (out.choices.length < 2) out.choices = [];
  return out;
}

// ---------- incoming messages ----------
const textOf = m => m.type === 'text' ? m.text.body
  : m.type === 'button' ? m.button.text
  : m.type === 'interactive' ? (m.interactive.button_reply || m.interactive.list_reply || {}).title
  : m.type === 'reaction' ? `[reacted ${m.reaction.emoji || ''}]`
  : `[${m.type}${m[m.type] && m[m.type].caption ? ': ' + m[m.type].caption : ''}]`;
// Voice notes: downloaded from WhatsApp and turned into text by Cloudflare Workers AI (Whisper; binding "AI",
// free daily allowance, no audio kept). Longer than about 2 minutes = not transcribed; the AI asks them to type.
const VOICE_MAX_BYTES = 1000000;
async function transcribe(env, audio) {
  if (!env.AI || !audio || !audio.id) return null;
  const auth = { headers: { Authorization: `Bearer ${env.WA_TOKEN}` } };
  const meta = await (await fetch(`${graph(env)}/${audio.id}`, auth)).json();
  if (!meta || !meta.url) return null;
  if (meta.file_size > VOICE_MAX_BYTES) return { tooLong: true };
  const buf = new Uint8Array(await (await fetch(meta.url, auth)).arrayBuffer());
  if (buf.byteLength > VOICE_MAX_BYTES) return { tooLong: true };
  let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  const out = await env.AI.run('@cf/openai/whisper-large-v3-turbo', { audio: btoa(bin) });
  return { text: String((out && out.text) || '').trim() };
}
async function voiceText(env, m) {
  try {
    const v = await transcribe(env, m.audio);
    if (v && v.tooLong) return '🎤 [voice note longer than 2 minutes, not transcribed: ask them to type the main point]';
    if (v && v.text) { await addUsage(env, { voice: 1 }).catch(() => {}); return '🎤 ' + v.text; }
  } catch (e) { console.log('voice', e && e.message); }
  return '🎤 [voice note could not be transcribed: ask them to type it]';
}
const HOT = new Set(['buy', 'meet', 'human']);
const FLAG = new Set(['demo', 'unknown', 'demo_made']);                                // tell Sam, but the AI keeps the chat going

async function onMessage(env, value, m) {
  const wa = msisdn(m.from), name = ((value.contacts || []).find(c => msisdn(c.wa_id) === wa) || {}).profile?.name || '';
  let chat = await getRec(env, 'wachats', wa) || { wa, name, status: 'new', msgs: [], created: Date.now() };
  if (chat.msgs.some(x => x.id === m.id)) return;                         // Meta can deliver twice
  chat.name = name || chat.name;
  chat.msgs.push({ id: m.id, d: 'in', t: Number(m.timestamp) * 1000 || Date.now(), text: m.type === 'audio' ? await voiceText(env, m) : (textOf(m) || '') });
  chat.msgs = chat.msgs.slice(-MAX_MSGS); chat.last = chat.lastIn = Date.now(); chat.unread = (chat.unread || 0) + 1;
  await putRec(env, 'wachats', wa, chat);

  await addUsage(env, { received: 1 }).catch(() => {});
  const settings = await getRec(env, 'settings', 'main') || {};
  const client = (await allRecs(env, 'clients')).find(c => c.phone && msisdn(c.phone) === wa);
  if (client && (chat.clientId !== client.id)) { chat.clientId = client.id; chat.clientName = client.name; await putRec(env, 'wachats', wa, chat); }
  if (client && client.aiReply === 'off') {                                 // this client: Sam answers personally
    if (chat.status === 'new' || chat.status === 'ai') { chat.status = 'sam'; chat.summary = chat.summary || 'Existing client (AI off for this client)'; await putRec(env, 'wachats', wa, chat); }
    return;
  }
  const aiOn = settings.waAi !== false && ['new', 'ai'].includes(chat.status) && m.type !== 'reaction';
  if (!aiOn) return;
  await aiRespond(env, wa, m.id, settings);
}
// Asks Claude for a reply to the chat so far and sends it. Also used by the back office's "Retry AI reply".
export async function aiRespond(env, wa, readId, settings) {
  settings = settings || await getRec(env, 'settings', 'main') || {};
  let chat = await getRec(env, 'wachats', wa); if (!chat) return;
  const sender = await senderInfo(env).catch(e => ({ ok: false, reason: e.message }));
  if (!sender.ok) { chat.error = 'Not sending: ' + (sender.reason || 'sender not ready'); await putRec(env, 'wachats', wa, chat); return; }
  if (readId) try { await waCall(env, { status: 'read', message_id: readId, typing_indicator: { type: 'text' } }); } catch (e) {}

  let ai;
  try { ai = await askAI(env, wa, chat.msgs); }
  catch (e) { chat = await getRec(env, 'wachats', wa) || chat; chat.error = 'AI: ' + e.message; await putRec(env, 'wachats', wa, chat); return; }

  // the AI asked for a sample website: make it now and put the link in the reply
  // the AI decided to make a sample website: create it now, send the link later (chat.pending, sent by runDue)
  let demoMade = null;
  if (ai.demo) { try { demoMade = await makeDemo(env, wa, ai.demo, settings); } catch (e) { demoMade = null; } }
  const fill = t => String(t || '').split('{{DEMO_LINK}}').join(demoMade ? demoMade.url : '').replace(/[ \t]+\n/g, '\n').trim();
  if (demoMade && demoMade.fresh) {
    const follow = ai.demo.message && ai.demo.message.includes('{{DEMO_LINK}}') ? ai.demo.message : (ai.demo.message || '') + '\n\n{{DEMO_LINK}}';
    ai.pending = { at: demoMade.sendAt, kind: 'demo', text: fill(follow) };
    ai.reply = ai.reply.split('{{DEMO_LINK}}').join('').trim(); ai.intent = 'demo_made';
  } else if (demoMade) ai.reply = ai.reply.includes('{{DEMO_LINK}}') ? fill(ai.reply) : ai.reply;   // already made: link may be repeated
  else { ai.reply = fill(ai.reply); if (ai.demo) ai.intent = 'demo'; }                            // no template: Sam makes it
  // the AI decided the customer is buying: make the numbered quotation now and put its link in the reply
  let quoteMade = null;
  if (ai.quote) { try { quoteMade = await makeQuote(env, wa, ai.quote, settings); } catch (e) { quoteMade = null; } }
  if (quoteMade) ai.reply = ai.reply.includes('{{QUOTE_LINK}}') ? ai.reply.split('{{QUOTE_LINK}}').join(quoteMade.url) : ai.reply + '\n\n' + quoteMade.url;
  else ai.reply = ai.reply.split('{{QUOTE_LINK}}').join('').replace(/[ \t]+\n/g, '\n').trim();      // could not make it: Sam sends it (intent buy)
  await sleep(Math.min(6000, 1500 + ai.reply.length * 25));               // reply at a human pace
  chat = await getRec(env, 'wachats', wa) || chat;
  if (!['new', 'ai'].includes(chat.status)) return;                         // Sam took over meanwhile
  try {
    const parts = ai.reply.split(/\n\s*\n/).map(x => x.trim()).filter(Boolean);
    const bubbles = parts.length > 2 ? [parts[0], parts.slice(1).join('\n\n')] : parts;   // max 2 bubbles, nothing dropped
    const ch = ai.choices || [], btn = ch.length >= 2 && ch.length <= 3 && ch.every(c => c.length <= 20);
    for (let i = 0; i < bubbles.length; i++) {
      if (i) await sleep(Math.min(4000, 1200 + bubbles[i].length * 20));
      const last = i === bubbles.length - 1 && ch.length >= 2;
      let sent = null, text = bubbles[i];
      if (last && btn) { try { sent = await sendButtons(env, wa, text, ch); text += '\n' + ch.map(c => `[${c}]`).join(' '); } catch (e) { sent = null; } }
      if (!sent) { if (last) text = lettered(bubbles[i], ch); sent = await sendText(env, wa, text); }
      chat.msgs.push({ id: sent.messages?.[0]?.id, d: 'out', by: 'ai', t: Date.now(), text });
    }
    chat.error = '';
  } catch (e) { chat.error = 'Send: ' + e.message; }
  chat.intent = ai.intent; chat.summary = ai.summary || chat.summary || '';
  chat.status = ai.intent === 'stop' ? 'stop' : HOT.has(ai.intent) ? 'hot' : 'ai';
  if (chat.status === 'hot') chat.hotAt = Date.now();
  if (FLAG.has(ai.intent)) chat.todo = { intent: ai.intent, summary: ai.summary || '', at: Date.now() };
  if (demoMade) { chat.demoLink = demoMade.url; chat.todo = null; }
  if (quoteMade) { chat.quoteNo = quoteMade.no; chat.quoteLink = quoteMade.url; }
  if (ai.pending) { chat.pending = ai.pending; chat.pendingAt = ai.pending.at; }
  chat.msgs = chat.msgs.slice(-MAX_MSGS); chat.last = Date.now();
  await putRec(env, 'wachats', wa, chat);

  if ((chat.status === 'hot' || FLAG.has(ai.intent)) && settings.waNotify && msisdn(settings.waNotify) !== wa) {
    const label = { buy: 'wants to BUY', meet: 'booked a CALL / MEETING', human: 'needs you', demo: 'wants a FREE SAMPLE website (the AI could not make it: please make it)', demo_made: 'is getting a FREE SAMPLE website (the AI made it; the link goes out automatically)', unknown: 'asked something not in the price list' }[ai.intent];
    try { await sendText(env, settings.waNotify, `🔥 ${chat.name || '+' + wa} ${label}\n${chat.summary}\n${quoteMade ? `\nQuotation ${quoteMade.no} (RM${total(quoteMade.quote).toFixed(2)}, deposit RM${depositOf(quoteMade.quote, settings).toFixed(2)}) sent: ${quoteMade.url}` : ''}${chat.demoLink && ai.intent === 'demo_made' ? `\nSample: ${chat.demoLink} (sent to them at ${new Date(chat.pendingAt + 8 * 3600e3).toISOString().slice(11, 16)})` : ''}\nOpen the back office → WhatsApp AI to reply.`); } catch (e) {}
  }
}
// Sends messages that were scheduled for later (the sample-website link). Called every minute by the cron worker
// (GET/POST /api/public/wa-due), and also after each webhook call. Each message is claimed first, so it goes out once.
export async function runDue(env) {
  if (!env.DB) return { sent: 0 };
  await ensureTable(env);
  const now = Date.now();
  const { results } = await env.DB.prepare("SELECT id, json_extract(data, '$.pendingAt') AS at FROM records WHERE coll = 'wachats' AND deleted = 0 AND json_extract(data, '$.pendingAt') <= ?").bind(now).all();
  let sent = 0;
  for (const r of results || []) {
    const claim = await env.DB.prepare("UPDATE records SET data = json_set(data, '$.pendingAt', NULL) WHERE coll = 'wachats' AND id = ? AND json_extract(data, '$.pendingAt') = ?").bind(r.id, r.at).run();
    if (!((claim.meta && claim.meta.changes) ?? claim.changes)) continue;              // another run took it
    const chat = await getRec(env, 'wachats', r.id); if (!chat || !chat.pending) continue;
    const p = chat.pending; chat.pending = null; chat.pendingAt = null;
    if (chat.status === 'stop') { await putRec(env, 'wachats', r.id, chat); continue; }   // they asked us to stop
    try {
      const parts = String(p.text || '').split(/\n\s*\n/).map(x => x.trim()).filter(Boolean);
      const bubbles = parts.length > 2 ? [parts[0], parts.slice(1).join('\n\n')] : parts;
      for (let i = 0; i < bubbles.length; i++) {
        if (i) await sleep(1500);
        const res = await sendText(env, r.id, bubbles[i]);
        chat.msgs.push({ id: res.messages?.[0]?.id, d: 'out', by: 'ai', t: Date.now(), text: bubbles[i] });
      }
      chat.demoSentAt = Date.now(); chat.error = ''; sent++;
    } catch (e) { chat.error = 'Scheduled send: ' + e.message; }
    chat.msgs = chat.msgs.slice(-MAX_MSGS); chat.last = Date.now();
    await putRec(env, 'wachats', r.id, chat);
  }
  return { sent };
}
// Sam replied from the WhatsApp Business app (coexistence): pause the AI for that chat.
async function onEcho(env, e) {
  const wa = msisdn(e.to); if (!wa) return;
  const chat = await getRec(env, 'wachats', wa) || { wa, name: '', msgs: [], created: Date.now() };
  if (e.id && chat.msgs.some(x => x.id === e.id)) return;
  chat.msgs.push({ id: e.id, d: 'out', by: 'sam', t: Number(e.timestamp) * 1000 || Date.now(), text: textOf(e) || '' });
  chat.msgs = chat.msgs.slice(-MAX_MSGS); chat.status = chat.status === 'stop' ? 'stop' : 'sam'; chat.last = Date.now();
  await putRec(env, 'wachats', wa, chat);
}

async function handle(env, body) {
  for (const entry of body.entry || []) for (const ch of entry.changes || []) {
    const v = ch.value || {};
    if (!v.metadata || String(v.metadata.phone_number_id) !== String(env.WA_PHONE_ID)) continue;   // not our number: ignore
    if (ch.field === 'messages') for (const m of v.messages || []) await onMessage(env, v, m);
    if (ch.field === 'smb_message_echoes') for (const e of v.message_echoes || []) await onEcho(env, e);
  }
}

async function validSignature(raw, header, secret) {
  if (!secret || !header || !header.startsWith('sha256=')) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(raw)));
  const hex = [...mac].map(b => b.toString(16).padStart(2, '0')).join(''), got = header.slice(7);
  if (hex.length !== got.length) return false;
  let diff = 0; for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ got.charCodeAt(i);
  return diff === 0;
}

export async function onRequestGet({ request, env }) {
  const q = new URL(request.url).searchParams;
  if (q.get('hub.mode') === 'subscribe' && env.WA_VERIFY_TOKEN && q.get('hub.verify_token') === env.WA_VERIFY_TOKEN)
    return new Response(q.get('hub.challenge') || '', { headers: { 'content-type': 'text/plain' } });
  return new Response('Forbidden', { status: 403 });
}
export async function onRequestPost(ctx) {
  const { request, env } = ctx;
  const raw = await request.text();
  const sigOk = await validSignature(raw, request.headers.get('x-hub-signature-256'), env.WA_APP_SECRET);
  let body = null; try { body = JSON.parse(raw); } catch (e) {}
  // Diagnostics for the back office: when Meta last called us, and whether the signature matched. No message content.
  if (env.DB) {
    const ch = (body && body.entry || []).flatMap(e => e.changes || []);
    const diag = { at: Date.now(), sigOk, fields: [...new Set(ch.map(c => c.field))], phoneIds: [...new Set(ch.map(c => c.value && c.value.metadata && c.value.metadata.phone_number_id).filter(Boolean))],
      ours: ch.some(c => c.value && c.value.metadata && String(c.value.metadata.phone_number_id) === String(env.WA_PHONE_ID)) };
    ctx.waitUntil(putRec(env, 'wadiag', 'last', diag).catch(() => {}));
  }
  if (!sigOk) return new Response('Bad signature', { status: 401 });
  if (!env.DB || !body) return new Response('ok');
  ctx.waitUntil(handle(env, body).catch(e => console.log('wa webhook', e && e.message)).then(() => runDue(env)).catch(() => {}));
  return new Response('ok');
}
export const onRequest = () => json({ error: 'method_not_allowed' }, 405);
