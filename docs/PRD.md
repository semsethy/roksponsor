# RokSponsor: product requirements (MVP)

Techpreneur 2.0 × Grab · student team · December 2026

## 1. The problem

Event organizers in Cambodia (student clubs, community groups, small festivals) find sponsors by sending the same PDF proposal to many brands by email or Facebook, then waiting weeks. Most never hear back, and they can't tell which brands might say yes.

Sponsors (big brands like Grab, small businesses like a café) get many proposals that don't fit their rules. Each one takes time to read. Deals that do happen are agreed on Telegram, with no record of what was promised and no proof afterwards that the sponsor got what they paid for.

**RokSponsor** puts both sides in one place. The AI does the paperwork, and people make every decision.

## 2. Users

| User | Who | What they need |
|---|---|---|
| **Organizer** | A student club or community group running a hackathon, run, festival or workshop. Usually one or two volunteers, on a phone. | Find sponsors that will actually say yes, without rewriting the proposal for each one. Know where every request stands. |
| **Sponsor** | Marketing or CSR staff at a company that gives cash, products, promo codes or services. Big (Grab, Smart, ABA) or small (a café, a bookshop). | Get only requests that fit their rules, decide quickly with the evidence in front of them, and get proof afterwards. |

Each account is either an organizer or a sponsor, never both.

## 3. Golden paths

**Organizer: "add an event once, then ask sponsors in 2 steps"**

1. Sign up as an organizer (optionally attaching the proposal right there). Land on Find sponsors.
2. Add the event in steps (Start · Event · Audience · Needs and offers). On Start, pick one of three side by side: upload the proposal, describe it with AI, or fill it in yourself. AI fills every step, showing where each answer came from.
3. Check each step (one card per step, ticks on finished steps): fix anything, add what's missing, add your own fields.
4. See sponsors ranked by fit, with every rule checked. Each miss links to the field that fixes it.
5. Open a listing and press "Ask". AI builds 1–3 named tiers (the starred one is "Your ask"), each with what the sponsor gives and gets.
6. Review and send. Sending costs 10 credits (30 free on sign-up); unopened requests are refunded after 14 days. Drafts are saved.
7. Follow it in My requests: Sent → Opened → Talking → Agreed → Done.
8. Talk on Telegram, press "We've agreed", run the event, then send a short report with photos. AI writes the summary.

**Sponsor: "AI drafts the listing, then decide on requests"**

1. Sign up as a sponsor (optionally attaching the policy). Land on the company dashboard, the team's workspace.
2. Upload the sponsorship policy, or describe it in a few lines. AI drafts the listing: what they give, what they want back, requirements and two tiers.
3. Check the four sections on one page (each has its own "AI help"), set the scoring criteria (weights total 100), set the budget, then publish.
4. Requests arrive in the inbox, best fit first, each checked against their rules.
5. Open one: see "Against your listing" with quoted evidence, an AI summary, and "Why this score".
6. Decide: "I'm interested: message them" opens Telegram, or "Not a fit" sends a polite reason that AI drafts.
7. Press "We've agreed" after talking (confirm which tier; no typing). The deal moves to On-going, the budget bars update, and the report arrives after the event and closes the request.

## 4. Core features

1. **Proposal reading.** Upload a PDF, PPTX or DOCX; AI fills the event with page references and flags what's missing.
2. **Fit ranking.** Every listing (or event) is checked against the other side's rules and ranked Strong, Good or Partial.
3. **AI request package.** AI picks the gives that match the event's needs, within the sponsor's limits, and writes the note.
4. **AI listing draft.** AI turns a sponsorship policy into a structured listing.
5. **Dynamic requirements.** A sponsor writes a requirement in plain words; AI turns it into a rule or a question, which then appears in the organizer's request form.
6. **Evidence scoring.** Each request gets a score out of 100 from the sponsor's own criteria, with a quote for each rating.
7. **One status for both sides.** Sent → Opened → Talking → Agreed → Done, plus Not a fit and Withdrawn, with a full history of who changed it and where (web, Telegram, system).
8. **Telegram hand-off.** Talks move to Telegram; a sponsor's team can connect a staff group (the "desk").
9. **Report.** The organizer sends numbers and photos; AI writes the summary; this closes the request.

## 5. Functional requirements

Each requirement is testable in the prototype with the demo accounts (see `HANDOFF.md`).

### Get started
- **FR-1** The home page explains both sides and links to sign-up for each role.
- **FR-2** Sign-up asks for one role (organizer or sponsor) and lands each role on its home: organizers on Find sponsors (which works before they have an event), sponsors on the company dashboard. An optional file at sign-up (proposal or policy) is read straight away.
- **FR-3** Sign-in shows an error for a wrong password and keeps the typed email.
- **FR-4** Signed-out users who open a private page are sent to sign-in and returned to that page after.

