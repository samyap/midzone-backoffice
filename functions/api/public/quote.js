// Public quotation page: the link Sera (the WhatsApp AI) sends when a customer decides to go ahead.
//   https://go.midzone.lifestyle/q/<key>          (functions/_middleware.js calls quotePage)
//   GET /api/public/quote?k=<key>                 (same page)
// The key is random (10 characters), so nobody can guess another customer's quotation.
// The page shows the same quotation as the back office's Print / PDF, including the payment (bank) details.
import { allRecs, getRec } from './wa.js';

// Keep in step with window.MZ_PLAYBOOK.terms in data.js (the back office prints those).
export const QUOTE_TERMS = [
  'Valid for {validDays} days from the quotation date.',
  'Payment: jobs up to RM{fullPayLimit} paid in full upfront; above that, {depositPct}% deposit to start and the balance before launch/handover.',
  'Includes 2 revision rounds (1 for videos). Extra work at RM{extraHourRate}/hour or by new quotation.',
  'Third-party costs (domain, SiteGiant subscription, payment gateway and marketplace fees, ad spend) are paid by the client. AI usage is included up to the fair-use limit stated in this quotation.',
  'Monthly plans: minimum 3 months, then month to month with 30 days\' notice to stop.',
  'Timeline starts after the deposit and all content are received. Deposit is non-refundable once work starts.',
  'Ownership of deliverables passes to the client on full payment. No guarantee of specific sales, rankings or results.',
  'Subject to Midzone Lifestyle Terms & Conditions v1.0.',
];
export const FULL_PAY_CODES = ['ECM-01'];                       // paid in full at setup (the deposit rule does not apply)

const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
const rm = n => (Number(n) || 0).toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + Number(n)); return d.toISOString().slice(0, 10); };
const fmtD = iso => iso ? new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '';
const fill = (t, v) => t.replace(/\{(\w+)\}/g, (m, k) => v[k] != null ? v[k] : m);

export const lineAmt = l => r2((+l.qty || 0) * (+l.price || 0) * (1 - (+l.disc || 0) / 100));
export const subtotal = d => r2((d.items || []).reduce((a, l) => a + lineAmt(l), 0));
export const total = d => r2(subtotal(d) - (+d.discount || 0));
export function depositOf(d, s) {
  const t = total(d); if (t <= +(s.fullPayLimit || 0)) return t;
  const full = r2((d.items || []).filter(l => FULL_PAY_CODES.includes(l.code)).reduce((a, l) => a + lineAmt(l), 0));
  return r2(Math.min(t, full + (t - full) * (+(s.depositPct ?? 50)) / 100));
}

