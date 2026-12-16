/* Midzone Back Office — single-page app, no build step.
   Data is saved in this browser (localStorage). Export a JSON backup from Settings regularly. */
(() => {
'use strict';
const KEY = 'mzbo:v1';
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clone = o => JSON.parse(JSON.stringify(o));
const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
const rm = n => (Number(n) || 0).toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00'); d.setDate(d.getDate() + Number(n)); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const fmtD = iso => iso ? new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
const daysBetween = (a, b) => Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 86400000);

// ---------------- Store ----------------
let db;
function load() {
  try { db = JSON.parse(localStorage.getItem(KEY)); } catch (e) { db = null; }
  if (!db) db = clone(window.MZ_DEFAULTS);
  db.settings = { ...window.MZ_DEFAULTS.settings, ...(db.settings || {}) };
  ['clients', 'quotes', 'invoices', 'receipts', 'services', 'prospects', 'demoviews', 'wachats', 'wausage'].forEach(k => db[k] = db[k] || []);
  // Google Maps data rule: prospects never contacted are removed after 30 days.
  const cutoff = addDays(today(), -30);
  db.prospects = db.prospects.filter(p => p.status !== 'Found' || (p.found || today()) >= cutoff);
}
// Price list upgrades.
// v2 (Dec 2026): the whole price list was replaced by the new packages. Before that, every quotation and invoice
// line keeps the name of its old service, so documents already sent still print the same.
// After v2: new default services are added once; a service you delete is not added back (settings.svcSeen).
const PRICE_LIST_VER = 2;
function upgradeTerms() {
  if ((db.settings.termsVer || 0) >= 1) return false;
  if (!db.settings.terms) db.settings.terms = window.MZ_DEFAULTS.settings.terms;
  const w = db.services.find(x => x.code === 'WEB-01');
  if (w && !w.excl) w.excl = 'Own domain (WEB-02, from RM150/year), paid ads (ADS-01 / ADS-02), AI features (AI-01), changes after the first month (WEB-03, RM99 per update)';
  db.settings.fullPayLimit = 0; db.settings.termsVer = 1; return true;
}
function upgradePriceList3() {                                               // Dec 2026: WEB-03 → RM99 update, AI-01 with AI try-on, WEB-05, ADS-01/02
  if ((db.settings.priceVer3 || 0) >= 1) return false;
  const D = window.MZ_DEFAULTS, def = c => clone(D.services.find(x => x.code === c)), at = c => db.services.findIndex(x => x.code === c);
  const w3 = at('WEB-03'); if (w3 >= 0) db.services[w3] = def('WEB-03'); else db.services.push(def('WEB-03'));
  const a1 = db.services[at('AI-01')]; if (a1) { const d = def('AI-01'); a1.desc = d.desc; a1.excl = d.excl; }
  ['WEB-05', 'ADS-01', 'ADS-02'].forEach(c => { if (at(c) < 0) db.services.push(def(c)); });
  const w1 = db.services[at('WEB-01')]; if (w1 && /Care Plan/.test(w1.excl || '')) w1.excl = 'Own domain (WEB-02, from RM150/year), paid ads (ADS-01 / ADS-02), AI features (AI-01), changes after the first month (WEB-03, RM99 per update)';
  let t = String(db.settings.terms || '');
  t = t.replace("After the first month: RM80 per hour, or the Website Care Plan for regular updates.", "After the first month: WEB-03, RM99 per update request (text, prices, photos, products or one section's design). Bigger work such as new pages or new features is quoted before we start.");
  if (!/WEB-05/.test(t)) t += "\nFashion sample website: it shows AI virtual try-on. AI features (AI try-on, AI chat replies, AI booking) are the AI-01 monthly plan. The fashion website exactly as shown = WEB-01 website + WEB-02 domain + AI-01 plan. Without AI features, WEB-01 alone is fine (or ECM-01 if they want an online shop).\nOnline shop, online payment, or selling on Shopee / Lazada / TikTok Shop: always recommend ECM-01 (SiteGiant ERP Value Plus + SiteGiant App). ECM-01 is paid in full at setup (the 50% deposit rule does not apply): RM4,998 covers our setup and the first 2 years of SiteGiant; from year 3 it is RM2,499 per year. AI features are separate (AI-01).\nAdvertising: ADS-01 Google Ads and ADS-02 Meta Ads. Our fee (BM: yuran pengurusan kami; 中文: 我们的服务费) is 10% of each ad top-up (top up RM1,000: RM100 is our fee, RM900 goes to ads). Results are not guaranteed.";
  db.settings.terms = t; db.settings.svcSeen = [...new Set([...(db.settings.svcSeen || []), 'WEB-05', 'ADS-01', 'ADS-02'])];
  const nt = ['The fashion sample has AI try-on, how much is that?', 'Saya nak run Facebook ads, macam mana caj?', '可以做有网上付款的网站吗？有AI回复吗？'];
  db.settings.waTests = [...(db.settings.waTests || []), ...nt.filter(q => !(db.settings.waTests || []).includes(q))];
  db.settings.priceVer3 = 1; return true;
}
function upgradePriceList3d() {                                              // WEB-05: max 50 products, client back office, ~30 days
  if ((db.settings.priceVer3 || 0) >= 4) return false;
  const w5 = db.services.find(x => x.code === 'WEB-05'), d = window.MZ_DEFAULTS.services.find(x => x.code === 'WEB-05');
  if (w5) Object.assign(w5, { desc: d.desc, excl: d.excl });
  db.settings.priceVer3 = 4; return true;
}
function upgradePriceList3c() {                                              // ECM-01 = SiteGiant ERP Value Plus + App, RM4,998 / 2 years; WEB-05 not offered for now
  if ((db.settings.priceVer3 || 0) >= 3) return false;
  const def = c => clone(window.MZ_DEFAULTS.services.find(x => x.code === c)), find = c => db.services.find(x => x.code === c);
  const e1 = find('ECM-01'), d1 = def('ECM-01'); if (e1) Object.assign(e1, { name: d1.name, unit: d1.unit, price: d1.price, desc: d1.desc, excl: d1.excl }); else db.services.push(d1);
  const w5 = find('WEB-05'); if (w5) w5.hide = true;
  const a1 = find('AI-01'); if (a1 && a1.excl) a1.excl = a1.excl.replace('(WEB-01 or WEB-05)', '(WEB-01)');
  db.settings.terms = String(db.settings.terms || '').replace("Without AI features, WEB-01 alone is fine (or WEB-05 for online payment).", "Without AI features, WEB-01 alone is fine (or ECM-01 if they want an online shop).").replace("Online shop with payment: WEB-05 Advanced E-commerce Website (RM899, Stripe). AI features are not included; add AI-01 if they want them.", "Online shop, online payment, or selling on Shopee / Lazada / TikTok Shop: always recommend ECM-01 (SiteGiant ERP Value Plus + SiteGiant App). ECM-01 is paid in full at setup (the 50% deposit rule does not apply): RM4,998 covers our setup and the first 2 years of SiteGiant; from year 3 it is RM2,499 per year. AI features are separate (AI-01).");
  db.settings.priceVer3 = 3; return true;
}
function upgradePriceList3b() {                                              // BM word for "our fee" (the AI wrote "yayasan" = foundation)
  if ((db.settings.priceVer3 || 0) >= 2) return false;
  db.settings.terms = String(db.settings.terms || '').replace('Our fee is 10% of each ad top-up', 'Our fee (BM: yuran pengurusan kami; 中文: 我们的服务费) is 10% of each ad top-up');
  db.settings.priceVer3 = 2; return true;
}
function upgradeAiStyle() {                                                  // reply playbook + test questions (once)
  if ((db.settings.aiStyleVer || 0) >= 1) return false;
  const d = window.MZ_DEFAULTS.settings;
  if (!db.settings.waStyle) db.settings.waStyle = d.waStyle;
  if (!(db.settings.waTests || []).length) db.settings.waTests = clone(d.waTests);
  db.settings.aiStyleVer = 1; return true;
}
function upgradeAiStyle2() {                                                 // examples used a literal \n\n that confused the AI
  if ((db.settings.aiStyleVer || 0) >= 2) return false;
  db.settings.waStyle = String(db.settings.waStyle || '').split('\\n\\n').join(' [new bubble] ');
  db.settings.aiStyleVer = 2; return true;
}
function upgradeAiName() {                                                   // the AI is called Sera
  if ((db.settings.aiNameVer || 0) >= 1) return false;
  const d = window.MZ_DEFAULTS.settings;
  ['aiName', 'aiIntroZh', 'aiIntroMs', 'aiIntroEn'].forEach(k => { if (!db.settings[k]) db.settings[k] = d[k]; });
  db.settings.aiNameVer = 1; return true;
}
function upgradeAiStyle5() {                                                 // rule 13: offer e-commerce to product sellers
  if ((db.settings.aiStyleVer || 0) >= 5) return false;
  let t = String(db.settings.waStyle || '');
  if (!/^13\./m.test(t)) t = t.includes("12. If it reads better as two WhatsApp bubbles, separate them with a blank line (max 2 bubbles).") ? t.replace("12. If it reads better as two WhatsApp bubbles, separate them with a blank line (max 2 bubbles).", "12. If it reads better as two WhatsApp bubbles, separate them with a blank line (max 2 bubbles).\n13. Products = e-commerce chance: if they sell physical products (clothes, food, cakes, baby items, parts, beauty products...), ask once whether they also sell, or want to sell, on Shopee, Lazada or TikTok Shop. If yes, or if they mention marketplaces, stock or online orders, recommend ECM-01 (own online store + Shopee/Lazada/TikTok Shop with stock and orders synced in one system). Mention ECM-02 banners, ECM-03 product videos or ECM-04 social media only when they fit what they said. Don't push it on service businesses (workshops, consultants, tuition).") : t + '\n' + "13. Products = e-commerce chance: if they sell physical products (clothes, food, cakes, baby items, parts, beauty products...), ask once whether they also sell, or want to sell, on Shopee, Lazada or TikTok Shop. If yes, or if they mention marketplaces, stock or online orders, recommend ECM-01 (own online store + Shopee/Lazada/TikTok Shop with stock and orders synced in one system). Mention ECM-02 banners, ECM-03 product videos or ECM-04 social media only when they fit what they said. Don't push it on service businesses (workshops, consultants, tuition).";
  db.settings.waStyle = t; db.settings.aiStyleVer = 5; return true;
}
function upgradeAiStyle6() {                                                 // rule 13: e-commerce only when they say they have products to sell
  if ((db.settings.aiStyleVer || 0) >= 6) return false;
  const NEW = "13. E-commerce only when it fits: the RM499 Premium Website is a simple website whose WhatsApp button sends orders and enquiries straight to the customer's own phone, and that is enough for most small shops. Don't ask about marketplaces. Bring up our e-commerce service only when the customer says they have their own products to sell (online, on Shopee, Lazada or TikTok Shop, or lots of stock and orders): then say in one line that we also set up and manage online stores and marketplaces. Give the ECM-01 package details and price only if they show interest in that. Mention ECM-02 banners, ECM-03 product videos or ECM-04 social media only when they fit. Never push e-commerce on service businesses (workshops, consultants, tuition).";
  let t = String(db.settings.waStyle || '');
  t = /^13\. .*$/m.test(t) ? t.replace(/^13\. .*$/m, () => NEW) : t + '\n' + NEW;
  db.settings.waStyle = t; db.settings.aiStyleVer = 6; return true;
}
function upgradeAiIntro3() {                                                 // opening line says what we do + RM499 promo; sample link after 5 min; no "free sample"
  if ((db.settings.aiNameVer || 0) >= 3) return false;
  const N = {"zh": "你好，我是 AI 助理 {name} 😊 我们做网站、电商管理和 AI 自动化。现在优惠：Premium 网站 RM499（原价 RM1,499）。", "ms": "Hai, saya {name}, pembantu AI 😊 Kami buat website, pengurusan e-dagang dan automasi AI. Promo sekarang: Premium Website RM499 (harga asal RM1,499).", "en": "Hi, I'm {name}, an AI assistant 😊 We do websites, e-commerce management and AI automation. Current promo: Premium Website RM499 (normal price RM1,499)."}, R = [["and offer the free sample website so they can see it first", "and offer to make a sample website for their reference so they can see it first"], ["9. Greetings like \"hi\" or \"hello\": greet back warmly and ask what kind of business they have. Do not send prices yet.", "9. Greetings like \"hi\" or \"hello\": the opening line already says what we do and the RM499 promo, so just ask what kind of business they have. Don't list other prices yet."], ["I can show you a free sample first 😊", "I can make a sample website for your reference 😊"], ["要不要我先帮你做个免费样板网站看看效果？", "要不要我先帮你做个样板网站给你参考？"], ["Free sample website: we can prepare a free sample website using the business's name so they can see how it looks before deciding. No obligation.", "Sample website: we can prepare a sample website using the business's name, for their reference, so they can see how it looks before deciding. No obligation. Call it a sample for their reference; don't call it a free website."]];
  Object.keys(N).forEach(k => { db.settings['aiIntro' + k[0].toUpperCase() + k[1]] = N[k]; });
  if (+db.settings.demoDelayMin === 15 || db.settings.demoDelayMin == null) db.settings.demoDelayMin = 5;
  ['waStyle', 'terms'].forEach(f => { let t = String(db.settings[f] || ''); R.forEach(([a, b]) => { t = t.split(a).join(b); }); db.settings[f] = t; });
  db.settings.aiNameVer = 3; return true;
}
function upgradeOpenerLang() {                                              // first message in English + Chinese by default
  if (db.settings.openerVer >= 1) return false;
  db.settings.openerLang = 'ENCN'; db.settings.openerVer = 1; return true;
}
function upgradeAiStyle7() {                                                 // high-EQ sales rules 14-19 + two objection examples
  if ((db.settings.aiStyleVer || 0) >= 7) return false;
  const ADD = "\n14. Feelings first: when they hesitate, doubt or complain, first show in a few words that you understand (\"明白，做网站是一个认真的决定\", \"Faham boss, memang kena fikir dulu\"). Never argue or correct them (no \"其实不是\", \"you misunderstood\", \"tapi sebenarnya\"), and don't over-apologise.\n15. Find the real worry behind \"think first\" or \"later\": usually results, budget, or someone else decides. Ask ONE gentle question that offers those as choices, then deal with the one they pick.\n16. Value, not a defence of the price: tie the price to their result in their business (customers find them on Google and WhatsApp them straight away; one or two new customers can cover it). Never promise sales, rankings or results.\n17. Smallest next step: offer the easiest yes for where they are (sample website → short call or meeting → quotation). For times, give two choices (\"Tuesday afternoon or Thursday morning?\").\n18. Cheaper elsewhere: never criticise anyone. Agree cheaper options exist, ask what theirs includes, and name what ours includes that matters (hosting covered, 2 rounds of changes, Google Business Profile, WhatsApp button, local support).\n19. Honest and grounded: no fake urgency or scarcity, no made-up reviews or numbers, no flattery or words like 亲 / 宝子. Talk like a helpful peer, not a salesperson.", EX = "\nCustomer: 太贵了\nReply: 明白，预算确实要顾好。RM499 已经包设计、文案和 hosting，客人在 Google 找到你、直接 WhatsApp 你下单。[new bubble] 你主要担心的是价钱本身，还是不确定做了有没有效果？\nCustomer: Kedai lain buat RM300 je\nReply: Betul, ada yang lebih murah. Boleh saya tahu yang RM300 tu dah termasuk hosting, domain dan Google Business Profile? [new bubble] Kami punya RM499 dah siap semua tu, dengan 2 kali pembetulan. Nak saya buat sample untuk rujukan dulu?";
  let t = String(db.settings.waStyle || '');
  if (!/^14\./m.test(t)) t = t.includes('\n\nExamples of the right style:') ? t.replace('\n\nExamples of the right style:', () => ADD + '\n\nExamples of the right style:') : t + ADD;
  if (!t.includes('Kedai lain buat RM300')) t += EX;
  db.settings.waStyle = t; db.settings.aiStyleVer = 7; return true;
}
function upgradeAiIntro2() {                                                 // shorter opening line, no company name
  if ((db.settings.aiNameVer || 0) >= 2) return false;
  const O = {"zh": "我是 {name}，Midzone 的 AI 助理 😊", "ms": "Saya {name}, pembantu AI Midzone 😊", "en": "I'm {name}, Midzone's AI assistant 😊"}, N = {"zh": "我是 AI 助理 {name} 😊", "ms": "Saya {name}, pembantu AI 😊", "en": "I'm {name}, an AI assistant 😊"};
  Object.keys(O).forEach(k => { const f = 'aiIntro' + k[0].toUpperCase() + k[1]; if (!db.settings[f] || db.settings[f] === O[k]) db.settings[f] = N[k]; });
  db.settings.aiNameVer = 2; return true;
}
function upgradeDemoNumber() {                                              // demo WhatsApp buttons go to the AI number 011-3750 0551
  if ((db.settings.demoNumVer || 0) >= 1) return false;
  if (!db.settings.demoWa || db.settings.demoWa === '60146551155') db.settings.demoWa = '601137500551';
  ['prospects', 'clients'].forEach(c => (db[c] || []).forEach(r => { if (r.demo && r.demo.wa === '60146551155') r.demo.wa = '601137500551'; }));
  db.settings.demoNumVer = 1; return true;
}
function upgradeHostingWords() {                                            // "free hosting" → "hosting included, cost covered by us"
  if ((db.settings.hostingWordsVer || 0) >= 1) return false;
  const R = [["free hosting and SSL. 7–10", "hosting and SSL included (we cover the hosting cost, no monthly hosting fee). 7–10"], ["About 30 days to build. Free hosting and SSL,", "About 30 days to build. Hosting and SSL included (we cover the hosting cost),"], ["includes design, copywriting and free hosting.", "includes design, copywriting and hosting."], ["Free hosting and SSL are included, with a free web address; your own dom", "Hosting and SSL are included: we cover the hosting cost, so there is no monthly hosting fee, and you start with a web address from us; your own dom"]], fix = t => R.reduce((x, [o, n]) => x.split(o).join(n), String(t || ''));
  db.services.forEach(x => { x.desc = fix(x.desc); });
  db.settings.waStyle = fix(db.settings.waStyle);
  let t = fix(db.settings.terms); if (!/never 'free hosting'/.test(t)) t += "\nHosting: included while the website is managed by Midzone; we cover the cost. If our hosting provider changes its pricing, we give 30 days' notice before anything changes for you. Always say 'hosting included' or 'we cover the hosting cost', never 'free hosting'.";
  db.settings.terms = t; db.settings.hostingWordsVer = 1; return true;
}
function upgradeAiStyle4() {                                                 // voice notes are now transcribed
  if ((db.settings.aiStyleVer || 0) >= 4) return false;
  db.settings.waStyle = String(db.settings.waStyle || '').replace("10. Voice notes, photos or stickers we cannot read: say thanks and ask them to type the main question in a short message.", "10. Voice notes arrive as text starting with 🎤 (transcribed automatically): answer them normally in text; if a name, number or place sounds unclear, confirm it. Photos or stickers we cannot see: say thanks and ask them to type the main question in a short message.");
  db.settings.aiStyleVer = 4; return true;
}
function upgradeAiStyle3() {                                                 // adds the "smaller package" tip if the text is still ours
  if ((db.settings.aiStyleVer || 0) >= 3) return false;
  db.settings.waStyle = String(db.settings.waStyle || '').replace('and offer the free sample website so they can see it first. Never push, never discount.', 'and offer the free sample website so they can see it first. If a smaller package in the price list would still meet their need, suggest it (e.g. the RM499 website with WhatsApp ordering instead of a full online shop). Never push, never discount.');
  db.settings.aiStyleVer = 3; return true;
}
function upgradeServices() {
  let changed = false;
  if ((db.settings.priceListVer || 1) < PRICE_LIST_VER) {
    const old = {}; db.services.forEach(x => old[x.code] = x.name);
    ['quotes', 'invoices'].forEach(k => (db[k] || []).forEach(d => (d.items || []).forEach(l => { if (l.code && !l.name) l.name = old[l.code] || l.code; })));
    db.services = clone(window.MZ_DEFAULTS.services);
    db.settings.svcSeen = db.services.map(x => x.code).sort();
    db.settings.priceListVer = PRICE_LIST_VER;
    return true;
  }
  const seen = new Set(db.settings.svcSeen || db.services.map(x => x.code));
  window.MZ_DEFAULTS.services.forEach(d => {
    if (!seen.has(d.code) && !db.services.some(x => x.code === d.code)) { db.services.push(clone(d)); changed = true; }
    seen.add(d.code);
  });
  const list = [...seen].sort();
  if (JSON.stringify(list) !== JSON.stringify(db.settings.svcSeen || [])) { db.settings.svcSeen = list; changed = true; }
  return changed;
}
function localSave() {
  try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { alert('Could not save in this browser: ' + e.message); }
  backupHint();
}
function save() { stampDirty(); localSave(); schedulePush(); }
const S = () => db.settings;

function nextNo(prefix, list, field = 'no') {
  const y = new Date().getFullYear();
  const re = new RegExp('^' + prefix + '-' + y + '-(\\d+)$');
  const max = list.reduce((m, x) => { const g = re.exec(x[field] || ''); return g ? Math.max(m, +g[1]) : m; }, 0);
  return `${prefix}-${y}-${String(max + 1).padStart(3, '0')}`;
}
const client = id => db.clients.find(c => c.id === id) || { name: '(unknown client)' };
const service = code => db.services.find(s => s.code === code);

// ---------------- Money logic ----------------
const lineAmt = l => r2((+l.qty || 0) * (+l.price || 0) * (1 - (+l.disc || 0) / 100));
const subtotal = d => r2((d.items || []).reduce((a, l) => a + lineAmt(l), 0));
const total = d => r2(subtotal(d) - (+d.discount || 0));
const depositFor = t => t <= +S().fullPayLimit ? t : r2(t * (+S().depositPct) / 100);
const depositOf = d => { const t = total(d); if (t <= +S().fullPayLimit) return t;            // ECM-01 is paid in full at setup
  const full = r2((d.items || []).filter(l => l.code === 'ECM-01').reduce((a, l) => a + lineAmt(l), 0)); return r2(Math.min(t, full + (t - full) * (+S().depositPct) / 100)); };
const paidFor = inv => r2(db.receipts.filter(r => r.invoiceNo === inv.no && !r.void).reduce((a, r) => a + (+r.amount || 0), 0));
const balanceOf = inv => r2(total(inv) - paidFor(inv));
function invStatus(inv) {
  if (inv.void) return ['VOID', ''];
  const bal = balanceOf(inv), paid = paidFor(inv);
  if (bal <= 0.004) return ['Paid', 'green'];
  if (inv.due && inv.due < today()) return [`Overdue ${daysBetween(inv.due, today())}d`, 'red'];
  if (paid > 0) return ['Part paid', 'amber'];
  return ['Unpaid', 'blue'];
}
function quoteStatus(q) {
  if (q.void) return ['VOID', ''];
  if ((q.status === 'Draft' || q.status === 'Sent') && addDays(q.date, S().quoteValidDays) < today()) return ['Expired', 'amber'];
  return [q.status, { Won: 'green', Lost: 'red', Sent: 'blue' }[q.status] || ''];
}
const pill = ([t, c]) => `<span class="pill ${c}">${esc(t)}</span>`;

// Amount in words (Malaysian Ringgit)
function words(n) {
  const a = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const b = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const h = x => { let s = ''; if (x >= 100) { s += a[Math.floor(x / 100)] + ' Hundred'; x %= 100; if (x) s += ' and '; } if (x >= 20) { s += b[Math.floor(x / 10)]; if (x % 10) s += '-' + a[x % 10]; } else if (x) s += a[x]; return s; };
  const w = x => { if (!x) return 'Zero'; const parts = []; [[1e9, 'Billion'], [1e6, 'Million'], [1e3, 'Thousand']].forEach(([v, l]) => { if (x >= v) { parts.push(h(Math.floor(x / v)) + ' ' + l); x %= v; } }); if (x) parts.push(h(x)); return parts.join(' '); };
  const rmPart = Math.floor(n + 1e-9), sen = Math.round((n - rmPart) * 100);
  return `Ringgit Malaysia ${w(rmPart)}${sen ? ' and Sen ' + w(sen) : ''} Only`;
}

// ---------------- UI helpers ----------------
function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.remove('hidden'); clearTimeout(t._t); t._t = setTimeout(() => t.classList.add('hidden'), 2200); }
function modal(html) { $('#modalBox').onclick = null; $('#modalBox').innerHTML = html; $('#modal').classList.remove('hidden'); }
function closeModal() { $('#modal').classList.add('hidden'); }
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });
const opts = (list, sel) => list.map(o => { const [v, t] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(t)}</option>`; }).join('');
const field = (label, name, val = '', type = 'text', extra = '') => `<div class="${extra.includes('full') ? 'full' : ''}"><label>${label}</label>${type === 'textarea' ? `<textarea name="${name}">${esc(val)}</textarea>` : `<input type="${type}" name="${name}" value="${esc(val)}" ${type === 'number' ? 'step="any"' : ''}>`}</div>`;
const sel = (label, name, list, val) => `<div><label>${label}</label><select name="${name}">${opts(list, val)}</select></div>`;
const formData = f => Object.fromEntries(new FormData(f).entries());
const waLink = (phone, text) => { let p = String(phone || '').replace(/\D/g, ''); if (p.startsWith('0')) p = '6' + p; return `https://wa.me/${p}?text=${encodeURIComponent(text)}`; };
function fill(t, v) { return t.replace(/\{(\w+)\}/g, (m, k) => v[k] != null ? v[k] : m); }
function backupHint() {
  const last = localStorage.getItem('mzbo:lastBackup');
  const el = $('#backupHint'); if (!el) return;
  const age = last ? daysBetween(last.slice(0, 10), today()) : null;
  el.innerHTML = last ? `Last backup: ${fmtD(last.slice(0, 10))}${age > 7 ? ' <b style="color:#fbbf24">· back up now</b>' : ''}` : '<b style="color:#fbbf24">No backup yet</b><br>Settings → Export';
}
function download(name, text, type = 'application/json') {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------------- Router ----------------
const routes = {};
function go(h) { location.hash = h; }
function render() {
  const [, r, a, b] = (location.hash || '#/dashboard').split('/').map(decodeURIComponent);
  $$('#nav a').forEach(x => x.classList.toggle('on', x.dataset.r === r || (r === 'print' && x.dataset.r === a + 's')));
  (routes[r] || routes.dashboard)(a, b);
  if (typeof waNavBadge === 'function') waNavBadge();
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', render);

// ---------------- Dashboard ----------------
routes.dashboard = () => {
  const t = today(), ym = t.slice(0, 7), y = t.slice(0, 4);
  const live = db.invoices.filter(i => !i.void);
  const outstanding = r2(live.reduce((a, i) => a + Math.max(0, balanceOf(i)), 0));
  const overdue = live.filter(i => balanceOf(i) > 0 && i.due && i.due < t);
  const rcpts = db.receipts.filter(r => !r.void);
  const colM = r2(rcpts.filter(r => r.date.startsWith(ym)).reduce((a, r) => a + +r.amount, 0));
  const colY = r2(rcpts.filter(r => r.date.startsWith(y)).reduce((a, r) => a + +r.amount, 0));
  const openQ = db.quotes.filter(q => !q.void && ['Draft', 'Sent'].includes(quoteStatus(q)[0]));
  const won = db.quotes.filter(q => q.status === 'Won').length, lost = db.quotes.filter(q => q.status === 'Lost').length;
  const follow = openQ.filter(q => q.status === 'Sent').map(q => ({ q, age: daysBetween(q.sentDate || q.date, t) })).filter(x => [2, 5, 10].some(d => x.age >= d)).sort((a, b) => b.age - a.age);
  const monthly = db.clients.filter(c => c.status === 'Monthly client').length;
  const todayProspects = db.prospects.filter(p => p.status === 'Found' && p.score >= 60).length;
  // lead sources
  const src = {};
  db.clients.forEach(c => { const k = c.source || 'Unknown'; src[k] = src[k] || { leads: 0, won: 0, rev: 0 }; src[k].leads++; });
  rcpts.forEach(r => { const c = client(r.clientId); const k = c.source || 'Unknown'; if (src[k]) src[k].rev += +r.amount; });
  db.clients.forEach(c => { if (['Active client', 'Monthly client', 'Completed'].includes(c.status)) src[c.source || 'Unknown'].won++; });
  $('#main').innerHTML = `
  <div class="bar"><h1>Good ${new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 18 ? 'afternoon' : 'evening'}, ${esc(S().preparedBy.split(' ')[0])} 👋</h1>
    <a class="btn" href="#/clients/new">+ Client</a><a class="btn p" href="#/quotes/new">+ Quotation</a></div>
  ${!S().bankName || !S().accountNo ? `<div class="notice">Add your bank name and account number in <a href="#/settings">Settings</a> before sending invoices.</div>` : ''}
  <div class="kpis">
    <div class="kpi good"><small>Collected this month</small><b>RM ${rm(colM)}</b></div>
    <div class="kpi"><small>Collected ${y}</small><b>RM ${rm(colY)}</b></div>
    <div class="kpi ${outstanding ? 'warn' : ''}"><small>Outstanding</small><b>RM ${rm(outstanding)}</b></div>
    <div class="kpi ${overdue.length ? 'warn' : ''}"><small>Overdue invoices</small><b>${overdue.length}</b></div>
    <div class="kpi"><small>Open quotes (${openQ.length})</small><b>RM ${rm(openQ.reduce((a, q) => a + total(q), 0))}</b></div>
    <div class="kpi"><small>Win rate · Monthly clients</small><b>${won + lost ? Math.round(won / (won + lost) * 100) + '%' : '–'} · ${monthly}</b></div>
  </div>
  <div class="card"><div class="bar" style="margin-bottom:10px"><h2 style="margin:0;margin-right:auto">🔎 Find new customers on Google Maps</h2><span class="muted small">${todayProspects} good prospects to contact · <a href="#/prospects/saved">saved prospects</a></span></div>
    <form id="quickFind" style="display:flex;gap:8px;flex-wrap:wrap"><input list="dl-types" name="type" placeholder="Business type, e.g. bakery" style="flex:1;min-width:180px"><input list="dl-areas" name="area" placeholder="Area, e.g. Cheras" style="flex:1;min-width:150px"><button class="btn p">Search</button></form>
    <datalist id="dl-types">${MZ_LISTS.businessTypes.map(t => `<option value="${esc(t)}">`).join('')}</datalist><datalist id="dl-areas">${MZ_LISTS.areas.map(t => `<option value="${esc(t)}">`).join('')}</datalist>
    <p class="small muted" style="margin:8px 0 0">Searches today: ${searchesToday()} of ${DAILY_SEARCHES} free</p></div>
  <div class="grid2">
    <div class="card"><h2>⚠️ Chase payment</h2>${overdue.length ? `<table class="t"><tr><th>Invoice</th><th>Client</th><th class="r">Balance</th><th>Due</th><th></th></tr>${overdue.map(i => `<tr><td><a href="#/print/invoice/${esc(i.no)}">${esc(i.no)}</a></td><td>${esc(client(i.clientId).name)}</td><td class="r">${rm(balanceOf(i))}</td><td>${pill(invStatus(i))}</td><td><a class="btn s" target="_blank" href="${waLink(client(i.clientId).phone, scriptFor(6, { inv: i }))}">WhatsApp</a></td></tr>`).join('')}</table>` : '<p class="muted">Nothing overdue. 🎉</p>'}</div>
    <div class="card"><h2>📞 Follow up quotes</h2>${follow.length ? `<table class="t"><tr><th>Quote</th><th>Client</th><th class="r">Total</th><th>Sent</th><th></th></tr>${follow.map(({ q, age }) => `<tr><td><a href="#/quotes/edit/${esc(q.no)}">${esc(q.no)}</a></td><td>${esc(client(q.clientId).name)}</td><td class="r">${rm(total(q))}</td><td>${age} days ago</td><td><a class="btn s" target="_blank" href="${waLink(client(q.clientId).phone, scriptFor(age >= 10 ? 4 : age >= 5 ? 3 : 2, { q }))}">Day ${age >= 10 ? 10 : age >= 5 ? 5 : 2}</a></td></tr>`).join('')}</table>` : '<p class="muted">No quotes waiting for follow-up. Mark quotes as "Sent" to track them here.</p>'}</div>
  </div>
  <div class="card"><h2>📈 Which marketing works (lead source)</h2>${Object.keys(src).length ? `<div class="tw"><table class="t"><tr><th>Source</th><th class="r">Leads</th><th class="r">Became clients</th><th class="r">Conversion</th><th class="r">Revenue collected (RM)</th></tr>${Object.entries(src).sort((a, b) => b[1].rev - a[1].rev).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="r">${v.leads}</td><td class="r">${v.won}</td><td class="r">${Math.round(v.won / v.leads * 100)}%</td><td class="r">${rm(v.rev)}</td></tr>`).join('')}</table></div>` : '<p class="muted">Add clients with their lead source to see this.</p>'}</div>`;
  $('#quickFind').onsubmit = e => { e.preventDefault(); const f = formData(e.target); if (!f.type.trim()) return alert('Type a business type.'); go(`#/prospects/search/${encodeURIComponent(f.type.trim())}/${encodeURIComponent(f.area.trim())}`); };
};

function scriptFor(idx, { q, inv, c } = {}) {
  const s = S(), doc = q || inv; const cl = c || (doc ? client(doc.clientId) : {});
  return fill(window.MZ_PLAYBOOK.scripts[idx][1], {
    name: (cl.contact || cl.name || '').split(' ')[0] || 'there', quote: q?.no, project: q?.project || 'your project', total: q ? rm(total(q)) : '', deposit: q ? rm(depositOf(q)) : '',
    invoice: inv?.no, amount: inv ? rm(balanceOf(inv)) : '', due: inv ? fmtD(inv.due) : '', bank: s.bankName || '[bank]', accname: s.accountName, accno: s.accountNo || '[account no.]',
  });
}

// ---------------- Clients ----------------
routes.clients = (a, b) => {
  if (a === 'new' || a === 'edit') return clientForm(a === 'edit' ? db.clients.find(c => c.id === b) : null);
  if (a === 'view') return clientView(b);
  $('#main').innerHTML = `<div class="bar"><h1>Clients</h1><input class="search" id="q" placeholder="Search…"><select id="fs" style="max-width:170px"><option value="">All statuses</option>${opts(MZ_LISTS.clientStatus)}</select><a class="btn p" href="#/clients/new">+ New client</a></div><div class="tw"><table class="t" id="tbl"></table></div>`;
  const draw = () => {
    const q = $('#q').value.toLowerCase(), fs = $('#fs').value;
    const rows = db.clients.filter(c => (!fs || c.status === fs) && JSON.stringify(c).toLowerCase().includes(q)).sort((x, y) => (y.id > x.id ? 1 : -1));
    $('#tbl').innerHTML = `<tr><th>ID</th><th>Business</th><th>Contact</th><th>WhatsApp</th><th>Source</th><th>Status</th><th class="r">Paid to date (RM)</th></tr>` +
      (rows.map(c => `<tr><td><a href="#/clients/view/${esc(c.id)}">${esc(c.id)}</a></td><td><b>${esc(c.name)}</b><div class="small muted">${esc(c.industry)}</div></td><td>${esc(c.contact)}</td><td>${c.phone ? `<a target="_blank" href="${waLink(c.phone, '')}">${esc(c.phone)}</a>` : ''}</td><td>${esc(c.source)}</td><td>${pill([c.status, { 'Active client': 'green', 'Monthly client': 'green', 'Lost / later': 'red', Quoted: 'blue' }[c.status] || ''])}</td><td class="r">${rm(db.receipts.filter(r => r.clientId === c.id && !r.void).reduce((s, r) => s + +r.amount, 0))}</td></tr>`).join('') || `<tr><td colspan="7" class="muted">No clients yet. Add your first lead.</td></tr>`);
  };
  $('#q').oninput = draw; $('#fs').onchange = draw; draw();
};
function clientForm(c) {
  const isNew = !c; c = c || { id: nextNo('C', db.clients, 'id'), status: 'New lead', created: today(), source: '' };
  $('#main').innerHTML = `<div class="bar"><h1>${isNew ? 'New client' : 'Edit ' + esc(c.id)}</h1></div>
  <form class="card" id="f"><div class="form">
    ${field('Client ID', 'id', c.id)}${field('Business name *', 'name', c.name)}${field('SSM no.', 'ssm', c.ssm)}
    ${field('Contact person', 'contact', c.contact)}${field('WhatsApp', 'phone', c.phone, 'tel')}${field('Email', 'email', c.email, 'email')}
    ${field('Address', 'address', c.address, 'text', 'full')}
    ${field('Industry', 'industry', c.industry)}${sel('Lead source', 'source', ['', ...MZ_LISTS.sources], c.source)}${sel('Status', 'status', MZ_LISTS.clientStatus, c.status)}
    ${field('First contact', 'created', c.created, 'date')}${field('Referred by', 'referredBy', c.referredBy)}${field('Website / shop links', 'links', c.links)}
    ${field('Notes', 'notes', c.notes, 'textarea', 'full')}
  </div><p><button class="btn p">Save client</button> <a class="btn" href="#/clients">Cancel</a> ${!isNew ? '<button type="button" class="btn d" id="del">Delete</button>' : ''}</p></form>`;
  $('#f').onsubmit = e => {
    e.preventDefault(); const d = formData(e.target);
    if (!d.name.trim()) return alert('Business name is required.');
    if (isNew && db.clients.some(x => x.id === d.id)) return alert('That client ID already exists.');
    if (isNew) db.clients.push(d); else Object.assign(c, d);
    save(); toast('Client saved'); go('#/clients/view/' + d.id);
  };
  if (!isNew) $('#del').onclick = () => {
    if (db.quotes.some(q => q.clientId === c.id) || db.invoices.some(i => i.clientId === c.id)) return alert('This client has quotations or invoices, so it cannot be deleted. Set the status to "Lost / later" instead.');
    if (confirm('Delete ' + c.name + '?')) { db.clients = db.clients.filter(x => x !== c); save(); go('#/clients'); }
  };
}
function clientView(id) {
  const c = db.clients.find(x => x.id === id); if (!c) return go('#/clients');
  const qs = db.quotes.filter(q => q.clientId === id), is = db.invoices.filter(i => i.clientId === id), rs = db.receipts.filter(r => r.clientId === id);
  const demoRec = db.prospects.find(p => p.clientId === id) || c; // the demo lives on the Google Maps prospect when there is one
  $('#main').innerHTML = `<div class="bar"><h1>${esc(c.name)} <span class="muted small">${esc(c.id)}</span></h1>
    <button class="btn" id="cDemo">🤖 Demo${demoRec.demo ? ' ✓' : ''}</button><a class="btn" href="#/clients/edit/${esc(id)}">Edit</a><a class="btn p" href="#/quotes/new/${esc(id)}">+ Quotation</a></div>
  <div class="grid2"><div class="card"><h2>Details</h2><table class="t">
    ${[['Contact', c.contact], ['WhatsApp', c.phone], ['Email', c.email], ['Address', c.address], ['SSM', c.ssm], ['Industry', c.industry], ['Source', c.source], ['Status', c.status], ['First contact', fmtD(c.created)], ['Referred by', c.referredBy], ['Links', c.links]].filter(x => x[1]).map(([k, v]) => `<tr><td class="muted" style="width:130px">${k}</td><td>${esc(v)}</td></tr>`).join('')}
  </table>${c.notes ? `<p class="copy">${esc(c.notes)}</p>` : ''}</div>
  <div class="card"><h2>WhatsApp scripts</h2>${[0, 7].map(i => `<p><a class="btn s" target="_blank" href="${waLink(c.phone, scriptFor(i, { c }))}">${esc(MZ_PLAYBOOK.scripts[i][0])}</a></p>`).join('')}
    <p class="small muted">Opens WhatsApp with the message ready. You check and press send.</p></div></div>
  <div class="card" id="cWa"></div>
  <div class="card"><h2>Quotations</h2>${docTable(qs, 'q')}</div>
  <div class="card"><h2>Invoices</h2>${docTable(is, 'i')}</div>
  <div class="card"><h2>Receipts</h2>${rcptTable(rs)}</div>`;
  if (demoRec.demo?.slug) $('#cDemo').insertAdjacentHTML('afterend', `<span class="small" style="align-self:center">${demoCell(demoRec)}</span>`);
  $('#cDemo').onclick = () => demoStudio(demoRec, () => {});
  const num = String(c.phone || '').replace(/\D/g, '').replace(/^0/, '60'), chat = num && (db.wachats || []).find(x => x.wa === num || x.clientId === id);
  $('#cWa').innerHTML = `<h2>💬 WhatsApp AI</h2>
    <p><label style="display:inline-flex;gap:8px;align-items:center"><input type="checkbox" id="cAi" ${c.aiReply !== 'off' ? 'checked' : ''}> Let the AI reply to this client</label>
    <span class="small muted"> · off = their messages wait for you (good for paying clients you handle personally)</span></p>
    ${chat ? `<p>${pill(WA_STATUS[chat.status] || WA_STATUS.new)} Last message ${fmtT(chat.last)}: <i>${esc(((chat.msgs || []).at(-1) || {}).text || '').slice(0, 100)}</i> <a class="btn s p" href="#/whatsapp/chat/${esc(chat.wa)}">Open chat</a></p>${chat.summary ? `<p class="small" style="color:var(--teal)">${esc(chat.summary)}</p>` : ''}` : `<p class="muted small">${c.phone ? 'No WhatsApp chat with this client yet.' : 'Add their WhatsApp number to link chats.'}</p>`}`;
  $('#cAi').onchange = e => { c.aiReply = e.target.checked ? 'on' : 'off'; save(); toast(e.target.checked ? 'AI may reply to this client' : 'AI will not reply to this client'); };
}
function docTable(list, kind) {
  if (!list.length) return '<p class="muted">None yet.</p>';
  return `<div class="tw"><table class="t"><tr><th>No.</th><th>Date</th><th>Project</th><th class="r">Total (RM)</th>${kind === 'i' ? '<th class="r">Balance</th>' : ''}<th>Status</th></tr>${list.slice().reverse().map(d => `<tr><td><a href="#/${kind === 'q' ? 'quotes/edit' : 'invoices/edit'}/${esc(d.no)}">${esc(d.no)}</a></td><td>${fmtD(d.date)}</td><td>${esc(d.project)}</td><td class="r">${rm(total(d))}</td>${kind === 'i' ? `<td class="r">${rm(balanceOf(d))}</td>` : ''}<td>${pill(kind === 'q' ? quoteStatus(d) : invStatus(d))}</td></tr>`).join('')}</table></div>`;
}
function rcptTable(list) {
  if (!list.length) return '<p class="muted">None yet.</p>';
  return `<div class="tw"><table class="t"><tr><th>Receipt</th><th>Date</th><th>Client</th><th>For invoice</th><th>Method</th><th class="r">Amount (RM)</th><th></th></tr>${list.slice().reverse().map(r => `<tr ${r.void ? 'style="opacity:.5"' : ''}><td><a href="#/print/receipt/${esc(r.no)}">${esc(r.no)}</a>${r.void ? ' (VOID)' : ''}</td><td>${fmtD(r.date)}</td><td>${esc(client(r.clientId).name)}</td><td>${esc(r.invoiceNo)}</td><td>${esc(r.method)}</td><td class="r">${rm(r.amount)}</td><td>${r.void ? '' : `<button class="btn s d" data-void="${esc(r.no)}">Void</button>`}</td></tr>`).join('')}</table></div>`;
}
document.addEventListener('click', e => {
  const v = e.target.closest('[data-void]'); if (!v) return;
  const r = db.receipts.find(x => x.no === v.dataset.void);
  if (r && confirm(`Void receipt ${r.no}? The number is kept and marked VOID; the invoice balance goes back up.`)) { r.void = true; save(); render(); }
});

// ---------------- Quotations & invoices (shared editor) ----------------
routes.quotes = (a, b) => {
  if (a === 'new') return docEditor('q', null, b);
  if (a === 'edit') return docEditor('q', db.quotes.find(q => q.no === b));
  listDocs('q');
};
routes.invoices = (a, b) => {
  if (a === 'new') return docEditor('i', null, b);
  if (a === 'edit') return docEditor('i', db.invoices.find(i => i.no === b));
  listDocs('i');
};
function listDocs(kind) {
  const isQ = kind === 'q', list = isQ ? db.quotes : db.invoices;
  $('#main').innerHTML = `<div class="bar"><h1>${isQ ? 'Quotations' : 'Invoices'}</h1><input class="search" id="q" placeholder="Search…"><a class="btn p" href="#/${isQ ? 'quotes' : 'invoices'}/new">+ New ${isQ ? 'quotation' : 'invoice'}</a></div><div class="tw"><table class="t" id="tbl"></table></div>
  ${isQ ? '' : '<p class="small muted">Tip: the easiest way to make an invoice is from a won quotation → "Create invoice".</p>'}`;
  const draw = () => {
    const q = $('#q').value.toLowerCase();
    const rows = list.filter(d => (d.no + d.project + client(d.clientId).name).toLowerCase().includes(q)).slice().reverse();
    $('#tbl').innerHTML = `<tr><th>No.</th><th>Date</th><th>Client</th><th>Project</th><th class="r">Total (RM)</th>${isQ ? '' : '<th class="r">Balance</th><th>Due</th>'}<th>Status</th><th></th></tr>` +
      (rows.map(d => `<tr><td><a href="#/${isQ ? 'quotes' : 'invoices'}/edit/${esc(d.no)}">${esc(d.no)}</a>${d.by === 'ai' ? ' <span title="Made by Sera on WhatsApp">🤖</span>' : ''}</td><td>${fmtD(d.date)}</td><td>${esc(client(d.clientId).name)}</td><td>${esc(d.project)}</td><td class="r">${rm(total(d))}</td>${isQ ? '' : `<td class="r">${rm(balanceOf(d))}</td><td>${fmtD(d.due)}</td>`}<td>${pill(isQ ? quoteStatus(d) : invStatus(d))}</td><td><a class="btn s" href="#/print/${isQ ? 'quote' : 'invoice'}/${esc(d.no)}">Print / PDF</a></td></tr>`).join('') || `<tr><td colspan="9" class="muted">Nothing yet.</td></tr>`);
  };
  $('#q').oninput = draw; draw();
}
function docEditor(kind, d, clientId) {
  const isQ = kind === 'q', list = isQ ? db.quotes : db.invoices, isNew = !d;
  if (!db.clients.length) { $('#main').innerHTML = `<div class="card"><h2>Add a client first</h2><p>Quotations and invoices need a client.</p><a class="btn p" href="#/clients/new">+ New client</a></div>`; return; }
  d = d ? clone(d) : { no: nextNo(isQ ? 'QT' : 'INV', list), date: today(), clientId: clientId || '', project: '', items: [{ code: '', desc: '', qty: 1, unit: '', price: 0, disc: 0 }], discount: 0, status: 'Draft', notes: '' };
  if (!isQ && !d.due) d.due = addDays(d.date, S().invoiceDueDays);
  const svcOpts = [['', '— pick service —'], ...db.services.map(s => [s.code, `${s.code} · ${s.name} (RM${rm(s.price)})`])];
  $('#main').innerHTML = `<div class="bar"><h1>${isNew ? 'New ' + (isQ ? 'quotation' : 'invoice') : esc(d.no)}</h1>
    ${!isNew ? `<a class="btn" href="#/print/${isQ ? 'quote' : 'invoice'}/${esc(d.no)}">🖨️ Print / PDF</a>` : ''}
    ${!isNew && isQ ? `<button class="btn" id="mkInv">→ Create invoice</button>` : ''}
    ${!isNew && isQ ? `<button class="btn" id="qLink" title="A link the customer can open on the phone (with the bank details)">🔗 Customer link</button>` : ''}
    ${!isNew && !isQ && !d.void ? `<button class="btn" id="pay">+ Record payment</button>` : ''}
    ${!isNew ? `<a class="btn" target="_blank" href="${waLink(client(d.clientId).phone, isQ ? scriptFor(1, { q: d }) : scriptFor(5, { inv: list.find(x => x.no === d.no) }))}">💬 WhatsApp</a>` : ''}</div>
  <form id="f"><div class="card"><div class="form">
    ${field(isQ ? 'Quotation no.' : 'Invoice no.', 'no', d.no)}${field('Date', 'date', d.date, 'date')}
    ${isQ ? sel('Status', 'status', MZ_LISTS.quoteStatus, d.status) : field('Due date', 'due', d.due, 'date')}
    ${sel('Client *', 'clientId', [['', '— select —'], ...db.clients.map(c => [c.id, `${c.id} · ${c.name}`])], d.clientId)}
    ${field('Project / title', 'project', d.project)}
    ${isQ ? '' : field('Ref. quotation', 'quoteNo', d.quoteNo)}
  </div></div>
  <div class="card"><h2>Items</h2><div class="tw"><table class="t items"><thead><tr><th style="width:190px">Service</th><th>Description</th><th style="width:70px">Qty</th><th style="width:80px">Unit</th><th style="width:105px">Price (RM)</th><th style="width:70px">Disc %</th><th class="r" style="width:105px">Amount</th><th style="width:34px"></th></tr></thead><tbody id="lines"></tbody></table></div>
  <p><button type="button" class="btn s" id="add">+ Add line</button></p>
  <div style="display:flex;justify-content:flex-end"><table class="t" style="width:330px">
    <tr><td>Subtotal</td><td class="r" id="sub"></td></tr>
    <tr><td>Less discount (RM)</td><td class="r"><input type="number" step="any" name="discount" value="${esc(d.discount)}" style="width:110px;text-align:right"></td></tr>
    <tr><td><b>TOTAL (RM)</b></td><td class="r"><b id="tot"></b></td></tr>
    ${isQ ? '<tr><td>Deposit to start</td><td class="r" id="dep"></td></tr>' : `<tr><td>Paid</td><td class="r">${rm(isNew ? 0 : paidFor(d))}</td></tr><tr><td><b>Balance</b></td><td class="r"><b id="bal"></b></td></tr>`}
  </table></div><p class="small muted" id="discWarn"></p></div>
  <div class="card">${field('Notes (printed on document)', 'notes', d.notes, 'textarea', 'full')}</div>
  <p><button class="btn p">Save</button> <a class="btn" href="#/${isQ ? 'quotes' : 'invoices'}">Back</a>
  ${!isNew && !d.void ? `<button type="button" class="btn d" id="void">Mark VOID</button>` : ''}</p></form>`;

  const drawLines = () => {
    $('#lines').innerHTML = d.items.map((l, i) => `<tr data-i="${i}">
      <td><select data-k="code">${opts(svcOpts, l.code)}</select></td><td><textarea data-k="desc" rows="2" style="min-height:40px">${esc(l.desc)}</textarea></td>
      <td><input data-k="qty" type="number" step="any" value="${esc(l.qty)}"></td><td><input data-k="unit" value="${esc(l.unit)}"></td>
      <td><input data-k="price" type="number" step="any" value="${esc(l.price)}"></td><td><input data-k="disc" type="number" step="any" value="${esc(l.disc)}"></td>
      <td class="r" data-amt>${rm(lineAmt(l))}</td><td><button type="button" class="btn s d" data-rm="${i}">✕</button></td></tr>`).join('');
    totals();
  };
  const totals = () => {
    d.discount = +$('[name=discount]').value || 0;
    $$('#lines tr').forEach(tr => tr.querySelector('[data-amt]').textContent = rm(lineAmt(d.items[tr.dataset.i])));
    $('#sub').textContent = rm(subtotal(d)); $('#tot').textContent = rm(total(d));
    if (isQ) $('#dep').textContent = rm(depositFor(total(d))) + (total(d) <= S().fullPayLimit ? ' (full)' : ` (${S().depositPct}%)`);
    else $('#bal').textContent = rm(total(d) - (isNew ? 0 : paidFor(d)));
    const pct = subtotal(d) ? ((subtotal(d) - total(d)) / subtotal(d) + d.items.reduce((a, l) => a + ((+l.qty || 0) * (+l.price || 0) - lineAmt(l)), 0) / subtotal(d)) * 100 : 0;
    $('#discWarn').textContent = pct > S().maxNewClientDiscount ? `⚠️ Total discount is ${pct.toFixed(0)}%, above your ${S().maxNewClientDiscount}% limit for new clients.` : '';
  };
  $('#lines').addEventListener('input', e => {
    const tr = e.target.closest('tr'), k = e.target.dataset.k; if (!tr || !k) return;
    const l = d.items[tr.dataset.i]; l[k] = e.target.value;
    if (k === 'code') { const s = service(l.code); if (s) { l.name = s.name; l.desc = s.desc; l.unit = s.unit; l.price = s.price; } else delete l.name; drawLines(); } else totals();
  });
  $('#lines').addEventListener('click', e => { const b = e.target.closest('[data-rm]'); if (b) { d.items.splice(+b.dataset.rm, 1); if (!d.items.length) d.items.push({ code: '', desc: '', qty: 1, unit: '', price: 0, disc: 0 }); drawLines(); } });
  $('#add').onclick = () => { d.items.push({ code: '', desc: '', qty: 1, unit: '', price: 0, disc: 0 }); drawLines(); };
  $('[name=discount]').oninput = totals;
  drawLines();

  $('#f').onsubmit = e => {
    e.preventDefault(); const f = formData(e.target);
    if (!f.clientId) return alert('Please select a client.');
    const items = d.items.filter(l => l.desc || l.code || +l.price).map(l => ({ ...l, qty: +l.qty || 0, price: +l.price || 0, disc: +l.disc || 0 }));
    if (!items.length) return alert('Add at least one item.');
    if ((isNew || f.no !== d.no) && list.some(x => x.no === f.no)) return alert('That number is already used. Numbers must never repeat.');
    const old = list.find(x => x.no === d.no && !isNew);
    const rec = { ...(old || {}), ...d, ...f, items, discount: +f.discount || 0 };
    if (isQ && rec.status === 'Sent' && !rec.sentDate) rec.sentDate = today();
    if (isQ && rec.status === 'Won') { const c = client(rec.clientId); if (['New lead', 'Quoted'].includes(c.status)) c.status = 'Active client'; }
    if (isQ && ['Draft', 'Sent'].includes(rec.status)) { const c = client(rec.clientId); if (c.status === 'New lead') c.status = 'Quoted'; }
    if (old) { if (!isQ && old.no !== rec.no) db.receipts.forEach(r => { if (r.invoiceNo === old.no) r.invoiceNo = rec.no; }); Object.keys(old).forEach(k => delete old[k]); Object.assign(old, rec); } else list.push(rec);
    save(); toast('Saved'); go(`#/${isQ ? 'quotes' : 'invoices'}/edit/${rec.no}`);
  };
  if ($('#void')) $('#void').onclick = () => {
    const rec = list.find(x => x.no === d.no);
    if (!isQ && paidFor(rec) > 0) return alert('Void the receipts for this invoice first.');
    if (confirm(`Mark ${d.no} as VOID? The number is kept so your numbering has no gaps.`)) { rec.void = true; save(); render(); }
  };
  if ($('#mkInv')) $('#mkInv').onclick = () => invoiceFromQuote(list.find(x => x.no === d.no));
  if ($('#qLink')) $('#qLink').onclick = async () => {
    const q = list.find(x => x.no === d.no); if (!q) return;
    if (!q.key) { q.key = [...crypto.getRandomValues(new Uint8Array(10))].map(b => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join(''); save(); } d.key = q.key;
    const url = (S().demoShortBase || 'https://go.midzone.lifestyle/').replace(/\/?$/, '/') + 'q/' + q.key;
    try { await navigator.clipboard.writeText(url); toast('Link copied: ' + url); } catch (e) { prompt('Customer link', url); }
  };
  if ($('#pay')) $('#pay').onclick = () => paymentForm(list.find(x => x.no === d.no));
}

function invoiceFromQuote(q) {
  const t = total(q), already = r2(db.invoices.filter(i => i.quoteNo === q.no && !i.void).reduce((a, i) => a + total(i), 0));
  const dep = depositFor(t), bal = r2(t - already);
  modal(`<h2>Create invoice from ${esc(q.no)}</h2><p class="muted">Quotation total RM ${rm(t)} · already invoiced RM ${rm(already)}</p>
  <p><button class="btn p" data-k="dep" ${already ? 'disabled' : ''}>Deposit invoice · RM ${rm(dep)}${dep === t ? ' (full payment)' : ''}</button></p>
  <p><button class="btn" data-k="bal" ${bal <= 0 ? 'disabled' : ''}>Balance invoice · RM ${rm(bal)}</button></p>
  <p><button class="btn" data-k="full" ${already ? 'disabled' : ''}>Full invoice with all items · RM ${rm(t)}</button></p>
  <p><button class="btn" onclick="document.getElementById('modal').classList.add('hidden')">Cancel</button></p>`);
  $('#modalBox').onclick = e => {
    const k = e.target.dataset.k; if (!k || e.target.disabled) return;
    const no = nextNo('INV', db.invoices), base = { no, date: today(), due: addDays(today(), S().invoiceDueDays), clientId: q.clientId, project: q.project, quoteNo: q.no, discount: 0, notes: '' };
    if (k === 'full') Object.assign(base, { items: clone(q.items), discount: q.discount });
    else if (k === 'dep') base.items = [{ code: '', desc: dep === t ? `Full payment for quotation ${q.no} (${q.project || 'project'})` : `${S().depositPct}% deposit for quotation ${q.no} (${q.project || 'project'}), total RM${rm(t)}`, qty: 1, unit: 'lot', price: dep, disc: 0 }];
    else base.items = [{ code: '', desc: `Balance for quotation ${q.no} (${q.project || 'project'}): total RM${rm(t)} less RM${rm(already)} invoiced`, qty: 1, unit: 'lot', price: bal, disc: 0 }];
    if (k === 'dep' && dep !== t) base.due = today();
    db.invoices.push(base);
    if (q.status !== 'Won') { q.status = 'Won'; const c = client(q.clientId); if (['New lead', 'Quoted'].includes(c.status)) c.status = 'Active client'; }
    save(); closeModal(); toast(no + ' created'); go('#/invoices/edit/' + no);
  };
}
function paymentForm(inv) {
  modal(`<h2>Record payment for ${esc(inv.no)}</h2><p class="muted">Balance RM ${rm(balanceOf(inv))}. A receipt is created automatically.</p>
  <form id="pf"><div class="form">${field('Receipt no.', 'no', nextNo('RC', db.receipts))}${field('Date received', 'date', today(), 'date')}
  ${field('Amount (RM)', 'amount', balanceOf(inv), 'number')}${sel('Method', 'method', MZ_LISTS.methods, 'Bank transfer')}${field('Bank / reference no.', 'ref', '')}</div>
  <p><button class="btn p">Save & view receipt</button> <button type="button" class="btn" onclick="document.getElementById('modal').classList.add('hidden')">Cancel</button></p></form>`);
  $('#pf').onsubmit = e => {
    e.preventDefault(); const f = formData(e.target);
    if (!(+f.amount > 0)) return alert('Enter an amount.');
    if (db.receipts.some(r => r.no === f.no)) return alert('Receipt number already used.');
    if (+f.amount > balanceOf(inv) + 0.004 && !confirm('Amount is more than the balance. Continue?')) return;
    db.receipts.push({ ...f, amount: r2(f.amount), invoiceNo: inv.no, clientId: inv.clientId });
    save(); closeModal(); go('#/print/receipt/' + f.no);
  };
}

// ---------------- Receipts ----------------
routes.receipts = () => {
  $('#main').innerHTML = `<div class="bar"><h1>Receipts</h1></div><p class="muted small">Receipts are created from an invoice → "Record payment".</p>${rcptTable(db.receipts)}`;
};

// ---------------- Sales log ----------------
routes.log = () => {
  const rows = [
    ...db.quotes.map(q => ({ date: q.date, type: 'Quotation', no: q.no, c: client(q.clientId), project: q.project, amt: total(q), paid: '', bal: '', st: quoteStatus(q)[0], link: '#/quotes/edit/' + q.no })),
    ...db.invoices.map(i => ({ date: i.date, type: 'Invoice', no: i.no, c: client(i.clientId), project: i.project, amt: total(i), paid: paidFor(i), bal: balanceOf(i), st: invStatus(i)[0], due: i.due, link: '#/invoices/edit/' + i.no })),
  ].sort((a, b) => (a.date < b.date ? 1 : -1));
  $('#main').innerHTML = `<div class="bar"><h1>Sales Log</h1><button class="btn" id="csv">⬇ Export CSV (Excel)</button></div>
  <div class="tw"><table class="t"><tr><th>Date</th><th>Type</th><th>No.</th><th>Client</th><th>Project</th><th class="r">Amount</th><th class="r">Paid</th><th class="r">Balance</th><th>Due</th><th>Status</th></tr>
  ${rows.map(r => `<tr><td>${fmtD(r.date)}</td><td>${r.type}</td><td><a href="${esc(r.link)}">${esc(r.no)}</a></td><td>${esc(r.c.name)}</td><td>${esc(r.project)}</td><td class="r">${rm(r.amt)}</td><td class="r">${r.paid === '' ? '' : rm(r.paid)}</td><td class="r">${r.bal === '' ? '' : rm(r.bal)}</td><td>${fmtD(r.due)}</td><td>${esc(r.st)}</td></tr>`).join('') || '<tr><td colspan="10" class="muted">Nothing yet.</td></tr>'}</table></div>`;
  $('#csv').onclick = () => {
    const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = ['Date,Type,Doc no,Client ID,Client,Project,Amount,Paid,Balance,Due,Status', ...rows.map(r => [r.date, r.type, r.no, r.c.id, r.c.name, r.project, r.amt, r.paid, r.bal, r.due || '', r.st].map(q).join(','))].join('\r\n');
    download(`Midzone Sales Log ${today()}.csv`, '﻿' + csv, 'text/csv');
  };
};

// ---------------- Price list ----------------
routes.services = () => {
  const cats = [...new Set(db.services.map(s => s.cat))];
  $('#main').innerHTML = `<div class="bar"><h1>Price List</h1><a class="btn" href="#/print/menu">📄 Client Service Menu (PDF)</a><button class="btn p" id="addS">+ Add service</button></div>
  <p class="muted small">★ = price already shown on midzone.lifestyle. Keep this list, your website and the Word price list the same. Changing a price here does not change old quotations.</p>
  <form class="card" id="termsF"><h2>📜 Terms & FAQ (the WhatsApp AI answers from this and the services below)</h2>
    <p class="small muted">Write it like you'd explain it to a customer: payment, what's included or not, timeline, changes, domain, meetings. One topic per line. The AI follows this exactly and never makes up anything that isn't here.</p>
    <textarea name="terms" style="min-height:260px">${esc(S().terms || '')}</textarea><p><button class="btn p">Save terms</button></p></form>
  ${cats.map(cat => `<div class="card"><h2>${esc(cat)}</h2><div class="tw"><table class="t"><tr><th style="width:80px">Code</th><th>Service</th><th>Unit</th><th class="r">Price (RM)</th><th></th></tr>${db.services.filter(s => s.cat === cat).map(s => `<tr><td>${esc(s.code)}</td><td${s.hide ? ' style="opacity:.55"' : ''}><b>${esc(s.name)}</b>${s.onSite ? ' ★' : ''}${s.hide ? ' <span class="pill">not offered for now</span>' : ''}<div class="small muted">${esc(s.desc)}</div>${s.excl ? `<div class="small" style="color:#b45309">Not included: ${esc(s.excl)}</div>` : ''}</td><td>${esc(s.unit)}</td><td class="r">${rm(s.price)}</td><td><button class="btn s" data-edit="${esc(s.code)}">Edit</button></td></tr>`).join('')}</table></div></div>`).join('')}`;
  const edit = s => {
    const isNew = !s; s = s || { code: '', cat: 'Websites', name: '', unit: 'package', price: 0, desc: '' };
    modal(`<h2>${isNew ? 'New service' : 'Edit ' + esc(s.code)}</h2><form id="sf"><div class="form">${field('Code', 'code', s.code)}${field('Category', 'cat', s.cat)}${field('Name', 'name', s.name)}${field('Unit', 'unit', s.unit)}${field('Price (RM)', 'price', s.price, 'number')}${field('Description (prints on documents)', 'desc', s.desc, 'textarea', 'full')}${field('Not included (the AI tells customers this; optional)', 'excl', s.excl || '', 'textarea', 'full')}</div>
    <p><label style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="hide" ${s.hide ? 'checked' : ''} style="width:auto"> Don't offer for now (hidden from the WhatsApp AI and the client service menu; still usable in quotations)</label></p>
    <p><button class="btn p">Save</button> <button type="button" class="btn" onclick="document.getElementById('modal').classList.add('hidden')">Cancel</button> ${isNew ? '' : '<button type="button" class="btn d" id="delS">Delete</button>'}</p></form>`);
    $('#sf').onsubmit = e => {
      e.preventDefault(); const f = formData(e.target); f.price = +f.price || 0; f.code = f.code.trim().toUpperCase(); f.hide = !!e.target.hide.checked;
      if (!f.code || !f.name) return alert('Code and name are required.');
      if (db.services.some(x => x.code === f.code && x !== s)) return alert('Code already used.');
      if (isNew) db.services.push(f); else Object.assign(s, f);
      save(); closeModal(); routes.services();
    };
    if (!isNew) $('#delS').onclick = () => { if (confirm('Delete ' + s.code + '?')) { db.services = db.services.filter(x => x !== s); save(); closeModal(); routes.services(); } };
  };
  $('#termsF').onsubmit = e => { e.preventDefault(); db.settings.terms = e.target.terms.value.trim(); save(); toast('Terms saved: the AI uses them from the next message'); };
  $('#addS').onclick = () => edit();
  $$('[data-edit]').forEach(b => b.onclick = () => edit(service(b.dataset.edit)));
};

// ---------------- Playbook ----------------
routes.playbook = () => {
  const P = window.MZ_PLAYBOOK;
  $('#main').innerHTML = `<div class="bar"><h1>Sales & Operations Playbook</h1></div>
  <div class="card"><h2>The A–J customer journey</h2><ol class="steps">${P.stages.map(([a, b]) => `<li><b>${esc(a)}</b> · ${esc(b)}</li>`).join('')}</ol></div>
  <div class="card"><h2>WhatsApp scripts</h2><p class="small muted">Words in {braces} are filled in automatically when you use the WhatsApp buttons on a client, quotation or invoice.</p>
  ${P.scripts.map(([t, s], i) => `<h3>${esc(t)}</h3><div class="copy" id="s${i}">${esc(s)}</div><button class="btn s" data-copy="s${i}">Copy</button>`).join('')}</div>
  <div class="card"><h2>Handling objections</h2><table class="t">${P.objections.map(([a, b]) => `<tr><td style="width:30%"><b>${esc(a)}</b></td><td>${esc(b)}</td></tr>`).join('')}</table></div>
  <div class="card"><h2>Rules</h2><ul><li>No work starts before the deposit is in the bank.</li><li>No files or logins handed over before full payment.</li><li>Numbers never repeat. Cancelled documents are marked VOID, never deleted.</li><li>Chase overdue invoices on day 1, 7 and 14. Pause work after 7 days overdue.</li><li>Honest reviews only. No fake reviews, no guaranteed results.</li><li>Keep invoices, receipts and bills for 7 years (LHDN).</li><li>Export a backup from Settings every Friday.</li></ul></div>`;
  $$('[data-copy]').forEach(b => b.onclick = () => { navigator.clipboard.writeText($('#' + b.dataset.copy).textContent).then(() => toast('Copied')); });
};

// ---------------- Settings & backup ----------------
routes.settings = () => {
  const s = S();
  $('#main').innerHTML = `<div class="bar"><h1>Settings & Backup</h1></div>
  <form class="card" id="f"><h2>Company details (printed on every document)</h2><div class="form">
    ${field('Brand name', 'brand', s.brand)}${field('Registered name', 'regName', s.regName)}${field('Registration no.', 'regNo', s.regNo)}
    ${field('Address line 1', 'address1', s.address1)}${field('Address line 2', 'address2', s.address2)}${field('Phone / WhatsApp', 'phone', s.phone)}
    ${field('Email', 'email', s.email)}${field('Website', 'website', s.website)}${field('Prepared by', 'preparedBy', s.preparedBy)}
  </div><h2 style="margin-top:18px">Bank (printed on invoices)</h2><div class="form">${field('Bank name', 'bankName', s.bankName)}${field('Account name', 'accountName', s.accountName)}${field('Account no.', 'accountNo', s.accountNo)}</div>
  <h2 style="margin-top:18px">Terms</h2><div class="form">${field('Deposit %', 'depositPct', s.depositPct, 'number')}${field('Full payment if total ≤ RM', 'fullPayLimit', s.fullPayLimit, 'number')}${field('Quote valid (days)', 'quoteValidDays', s.quoteValidDays, 'number')}
  ${field('Invoice due (days)', 'invoiceDueDays', s.invoiceDueDays, 'number')}${field('Extra work RM/hour', 'extraHourRate', s.extraHourRate, 'number')}${field('Max discount, new clients %', 'maxNewClientDiscount', s.maxNewClientDiscount, 'number')}
  ${field('SST note', 'sstNote', s.sstNote, 'text', 'full')}</div><p><button class="btn p">Save settings</button></p></form>
  <div class="card"><h2>💾 Backup & restore</h2>
  <p>Your data syncs to your private Cloudflare database, so every browser and your phone show the same clients, quotations and invoices after logging in. Still export a backup every week and keep it in Google Drive (<i>#B-Midzone-Lifestyle/04-Finance/Backups</i>) as an extra copy.</p>
  <p><button class="btn p" id="exp">⬇ Export backup (.json)</button> <label class="btn" style="display:inline-flex;margin:0;color:var(--ink);font-size:14px">⬆ Import backup<input type="file" id="imp" accept=".json" hidden></label></p>
  <p class="small muted">${db.clients.length} clients · ${db.quotes.length} quotations · ${db.invoices.length} invoices · ${db.receipts.length} receipts</p>
  <hr style="border:0;border-top:1px solid var(--line);margin:16px 0"><p><button class="btn d" id="reset">Clear this browser's copy</button> <span class="small muted">Removes data from this browser only and downloads it again from the cloud. Cloud data is not deleted.</span></p></div>`;
  $('#f').onsubmit = e => {
    e.preventDefault(); const f = formData(e.target);
    ['depositPct', 'fullPayLimit', 'quoteValidDays', 'invoiceDueDays', 'extraHourRate', 'maxNewClientDiscount'].forEach(k => f[k] = +f[k] || 0);
    Object.assign(db.settings, f); save(); toast('Settings saved');
  };
  $('#exp').onclick = () => { download(`midzone-backoffice-backup-${today()}.json`, JSON.stringify({ app: 'midzone-backoffice', version: 1, exported: new Date().toISOString(), data: db }, null, 1)); localStorage.setItem('mzbo:lastBackup', new Date().toISOString()); backupHint(); toast('Backup downloaded'); };
  $('#imp').onchange = e => {
    const file = e.target.files[0]; if (!file) return;
    const rd = new FileReader(); rd.onload = () => {
      try { const j = JSON.parse(rd.result); const data = j.data || j; if (!data.settings || !Array.isArray(data.invoices)) throw new Error('Not a Midzone backup file');
        if (!confirm(`Replace ALL data in this browser with the backup from ${j.exported ? fmtD(j.exported.slice(0, 10)) : 'this file'}?`)) return;
        db = data; load(); stampDirtyAll(); save(); toast('Backup restored'); render();
      } catch (err) { alert('Could not import: ' + err.message); }
    }; rd.readAsText(file);
  };
  $('#reset').onclick = () => { if (confirm('Clear this browser\'s copy and download everything again from the cloud? Changes not yet synced in this browser will be lost.')) { localStorage.removeItem(KEY); localStorage.removeItem('mzbo:sync'); location.reload(); } };
};

// ---------------- Printable documents ----------------
routes.print = (type, no) => {
  const s = S();
  const head = title => `<div class="hd"><div><div class="brand">${esc(s.brand.split(' ')[0])} <b>${esc(s.brand.split(' ').slice(1).join(' '))}</b></div>
    <div class="co">${esc(s.regName)} (${esc(s.regNo)})<br>${esc(s.address1)}, ${esc(s.address2)}<br>Tel/WhatsApp ${esc(s.phone)} · ${esc(s.email)} · ${esc(s.website)}</div></div><div class="ttl">${title}</div></div>`;
  const foot = `<div class="foot">${esc(s.regName)} (${esc(s.regNo)}) · ${esc(s.website)} · ${esc(s.phone)}</div>`;
  const toBlock = c => `<div class="to"><span class="muted small">BILL TO</span><br><b>${esc(c.name)}</b>${c.ssm ? ` (${esc(c.ssm)})` : ''}<br>${c.contact ? 'Attn: ' + esc(c.contact) + '<br>' : ''}${c.address ? esc(c.address) + '<br>' : ''}${[c.phone, c.email].filter(Boolean).map(esc).join(' · ')}</div>`;
  const items = d => `<table class="li"><tr><th style="width:26px">No.</th><th>Description</th><th class="c" style="width:44px">Qty</th><th style="width:60px">Unit</th><th class="r" style="width:80px">Price (RM)</th><th class="c" style="width:46px">Disc</th><th class="r" style="width:88px">Amount (RM)</th></tr>
    ${d.items.map((l, i) => `<tr><td>${i + 1}</td><td>${l.code ? `<b>${esc(l.name || (service(l.code) || {}).name || l.code)}</b><br>` : ''}${esc(l.desc)}</td><td class="c">${l.qty}</td><td>${esc(l.unit)}</td><td class="r">${rm(l.price)}</td><td class="c">${+l.disc ? l.disc + '%' : ''}</td><td class="r">${rm(lineAmt(l))}</td></tr>`).join('')}</table>`;
  const bar = (back, extra = '') => `<div class="bar no-print" style="max-width:210mm;margin:0 auto 14px"><a class="btn" href="${back}">← Back</a><span style="margin-right:auto"></span>${extra}<button class="btn p" onclick="window.print()">🖨️ Print / Save as PDF</button></div>`;
  const terms = () => window.MZ_PLAYBOOK.terms.map(t => +s.fullPayLimit > 0 || !/^Payment: jobs up to/.test(t) ? t : 'Payment: {depositPct}% deposit to start and the balance before launch/handover.').map(t => fill(t, { validDays: s.quoteValidDays, fullPayLimit: rm(s.fullPayLimit), depositPct: s.depositPct, extraHourRate: s.extraHourRate }));
  const bank = `<b>${esc(s.accountName)}</b> · ${esc(s.bankName || '[bank name: set in Settings]')} · Acc. no. <b>${esc(s.accountNo || '[set in Settings]')}</b>`;

  if (type === 'menu') {
    document.title = `${s.brand} Service Menu`;
    const CAT = {
      Websites: ['Websites', 'Premium, mobile-friendly websites that bring customers straight to your WhatsApp. Hosting included, no monthly hosting fee.'],
      Marketplace: ['Shopee, Lazada & TikTok Shop', 'Set up and grow your online store on the marketplaces Malaysians shop on.'],
      Content: ['Content & Social Media', 'Videos, banners and posts that keep your business visible every week.'],
      AI: ['AI & Automation', 'Monthly plans that let AI answer enquiries and handle paperwork. Minimum 3 months; AI usage included up to a fair-use limit.'],
      'E-commerce': ['E-commerce & Social Media', 'Online store, marketplace sync, campaign designs, videos and social media.'],
      Advertising: ['Advertising', 'Google and Meta (Facebook & Instagram) ads run for you. Our fee is 10% of each ad top-up.'],
      Bundles: ['Value Bundles', 'Popular combinations at a better price.'],
      Other: ['Other', ''],
    };
    const per = u => /^(package|project|bundle|setup|add-on|one-time)$/.test(u) ? '' : `<small>/ ${esc(u)}</small>`;
    const cats = [...new Set(db.services.map(x => x.cat))];
    const valid = addDays(today(), 90);
    $('#main').innerHTML = bar('#/services') + `<div class="doc menu">${head('SERVICE MENU')}
      <div class="intro"><h2>Grow your business online, with one local partner.</h2>
      <p>Websites, online stores, content and AI tools for Malaysian small businesses. Clear prices, written quotations and support after launch.</p></div>
      <div class="steps5"><div><b>1</b>Free consultation</div><div><b>2</b>Quotation in 1 working day</div><div><b>3</b>${s.depositPct}% deposit to start</div><div><b>4</b>Build &amp; preview, 2 revisions</div><div><b>5</b>Launch &amp; support</div></div>
      ${cats.map(cat => { const [t, d] = CAT[cat] || [cat, '']; const list = db.services.filter(x => x.cat === cat && !x.hide); return list.length ? `<section class="mcat"><h3>${esc(t)}</h3>${d ? `<p class="muted">${esc(d)}</p>` : ''}
        <div class="mgrid">${list.map(x => `<div class="mitem"><div class="mtop"><b>${esc(x.name)}</b><span class="mprice">RM${rm(x.price).replace(/\.00$/, '')}${per(x.unit)}</span></div><p>${esc(x.desc)}</p></div>`).join('')}</div></section>` : ''; }).join('')}
      <div class="endbox">
      <p class="small muted">Prices in Ringgit Malaysia, valid until ${fmtD(valid)}. ${esc(s.sstNote)} Third-party costs (domain, SiteGiant subscription, payment gateway and marketplace fees, ad spend) are paid by the client. Monthly plans: minimum 3 months. Final price per written quotation.</p>
      <div class="mcta">Ready to start? WhatsApp <b>${esc(s.phone)}</b> · ${esc(s.email)} · ${esc(s.website)}</div></div></div>`;
    return;
  }
  if (type === 'quote') {
    const q = db.quotes.find(x => x.no === no); if (!q) return go('#/quotes'); const c = client(q.clientId), t = total(q), dep = depositOf(q);
    document.title = `${q.no} ${c.name}`;
    $('#main').innerHTML = bar('#/quotes/edit/' + encodeURIComponent(no)) + `<div class="doc">${head('QUOTATION')}
    <div class="meta">${toBlock(c)}<table><tr><td class="k">Quotation no.</td><td><b>${esc(q.no)}</b></td></tr><tr><td class="k">Date</td><td>${fmtD(q.date)}</td></tr><tr><td class="k">Valid until</td><td>${fmtD(addDays(q.date, s.quoteValidDays))}</td></tr><tr><td class="k">Client ID</td><td>${esc(c.id)}</td></tr><tr><td class="k">Prepared by</td><td>${esc(s.preparedBy)}</td></tr></table></div>
    ${q.project ? `<p><b>Project:</b> ${esc(q.project)}</p>` : ''}${q.void ? '<p class="stamp" style="color:#dc2626;border-color:#dc2626">VOID</p>' : ''}${items(q)}
    <table class="tot"><tr><td>Subtotal</td><td class="r">${rm(subtotal(q))}</td></tr>${+q.discount ? `<tr><td>Less discount</td><td class="r">(${rm(q.discount)})</td></tr>` : ''}<tr class="big"><td>TOTAL (RM)</td><td class="r">${rm(t)}</td></tr><tr><td>Deposit to start</td><td class="r">${rm(dep)}</td></tr>${dep < t ? `<tr><td>Balance before launch</td><td class="r">${rm(t - dep)}</td></tr>` : ''}</table>
    <p class="small muted">${esc(s.sstNote)}</p>${q.notes ? `<p>${esc(q.notes).replace(/\n/g, '<br>')}</p>` : ''}
    <div class="terms"><h4>Terms</h4>${terms().map((t, i) => `${i + 1}. ${esc(t)}`).join('<br>')}<br><br><h4>Payment</h4>${bank}</div>
    <div class="sign"><div>Accepted by client (signature, name, stamp & date)</div><div>For ${esc(s.regName)}<br><br>${esc(s.preparedBy)}</div></div>${foot}</div>`;
  } else if (type === 'invoice') {
    const i = db.invoices.find(x => x.no === no); if (!i) return go('#/invoices'); const c = client(i.clientId), paid = paidFor(i), bal = balanceOf(i);
    document.title = `${i.no} ${c.name}`;
    $('#main').innerHTML = bar('#/invoices/edit/' + encodeURIComponent(no)) + `<div class="doc">${head('INVOICE')}
    <div class="meta">${toBlock(c)}<table><tr><td class="k">Invoice no.</td><td><b>${esc(i.no)}</b></td></tr><tr><td class="k">Date</td><td>${fmtD(i.date)}</td></tr><tr><td class="k">Due date</td><td><b>${fmtD(i.due)}</b></td></tr><tr><td class="k">Client ID</td><td>${esc(c.id)}</td></tr>${i.quoteNo ? `<tr><td class="k">Ref. quotation</td><td>${esc(i.quoteNo)}</td></tr>` : ''}</table></div>
    ${i.project ? `<p><b>Project:</b> ${esc(i.project)}</p>` : ''}${i.void ? '<p class="stamp" style="color:#dc2626;border-color:#dc2626">VOID</p>' : bal <= 0 ? '<p class="stamp">PAID</p>' : ''}${items(i)}
    <table class="tot"><tr><td>Subtotal</td><td class="r">${rm(subtotal(i))}</td></tr>${+i.discount ? `<tr><td>Less discount</td><td class="r">(${rm(i.discount)})</td></tr>` : ''}<tr><td><b>Total</b></td><td class="r"><b>${rm(total(i))}</b></td></tr>${paid ? `<tr><td>Less: paid</td><td class="r">(${rm(paid)})</td></tr>` : ''}<tr class="big"><td>AMOUNT DUE (RM)</td><td class="r">${rm(Math.max(0, bal))}</td></tr></table>
    <p class="small muted">${esc(s.sstNote)}</p>${i.notes ? `<p>${esc(i.notes).replace(/\n/g, '<br>')}</p>` : ''}
    <div class="terms"><h4>Payment details</h4>${bank}<br>Please use <b>${esc(i.no)}</b> as the payment reference and send the transfer slip by WhatsApp to ${esc(s.phone)}.<br>Payment due by ${fmtD(i.due)}. Work may pause if payment is more than 7 days late. Ownership of deliverables passes to the client on full payment.</div>
    <div class="sign"><div style="border:0">This is a computer-generated invoice.</div><div>For ${esc(s.regName)}</div></div>${foot}</div>`;
  } else if (type === 'receipt') {
    const r = db.receipts.find(x => x.no === no); if (!r) return go('#/receipts'); const c = client(r.clientId), inv = db.invoices.find(x => x.no === r.invoiceNo);
    document.title = `${r.no} ${c.name}`;
    const rows = [['Receipt no.', `<b>${esc(r.no)}</b>`], ['Date', fmtD(r.date)], ['Received from', `<b>${esc(c.name)}</b>${c.ssm ? ' (' + esc(c.ssm) + ')' : ''}`], ['The sum of', `<b>RM ${rm(r.amount)}</b>`], ['Amount in words', esc(words(+r.amount))],
      ['Being payment for', `Invoice ${esc(r.invoiceNo)}${inv && inv.project ? ' · ' + esc(inv.project) : ''}`], ['Payment method', esc(r.method) + (r.ref ? ' · Ref: ' + esc(r.ref) : '')]];
    if (inv) rows.push(['Invoice total', 'RM ' + rm(total(inv))], ['Balance outstanding', '<b>RM ' + rm(Math.max(0, balanceOf(inv))) + '</b>']);
    $('#main').innerHTML = bar('#/receipts', c.phone ? `<a class="btn" target="_blank" href="${waLink(c.phone, `Hi ${(c.contact || c.name).split(' ')[0]}, thank you! We have received RM${rm(r.amount)} for ${r.invoiceNo}. Your receipt ${r.no} is attached.`)}">💬 WhatsApp</a>` : '') + `<div class="doc">${head('OFFICIAL RECEIPT')}
    ${r.void ? '<p class="stamp" style="color:#dc2626;border-color:#dc2626">VOID</p>' : ''}
    <table class="rcpt" style="width:100%;border-collapse:collapse">${rows.map(([k, v]) => `<tr><td class="k">${k}</td><td>${v}</td></tr>`).join('')}</table>
    <p class="small muted" style="margin-top:14px">${esc(s.sstNote)}</p>
    <div class="sign"><div style="border:0;color:#2563eb;font-style:italic">Thank you for your payment!</div><div>For ${esc(s.regName)}</div></div>${foot}</div>`;
  }
};

// ---------------- Prospect Finder (Google Maps) ----------------
const DAILY_SEARCHES = 30; // matches the Google Cloud quota cap = stays inside the free tier
let lastResults = { query: '', places: [], next: null };
function searchesToday() {
  try { const u = JSON.parse(localStorage.getItem('mzbo:searches') || '{}'); return u.day === today() ? u.n : 0; } catch (e) { return 0; }
}
function countSearch() { try { localStorage.setItem('mzbo:searches', JSON.stringify({ day: today(), n: searchesToday() + 1 })); } catch (e) {} }
function siteKind(url) {
  if (!url) return 'none';
  return /facebook\.com|fb\.com|instagram\.com|linktr\.ee|sites\.google\.com|wa\.me|whatsapp|tiktok\.com|shopee\.|lazada\./i.test(url) ? 'social' : 'site';
}
const isMobile = phone => /^(\+?60|0)1\d/.test(String(phone || '').replace(/[\s-]/g, ''));
function scorePlace(p) {
  let s = 0; const why = []; const kind = siteKind(p.website);
  if (kind === 'none') { s += 40; why.push('No website'); } else if (kind === 'social') { s += 20; why.push('Only social/link page'); }
  if (p.phone) { s += 20; why.push(isMobile(p.phone) ? 'Mobile number' : 'Has phone'); }
  if ((p.reviews || 0) < 20) { s += 10; why.push('Under 20 reviews'); }
  const text = (p.category + ' ' + p.name).toLowerCase();
  if (MZ_LISTS.servedIndustries.some(w => text.includes(w))) { s += 10; why.push('Industry we serve'); }
  return { score: Math.min(100, s), why, kind };
}
const scorePill = n => pill([String(n), n >= 80 ? 'green' : n >= 60 ? 'blue' : '']);
function openerFor(p, lang) {
  const P = window.MZ_PLAYBOOK, k = siteKind(p.website), h = P.hooks[k === 'site' ? 'reviews' : k];
  const idx = { EN: 0, ENCN: 0, BM: 1, CN: 2 }[lang] ?? 0;
  return fill(P.openers[lang] || P.openers.EN, { business: p.name, hook: h[0], hookBM: h[1], hookCN: h[2] }).replace(/\{hook\w*\}/g, h[idx]);
}
const waFor = (p, lang) => isMobile(p.phone) ? waLink(p.phone, openerFor(p, lang)) : '';

async function searchPlaces(query, pageToken) {
  if (searchesToday() >= DAILY_SEARCHES) throw new Error(`You've used today's ${DAILY_SEARCHES} free searches. Try again tomorrow.`);
  const r = await fetch('api/places', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query, pageToken }) });
  let j = {}; try { j = await r.json(); } catch (e) {}
  if (!r.ok) throw new Error(j.message || (r.status === 404 ? 'Search service not found. It only works on the Cloudflare site, not when opened as a file.' : 'Search failed (' + r.status + ').'));
  countSearch();
  return j;
}

routes.prospects = () => {
  const parts = (location.hash || '').split('/').map(decodeURIComponent); // #/prospects/<view>/<type>/<area>
  const view = parts[2] || 'search';
  if (view === 'saved') return savedProspects();
  const type = parts[3] || '', area = parts[4] || '';
  const lang = S().openerLang || 'ENCN';
  $('#main').innerHTML = `<div class="bar"><h1>Find Customers</h1><a class="btn" id="savedLink" href="#/prospects/saved">📋 Saved prospects (${db.prospects.filter(p => !['Converted', 'Not interested', 'Do not contact'].includes(p.status)).length})</a></div>
  <form class="card" id="sf"><div class="form">
    <div><label>Business type</label><input name="type" list="dl-types2" value="${esc(type)}" placeholder="e.g. bakery"></div>
    <div><label>Area</label><input name="area" list="dl-areas2" value="${esc(area)}" placeholder="e.g. Cheras"></div>
    <div><label>Message language</label><select name="lang">${opts([['ENCN', 'English + 中文'], ['EN', 'English'], ['BM', 'Bahasa Melayu'], ['CN', '中文']], lang)}</select></div>
    <div style="display:flex;align-items:flex-end;gap:8px"><button class="btn p">🔎 Search Google Maps</button></div>
  </div>
  <datalist id="dl-types2">${MZ_LISTS.businessTypes.map(t => `<option value="${esc(t)}">`).join('')}</datalist><datalist id="dl-areas2">${MZ_LISTS.areas.map(t => `<option value="${esc(t)}">`).join('')}</datalist>
  <p class="small muted" style="margin:10px 0 0">Searches today: <b id="used">${searchesToday()}</b> of ${DAILY_SEARCHES} free. Each search returns up to 20 businesses. Not-contacted prospects are removed after 30 days (Google's data rule).</p></form>
  <div class="bar"><label style="display:flex;gap:6px;align-items:center;margin:0;font-size:13px;color:var(--ink)"><input type="checkbox" id="hideSite" style="width:auto" ${S().hideWithSite !== false ? 'checked' : ''}> Hide businesses that already have a real website</label>
  <label style="display:flex;gap:6px;align-items:center;margin:0;font-size:13px;color:var(--ink)"><input type="checkbox" id="hideSaved" style="width:auto" checked> Hide already saved</label></div>
  <div id="res"></div>`;
  const draw = () => {
    const hideSite = $('#hideSite').checked, hideSaved = $('#hideSaved').checked, lang2 = $('[name=lang]').value;
    const saved = new Set(db.prospects.map(p => p.placeId));
    $('#savedLink').textContent = `📋 Saved prospects (${db.prospects.filter(p => !['Converted', 'Not interested', 'Do not contact'].includes(p.status)).length})`;
    const rows = lastResults.places.filter(p => p.status !== 'CLOSED_PERMANENTLY' && p.status !== 'CLOSED_TEMPORARILY')
      .map(p => ({ ...p, ...scorePlace(p) })).filter(p => !(hideSite && p.kind === 'site') && !(hideSaved && saved.has(p.placeId)))
      .sort((a, b) => b.score - a.score);
    if (!lastResults.query) { $('#res').innerHTML = '<div class="card muted">Pick a business type and area, then search. Best first tries: "bakery" + "Cheras", "beauty salon" + "Kajang".</div>'; return; }
    $('#res').innerHTML = `<div class="tw"><table class="t"><tr><th class="c">Score</th><th>Business</th><th>Phone</th><th>Website</th><th class="r">Google rating</th><th></th></tr>
      ${rows.map(p => `<tr><td class="c">${scorePill(p.score)}</td><td><b>${esc(p.name)}</b><div class="small muted">${esc(p.category)}${p.category ? ' · ' : ''}${esc(p.address)}</div><div class="small" style="color:var(--teal)">${esc(p.why.join(' · '))}</div></td>
        <td>${esc(p.phone) || '<span class="muted">–</span>'}</td>
        <td>${p.kind === 'none' ? pill(['None', 'green']) : `<a href="${esc(p.website)}" target="_blank" rel="noopener">${p.kind === 'social' ? 'Social/link page' : 'Website'}</a>`}</td>
        <td class="r">${p.rating != null ? `${p.rating} ★ (${p.reviews})` : '<span class="muted">–</span>'}</td>
        <td style="white-space:nowrap">${saved.has(p.placeId) ? pill(['Saved', 'blue']) : `<button class="btn s p" data-save="${esc(p.placeId)}">Save</button>`}
          ${waFor(p, lang2) ? `<a class="btn s" target="_blank" rel="noopener" data-wa="${esc(p.placeId)}" href="${waFor(p, lang2)}">💬</a>` : ''}
          <a class="btn s" target="_blank" rel="noopener" href="${esc(p.mapsUrl)}">Map</a></td></tr>`).join('') || '<tr><td colspan="6" class="muted">No matches with these filters. Untick "Hide businesses that already have a real website" to see all.</td></tr>'}</table></div>
      <p class="small muted">Results from Google Maps for "${esc(lastResults.query)}" · ${lastResults.places.length} found${lastResults.next ? ` · <button class="btn s" id="more">Load 20 more (uses 1 search)</button>` : ''}</p>`;
    $$('[data-save]').forEach(b => b.onclick = () => { saveProspect(lastResults.places.find(x => x.placeId === b.dataset.save)); draw(); });
    $$('[data-wa]').forEach(a => a.addEventListener('click', () => { const p = lastResults.places.find(x => x.placeId === a.dataset.wa); const sp = saveProspect(p, true); sp.status = 'Contacted'; sp.contacted = today(); save(); setTimeout(draw, 300); }));
    if ($('#more')) $('#more').onclick = async () => { try { $('#more').disabled = true; const j = await searchPlaces(lastResults.query, lastResults.next); lastResults.places.push(...j.places); lastResults.next = j.nextPageToken; $('#used').textContent = searchesToday(); draw(); } catch (err) { alert(err.message); } };
  };
  const run = async (q) => {
    $('#res').innerHTML = '<div class="card muted">Searching Google Maps…</div>';
    try { const j = await searchPlaces(q); lastResults = { query: q, places: j.places || [], next: j.nextPageToken }; $('#used').textContent = searchesToday(); draw(); }
    catch (err) { $('#res').innerHTML = `<div class="notice">${esc(err.message)}</div>`; }
  };
  $('#sf').onsubmit = e => {
    e.preventDefault(); const f = formData(e.target); S().openerLang = f.lang; save();
    if (!f.type.trim()) return alert('Type a business type.');
    const q = f.area.trim() ? `${f.type.trim()} in ${f.area.trim()}, Malaysia` : `${f.type.trim()}, Malaysia`;
    history.replaceState(null, '', `#/prospects/search/${encodeURIComponent(f.type.trim())}/${encodeURIComponent(f.area.trim())}`);
    run(q);
  };
  $('#hideSite').onchange = () => { S().hideWithSite = $('#hideSite').checked; save(); draw(); };
  $('#hideSaved').onchange = draw; $('[name=lang]').onchange = () => { S().openerLang = $('[name=lang]').value; save(); draw(); };
  const q = type ? (area ? `${type} in ${area}, Malaysia` : `${type}, Malaysia`) : '';
  if (q && q !== lastResults.query) run(q); else draw();
};

function saveProspect(p, quiet) {
  let sp = db.prospects.find(x => x.placeId === p.placeId);
  if (sp) return sp;
  const sc = scorePlace(p);
  sp = { id: nextNo('P', db.prospects, 'id'), placeId: p.placeId, name: p.name, category: p.category, address: p.address, phone: p.phone, website: p.website,
    mapsUrl: p.mapsUrl, rating: p.rating, reviews: p.reviews, score: sc.score, why: sc.why.join(' · '), status: 'Found', found: today(), contacted: '', notes: '', query: lastResults.query };
  db.prospects.push(sp); save(); if (!quiet) toast(p.name + ' saved');
  return sp;
}

function savedProspects() {
  const lang = S().openerLang || 'ENCN';
  $('#main').innerHTML = `<div class="bar"><h1>Saved prospects</h1><select id="fs" style="max-width:190px"><option value="open">Open (to work on)</option><option value="">All</option>${opts(MZ_LISTS.prospectStatus)}</select><a class="btn p" href="#/prospects">🔎 Find more</a></div>
  <p class="small muted">Highest score first. 🤖 Demo makes a sample website for the business and writes the first message with the link: you copy it and send from your WhatsApp Business. 💬 opens WhatsApp with the plain opener. Anyone who says no → "Do not contact".</p><div id="hot"></div><div class="tw"><table class="t" id="tbl"></table></div>`;
  const draw = () => {
    const fs = $('#fs').value;
    const hot = db.prospects.filter(p => demoViews(p.demo?.slug) && ['Found', 'Contacted'].includes(p.status));
    $('#hot').innerHTML = hot.length ? `<div class="notice" style="background:#ecfdf5;border-color:#a7f3d0;color:#065f46">🔥 Opened their demo but not replied yet: ${hot.map(p => `<b>${esc(p.name)}</b> (${demoViews(p.demo.slug).count}×)`).join(', ')}. A friendly follow-up today works well.</div>` : '';
    const rows = db.prospects.filter(p => fs === 'open' ? !['Converted', 'Not interested', 'Do not contact'].includes(p.status) : (!fs || p.status === fs))
      .sort((a, b) => b.score - a.score);
    $('#tbl').innerHTML = `<tr><th class="c">Score</th><th>Business</th><th>Phone</th><th>Status</th><th>Found / contacted</th><th>Notes</th><th></th></tr>` + (rows.map(p => `<tr data-id="${esc(p.id)}">
      <td class="c">${scorePill(p.score)}</td><td><b>${esc(p.name)}</b><div class="small muted">${esc(p.category)} · ${esc(p.address)}</div><div class="small" style="color:var(--teal)">${esc(p.why)}</div>${demoCell(p)}</td>
      <td>${esc(p.phone)}</td><td><select data-k="status" style="min-width:130px">${opts(MZ_LISTS.prospectStatus, p.status)}</select></td>
      <td class="small">${fmtD(p.found)}${p.contacted ? '<br>✉ ' + fmtD(p.contacted) : ''}</td>
      <td><input data-k="notes" value="${esc(p.notes)}" placeholder="e.g. owner Ah Meng, call after 3pm"></td>
      <td style="white-space:nowrap">${p.status !== 'Do not contact' ? `<button class="btn s ${p.demo ? '' : 'p'}" data-demo>🤖 Demo</button> ` : ''}${p.status !== 'Do not contact' && waFor(p, lang) ? `<a class="btn s" target="_blank" rel="noopener" data-wa href="${waFor(p, lang)}">💬</a>` : ''}
        <a class="btn s" target="_blank" rel="noopener" href="${esc(p.mapsUrl)}">Map</a>
        ${p.status === 'Converted' ? `<a class="btn s" href="#/clients/view/${esc(p.clientId)}">Client</a>` : `<button class="btn s p" data-conv>→ Client</button>`}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">No prospects here yet.</td></tr>');
  };
  $('#fs').onchange = draw; draw();
  $('#tbl').addEventListener('change', e => {
    const tr = e.target.closest('tr[data-id]'), k = e.target.dataset.k; if (!tr || !k) return;
    const p = db.prospects.find(x => x.id === tr.dataset.id); p[k] = e.target.value;
    if (k === 'status' && e.target.value === 'Contacted' && !p.contacted) p.contacted = today();
    save(); if (k === 'status') { toast('Status updated'); draw(); }
  });
  $('#tbl').addEventListener('click', e => {
    const tr = e.target.closest('tr[data-id]'); if (!tr) return; const p = db.prospects.find(x => x.id === tr.dataset.id);
    if (e.target.closest('[data-demo]')) return demoStudio(p, draw);
    if (e.target.closest('[data-wa]')) { if (p.status === 'Found') { p.status = 'Contacted'; p.contacted = today(); save(); setTimeout(draw, 300); } }
    if (e.target.closest('[data-conv]')) {
      const id = nextNo('C', db.clients, 'id');
      db.clients.push({ id, name: p.name, contact: '', phone: p.phone, email: '', address: p.address, ssm: '', industry: p.category, source: 'Google Maps', status: 'New lead', created: today(), referredBy: '', links: [p.website, p.mapsUrl].filter(Boolean).join(' '), notes: p.notes });
      p.status = 'Converted'; p.clientId = id; save(); toast(p.name + ' is now client ' + id); go('#/clients/view/' + id);
    }
  });
}

// ---------------- Demo website + first message (AI outreach, phase 1) ----------------
// 🤖 Demo: picks the main demo on GitHub (bakery → mugi.cakeshop, workshop → demo-bengkel) and gives a link
// with ?d=<code>. Opened with that link, the main demo shows THIS business's name, area, address, phone and logo
// for that visit only, with "SAMPLE" on every photo (personalize.js in each demo repo reads
// functions/api/public/demo.js). The main demo itself never changes. Remove the demo and the link stops working.
// Then it writes the first WhatsApp message: you copy it and send from WhatsApp Business 014-655 1155.
// Order matters for the automatic guess: the first pattern that matches the prospect's category / name wins.
const DEMO_TEMPLATES = [
  ['cardealer', '🚗 Car dealer / recon', 'https://samyap.github.io/mrecondealer/', /recon|dealer|used car|second.?hand car|kereta terpakai|car sale|showroom|进口车|二手车|车行/i],
  ['tea', '🍵 Tea house / Chinese restaurant', 'https://samyap.github.io/jianen.teahouse/', /\btea\b|teahouse|tea house|\bteh\b|dim sum|chinese restaurant|茶|点心/i],
  ['bakery', '🎂 Bakery / cake / cafe', 'https://samyap.github.io/mugi.cakeshop/', /bake|bakery|cake|kek|pastry|patisserie|dessert|cafe|café|bread|roti|蛋糕|面包|饼/i],
  ['workshop', '🔧 Car workshop', 'https://samyap.github.io/demo-bengkel/', /car|auto|workshop|bengkel|motor|tyre|tire|service centre|mechanic|repair|aircond|修车|汽车/i],
  ['accounting', '📒 Accounting / tax / payroll', 'https://samyap.github.io/ezy-innovation/', /account|audit|\btax\b|cukai|bookkeep|payroll|secretar|company formation|会计|税务|审计|秘书/i],
  ['finance', '🏦 Financial advisor / insurance / loans', 'https://samyap.github.io/banking-financial-advisor/', /financ|insurance|insurans|takaful|\bloan|pinjaman|bank|wealth|unit trust|mortgage|理财|保险|贷款/i],
  ['fashion', '👗 Fashion / boutique', 'https://samyap.github.io/solenne-fashion/', /fashion|boutique|butik|cloth|apparel|pakaian|baju|dress|tudung|hijab|lingerie|服装|时装|女装/i],
  ['baby', '🍼 Baby / mum products', 'https://samyap.github.io/mmama-sharing/', /baby|bayi|mother|\bmum|mom|maternity|infant|nursery|kanak|母婴|婴儿|宝宝|童装/i],
];
const demoTpl = key => DEMO_TEMPLATES.find(t => t[0] === key) || DEMO_TEMPLATES.find(t => t[0] === 'bakery');
const guessTpl = rec => (DEMO_TEMPLATES.find(t => t[3].test(`${rec.category || ''} ${rec.industry || ''} ${rec.name || ''}`)) || demoTpl('bakery'))[0];
// Long link: straight to the GitHub demo. Short link (what customers get): go.midzone.lifestyle/<code>,
// served by functions/_middleware.js, which shows their name in the WhatsApp preview and forwards to the demo.
const demoLongLink = d => `${(S().demoTemplates || {})[d.template] || demoTpl(d.template)[2]}?d=${encodeURIComponent(d.slug)}`;
const demoShortBase = () => (S().demoShortBase || 'https://go.midzone.lifestyle/').replace(/\/?$/, '/');
const demoLink = d => S().demoUseShort === false ? demoLongLink(d) : demoShortBase() + d.slug;
const meLink = d => demoLongLink(d) + '&me';
const demoViews = slug => slug && (db.demoviews || []).find(v => v.slug === slug);
function demoSlug(name, rec) {
  let s = String(name || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, ' and ')
    .replace(/sdn\.? ?bhd\.?|enterprise|\(.*?\)/g, ' ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  s = s.split('-').filter(w => w && !['the', 'and', 'of'].includes(w)).slice(0, 2).join('-').slice(0, 20).replace(/-+$/, ''); // short: first 2 words
  if (s.length < 3) s = 'demo';
  // a short random ending, so nobody can guess another business's demo link
  return `${s}-${Math.random().toString(36).slice(2, 6)}`;
}
function demoArea(addr) {
  return String(addr || '').split(',').map(s => s.trim()).filter(s => s && !/^\d/.test(s) && !/malaysia|^kuala lumpur$|selangor|wilayah|^\d{5}/i.test(s)).pop() || '';
}
function demoMessage(rec, lang, link) {
  const P = window.MZ_PLAYBOOK, t = P.demoOpeners[lang] || P.demoOpeners.EN;
  const good = +rec.rating >= 4.3 && +rec.reviews >= 10;
  const rl = good ? { EN: ` (${rec.rating}★ from ${rec.reviews} reviews, well done!)`, BM: ` (${rec.rating}★ daripada ${rec.reviews} ulasan, tahniah!)`, CN: `（${rec.reviews} 条评价、${rec.rating}★，很厉害！）` }[lang] || '' : '';
  return fill(t, { business: rec.name, rating: rl, link, offer: S().demoOffer || 'RM499' });
}
// rec = a prospect (preferred) or a client; after a change, onDone() redraws the page behind.
function demoStudio(rec, onDone) {
  const d0 = rec.demo || {}, lang = d0.lang || S().openerLang || 'EN';
  modal(`<h2>🤖 Demo website + first message</h2>
  <p class="small muted" style="margin-top:-6px">${esc(rec.name)} · ${esc(rec.phone || 'no phone')}${rec.rating ? ` · ${rec.rating}★ (${rec.reviews})` : ''}</p>
  <div id="dmsg"></div>
  <form id="df"><div class="form">
    ${sel('Main demo to use', 'template', DEMO_TEMPLATES.map(t => [t[0], t[1]]), d0.template || guessTpl(rec))}
    ${sel('Language', 'lang', [['EN', 'English'], ['BM', 'Bahasa Melayu'], ['CN', '中文']], lang)}
    ${field('Business name (as shown)', 'name', d0.name || rec.name)}
    ${field('Area (replaces "Cheras" etc.)', 'area', d0.area ?? demoArea(rec.address))}
    ${field('Address', 'address', d0.address || rec.address, 'text', 'full')}
    ${field('Shop phone (shown on page)', 'phone', d0.phone ?? rec.phone)}
    <div><label>Link in the message</label><select name="short">${opts([['1', 'Short: ' + demoShortBase().replace(/^https?:\/\//, '') + '…'], ['0', 'Long: samyap.github.io/…']], S().demoUseShort === false ? '0' : '1')}</select></div>
  </div>
  <p class="small muted">Their business name is used as the logo. Their link opens your main demo with their details for that visit only, and every photo says "SAMPLE". Your main demo never changes. WhatsApp buttons in the demo go to you (014-655 1155), with "[Demo ${esc(rec.name)}]" at the start of the message.</p>
  <p style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn p" id="dsave">💾 ${d0.slug ? 'Save changes' : 'Create demo link'}</button>
    ${d0.slug ? `<button type="button" class="btn" id="dprev">👁 Preview</button><button type="button" class="btn d" id="ddel">🗑 Remove demo</button>` : ''}<button type="button" class="btn" id="dclose" style="margin-left:auto">Close</button></p></form>`);
  const form = $('#df');
  const showMsg = () => {
    if (!rec.demo?.slug) { $('#dmsg').innerHTML = ''; return; }
    const link = demoLink(rec.demo), l = form.lang.value, msg = demoMessage(rec, l, link), v = demoViews(rec.demo.slug);
    $('#dmsg').innerHTML = `<div class="card" style="margin:0 0 14px;background:var(--soft)">
      <p style="margin:0 0 6px"><b>Their demo link:</b> <a href="${esc(meLink(rec.demo))}" target="_blank" rel="noopener">${esc(link.replace(/^https:\/\//, ''))}</a> ${v ? pill([`👀 opened ${v.count}×`, 'green']) : pill(['not opened yet', ''])}</p>
      <label>First message (edit if you like, then copy and send from your WhatsApp Business)</label>
      <textarea id="dtext" style="min-height:150px">${esc(rec.demo.msg && rec.demo.msgLang === l && rec.demo.msgLink === link ? rec.demo.msg : msg)}</textarea>
      <p style="display:flex;gap:8px;flex-wrap:wrap;margin:8px 0 0"><button type="button" class="btn p" id="dcopy">📋 Copy message</button>
      ${isMobile(rec.phone) ? `<a class="btn" id="dwa" target="_blank" rel="noopener" href="#">💬 Open their WhatsApp chat</a>` : '<span class="small muted">Shop number is not a mobile number, so WhatsApp may not work. Call or visit instead.</span>'}</p></div>`;
    const mark = () => {
      Object.assign(rec.demo, { msg: $('#dtext').value, msgLang: l, msgLink: link, sentAt: rec.demo.sentAt || today() });
      if ((rec.status || '') === 'Found') { rec.status = 'Contacted'; rec.contacted = today(); }
      save(); onDone && onDone();
    };
    $('#dcopy').onclick = async () => {
      try { await navigator.clipboard.writeText($('#dtext').value); } catch (e) { $('#dtext').select(); document.execCommand('copy'); }
      mark(); toast('Copied. Paste it in WhatsApp Business and send.');
    };
    if ($('#dwa')) $('#dwa').onclick = e => { e.currentTarget.href = waLink(rec.phone, $('#dtext').value); mark(); };
  };
  $('#dclose').onclick = closeModal;
  form.onsubmit = async e => {
    e.preventDefault(); const f = formData(form);
    if (!f.name.trim()) return alert('Business name is required.');
    rec.demo = { ...d0, template: f.template, lang: f.lang, name: f.name.trim(), area: f.area.trim(), address: f.address.trim(), phone: f.phone.trim(), logo: '',
      mapsUrl: rec.mapsUrl || '', wa: S().demoWa || '601137500551', slug: d0.slug || demoSlug(f.name, rec), created: d0.created || today(), updated: today() };
    save(); onDone && onDone(); toast(d0.slug ? 'Demo updated' : 'Demo link ready');
    syncNow(); demoStudio(rec, onDone);
  };
  if ($('#dprev')) $('#dprev').onclick = async () => { await syncNow(); window.open(meLink(rec.demo), '_blank', 'noopener'); };
  if ($('#ddel')) $('#ddel').onclick = () => {
    if (!confirm('Remove the demo for ' + rec.name + '? Their link will stop showing their details.')) return;
    delete rec.demo; save(); onDone && onDone(); closeModal(); toast('Demo removed');
  };
  form.lang.onchange = showMsg; form.template.onchange = showMsg;
  form.short.onchange = () => { S().demoUseShort = form.short.value === '1'; save(); showMsg(); };
  showMsg();
}
const demoCell = p => {
  if (!p.demo?.slug) return '';
  const v = demoViews(p.demo.slug), age = daysBetween(p.demo.created || today(), today());
  return `<div class="small" style="margin-top:3px"><a href="${esc(meLink(p.demo))}" target="_blank" rel="noopener">🌐 demo</a> ${v ? `<b style="color:var(--green)">👀 ${v.count}× · ${fmtD(new Date(v.lastAt - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10))}</b>` : '<span class="muted">not opened</span>'}${age >= 30 ? ' · <span style="color:var(--amber)">30+ days, remove?</span>' : ''}</div>`;
};

// ---------------- Cloud sync (Cloudflare D1) ----------------
// Every save is pushed to /api/sync; other browsers pull changes every 10 s and on focus.
// Records are compared with the last synced copy ("shadow"); conflicts: newest change (_u) wins.
const SYNC = { ver: 0, shadow: {}, timer: null, busy: false, again: false, state: 'idle', last: null, off: false };
const COLL_KEYS = { services: 'code', clients: 'id', quotes: 'no', invoices: 'no', receipts: 'no', prospects: 'id', demoviews: 'slug', wachats: 'wa', wausage: 'day' };
// Written only by the server (WhatsApp webhook): this browser reads them but never uploads them.
const READ_ONLY = new Set(['wachats', 'wausage']);
// Compare records by content, not by key order: the settings record is rebuilt as {...defaults, ...server}, so its keys
// come back in a different order, and an order-sensitive compare made the page upload and redraw every 10 seconds.
const canon = v => Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.keys(v).sort().reduce((o, k) => (o[k] = canon(v[k]), o), {}) : v;
const noU = o => JSON.stringify(canon({ ...o, _u: undefined }));
function syncLoad() {
  try { const s = JSON.parse(localStorage.getItem('mzbo:sync') || 'null'); if (s) { SYNC.ver = s.ver || 0; SYNC.shadow = s.shadow || {}; SYNC.started = !!s.started;
    if (s.canon !== 1) Object.keys(SYNC.shadow).forEach(k => { try { SYNC.shadow[k] = JSON.stringify(canon(JSON.parse(SYNC.shadow[k]))); } catch (e) {} });   // old shadows: same order rule
  } } catch (e) {}
}
function syncStore() { try { localStorage.setItem('mzbo:sync', JSON.stringify({ ver: SYNC.ver, shadow: SYNC.shadow, started: SYNC.started, canon: 1 })); } catch (e) {} }
function collect() {
  const out = { 'settings/main': { coll: 'settings', id: 'main', rec: db.settings } };
  Object.entries(COLL_KEYS).forEach(([coll, key]) => (db[coll] || []).forEach(r => { if (r && r[key]) out[`${coll}/${r[key]}`] = { coll, id: String(r[key]), rec: r }; }));
  return out;
}
function syncBadge() {
  const el = $('#syncHint'); if (!el) return;
  const t = SYNC.last ? new Date(SYNC.last).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '';
  el.innerHTML = SYNC.off ? '☁️ Cloud sync not connected' : SYNC.state === 'error' ? '<b style="color:#fbbf24">☁️ Offline · will sync</b>' : SYNC.state === 'busy' ? '☁️ Syncing…' : t ? `☁️ Synced ${t}` : '☁️ Connecting…';
}
// First sync on this browser: anything you changed here counts as newer than untouched defaults.
function markFirstSync() {
  const defSet = noU(window.MZ_DEFAULTS.settings), defSvc = {};
  window.MZ_DEFAULTS.services.forEach(s => defSvc[s.code] = noU(s));
  const now = Date.now();
  Object.values(collect()).forEach(({ coll, id, rec }) => {
    const isDefault = coll === 'settings' ? noU(rec) === defSet : coll === 'services' ? defSvc[id] === noU(rec) : false;
    if (!rec._u) rec._u = isDefault ? 0 : now;
  });
  SYNC.started = true;
}
// Called on every local save: stamp changed records with the time of the change.
function stampDirty() {
  if (!SYNC.started) return;
  const now = Date.now();
  Object.entries(collect()).forEach(([k, { rec }]) => { if (SYNC.shadow[k] !== noU(rec)) rec._u = now; });
}
function stampDirtyAll() { const now = Date.now(); Object.values(collect()).forEach(({ rec }) => rec._u = now); }
function schedulePush() { if (SYNC.off) return; clearTimeout(SYNC.timer); SYNC.timer = setTimeout(() => syncNow(), 700); }
async function syncNow() {
  if (SYNC.busy) { SYNC.again = true; return; }
  SYNC.busy = true; SYNC.state = 'busy'; syncBadge();
  try {
    if (!SYNC.started) { markFirstSync(); localSave(); }
    await pull();            // get others' changes first
    await push();            // then send ours
    SYNC.state = 'ok'; SYNC.last = Date.now();
  } catch (e) {
    if (e.code === 'not_configured') SYNC.off = true;
    SYNC.state = 'error';
  } finally {
    SYNC.busy = false; syncStore(); syncBadge();
    if (SYNC.again) { SYNC.again = false; setTimeout(syncNow, 50); }
  }
}
async function api(method, body, q = '') {
  const r = await fetch('api/sync' + q, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
  let j = {}; try { j = await r.json(); } catch (e) {}
  if (!r.ok) { const err = new Error(j.message || 'sync ' + r.status); err.code = j.error; throw err; }
  return j;
}
async function push() {
  const cur = collect(), changes = [], now = Date.now();
  Object.entries(cur).forEach(([k, { coll, id, rec }]) => {
    if (READ_ONLY.has(coll)) return;
    if (SYNC.shadow[k] !== noU(rec)) { if (!rec._u) rec._u = now; changes.push({ k, coll, id, data: rec, u: rec._u }); }
  });
  Object.keys(SYNC.shadow).forEach(k => { if (!cur[k]) { const [coll, ...rest] = k.split('/'); if (READ_ONLY.has(coll)) return; changes.push({ k, coll, id: rest.join('/'), deleted: true, u: now }); } });
  if (!changes.length) return;
  localSave();
  for (let i = 0; i < changes.length; i += 400) {
    const part = changes.slice(i, i + 400);
    await api('POST', { changes: part.map(({ k, ...c }) => c) });
    part.forEach(c => { if (c.deleted) delete SYNC.shadow[c.k]; else SYNC.shadow[c.k] = noU(c.data); });
  }
  await pull(); // pick up our own new version numbers (and anything else)
}
async function pull() {
  let applied = 0, more = true;
  while (more) {
    const j = await api('GET', null, '?since=' + SYNC.ver);
    const cur = collect();
    for (const c of j.changes || []) {
      const k = `${c.coll}/${c.id}`, local = cur[k];
      const dirty = local && SYNC.shadow[k] !== noU(local.rec);
      if (dirty && (local.rec._u || 0) > (c.u || 0)) continue; // our unsynced change is newer: keep it
      if (c.deleted) {
        if (c.coll === 'settings') { /* never delete settings */ }
        else if (local) { const key = COLL_KEYS[c.coll]; db[c.coll] = db[c.coll].filter(r => String(r[key]) !== c.id); applied++; }
        delete SYNC.shadow[k];
      } else {
        if (!local || noU(local.rec) !== noU(c.data)) {
          if (c.coll === 'settings') db.settings = { ...window.MZ_DEFAULTS.settings, ...c.data };
          else { const key = COLL_KEYS[c.coll], arr = db[c.coll] || (db[c.coll] = []), i = arr.findIndex(r => String(r[key]) === c.id); if (i >= 0) arr[i] = c.data; else arr.push(c.data); }
          applied++;
        }
        SYNC.shadow[k] = noU(c.data);
      }
    }
    SYNC.ver = j.ver || SYNC.ver; more = !!j.more;
  }
  if (applied) {
    localSave();
    const typing = document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
    const editing = /\/(new|edit)/.test(location.hash) || !$('#modal').classList.contains('hidden') || typing;
    if (!editing) render(); else toast('Updated from your other device');
  }
}
function startSync() {
  syncBadge(); syncNow();
  setInterval(() => { if (!document.hidden && !SYNC.off) syncNow(); }, 10000);
  setInterval(() => { if (!SYNC.off) fetch('/api/public/wa-due', { method: 'POST' }).catch(() => {}); }, 60000);   // backup for the cron worker: sends due sample links
  window.addEventListener('focus', () => { if (!SYNC.off) syncNow(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !SYNC.off) syncNow(); });
  window.addEventListener('online', () => { SYNC.off = false; syncNow(); });
}


// ---------------- WhatsApp AI (phase 2) ----------------
// Incoming WhatsApp messages arrive at functions/api/public/wa.js (Meta webhook). Claude answers questions about
// Midzone's services; when someone wants to buy, meet or talk to a person, the chat turns 🔥 and the AI stops so
// Sam takes over. Sam's replies from here go through functions/api/wa.js. Chats are read-only in the browser.
// The server refuses to send from protected numbers (014-655 1155 stays on the WhatsApp Business app until Sam decides).
const WA_STATUS = { new: ['New', 'blue'], ai: ['AI replying', 'green'], hot: ['🔥 Your turn', 'red'], sam: ['You (AI paused)', 'amber'], done: ['Done', ''], stop: ['Do not message', ''] };
const waHot = () => (db.wachats || []).filter(c => c.status === 'hot').length;
async function waApi(body) {
  const r = await fetch('api/wa', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store' });
  let j = {}; try { j = await r.json(); } catch (e) {}
  if (!r.ok) throw new Error(j.message || j.error || 'Error ' + r.status);
  return j;
}
const fmtT = t => t ? new Date(t).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
function waNavBadge() { const a = $('#nav a[data-r="whatsapp"]'); if (a) a.innerHTML = '💬 WhatsApp AI' + (waHot() ? ` <span class="pill red">${waHot()}</span>` : ''); }
routes.whatsapp = (a, b) => {
  if (a === 'chat') return waChat(b);
  const s = S(), list = [...(db.wachats || [])].sort((x, y) => (y.status === 'hot') - (x.status === 'hot') || (y.last || 0) - (x.last || 0));
  $('#main').innerHTML = `<div class="bar"><h1>💬 WhatsApp AI</h1>
    <label class="btn" style="margin:0;gap:8px;display:inline-flex;align-items:center"><input type="checkbox" id="aiOn" ${s.waAi !== false ? 'checked' : ''}> AI replies on</label></div>
  <div class="card" id="setup"><h2>Connection</h2><p class="muted small">Checking…</p></div>
  <div class="card"><h2>Chats</h2>${list.length ? `<div class="tw"><table class="t"><tr><th>Customer</th><th>Last message</th><th>Status</th><th>When</th><th></th></tr>${list.map(c => { const m = (c.msgs || []).at(-1) || {};
    return `<tr><td><b>${esc(c.name || '+' + c.wa)}</b>${c.clientId ? ` <a class="pill blue" href="#/clients/view/${esc(c.clientId)}">👤 client</a>` : ''}<div class="small muted">+${esc(c.wa)}</div>${c.summary ? `<div class="small" style="color:var(--teal)">${esc(c.summary)}</div>` : ''}${c.todo ? `<div class="small"><span class="pill amber">${c.todo.intent === 'demo' ? '🤖 wants a sample website: make it' : '❓ asked something not in the price list'}</span></div>` : ''}${c.pendingAt ? `<div class="small"><span class="pill amber">⏳ sample website goes out at ${new Date(c.pendingAt).toLocaleTimeString('en-MY', { hour: '2-digit', minute: '2-digit' })}</span></div>` : ''}${c.demoLink && !c.pendingAt ? `<div class="small"><a class="pill green" target="_blank" rel="noopener" href="${esc(c.demoLink)}?me">🌐 sample website sent</a>${(() => { const v = demoViews(c.demoLink.split('/').pop()); return v ? ` <span class="pill green">👀 opened ${v.count}×</span>` : ' <span class="pill">not opened yet</span>'; })()}</div>` : ''}</td>
    <td class="small">${m.d === 'out' ? (m.by === 'ai' ? '🤖 ' : '🧑 ') : ''}${esc((m.text || '').slice(0, 90))}${c.unread ? ` <span class="pill blue">${c.unread} new</span>` : ''}${c.error ? `<div class="small" style="color:#b91c1c">⚠ ${esc(c.error)}</div>` : ''}</td>
    <td>${pill(WA_STATUS[c.status] || WA_STATUS.new)}</td><td class="small">${fmtT(c.last)}</td><td><a class="btn s p" href="#/whatsapp/chat/${esc(c.wa)}">Open</a></td></tr>`; }).join('')}</table></div>` : '<p class="muted">No chats yet. Once the test number is connected, send it a WhatsApp from your own phone.</p>'}</div>
  <div class="card" id="usage"></div>
  <div class="card"><h2>🧪 Try the AI (nothing is sent to WhatsApp)</h2>
    <div id="tryLog" class="chat" style="max-height:340px"></div>
    <form id="tryF" style="display:flex;gap:8px;margin-top:10px"><input name="t" placeholder="Type like a customer, e.g. Hi, how much for a website?" style="flex:1" autocomplete="off"><button class="btn p">Ask</button><button type="button" class="btn" id="tryClear">Clear</button><button type="button" class="btn" id="trySave" title="Add the last question you asked to the test questions">＋ Save as test</button></form>
    <h3 style="margin-top:18px">Test questions</h3>
    <p class="small muted">Run these after you change the reply techniques, the Price List or the Terms, to check every answer is still right. Each question is asked on its own, as a new customer.</p>
    <textarea id="tests" rows="6" style="width:100%">${esc((s.waTests || []).join('\n'))}</textarea>
    <p style="display:flex;gap:8px;align-items:center"><button type="button" class="btn p" id="runTests">▶ Run all tests</button><button type="button" class="btn" id="saveTests">Save questions</button><span class="small muted" id="testInfo"></span></p>
    <div id="testOut"></div></div>
  <form class="card" id="aiSet"><h2>AI settings</h2><div class="form">
    ${field('Alert me on WhatsApp at (your own number)', 'waNotify', s.waNotify || '')}
    ${field('When you are free for calls / meetings (the AI offers these times)', 'waHours', s.waHours || '', 'text', 'full')}
    ${field('Send the sample website link after (minutes)', 'demoDelayMin', s.demoDelayMin ?? 15, 'number')}
    ${field("AI's name", 'aiName', s.aiName || 'Sera')}
    ${field("Sam's direct number (the AI gives it only to buyers, meetings and people who ask for a real person)", 'samPhone', s.samPhone || '014-655 1155')}
    ${field('Opening line, Chinese (said at the start of each chat; {name} = the AI\'s name; must say it is an AI)', 'aiIntroZh', s.aiIntroZh || '我是 AI 助理 {name} 😊', 'text', 'full')}
    ${field('Opening line, Malay', 'aiIntroMs', s.aiIntroMs || 'Saya {name}, pembantu AI 😊', 'text', 'full')}
    ${field('Opening line, English', 'aiIntroEn', s.aiIntroEn || "I'm {name}, an AI assistant 😊", 'text', 'full')}
    ${field('Reply techniques: how the AI writes (style, sales tips, example replies). Edit freely; every reply follows this.', 'waStyle', s.waStyle || '', 'textarea', 'full')}
    ${field('Extra notes for the AI (prices and terms go in Price List → Terms & FAQ)', 'waNotes', s.waNotes || '', 'textarea', 'full')}
  </div><p class="small muted">The AI uses your Price List and company details automatically. It answers only about Midzone's services, replies in the customer's language, never invents prices or discounts, and says honestly that it is an AI assistant if asked. When someone wants to buy, meet or talk to you, the chat turns 🔥 and the AI stops. The alert to your number only arrives if you messaged the business number in the last 24 hours (WhatsApp rule); the 🔥 here always shows.</p><p><button class="btn p">Save</button></p></form>`;
  waUsage();
  $('#aiOn').onchange = e => { db.settings.waAi = e.target.checked; save(); toast(e.target.checked ? 'AI replies on' : 'AI replies off: new messages wait for you'); };
  $('#aiSet').onsubmit = e => { e.preventDefault(); const f = formData(e.target); Object.assign(db.settings, f); db.settings.demoDelayMin = f.demoDelayMin === '' ? 15 : Math.max(0, +f.demoDelayMin || 0); save(); toast('Saved'); };
  // connection check
  const checkP = WA_CHECK.at > Date.now() - 120000 ? Promise.resolve(WA_CHECK.j) : waApi({ action: 'check' }).then(j => (WA_CHECK.j = j, WA_CHECK.at = Date.now(), j));   // re-check Meta at most every 2 minutes
  checkP.then(j => {
    const sec = j.secrets || {}, miss = Object.keys(sec).filter(k => !sec[k]), sd = j.sender || {};
    $('#setup').innerHTML = `<h2>Connection</h2>
      <p>${sd.ok ? `✅ Sending from <b>${esc(sd.number)}</b> (${esc(sd.name || '')})` : sd.protected ? `⛔ <b>${esc(sd.number)}</b> is a protected number. Nothing is sent from it.` : `⚪ Not connected yet${sd.reason ? `: <span class="small">${esc(sd.reason)}</span>` : ''}`}</p>
      <p class="small">${miss.length ? `Missing secrets in Cloudflare: <b>${miss.join(', ')}</b>` : '✅ All secrets set'} · AI model ${esc(j.model)}</p>
      <p class="small muted">Webhook URL for Meta: <code>${esc(j.webhook)}</code> · fields: messages</p>
      <p style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:8px 0"><span class="small" id="subInfo">Incoming messages: checking…</span><input id="wabaId" placeholder="WhatsApp account ID (optional)" style="max-width:220px"><button type="button" class="btn s" id="subBtn">Connect incoming messages</button></p>
      <form id="regF" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:8px 0"><span class="small">If sending says "Account not registered": register ${esc(sd.number || 'the number')} with a new 6-digit PIN</span><input name="pin" inputmode="numeric" maxlength="6" placeholder="6 digits" style="max-width:110px" autocomplete="off"><button class="btn s">Register</button></form>
      <form id="helloF" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:8px 0"><span class="small">Start a test chat: send Meta's "hello_world" message to</span><input name="to" value="${esc(S().waNotify || '')}" placeholder="your own phone, e.g. 011-5977 4868" style="max-width:220px"><button class="btn s p">Send hello</button></form>
      <p class="small">${j.lastWebhook ? `Last call from Meta: ${fmtT(j.lastWebhook.at)} · signature ${j.lastWebhook.sigOk ? '✅ OK' : '❌ wrong (check WA_APP_SECRET)'} · ${esc((j.lastWebhook.fields || []).join(', ') || 'no fields')} · ${j.lastWebhook.ours ? 'for the test number ✅' : 'for another number id: ' + esc((j.lastWebhook.phoneIds || []).join(', ') || '–')}` : '⚪ Meta has not called the webhook yet.'}</p>`;
    const showSub = r => $('#subInfo').innerHTML = r.apps && r.apps.length ? `Incoming messages: ✅ WhatsApp account ${esc(r.waba)} sends to ${esc(r.apps.join(', '))}` : `Incoming messages: ⚠ not connected yet (account ${esc(r.waba || '?')})`;
    (WA_CHECK.subAt > Date.now() - 120000 ? Promise.resolve(WA_CHECK.sub) : waApi({ action: 'subs' }).then(r => (WA_CHECK.sub = r, WA_CHECK.subAt = Date.now(), r))).then(showSub).catch(err => $('#subInfo').textContent = 'Incoming messages: ' + err.message);
    $('#subBtn').onclick = async () => { try { showSub(await waApi({ action: 'subscribe', waba: $('#wabaId').value.trim() })); toast('Connected'); } catch (err) { alert(err.message); } };
    $('#regF').onsubmit = async e => { e.preventDefault(); const pin = e.target.pin.value.trim();
      if (!/^\d{6}$/.test(pin)) return alert('Enter 6 digits.');
      try { const r = await waApi({ action: 'register', pin }); e.target.pin.value = ''; alert('Registered ' + (r.number || '') + '. Keep this PIN somewhere safe; now press Send hello.'); } catch (err) { alert('Not registered: ' + err.message); } };
    $('#helloF').onsubmit = async e => { e.preventDefault(); const to = e.target.to.value.trim(); if (!to) return;
      try { await waApi({ action: 'hello', to }); toast('Sent. Reply to it on that phone.'); } catch (err) { alert('Not sent: ' + err.message); } };
  }).catch(e => { $('#setup').innerHTML = `<h2>Connection</h2><p class="muted small">Could not check: ${esc(e.message)}</p>`; });
  // try box
  const hist = WA_TRY.hist;
  const drawTry = () => { const log = $('#tryLog'); if (!log) return; log.innerHTML = hist.map(m => `<div class="bub ${m.d}">${esc(m.text)}${m.meta ? `<small>${esc(m.meta)}</small>` : ''}</div>`).join('') || '<p class="muted small">Test how the AI answers before real customers use it.</p>'; log.scrollTop = 1e6; };
  drawTry();
  $('#tryClear').onclick = () => { hist.length = 0; drawTry(); };
  const testList = () => $('#tests').value.split('\n').map(x => x.trim()).filter(Boolean);
  const saveTests = () => { db.settings.waTests = testList(); save(); };
  $('#saveTests').onclick = () => { saveTests(); toast('Test questions saved'); };
  $('#trySave').onclick = () => { const q = [...hist].reverse().find(m => m.d === 'in'); if (!q) return toast('Ask a question first');
    if (!testList().includes(q.text)) { $('#tests').value = [...testList(), q.text].join('\n'); saveTests(); } toast('Saved as a test'); };
  $('#runTests').onclick = async () => {
    const qs = testList(); if (!qs.length) return; saveTests();
    WA_TRY.rows = qs.map(q => ({ q })); WA_TRY.running = true;
    const rows = WA_TRY.rows;
    const draw = () => WA_TRY.draw();
    draw(); $('#runTests').disabled = true;
    for (let i = 0; i < rows.length; i++) {
      WA_TRY.info = `Running ${i + 1} of ${rows.length}…`; if ($('#testInfo')) $('#testInfo').textContent = WA_TRY.info;
      try { const r = await waApi({ action: 'try', text: rows[i].q, history: [] }); rows[i].reply = r.reply || '(no reply)'; rows[i].intent = r.intent; }
      catch (err) { rows[i].err = err.message; }
      draw();
    }
    WA_TRY.running = false; WA_TRY.info = `Done: ${rows.length} answers. Read them, then fix the reply techniques or the Terms if one is wrong.`;
    if ($('#runTests')) { $('#runTests').disabled = false; $('#testInfo').textContent = WA_TRY.info; }
  };
  WA_TRY.draw = () => { const out = $('#testOut'); if (!out || !WA_TRY.rows) return;
    out.innerHTML = `<div class="tw"><table class="t"><tr><th style="width:28%">Customer asks</th><th>AI replies</th><th>Result</th></tr>${WA_TRY.rows.map(r => `<tr><td class="small">${esc(r.q)}</td><td class="small" style="white-space:pre-wrap">${r.err ? '⚠ ' + esc(r.err) : r.reply == null ? '<span class="muted">…</span>' : esc(r.reply)}</td><td class="small">${r.intent ? pill([r.intent, ['buy', 'meet', 'human'].includes(r.intent) ? 'red' : ['demo', 'unknown'].includes(r.intent) ? 'amber' : 'blue']) : ''}</td></tr>`).join('')}</table></div>`;
    $('#testInfo').textContent = WA_TRY.info || ''; $('#runTests').disabled = !!WA_TRY.running; };
  WA_TRY.draw();
  $('#tryF').onsubmit = async e => {
    e.preventDefault(); const t = e.target.t.value.trim(); if (!t) return; e.target.t.value = '';
    const before = hist.map(({ d, text }) => ({ d, text })); hist.push({ d: 'in', text: t }); drawTry();
    try { const r = await waApi({ action: 'try', text: t, history: before });
      hist.push({ d: 'out', text: (r.reply || '(no reply)') + (r.choices && r.choices.length > 1 ? (r.choices.length <= 3 && r.choices.every(c => c.length <= 20) ? '\n' + r.choices.map(c => `[${c}]`).join(' ') : '\n\n' + r.choices.map((c, i) => `${'ABCDEF'[i]} - ${c}`).join('\n')) : ''), meta: `intent: ${r.intent}${r.demo ? ` · sample: ${r.demo.template} for ${r.demo.name}` : ''}${r.summary ? ' · ' + r.summary : ''}` });
      if (r.later) hist.push({ d: 'out', text: r.later.text, meta: `⏳ sent automatically ${r.later.min} minutes later (test link, nothing created)` });
      if (r.quotePreview) hist.push({ d: 'out', text: `🧾 Quotation for ${r.quotePreview.name}\n${r.quotePreview.items.join('\n')}\nTotal RM${rm(r.quotePreview.total)} · deposit RM${rm(r.quotePreview.deposit)}`, meta: 'test: the quotation it would make (nothing created; real link go.midzone.lifestyle/q/…)' }); }
    catch (err) { hist.push({ d: 'out', text: '⚠ ' + err.message }); }
    drawTry();
  };
};

// Usage & cost: counted by the server for every AI reply and WhatsApp message (collection wausage, one row per Malaysia day).
// Claude price per million tokens and the USD→RM rate are editable here (defaults: Haiku 5.5 list price, Dec 2026).
const WA_CHECK = { at: 0, j: null };                                       // last connection check
const WA_TRY = { hist: [], rows: null, info: '', running: false, draw() {} };   // test results survive page refreshes
function waUsage() {
  const s = S(), pin = +s.aiPriceIn || 0.10, pout = +s.aiPriceOut || 0.50, fx = +s.usdRm || 4.2;
  const cost = u => ((u.inTok || 0) * pin + (u.outTok || 0) * pout) / 1e6;
  const rows = [...(db.wausage || [])].sort((a, b) => b.day.localeCompare(a.day));
  const td = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10), mo = td.slice(0, 7);
  const sum = list => list.reduce((a, u) => { ['calls', 'inTok', 'outTok', 'sent', 'templates', 'received'].forEach(k => a[k] = (a[k] || 0) + (u[k] || 0)); return a; }, {});
  const T = sum(rows.filter(u => u.day === td)), M = sum(rows.filter(u => u.day.startsWith(mo)));
  const usd = n => 'USD ' + n.toFixed(n < 1 ? 4 : 2), myr = n => 'RM ' + (n * fx).toFixed(2);
  $('#usage').innerHTML = `<h2>📊 Usage & cost</h2>
    <div class="kpis"><div class="kpi"><small>Today · AI replies</small><b>${T.calls || 0}</b></div><div class="kpi"><small>Today · AI cost</small><b>${myr(cost(T))}</b></div>
      <div class="kpi"><small>This month · AI replies</small><b>${M.calls || 0}</b></div><div class="kpi"><small>This month · AI cost</small><b>${myr(cost(M))}</b></div>
      <div class="kpi"><small>This month · messages in / out</small><b>${M.received || 0} / ${M.sent || 0}</b></div><div class="kpi ${M.templates ? 'warn' : ''}"><small>This month · template messages</small><b>${M.templates || 0}</b></div></div>
    ${rows.length ? `<div class="tw"><table class="t"><tr><th>Day</th><th class="r">Messages in</th><th class="r">AI replies</th><th class="r">Sent</th><th class="r">Templates</th><th class="r">Tokens in / out</th><th class="r">AI cost</th></tr>${rows.slice(0, 31).map(u => `<tr><td>${fmtD(u.day)}</td><td class="r">${u.received || 0}</td><td class="r">${u.calls || 0}</td><td class="r">${u.sent || 0}</td><td class="r">${u.templates || 0}</td><td class="r">${(u.inTok || 0).toLocaleString()} / ${(u.outTok || 0).toLocaleString()}</td><td class="r">${usd(cost(u))}<br><span class="small muted">${myr(cost(u))}</span></td></tr>`).join('')}</table></div>` : '<p class="muted small">No usage yet.</p>'}
    <form id="priceF" style="display:flex;gap:8px;flex-wrap:wrap;align-items:end;margin-top:10px">
      <div><label>Claude input, USD per 1M tokens</label><input name="aiPriceIn" type="number" step="any" value="${pin}" style="max-width:120px"></div>
      <div><label>Claude output, USD per 1M tokens</label><input name="aiPriceOut" type="number" step="any" value="${pout}" style="max-width:120px"></div>
      <div><label>1 USD = RM (edit to today's rate)</label><input name="usdRm" type="number" step="any" value="${fx}" style="max-width:110px"></div><button class="btn s">Save</button></form>
    <p class="small muted">AI cost is an estimate from the tokens Claude reports (your exact bill: console.anthropic.com → Usage; 8% Malaysian service tax is added there). WhatsApp: replying within 24 hours of the customer's last message is free; template messages you start (e.g. "Send hello", marketing) are charged by Meta, see WhatsApp Manager → Insights / Billing. Cloudflare stays on the free plan.</p>`;
  $('#priceF').onsubmit = e => { e.preventDefault(); const f = formData(e.target); Object.keys(f).forEach(k => db.settings[k] = +f[k] || 0); save(); toast('Saved'); waUsage(); };
}
function waChat(wa) {
  const c = (db.wachats || []).find(x => x.wa === wa);
  if (!c) { $('#main').innerHTML = '<p class="muted">Chat not found. <a href="#/whatsapp">Back</a></p>'; return; }
  const who = [...db.prospects, ...db.clients].find(p => p.phone && waLink(p.phone, '').includes('/' + wa + '?'));
  $('#main').innerHTML = `<div class="bar"><h1>${esc(c.name || '+' + c.wa)}</h1>${pill(WA_STATUS[c.status] || WA_STATUS.new)}<a class="btn" href="#/whatsapp">← All chats</a></div>
  ${c.summary ? `<div class="notice">${c.status === 'hot' ? '🔥 ' : ''}${esc(c.summary)}</div>` : ''}
  ${who ? `<p class="small">In your records: <b>${esc(who.name)}</b> ${who.demo && who.demo.slug ? `· demo <a target="_blank" href="${esc(demoLink(who.demo))}">${esc(demoLink(who.demo))}</a>` : ''}</p>` : ''}
  <div class="card"><div class="chat" id="log">${(c.msgs || []).map(m => `<div class="bub ${m.d}">${esc(m.text)}<small>${m.d === 'out' ? (m.by === 'ai' ? '🤖 AI · ' : '🧑 You · ') : ''}${fmtT(m.t)}</small></div>`).join('')}${c.pending && c.pendingAt ? `<div class="bub out" style="opacity:.6">${esc(c.pending.text)}<small>⏳ goes out automatically at ${fmtT(c.pendingAt)}</small></div>` : ''}</div>
    ${c.status === 'stop' ? '<p class="muted small">This person asked not to be messaged. Replying is switched off.</p>' : `<form id="rf" style="display:flex;gap:8px;margin-top:10px"><textarea name="t" rows="2" style="flex:1" placeholder="Your reply (the AI pauses for this chat when you reply)"></textarea><button class="btn p">Send</button></form>`}
    <p style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
      ${c.status !== 'ai' && c.status !== 'stop' ? '<button class="btn" data-st="ai">🤖 Let AI reply again</button>' : ''}${c.status === 'ai' || c.status === 'new' ? '<button class="btn" data-st="sam">✋ Pause AI (I\'ll reply)</button>' : ''}
      ${c.status !== 'stop' && (c.msgs || []).length && (c.msgs.at(-1).d === 'in' || c.error) ? '<button class="btn p" id="retry">🤖 AI reply now</button>' : ''}${c.status !== 'done' && c.status !== 'stop' ? '<button class="btn" data-st="done">✅ Mark done</button>' : ''}${c.status !== 'stop' ? '<button class="btn d" data-st="stop">🚫 Do not message again</button>' : ''}
      <a class="btn" target="_blank" rel="noopener" href="https://wa.me/${esc(c.wa)}">Open in WhatsApp</a></p></div>`;
  const log = $('#log'); log.scrollTop = 1e6;
  if (c.unread) waApi({ action: 'read', wa }).catch(() => {});
  const rf = $('#rf');
  if (rf) rf.onsubmit = async e => {
    e.preventDefault(); const t = e.target.t.value.trim(); if (!t) return;
    const btn = e.target.querySelector('button'); btn.disabled = true;
    try { await waApi({ action: 'send', wa, text: t }); e.target.t.value = ''; toast('Sent'); syncNow(); } catch (err) { alert('Not sent: ' + err.message); }
    btn.disabled = false;
  };
  if ($('#retry')) $('#retry').onclick = async e => { e.target.disabled = true; e.target.textContent = 'Replying…';
    try { await waApi({ action: 'retry', wa }); toast('AI replied'); syncNow(); } catch (err) { alert('AI could not reply: ' + err.message); e.target.disabled = false; e.target.textContent = '🤖 AI reply now'; } };
  $$('[data-st]').forEach(bt => bt.onclick = async () => {
    if (bt.dataset.st === 'stop' && !confirm('Never message this person again (AI and you)?')) return;
    try { await waApi({ action: 'status', wa, status: bt.dataset.st }); toast('Updated'); syncNow(); } catch (err) { alert(err.message); }
  });
}

// ---------------- Start ----------------
syncLoad(); load(); if (upgradeServices() | upgradeTerms() | upgradePriceList3() | upgradePriceList3b() | upgradePriceList3c() | upgradePriceList3d() | upgradeAiStyle() | upgradeAiStyle2() | upgradeAiStyle3() | upgradeAiStyle4() | upgradeHostingWords() | upgradeDemoNumber() | upgradeAiName() | upgradeAiIntro2() | upgradeAiStyle5() | upgradeAiStyle6() | upgradeAiIntro3() | upgradeAiStyle7() | upgradeOpenerLang()) save(); else localSave(); render(); startSync();
})();