### Organizer
- **FR-5** My events lists upcoming and past events, each with its request counts.
- **FR-6** Adding an event has a step bar: Start, Event, Audience, Needs and offers. Start offers three choices side by side: upload the proposal (AI fills every step), describe it in a few lines (AI fills the steps), or fill it in yourself. Each later step is its own card with Back and Next; finished steps get a tick and steps with gaps show how many are missing.
- **FR-7** While the file is read, the screen shows the real steps: checking the file, reading page N of M, filling the event, checking what's missing.
- **FR-8** A file that isn't a sponsorship proposal is rejected with the reason and two ways forward: "Try another file" and "Fill it in myself".
- **FR-9** Check event shows every AI-filled answer with its source page. The AI mark disappears once the user edits that answer. Missing answers are highlighted.
- **FR-10** Nothing is saved until the user presses Save.
- **FR-11** Find sponsors ranks published listings for the chosen event, with search and filters by what they give (cash, products, promo codes, services).
- **FR-12** Each listing card shows its fit band and "meets N of M" requirements, and marks listings already asked.
- **FR-13** The request form starts from AI-suggested tiers (1–3, named, one starred as "Your ask"). The organizer can rename tiers, add their own items and benefits, star another tier, or tell AI what to change in plain words. A side-by-side table compares the tiers. Quantities and amounts above the sponsor's limits are flagged. Starred "wants most" items are marked.
- **FR-14** Dynamic requirement questions from the listing appear in the request form and must be answered before sending.
- **FR-15** A request that misses a sponsor rule can still be sent; it is marked, never blocked.
- **FR-16** Sending costs 10 FlowCredits. Organizers get 30 on sign-up and buy packs on Credits (simulated payment). A request the sponsor doesn't open within 14 days is refunded. With too few credits, Send leads to Credits and back, and the draft is kept.
- **FR-17** My requests has tabs: Your turn, Waiting, On-going (agreed, until the report: Before the event and Report due), Drafts, Done, each with a count and the next step. Drafts can be continued or deleted; "Save draft" is on both request steps.
- **FR-17a** A rules panel on the request form (and the listing page) shows each requirement as OK, Check or Misses, and every miss links to the field that fixes it (event fields open the event check on that field and return after saving).
- **FR-17b** Amounts show in US dollars by default, with a switch to riel. Everything is stored in dollars.
- **FR-18** After Agreed, the organizer can send a report (guests, numbers, a photo or link per item given back). AI can write the summary from the numbers.
- **FR-19** Sending the report sets the request to Done.
- **FR-20** The organizer can withdraw a request until it is agreed.

### Sponsor
- **FR-21** My listing can be drafted by AI from an uploaded policy, with source pages shown, or filled in by hand.
- **FR-22** The listing starts from three choices side by side (upload the policy, describe it with AI, fill it in yourself). It is then one page with four sections, each in its own card (About, What you give, What you want back, Requirements), with a section index. Each section has "AI help": describe a change or upload a file, and AI updates just that section, with undo. Gives can be any category, including "Something else". Up to 3 "wants" can be starred.
- **FR-23** A requirement typed in plain words is interpreted by AI and shown for confirmation before it is saved.
- **FR-24** Scoring criteria can be suggested by AI. Publishing is blocked until the weights total 100.
- **FR-25** Requests (sponsor) has four tabs: To decide, Talking, On-going, Closed. To decide is sorted by score, with requests that miss a requirement listed last.
- **FR-26** Opening a new request sets it to Opened and tells the organizer.
- **FR-27** The request page shows every requirement with OK, Check or Misses, and the evidence for each.
- **FR-28** "Why this score" shows each criterion's rating, points and quoted evidence, plus a recommendation.
- **FR-29** "I'm interested" sets Talking, copies the AI-drafted first message, and opens Telegram (or the desk topic).
- **FR-30** "Not a fit" shows an AI-drafted reason that the sponsor can edit before sending.
- **FR-31** Find events ranks open events against the listing. "Invite them to ask" notifies the organizer.
- **FR-32a** The company dashboard is the sponsor's home, kept short: one header card with the pipeline (To decide, Talking, On-going, Closed), a setup checklist until the listing is live, "Your move", the Telegram desk, and on the side the budget bars (cash and in kind) and the plan and team.
- **FR-32b** Plan and billing shows the current plan, "Does it pay for itself?", the four plans (a switch starts at renewal, with undo) and invoices. Payment is simulated.
- **FR-32** The company dashboard shows the Telegram desk in three states: not connected, waiting for the bot, connected (with the group name).

### Both sides
- **FR-33** Either side can press "We've agreed" while Talking. It is a plain confirmation of the tier (pick one if there are several); nobody types the terms. The other side is notified and can Undo.
- **FR-33a** On-going is a tab in My requests and in Requests, not a separate page. Credits and Plan and billing open from the balance or plan shown in the top bar (and the profile menu), not from their own tabs.
- **FR-34** Every status change is recorded with who made it and the source (web, Telegram, system), and is shown as a timeline.
- **FR-35** Each status change notifies the other side in the app.
- **FR-36** Contact details (Telegram, phone, email) are shown to the sponsor only after they say they're interested.
- **FR-37** Every screen works at 375 px wide.
- **FR-38** Every screen has loading, empty and error states.

