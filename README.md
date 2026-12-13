# Midzone Back Office

Internal back-office web app for **MIDZONE ONLINE STORE (201403274639 (002376560-U))**, trading as **Midzone Lifestyle**.

**Live (login required):** https://midzone-backoffice.pages.dev · hosted on Cloudflare Pages, protected by Cloudflare Access (only midzoneonlinestore@gmail.com, one-time email code).

It runs the company's A-to-Z sales flow from the Company Kit:

| Page | What it does |
|---|---|
| Dashboard | Money collected, outstanding, overdue invoices, quotes to follow up (Day 2/5/10), which lead source brings paying clients |
| Find Customers | Searches Google Maps by business type + area, scores each business (no website = hot lead), saves prospects, 🤖 Demo: personalised link to the main demo (Mugi / bengkel) + first message to copy, counts demo opens, opens WhatsApp with a ready opener (EN/BM/CN), converts a prospect into a client |
| Clients | Client register (C-YYYY-###), lead source, status, history, one-tap WhatsApp scripts |
| Quotations | QT-YYYY-### with items picked from the price list, auto deposit rule (50%, or 100% if ≤ RM500), print/PDF |
| Invoices | Create from a quotation (deposit / balance / full), due dates, payment status, print/PDF |
| Receipts | Created automatically when you record a payment; amount in words; print/PDF |
| Sales Log | Every quotation and invoice in one list; export CSV for Excel or your accountant |
| Price List | Services and prices (edit here; old documents keep their prices) |
| Playbook | A–J customer journey, WhatsApp scripts, objection replies, rules |
| Settings & Backup | Company and bank details, terms, JSON backup / restore |

No build step and no server: plain `index.html`, `styles.css`, `data.js`, `app.js`.

## Cloud sync

Every save is uploaded to a private Cloudflare D1 database (`midzone-backoffice-db`, bound to the Pages project as `DB`) through `functions/api/sync.js`, behind the Cloudflare Access login. Other browsers and your phone pull changes every 10 seconds and when the tab is focused. Conflicts: the newest change to a record wins. The sidebar shows "☁️ Synced hh:mm". Settings → "Clear this browser's copy" re-downloads everything from the cloud.

## Where is the data? (before cloud sync)

Your clients, quotations, invoices and receipts are saved **in the browser you use** (localStorage). **None of it is saved in this repo.**

- Export a backup every Friday: **Settings & Backup → Export backup**. Save it to Google Drive: `#B-Midzone-Lifestyle/04-Finance/Backups/`.
- To work on another computer, open the site there and **Import backup**.
- Clearing browser data or using incognito will lose unsaved data. The sidebar warns you if you have not backed up for 7 days.

## Deploy on Cloudflare Pages (already set up)

1. Cloudflare dashboard → **Workers & Pages → Create → Pages → Connect to Git** → choose `samyap/midzone-backoffice`.
2. Framework preset: **None**. Build command: *(empty)*. Output directory: `/`.
3. Deploy. Add a custom domain, e.g. `office.midzone.lifestyle`.
4. **Lock it down (important):** Cloudflare **Zero Trust → Access → Applications → Add → Self-hosted**, domain `office.midzone.lifestyle` (and the `*.pages.dev` address), policy **Allow → Emails → midzoneonlinestore@gmail.com**. Free for up to 50 users. Only you can open the page after logging in with a one-time email code.

## Find Customers (Google Maps) setup

The search runs through `functions/api/places.js` (a Cloudflare Pages Function), so the Google key never reaches the browser.

1. **Google Cloud** (console.cloud.google.com): create project `midzone-backoffice` → enable **Places API (New)** → link a billing account.
2. **Free-tier cap:** APIs & Services → Places API (New) → **Quotas** → set *Text Search requests per day* to **30**. Google then refuses the 31st search, so it stays inside the free monthly allowance.
3. **API key:** Credentials → Create API key → restrict it to **Places API (New)** only.
4. **Cloudflare:** Workers & Pages → `midzone-backoffice` → Settings → Variables and Secrets → add **Secret** `GOOGLE_PLACES_KEY` = the key (Production) → redeploy.

Rules kept in the app: prospects never contacted are removed after 30 days (Google Maps data terms); WhatsApp only to mobile numbers, one at a time, with a STOP opt-out; "Do not contact" is never messaged again.

## Demo websites (🤖 Demo in Saved prospects / client page)

🤖 Demo uses your **main demos on GitHub**, it does not build new sites:

| Business type | Main demo |
|---|---|
| Bakery / cake / cafe | https://samyap.github.io/mugi.cakeshop/ |
| Car workshop | https://samyap.github.io/demo-bengkel/ |

Each prospect gets a short link like `go.midzone.lifestyle/spades-bakery-k3f9`. Opened with that link, the main demo shows **their** business name (as the logo too), area, address and phone for that visit only, a top bar says it is a sample, and every photo has **SAMPLE** on it. The swap is done in the browser by `personalize.js` in each demo repo, which reads the prospect's details from `functions/api/public/demo.js`. The main demo pages never change. 🗑 Remove demo, and the link shows the standard demo with "this sample link has expired".

It also writes the first WhatsApp message with the link: copy it and send from WhatsApp Business 014-655 1155. All WhatsApp buttons in a personalised demo go to 014-655 1155, with "[Demo <business>]" at the start of the message.

Opens are counted (same visitor within 30 minutes = 1; your own previews, links ending in `&me`, are not counted) and show in Saved prospects (👀 2×) and in a 🔥 list of prospects who opened their demo but haven't replied.

**Short links:** customers get `go.midzone.lifestyle/<code>` (e.g. `go.midzone.lifestyle/ken-fong-qfos`), not the GitHub address. `functions/_middleware.js` answers on that host only: it shows their business name in the WhatsApp link preview and forwards to the right main demo. Every other path on that host goes to midzone.lifestyle, so the back office can never be opened there. The Demo panel can switch to long GitHub links if needed.

**One-time setup (short links):**
1. Cloudflare → Workers & Pages → `midzone-backoffice` → **Custom domains** → Set up a custom domain → `go.midzone.lifestyle` → follow the DNS step it shows (a CNAME `go` → `midzone-backoffice.pages.dev`; add it at GoDaddy if your DNS is there). Wait until it shows **Active**.
2. Make sure your Cloudflare Access application does **not** cover `go.midzone.lifestyle` (it should list only the pages.dev address and your office domain, not `*.midzone.lifestyle`).

That's all: the demo pages read their details from `go.midzone.lifestyle/api/public/demo`, so no Access bypass is needed. (Fallback: they also try `midzone-backoffice.pages.dev/api/public/demo`, which works only with an Access **Bypass** policy for path `api/public`.)

To add another main demo (e.g. salon): add `personalize.js` + a `window.MZ_DEMO` settings block to that demo site (copy from demo-bengkel), then add a line to `DEMO_TEMPLATES` in `app.js`.

## WhatsApp AI (phase 2, test number first)

Page **💬 WhatsApp AI**. Customers message the business number → Meta sends it to `functions/api/public/wa.js` (webhook on `go.midzone.lifestyle/api/public/wa`, every request checked with Meta's signature) → Claude (Haiku) answers questions about Midzone's services from the Price List and company details → reply sent back through Meta. When someone wants to buy, meet or talk to a person the chat turns 🔥, the AI stops and you take over (reply from the chat page; optional WhatsApp alert to your own number). "Stop" ends the AI for that chat for good. 🧪 *Try the AI* answers without sending anything.

Rules built in: the AI only does Midzone customer support and sales (WhatsApp does not allow general-purpose chatbots), replies in the customer's language, never invents prices or discounts, says it is an AI assistant if asked. **Protected numbers:** the server looks up the number behind `WA_PHONE_ID` and refuses to send anything if it is 014-655 1155 (`WA_PROTECTED`, default `60146551155`), so the WhatsApp Business app number cannot be touched by mistake.

Setup (Meta app **Midzone AI Assistant**, App ID 1936270954227651, portfolio Yap Ks):
1. developers.facebook.com → the app → WhatsApp → API Setup: note the **test number's Phone number ID**, add your own phone as a test recipient.
2. Business settings → System users → add an admin system user → assign the app + the test WhatsApp account → generate a token with `whatsapp_business_messaging` and `whatsapp_business_management` (no expiry).
3. Cloudflare → Pages → `midzone-backoffice` → Settings → Variables and Secrets (Production), as **Secrets**: `WA_TOKEN`, `WA_PHONE_ID`, `WA_APP_SECRET` (App settings → Basic → App secret), `WA_VERIFY_TOKEN` (any long random text you choose), `ANTHROPIC_API_KEY`. Redeploy.
4. Meta app → WhatsApp → Configuration → Webhook: callback `https://go.midzone.lifestyle/api/public/wa`, verify token = the same `WA_VERIFY_TOKEN` → Verify and save → subscribe to **messages**.
5. Back office → 💬 WhatsApp AI should show "✅ Sending from +1 555…". Send a WhatsApp to the test number from your phone.

Chats are stored in D1 (`wachats`), written only by the server; the browser reads them through the normal sync and never uploads them.

## Run locally

Open `index.html` in Chrome, or run `python -m http.server` in this folder and go to http://localhost:8000.

## Updating prices or scripts

- Default prices, WhatsApp scripts, playbook stages and quotation terms are in `data.js`.
- Price changes made in the app (Price List page) are saved in your browser and in your backups.

## Related files

The Word and Excel Company Kit is in Google Drive: `#B-Midzone-Lifestyle/02-Company-Kit/`.
