# Hand-off: wiring the new frontend to Supabase, Vercel and the AI service

For the technical lead. The frontend in this folder is complete and runs on its own: data lives in the browser (`localStorage`), seeded with demo records, and AI uses realistic mocks. Your job is to swap those two layers for the real ones. **No screen needs to change**, because every screen talks only to `js/api/index.js` and `js/ai-client.js`.

## 1. Run it

```
node frontend/serve.mjs          # http://localhost:5173  (Node 18+, no npm install)
```

Demo accounts (password `demo1234` for all), or press the demo buttons on the sign-in page:

| Account | Role | Good for |
|---|---|---|
| `sokha@demo.roksponsor.app`, Mekong Youth Network | Organizer | Requests in every status, adding an event, asking a sponsor |
| `grab@demo.roksponsor.app`, Grab Cambodia | Sponsor | Inbox with 4 to decide, Telegram desk connected, listing |
| `monument@demo.roksponsor.app`, Monument Books | Sponsor | A small sponsor with an empty inbox: good to receive a new request |
| more in the profile menu → "Switch demo account" | | |

To see both sides of one request, open a second tab, sign in as the other side, and keep both open: changes appear in the other tab at once. "Reset demo" in the black banner restores the seed.

**The full loop to show:** as Sokha, Find sponsors → Monument Books → Ask → Review and send. Switch to Monument: open it (Opened), "I'm interested" (Talking), "We've agreed" (Agreed). Switch to Sokha: send the report (Done).

## 2. What's in the folder

```
index.html, serve.mjs, favicon.svg
styles/       tokens.css (design values) · base · components · screens
img/          event and company images from the design export
vendor/       pdf.js (reads PDFs in the browser)
js/
  app.js        hash router, sign-in guard, role → first screen, top bar
  config.js     PRICING, AI settings, Telegram bot name, statuses and allowed moves
  api/index.js  the ONE data module screens import: re-exports local.js today
  api/local.js  localStorage implementation (replace with supabase.js)
  api/seed.js   demo data, labelled "Demo data"
  ai-client.js  the ONE AI module screens import: service → /api/ai → mock
  ai-mock.js    built-in mock, same shapes as the contract
  lib/          fit.js (rule checks, the same everywhere), file-reader.js (PDF/PPTX/DOCX text), util, format
  ui/           icons, components, overlay (toast, dialog), topbar, telegram
  screens/      one file per screen (names match the design export: org-*, sp-*)
backend/
  schema.sql             proposed schema, RLS, set_request_status and send_request RPCs (NOT run yet)
  api/talks/start.js     stub: "I'm interested" → Talking, desk topic or t.me link
  api/telegram/link.js   stub: one-time Telegram tokens for a person or a desk
docs/
  PRD.md, TEAM.md, AI_CONTRACT.md, HANDOFF.md (this file)
```

The old app in `public/` and `api/` is untouched.

## 3. Steps to go live

1. **Database.** Read `backend/schema.sql`, then run it in the Supabase SQL editor. It keeps auth and the `files` bucket, and **drops and recreates `requests`** (the old JSON-blob table), so back up first if there's data you need.
2. **Data module.** Write `js/api/supabase.js` exporting the same functions as `local.js` (table below), then change `js/api/index.js` to `export * from "./supabase.js";`. Keep the same return shapes; `local.js` is the reference implementation.
   - Load the Supabase client the way `public/js/cloud.js` does: fetch `/api/config` for the URL and anon key.
   - Uploads: reuse `cloud.js`'s pattern (`files/<org id>/…`, signed URLs).
   - Live updates: subscribe to `requests` and `notifications` with Supabase realtime and call the same listeners `onChange` registers today.
3. **Hosting.** Copy the contents of `frontend/` into `public/` (Vercel serves `outputDirectory: "public"`), or point `outputDirectory` at `frontend`. Move `backend/api/*` into the root `api/` folder. Keep `api/ai.js` and `api/config.js`.
4. **Env vars on Vercel:** `SUPABASE_URL`, `SUPABASE_ANON_KEY` (existing), plus `SUPABASE_SERVICE_ROLE_KEY` and `TELEGRAM_BOT_USERNAME` for the stubs, `TELEGRAM_BOT_TOKEN` for the bot, and `GEMINI_API_KEY` if you turn on the `/api/ai` fallback. Never put a key in frontend code.
5. **AI.** When the FastAPI service is live, set `AI.serviceUrl` in `js/config.js` (or have `/api/config` return it). Until then, set `AI.useVercelFallback: true` to use Gemini through the existing `/api/ai`, or leave both off to keep the mocks.
6. **Seed.** Port `js/api/seed.js` to SQL inserts (or a one-off script with the service role) and create the demo auth users. Keep the "Demo data" labels.
7. **Turn off demo pieces.** Set `DEMO.banner: false` in `js/config.js` (hides the black banner with "Switch account" and "Reset demo"). Then remove the other demo-only controls: search the screens for `data-demo` (sign-in buttons), `demo-btn` and `desk-sim` ("pretend the bot linked/joined"), and "Switch demo account" in `ui/topbar.js`.

