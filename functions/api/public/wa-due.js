// Cloudflare Pages Function: /api/public/wa-due
// Sends WhatsApp messages that were scheduled for later (the free sample website link, ~15 min after the AI made it).
// Called every minute by the small cron worker "midzone-wa-cron". Public on purpose and safe: it takes no input
// and only sends messages that are already due, each exactly once.
import { runDue } from './wa.js';
const json = b => new Response(JSON.stringify(b), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
export async function onRequest({ env }) {
  try { return json(await runDue(env)); } catch (e) { return json({ error: e.message }); }
}
