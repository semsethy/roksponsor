# RokSponsor

A sponsorship marketplace for events in Cambodia. Sponsors publish a listing of what they give and what they want back; event organizers find the right sponsor and send one proposal; the sponsor reviews it with AI help, counters, approves, signs and tracks delivery, all in one place.

- **Many sponsors.** Each sponsor company signs up, builds its own listing (what it gives, its rules, what it wants back, its focus areas) and publishes it. Organizers only see published listings.
- **Two kinds of account.** Organizers sign up for their organization; sponsors sign up for their company (one account per company). Each person only sees their own side: a sponsor only sees requests sent to it.
- **Everyone starts empty.** There is no sample data. Sponsors create their listings, organizers fill in their requests.
- **Live, shared data.** A request appears in the sponsor's inbox the moment it's sent; counters, replies, signatures and chat messages show up on the other side without reloading.
- **AI that reads real files.** Organizers upload a PDF, PowerPoint (.pptx), Word (.docx) or text proposal and the form fills itself, using the chosen sponsor's own products. With a Google Gemini API key the AI also writes the sponsor's summary, the suggested package, counter-proposals, replies and assistant answers. Without a key, built-in rules do all of it.

Built with plain HTML/CSS/JavaScript (no build step), **Supabase** (database, logins, file storage, live updates) and **Vercel** (hosting and two small server functions).

---

## What sponsors can offer

Every listing uses the same three kinds of support, named by the sponsor:

| Kind | The sponsor sets | Example |
|---|---|---|
| Promo codes or vouchers | its own products, default and highest discount, cap per code, most code value per event | “Mobile data”, “Iced latte”, “Ride-hailing” |
| In-kind items or prizes | what the item is, its value, the most per event | “SIM data packs, $5 each, up to 20” |
| Cash | the most cash per event | “Up to $3,000” |

Organizers can only ask for what a sponsor's listing offers, and the rules checks, the value check, the AI and the agreement all use that sponsor's own names and limits.

---

## Set it up

You need free accounts on [GitHub](https://github.com), [Supabase](https://supabase.com) and [Vercel](https://vercel.com). A [Gemini API key](https://aistudio.google.com/apikey) is optional.

### 1. The database (Supabase)

1. In Supabase, create a project (any region; Singapore or Tokyo are closest).
2. **Upgrading from the earlier single-sponsor (Grab) version?** Open **SQL Editor → New query**, paste [`supabase/reset.sql`](supabase/reset.sql) and **Run**. It deletes every account and request and removes the old tables. Skip this on a new project.
3. **SQL Editor → New query**, paste [`supabase/schema.sql`](supabase/schema.sql) and **Run**. Running it again later is safe.
4. **Authentication → Sign In / Providers → Email**: turn **Confirm email** off while testing so people can sign up and start straight away. Turn it on for a real launch.
5. **Project Settings → API Keys**: copy the **anon** (or **publishable**) key. Your Project URL is `https://<project id>.supabase.co`.

### 2. The code (GitHub)

Create a repository and upload this folder's contents (or `git push` them). `.gitignore` keeps `.env` and `node_modules` out.

### 3. Hosting (Vercel)

1. **Add New → Project**, import the repository. Leave **Framework Preset** as **Other** and the build command empty.
2. Add these **Environment Variables**:

   | Name | Value |
   |---|---|
   | `SUPABASE_URL` | `https://<project id>.supabase.co` |
   | `SUPABASE_ANON_KEY` | the anon / publishable key |
   | `GEMINI_API_KEY` | your Gemini key (optional) |

3. **Deploy**. Every push to GitHub redeploys. After changing a variable, **Redeploy** the latest deployment.
4. In Supabase → **Authentication → URL Configuration**, set **Site URL** to your Vercel address.

---

## How it works, step by step

**A sponsor**
1. Signs up as **Sponsor** with the company name and lands on **My listing**.
2. Fills in four steps: basics (company, title, description, cities, rules, event types), what it gives (promo products, in-kind items, cash and limits), what it wants back (rates each benefit), focus areas and budget.
3. Clicks **Save and publish**. Publishing is blocked until the essentials are there. Organizers can now find it. **Unpublish** hides it again; open requests stay.
4. Reviews requests in **Request inbox**, counters or accepts, approves internally, sends the agreement, chats, and approves the report.

**An organizer**
1. Signs up as **Event organizer** and lands on **Find sponsors**.
2. Opens a sponsor's listing, runs the free eligibility check and clicks **Start a request**.
3. Uploads a proposal (or fills the form, or lets the assistant draft it), checks each step and sends it. Sending costs credits.
4. Follows each request in **My requests**: reads the sponsor's counter, replies or accepts, signs the agreement, chats and submits the report.

## Run it on your computer

```bash
cp .env.example .env     # fill in SUPABASE_URL, SUPABASE_ANON_KEY and optionally GEMINI_API_KEY
npm run dev              # http://localhost:3000
```

No `npm install` is needed: there are no dependencies.

---

## What's real and what's simulated

| Real | Simulated |
|---|---|
| Accounts, roles, one company per sponsor account | Paying for credit packs and sponsor plans |
| Sponsor listings, publishing, organizers' search | Promo codes (not connected to sponsors' systems) |
| Database, security rules, live updates | The agreement is one standard template |
| Reading uploaded PDF/PPTX/DOCX/TXT proposals | |
| File storage for decks, chat files and report photos | |
| Gemini AI through the server, with built-in fallback | |
| PDF downloads (agreement, proposal slides, invoices) | |

Scanned PDFs that are only images have no text to read; the file is still attached and the organizer fills the form by hand.

## Project layout

```
public/                 the web app (served as-is)
  index.html
  css/                  design tokens, components, screens, Poppins font
  js/
    cloud.js            Supabase: login, loading, saving, live updates, files
    state.js            the app's data and the partnership status machine
    data.js             event types, benefits, the shape of a listing and a request
    reader.js           reads uploaded proposals in the browser
    live.js             calls /api/ai; falls back to ai.js
    ai.js               built-in rules-based AI
    scoring.js, agreement.js, pdf.js, tiers.js, ui.js, icons.js
    screens/            one file per area (auth, organizer, sponsor, negotiation, events…)
  vendor/               supabase-js, pdf.js (bundled, no CDN needed)
api/
  config.js             gives the browser the public Supabase settings
  ai.js                 Gemini (or Claude) proxy: checks the login, keeps the API key secret
supabase/
  schema.sql            tables, security rules, storage, live updates
  reset.sql             one-time clean start when upgrading from the single-sponsor version
scripts/dev.mjs         local server
```

## Security notes

- Row-level security decides who sees what: organizers see and change only their own requests; a sponsor sees and works only on requests sent to its company; unpublished listings are visible only to their owner. Nobody can change their own role, own a second company, move a request to another sponsor, or send a request to a sponsor that isn't published.
- A sponsor's activity feed can only be written by that sponsor or by organizers who have sent it a request.
- Files go into each uploader's own folder. Any signed-in user can open a file if they have its link, and links only appear on requests they can already see.
- The AI key never reaches the browser. `/api/ai` only answers signed-in users and limits each one to 20 calls a minute (`AI_PER_MINUTE`).
- Anyone can sign up as a sponsor company. Before a public launch you may want to approve sponsors first, for example by publishing only after a check in `schema.sql`.

## Costs

Supabase and Vercel free tiers cover testing. A free Supabase project pauses after a week without activity; open the dashboard to wake it. Gemini has a free tier with daily limits; beyond it, Google bills per use (see ai.google.dev/pricing).
