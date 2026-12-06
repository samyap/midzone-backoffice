# Midzone Back Office

Internal back-office web app for **MIDZONE ONLINE STORE (201403274639 (002376560-U))**, trading as **Midzone Lifestyle**.

**Live (login required):** https://midzone-backoffice.pages.dev · hosted on Cloudflare Pages, protected by Cloudflare Access (only midzoneonlinestore@gmail.com, one-time email code).

It runs the company's A-to-Z sales flow from the Company Kit:

| Page | What it does |
|---|---|
| Dashboard | Money collected, outstanding, overdue invoices, quotes to follow up (Day 2/5/10), which lead source brings paying clients |
| Clients | Client register (C-YYYY-###), lead source, status, history, one-tap WhatsApp scripts |
| Quotations | QT-YYYY-### with items picked from the price list, auto deposit rule (50%, or 100% if ≤ RM500), print/PDF |
| Invoices | Create from a quotation (deposit / balance / full), due dates, payment status, print/PDF |
| Receipts | Created automatically when you record a payment; amount in words; print/PDF |
| Sales Log | Every quotation and invoice in one list; export CSV for Excel or your accountant |
| Price List | Services and prices (edit here; old documents keep their prices) |
| Playbook | A–J customer journey, WhatsApp scripts, objection replies, rules |
| Settings & Backup | Company and bank details, terms, JSON backup / restore |

No build step and no server: plain `index.html`, `styles.css`, `data.js`, `app.js`.

## Where is the data?

Your clients, quotations, invoices and receipts are saved **in the browser you use** (localStorage). **None of it is saved in this repo.**

- Export a backup every Friday: **Settings & Backup → Export backup**. Save it to Google Drive: `#B-Midzone-Lifestyle/04-Finance/Backups/`.
- To work on another computer, open the site there and **Import backup**.
- Clearing browser data or using incognito will lose unsaved data. The sidebar warns you if you have not backed up for 7 days.

## Deploy on Cloudflare Pages (already set up)

1. Cloudflare dashboard → **Workers & Pages → Create → Pages → Connect to Git** → choose `samyap/midzone-backoffice`.
2. Framework preset: **None**. Build command: *(empty)*. Output directory: `/`.
3. Deploy. Add a custom domain, e.g. `office.midzone.lifestyle`.
4. **Lock it down (important):** Cloudflare **Zero Trust → Access → Applications → Add → Self-hosted**, domain `office.midzone.lifestyle` (and the `*.pages.dev` address), policy **Allow → Emails → midzoneonlinestore@gmail.com**. Free for up to 50 users. Only you can open the page after logging in with a one-time email code.

## Run locally

Open `index.html` in Chrome, or run `python -m http.server` in this folder and go to http://localhost:8000.

## Updating prices or scripts

- Default prices, WhatsApp scripts, playbook stages and quotation terms are in `data.js`.
- Price changes made in the app (Price List page) are saved in your browser and in your backups.

## Related files

The Word and Excel Company Kit is in Google Drive: `#B-Midzone-Lifestyle/02-Company-Kit/`.