## 4. Function → table or RPC

| `api/local.js` function | Supabase |
|---|---|
| `getSession`, `authToken` | `auth.getSession()` + `profiles` + `orgs`; `authToken` returns the access token for AI calls |
| `signIn`, `signOut` | `auth.signInWithPassword`, `auth.signOut` |
| `signUp({role, orgName, name, email, password})` | `auth.signUp`, then insert `orgs` + `profiles` (an RPC is cleaner). Organizers also get `wallets(fc = 30)` + a "Welcome credits" ledger row; sponsors get `billing(plan = 'explorer')` |
| `signInDemo`, `listDemoAccounts`, `resetDemo` | demo only: sign in with the demo password; drop reset |
| `getOrg`, `updateMyOrg` | `orgs` select / update (RLS: own org) |
| `updateMyProfile` | `profiles` update |
| `createTelegramLink(purpose)` | `POST /api/telegram/link` (stub in `backend/api/telegram/link.js`) |
| `demoSimulateBot` | demo only: the real bot writes `profiles.telegram_*` / `orgs.desk_*` |
| `cancelDesk` | `orgs` update `desk_status = 'none'` |
| `listMyEvents`, `getEvent`, `saveEvent` | `events` (owner RLS) |
| `listOpenEvents` | `events` where `listed` and not past |
| `listPublishedListings`, `getListing`, `getMyListing` | `listings` (+ `orgs` join) |
| `saveMyListing(listing, {publish})` | `listings` upsert; the check constraint enforces weights = 100 |
| `listMyRequests`, `getRequest` | `requests` + joins; `eval` comes from `lib/fit.js` on the client, so it matches everywhere |
| `findRequestFor(eventId, listingId)` | `requests` where `event_id` and `listing_id` |
| `getWallet()`, `buyPack(packId)` | `wallets` + `credit_ledger`; `buyPack` goes through the payment provider's webhook, then RPC `add_credits` |
| `getBilling()`, `schedulePlan(planId)` | `billing` + `invoices` (renewal handled by the payment provider) |
| `getBudget()`, `setBudget({period, cash, inkind})` | `listings.budget` (jsonb); "used" is summed from agreed/done requests' main tier, by give category |
| `getRequestDraft`, `saveRequestDraft`, `listMyDrafts`, `deleteDraft` | `request_drafts` (`payload` holds `tiers`, `answers`, `note`, `currency`, `files`) |
| `sendRequest(eventId, listingId)` | RPC `send_request` (deducts credits, copies the main tier to `items`/`returns`, writes history and the ledger, notifies) |
| `markOpened(id)` | RPC `set_request_status(id, 'opened', 'system')` |
| `startTalk(id, firstMessage)` | `POST /api/talks/start` (stub) → returns `{mode, url, groupName}` |
| `markAgreed(id, {tierId})` | RPC `set_request_status(id, 'agreed', 'web', null, {agreed: {tierId}})`; if the tier isn't the main one, it becomes main |
| `undoAgreed(id)` | RPC `set_request_status(id, 'talking')` |
| `sendReport(id, report)` | upload photos, then RPC `set_request_status(id, 'done', 'web', null, {report})` |
| `declineRequest(id, text)` | RPC `set_request_status(id, 'not_a_fit', 'web', text)` |
| `withdrawRequest(id)` | RPC `set_request_status(id, 'withdrawn')` |
| `inviteOrganizer`, `listMyInvites` | `invites` (+ a notification row) |
| `listNotifications`, `markNotificationsRead` | `notifications` |
| `onChange(fn)` | realtime on `requests` and `notifications` |

Allowed status moves are in one place in the frontend (`TRANSITIONS` in `js/config.js`) and in one place in the database (`set_request_status`). Keep them in step.

## 5. What's mocked today

| Piece | Today | Real |
|---|---|---|
| Data | `localStorage`, shared between tabs of one browser | Supabase |
| Files | Read in the browser for text and page count; only the name is kept | Supabase Storage |
| AI | `ai-mock.js`: rule-based, reads the real file text, realistic wording, shows real progress steps | FastAPI service (`AI_CONTRACT.md`) or `/api/ai` |
| Telegram links | Real `t.me/<bot>?start=` / `?startgroup=` URLs with a random token, but no bot answers | `/api/telegram/link` + the bot |
| "Pretend the bot linked/joined" | Demo-only buttons | The bot |
| Desk topics | Status changes only | Bot opens a forum topic |
| Notifications | In-app | In-app + Telegram |
| Payments | Simulated: buying credits and switching plans update local data; no card is asked for | A payment provider (e.g. ABA PayWay or Stripe) + webhooks |
| Unopened refunds | Checked whenever the wallet is read | A daily job (pg_cron) |

## 6. Known limits

- Two people using the same browser share data; that's how the demo shows both sides.
- PDF reading uses pdf.js and works offline; scanned (image-only) PDFs have no text, so the mock rejects them. The real service should OCR them.
- Contact details are hidden in the UI until "I'm interested"; the database proposal notes this must also be enforced server-side.