## 6. MVP scope (MoSCoW)

| Priority | Feature | User need | Business value |
|---|---|---|---|
| **Must** | Onboarding with one role per account | Each side sees only what it needs from the first screen | Clean data: every record belongs to an organizer or a sponsor |
| **Must** | Add event with AI extraction | Volunteers already have a proposal PDF; retyping it is where they give up | Gets organizers to a complete event in minutes, so they reach the paid step |
| **Must** | Find and rank sponsors | Organizers waste weeks asking brands that were never going to say yes | Fewer bad requests keeps sponsors on the platform |
| **Must** | Request with AI tiers and drafts | Organizers don't know what to ask for, or ask for too much | Requests that fit the sponsor's limits get more yeses |
| **Must** | Sponsor listing with AI draft | Sponsors won't fill a long form; they already have a policy document | Supply side: no listings means no marketplace |
| **Must** | Inbox with evidence scoring | Sponsors need to decide fast and trust the reason | The reason sponsors come back; it saves staff hours |
| **Must** | Talking / Agreed / report statuses | Both sides need to know where each deal stands, and sponsors need proof | The report is what makes sponsors renew |
| **Must** | Hosted on Vercel and Supabase | Real accounts and data that persist | Required to run a pilot with real clubs and brands |
| **Should** | Dynamic requirements | Every sponsor has its own rules ("alcohol-free?", "300+ guests") | Lets big brands use their real policy, so they trust the ranking |
| **Should** | Criteria weights | Sponsors weigh things differently | Scores match each sponsor's goals, not a generic formula |
| **Should** | Telegram desk UI | Sponsor teams answer as a group, not from one person's phone | Fits how deals already happen in Cambodia |
| **Could** | Telegram bot automation | Update status without opening the website | Higher response rates and less drop-off between steps |
| **Could** | AI in the chat (summaries of Telegram talks) | Remember what was promised | Fewer disputes, better reports |
| **Could** | Voice notes | Many organizers prefer speaking Khmer to typing | Reach clubs outside Phnom Penh |
| **Won't (for now)** | In-app chat | Telegram already works, and people won't switch | Avoids building and moderating a chat product |
| **Must** | Credits for organizers, plans for sponsors | The business model; a small cost per request keeps requests considered | Revenue from both sides; payment is simulated until a payment provider is chosen |
| **Should** | Sponsor budget bars and On-going | Sponsors need to see what's left before saying yes, and both sides need to track deals to the report | Fewer over-commitments; more reports delivered |
| **Won't (for now)** | Structured counter-proposals | Talks are flexible on Telegram | Keeps the MVP small; extra tiers cover most cases |
| **Won't (for now)** | Agreement and invoice PDFs | The tier table is the record | Not needed for the pilot |
| **Won't (for now)** | E-signing | Agreements are small and informal | Legal work not needed for the pilot |

**Pricing in the MVP:** organizers pay 10 FlowCredits per request (30 free on sign-up; packs from $5 to $35 with bonus credits; unopened requests refunded after 14 days). Sponsors choose a plan: Explorer (free), Starter ($39/month), Professional ($99/month), Enterprise (from $249/month). Every number lives in one config file (`js/config.js` → `PRICING`). Payment is simulated in this build.

## 7. How AI is used, and why it isn't a chatbot

AI sits inside each step, where the paperwork is. There is no chat box and no "Ask AI" button. Each AI output is a draft the user checks, marked with a purple tag and its source.

| Step | What AI does | What the person decides |
|---|---|---|
| Add event | Reads the proposal and fills 11 answers, each with its page | Checks, edits, saves |
| Find sponsors | Explains why each sponsor fits, quoting the event | Who to ask |
| Ask | Builds the package within the sponsor's limits, writes the note | What to send |
| Listing | Turns the policy into gives, wants, rules and tiers | What to publish |
| Requirements | Turns "is it alcohol-free?" into a yes/no question for organizers | Whether to keep it |
| Inbox | Scores each request with the sponsor's own criteria and quotes the evidence | Interested or not |
| Not a fit | Drafts a polite, specific reason | Whether to send it |
| Report | Writes the summary from the organizer's numbers | What to send |

**Why not a chatbot:** our users don't want to talk to AI; they want the form filled and the decision made easier. A chatbot would make them ask the right question first. Built into the flow, AI saves the time at the exact step where people give up, and every output shows its evidence, so people can trust it and correct it.

**Rules for AI output:**
- Rules (city, guests, notice, limits) are checked by code, not AI, so they are always the same.
- AI never sends, rejects or saves anything without a click.
- A missed requirement is marked, never auto-rejected.
- Every value shows its source page or quote; editing it removes the AI mark.