const CSS = `:root{--ink:#0b0f1a;--blue:#2563eb;--teal:#14b8a6;--soft:#eef2ff;--grey:#64748b;--line:#e2e8f0}
*{box-sizing:border-box}body{margin:0;font-family:Inter,Arial,sans-serif;background:#f6f8fc;color:#1f2937;padding:16px 8px}
.bar{max-width:210mm;margin:0 auto 12px;display:flex;justify-content:flex-end}.btn{font:600 14px Inter,Arial,sans-serif;background:var(--blue);color:#fff;border:0;border-radius:8px;padding:10px 16px;cursor:pointer}
.wrap{overflow-x:auto}
.doc{background:#fff;width:210mm;min-height:297mm;margin:0 auto;padding:16mm 15mm;box-shadow:0 2px 20px rgba(0,0,0,.08);font-size:12px;color:#111827;position:relative}
.doc .hd{display:flex;justify-content:space-between;border-bottom:3px solid var(--teal);padding-bottom:10px;margin-bottom:14px}
.doc .brand{font-family:Poppins,Arial,sans-serif;font-weight:700;font-size:22px;color:var(--ink);letter-spacing:1px}.doc .brand b{color:var(--blue)}
.doc .co{font-size:10.5px;color:var(--grey);line-height:1.5}
.doc .ttl{font-family:Poppins,Arial,sans-serif;font-size:26px;font-weight:700;color:var(--blue);text-align:right}
.doc .meta{display:flex;justify-content:space-between;gap:20px;margin-bottom:12px}
.doc .meta table td{padding:2px 8px 2px 0;font-size:11.5px}.doc .meta .k{color:var(--grey);font-weight:600}
.doc .to{font-size:11.5px;line-height:1.55}.doc .to b{font-size:13px}.muted{color:var(--grey)}.small{font-size:11px}
.doc table.li{width:100%;border-collapse:collapse;margin:8px 0}
.doc .li th{background:var(--ink);color:#fff;font-size:10.5px;padding:7px 6px;text-align:left}
.doc .li td{border-bottom:1px solid var(--line);padding:7px 6px;font-size:11.5px;vertical-align:top}
.doc .r{text-align:right}.doc .c{text-align:center}
.doc .tot{margin-left:auto;width:270px;border-collapse:collapse}.doc .tot td{padding:4px 6px;font-size:12px}
.doc .tot .big td{background:var(--soft);font-weight:700;font-size:13.5px;border-top:2px solid var(--ink)}
.doc .terms{font-size:10.5px;color:#374151;margin-top:16px;line-height:1.55}.doc .terms h4{margin:0 0 4px;font-size:11.5px;color:var(--ink)}
.doc .sign{display:flex;justify-content:space-between;margin-top:46px;font-size:11px}.doc .sign div{width:45%;border-top:1px solid var(--ink);padding-top:5px}
.doc .foot{position:absolute;bottom:10mm;left:15mm;right:15mm;text-align:center;font-size:9.5px;color:var(--grey);border-top:1px solid var(--line);padding-top:5px}
.doc .stamp{display:inline-block;border:3px solid #dc2626;color:#dc2626;font-family:Poppins,Arial,sans-serif;font-weight:700;padding:4px 14px;transform:rotate(-8deg);border-radius:6px;font-size:18px}
@media print{@page{size:A4;margin:0}body{background:#fff;padding:0}.bar{display:none}.doc{box-shadow:none;margin:0}}`;

