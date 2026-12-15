// Cloudflare Pages Function: /api/wa  (back office only, behind Cloudflare Access)
// POST { action: 'check' }                       -> which secrets are set + which number we send from (must not be a protected one)
// POST { action: 'send',   wa, text }            -> Sam replies from the back office; the AI pauses for that chat
// POST { action: 'status', wa, status }          -> 'ai' (resume AI), 'sam' (pause AI), 'done', 'stop' (never message again)
// POST { action: 'read',   wa }                  -> clear the unread count
// POST { action: 'try',    text, history }       -> ask the AI what it would reply; nothing is sent to WhatsApp

import { getRec, putRec, senderInfo, sendText, askAI, waCall, graph, aiRespond, MAX_MSGS, DEMO_TEMPLATES, demoUrl, allRecs, quoteLines, quoteUrl } from './public/wa.js';
import { total, depositOf } from './public/quote.js';

const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const msisdn = s => { let d = String(s || '').replace(/\D/g, ''); if (d.startsWith('0')) d = '6' + d; return d; };

export async function onRequestPost({ request, env }) {
  if (!request.headers.get('Cf-Access-Jwt-Assertion') && env.REQUIRE_ACCESS !== 'false') return json({ error: 'not_logged_in' }, 401);
  if (!env.DB) return json({ error: 'not_configured', message: 'Database not connected.' }, 503);
  let b; try { b = await request.json(); } catch (e) { return json({ error: 'bad_request' }, 400); }

  if (b.action === 'check') {
    const set = k => !!env[k];
    const out = { secrets: { WA_TOKEN: set('WA_TOKEN'), WA_PHONE_ID: set('WA_PHONE_ID'), WA_APP_SECRET: set('WA_APP_SECRET'), WA_VERIFY_TOKEN: set('WA_VERIFY_TOKEN'), ANTHROPIC_API_KEY: set('ANTHROPIC_API_KEY') },
      model: env.AI_MODEL || 'claude-haiku-5-5', webhook: 'https://' + String(env.SHORT_HOST || 'go.midzone.lifestyle').split(',')[0].trim() + '/api/public/wa' };
    try { globalThis.__mzSender = null; out.sender = await senderInfo(env); } catch (e) { out.sender = { ok: false, reason: e.message }; }
    try { out.lastWebhook = await getRec(env, 'wadiag', 'last'); } catch (e) {}
    return json(out);
  }

  if (b.action === 'try') {
    const history = (Array.isArray(b.history) ? b.history : []).slice(-20).map(m => ({ d: m.d === 'out' ? 'out' : 'in', text: String(m.text || '').slice(0, 2000) }));
    history.push({ d: 'in', text: String(b.text || '').slice(0, 2000) });
    try {
      const r = await askAI(env, msisdn(b.wa || '0'), history);
      // test only: show what would be sent, without creating a record
      const st = await getRec(env, 'settings', 'main') || {};
      const ok = r.demo && DEMO_TEMPLATES[String(r.demo.template || '').toLowerCase()] && r.demo.name;
      const fake = ok ? demoUrl(st, String(r.demo.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 20) + '-test') : '';
      r.reply = r.reply.split('{{DEMO_LINK}}').join('').trim();
      if (r.quote) {                                                         // test: show the quotation it would make, without creating it
        const services = (await allRecs(env, 'services')), items = quoteLines(r.quote, services), qq = { items, discount: 0 };
        r.quotePreview = items.length ? { name: r.quote.name, items: items.map(l => `${l.code} ${l.name} x${l.qty} RM${l.price}`), total: total(qq), deposit: depositOf(qq, st) } : null;
        r.reply = r.reply.split('{{QUOTE_LINK}}').join(items.length && r.quote.name ? quoteUrl(st, 'test') : '').trim();
      }
      if (ok) { r.intent = 'demo_made'; r.later = { min: +(st.demoDelayMin ?? 15), text: String(r.demo.message || '{{DEMO_LINK}}').split('{{DEMO_LINK}}').join(fake) }; }
      return json(r);
    } catch (e) { return json({ error: 'ai', message: e.message }, 502); }
  }

  // Connects the test WhatsApp account to this app so Meta delivers incoming messages (POST /{waba}/subscribed_apps).
  // Only the WhatsApp account that contains WA_PHONE_ID is touched; never one with a protected number.
  if (b.action === 'subscribe' || b.action === 'subs') {
    const sd = await senderInfo(env);
    if (!sd.ok) return json({ error: 'sender', message: sd.reason || 'sender not ready' }, 409);
    const G = graph(env), auth = { authorization: 'Bearer ' + env.WA_TOKEN };
    // debug_token lists which WhatsApp accounts the token may use; it is asked with the app's own token (app id|app secret).
    const appTok = `${env.WA_APP_ID || '1936270954227651'}|${env.WA_APP_SECRET || ''}`;
    const dbg = await (await fetch(`${G}/debug_token?input_token=${encodeURIComponent(env.WA_TOKEN)}&access_token=${encodeURIComponent(appTok)}`)).json().catch(() => ({}));
    const saved = await getRec(env, 'wadiag', 'waba');
    const ids = [...new Set([String(b.waba || '').replace(/\D/g, ''), env.WA_WABA_ID, saved && saved.id, ...((dbg.data && dbg.data.granular_scopes) || []).filter(x => /^whatsapp_business_(management|messaging)$/.test(x.scope)).flatMap(x => x.target_ids || [])].filter(Boolean))];
    let waba = null; const seen = [];
    for (const id of ids) {
      const pn = await (await fetch(`${G}/${id}/phone_numbers?fields=id,display_phone_number`, { headers: auth })).json().catch(() => ({}));
      seen.push(id + ': ' + (pn.error ? pn.error.message : (pn.data || []).map(p => p.display_phone_number + ' #' + p.id).join(', ') || 'no numbers'));
      if ((pn.data || []).some(p => String(p.id) === String(env.WA_PHONE_ID))) { waba = id; break; }
    }
    if (!waba) return json({ error: 'waba', message: 'Could not find the WhatsApp account of the test number with this token' + (dbg.error ? ' (' + dbg.error.message + ')' : ids.length ? ' (' + seen.join(' | ') + ')' : ' (token lists no WhatsApp accounts)') + '.' }, 404);
    if (b.action === 'subscribe') {
      const r = await fetch(`${G}/${waba}/subscribed_apps`, { method: 'POST', headers: auth });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return json({ error: 'subscribe', message: (j.error && j.error.message) || 'Meta said ' + r.status }, 502);
    }
    await putRec(env, 'wadiag', 'waba', { id: waba });
    const sub = await (await fetch(`${G}/${waba}/subscribed_apps`, { headers: auth })).json().catch(() => ({}));
    return json({ ok: true, waba, apps: (sub.data || []).map(a => (a.whatsapp_business_api_data || a).name || (a.whatsapp_business_api_data || a).id) });
  }

  // Registers the sending number for Cloud API (error 133010 "Account not registered").
  // Only ever runs for the number behind WA_PHONE_ID, and never for a protected number. pin = a new 6-digit two-step PIN.
  if (b.action === 'register') {
    const pin = String(b.pin || '');
    if (!/^\d{6}$/.test(pin)) return json({ error: 'bad_pin', message: 'The PIN must be 6 digits.' }, 400);
    const sd = await senderInfo(env);
    if (!sd.ok) return json({ error: 'sender', message: sd.reason || 'sender not ready' }, 409);
    const r = await fetch(`${graph(env)}/${env.WA_PHONE_ID}/register`, { method: 'POST', headers: { authorization: 'Bearer ' + env.WA_TOKEN, 'content-type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', pin }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return json({ error: 'register', message: (j.error && (j.error.error_user_msg || j.error.message)) || 'Meta said ' + r.status }, 502);
    return json({ ok: true, number: sd.number });
  }

  // Opens the chat on a phone: the test number sends Meta's ready-made "hello_world" template to that phone.
  // (A brand-new test number shows as "not on WhatsApp" until it has messaged you first.)
  if (b.action === 'hello') {
    const to = msisdn(b.to);
    if (to.length < 9) return json({ error: 'bad_number', message: 'Enter a full phone number.' }, 400);
    try { await waCall(env, { to, type: 'template', template: { name: 'hello_world', language: { code: 'en_US' } } }); return json({ ok: true }); }
    catch (e) { return json({ error: 'send', message: e.message }, 502); }
  }

  const wa = msisdn(b.wa);
  if (!wa) return json({ error: 'bad_request' }, 400);
  const chat = await getRec(env, 'wachats', wa);
  if (!chat) return json({ error: 'not_found' }, 404);

  if (b.action === 'send') {
    const text = String(b.text || '').trim();
    if (!text) return json({ error: 'empty' }, 400);
    if (chat.status === 'stop') return json({ error: 'stopped', message: 'This person asked not to be messaged.' }, 409);
    try {
      const r = await sendText(env, wa, text);
      chat.msgs.push({ id: r.messages?.[0]?.id, d: 'out', by: 'sam', t: Date.now(), text });
      chat.msgs = chat.msgs.slice(-MAX_MSGS); chat.status = 'sam'; chat.last = Date.now(); chat.unread = 0; chat.error = '';
      await putRec(env, 'wachats', wa, chat);
      return json({ ok: true });
    } catch (e) { return json({ error: 'send', message: e.message }, 502); }
  }
  if (b.action === 'status') {
    if (!['ai', 'sam', 'done', 'stop'].includes(b.status)) return json({ error: 'bad_status' }, 400);
    chat.status = b.status; chat.unread = 0;
    await putRec(env, 'wachats', wa, chat);
    return json({ ok: true });
  }
  if (b.action === 'retry') {                                              // answer the latest message again (e.g. after an AI error)
    if (chat.status === 'stop') return json({ error: 'stopped', message: 'This person asked not to be messaged.' }, 409);
    chat.status = 'ai'; chat.error = ''; await putRec(env, 'wachats', wa, chat);
    try { await aiRespond(env, wa, null); } catch (e) { return json({ error: 'ai', message: e.message }, 502); }
    const after = await getRec(env, 'wachats', wa);
    return after && after.error ? json({ error: 'ai', message: after.error }, 502) : json({ ok: true });
  }
  if (b.action === 'read') { chat.unread = 0; await putRec(env, 'wachats', wa, chat); return json({ ok: true }); }
  return json({ error: 'unknown_action' }, 400);
}
export const onRequest = () => json({ error: 'method_not_allowed' }, 405);