export function quoteHtml(q, c, s, services) {
  const brand = String(s.brand || 'MIDZONE LIFESTYLE'), t = total(q), dep = depositOf(q, s);
  const svc = code => (services || []).find(x => x.code === code) || {};
  const terms = QUOTE_TERMS.map(x => +s.fullPayLimit > 0 || !/^Payment: jobs up to/.test(x) ? x : 'Payment: {depositPct}% deposit to start and the balance before launch/handover.')
    .map(x => fill(x, { validDays: s.quoteValidDays ?? 14, fullPayLimit: rm(s.fullPayLimit), depositPct: s.depositPct ?? 50, extraHourRate: s.extraHourRate ?? 80 }));
  if ((q.items || []).some(l => FULL_PAY_CODES.includes(l.code))) terms.splice(2, 0, `${FULL_PAY_CODES.join(', ')} is paid in full at setup (the deposit rule does not apply to it).`);
  const bank = `<b>${esc(s.accountName)}</b> · ${esc(s.bankName || '')} · Acc. no. <b>${esc(s.accountNo || '')}</b>`;
  const html = `<div class="doc"><div class="hd"><div><div class="brand">${esc(brand.split(' ')[0])} <b>${esc(brand.split(' ').slice(1).join(' '))}</b></div>
    <div class="co">${esc(s.regName)}${s.regNo ? ` (${esc(s.regNo)})` : ''}<br>${[s.address1, s.address2].filter(Boolean).map(esc).join(', ')}<br>${[s.email, s.website].filter(Boolean).map(esc).join(' · ')}</div></div><div class="ttl">QUOTATION</div></div>
  <div class="meta"><div class="to"><span class="muted small">BILL TO</span><br><b>${esc(c.name)}</b>${c.ssm ? ` (${esc(c.ssm)})` : ''}<br>${c.contact ? 'Attn: ' + esc(c.contact) + '<br>' : ''}${c.address ? esc(c.address) + '<br>' : ''}${[c.phone, c.email].filter(Boolean).map(esc).join(' · ')}</div>
  <table><tr><td class="k">Quotation no.</td><td><b>${esc(q.no)}</b></td></tr><tr><td class="k">Date</td><td>${fmtD(q.date)}</td></tr><tr><td class="k">Valid until</td><td>${fmtD(addDays(q.date, s.quoteValidDays ?? 14))}</td></tr><tr><td class="k">Client ID</td><td>${esc(c.id)}</td></tr><tr><td class="k">Prepared by</td><td>${esc(s.preparedBy || 'Sam Yap')}</td></tr></table></div>
  ${q.project ? `<p><b>Project:</b> ${esc(q.project)}</p>` : ''}${q.void ? '<p class="stamp">VOID</p>' : ''}
  <table class="li"><tr><th style="width:26px">No.</th><th>Description</th><th class="c" style="width:44px">Qty</th><th style="width:60px">Unit</th><th class="r" style="width:80px">Price (RM)</th><th class="c" style="width:46px">Disc</th><th class="r" style="width:88px">Amount (RM)</th></tr>
  ${(q.items || []).map((l, i) => `<tr><td>${i + 1}</td><td>${l.code ? `<b>${esc(l.name || svc(l.code).name || l.code)}</b><br>` : ''}${esc(l.desc)}</td><td class="c">${esc(l.qty)}</td><td>${esc(l.unit)}</td><td class="r">${rm(l.price)}</td><td class="c">${+l.disc ? esc(l.disc) + '%' : ''}</td><td class="r">${rm(lineAmt(l))}</td></tr>`).join('')}</table>
  <table class="tot"><tr><td>Subtotal</td><td class="r">${rm(subtotal(q))}</td></tr>${+q.discount ? `<tr><td>Less discount</td><td class="r">(${rm(q.discount)})</td></tr>` : ''}<tr class="big"><td>TOTAL (RM)</td><td class="r">${rm(t)}</td></tr><tr><td>Deposit to start</td><td class="r">${rm(dep)}</td></tr>${dep < t ? `<tr><td>Balance before launch</td><td class="r">${rm(t - dep)}</td></tr>` : ''}</table>
  <p class="small muted">${esc(s.sstNote || '')}</p>${q.notes ? `<p>${esc(q.notes).replace(/\n/g, '<br>')}</p>` : ''}
  <div class="terms"><h4>Terms</h4>${terms.map((x, i) => `${i + 1}. ${esc(x)}`).join('<br>')}<br><br><h4>Payment</h4>${bank}<br>Please use <b>${esc(q.no)}</b> as the payment reference and send the transfer slip on WhatsApp in the same chat.</div>
  <div class="sign"><div>Accepted by client (signature, name, stamp &amp; date)</div><div>For ${esc(s.regName || brand)}<br><br>${esc(s.preparedBy || 'Sam Yap')}</div></div>
  <div class="foot">${esc(s.regName || brand)}${s.regNo ? ` (${esc(s.regNo)})` : ''} · ${esc(s.website || '')}</div></div>`;
  const title = `${q.no} · Quotation for ${c.name}`;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${esc(title)}</title>
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="Quotation from ${esc(brand)}: total RM${rm(t)}. Tap to view or save as PDF.">
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&family=Poppins:wght@700&display=swap" rel="stylesheet">
<style>${CSS}</style></head><body><div class="bar"><button class="btn" onclick="window.print()">Save as PDF / Print</button></div><div class="wrap">${html}</div></body></html>`;
}

const page = (html, status = 200) => new Response(html, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
export async function quotePage(env, key) {
  key = String(key || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const gone = page('<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font-family:sans-serif;text-align:center;margin-top:30vh">This quotation link is not valid any more. Please ask us on WhatsApp for a new one.</body>', 404);
  if (key.length < 8 || !env.DB) return gone;
  let row = null;
  try { row = await env.DB.prepare("SELECT data FROM records WHERE coll = 'quotes' AND deleted = 0 AND json_extract(data, '$.key') = ? LIMIT 1").bind(key).first(); } catch (e) {}
  const q = row ? JSON.parse(row.data || 'null') : null;
  if (!q) return gone;
  const [s, c, services] = await Promise.all([getRec(env, 'settings', 'main'), getRec(env, 'clients', String(q.clientId)), allRecs(env, 'services')]);
  return page(quoteHtml(q, c || { name: '', id: q.clientId }, s || {}, services));
}
export const onRequestGet = ({ request, env }) => quotePage(env, new URL(request.url).searchParams.get('k'));
