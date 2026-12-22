# RokSponsor database redesign

A proposed replacement for the current 4-table Supabase schema (`supabase/schema.sql`). It moves data out of JSON blobs into real tables, splits public and private sponsor data, and adds tables for the AI pipeline (field extraction, rubrics, scoring).

**Status:** design only. No SQL has been written or run.

## Contents

1. [Summary](#1-summary)
2. [Why change the current schema](#2-why-change-the-current-schema)
3. [Design principles](#3-design-principles)
4. [ERD 1 · Marketplace core](#4-erd-1--marketplace-core)
5. [ERD 2 · Catalogs, sponsor setup and dynamic fields](#5-erd-2--catalogs-sponsor-setup-and-dynamic-fields)
6. [ERD 3 · AI pipeline, rubrics and scoring](#6-erd-3--ai-pipeline-rubrics-and-scoring)
7. [Access rules](#7-access-rules)
8. [How this fixes the known problems](#8-how-this-fixes-the-known-problems)
9. [Migration order](#9-migration-order)
10. [Risks and open questions](#10-risks-and-open-questions)

---

## 1. Summary

| | Today | Proposed |
|---|---|---|
| Tables | 4 (`profiles`, `sponsors`, `requests`, `activity`) | 41 in three groups (built; see "As built") |
| Request data | One JSON document | Typed columns plus child tables |
| Sponsor listing | One JSON document, public | Public tables and private tables |
| Event types, benefits, fields | Constants in code | Rows in the database |
| AI output | Nowhere | `ai_runs`, `ai_analyses`, `evaluations` and more |

The three groups:

| Group | What it covers | Tables |
|---|---|---|
| **A. Marketplace core** | People, requests, negotiation, agreement, delivery, files, billing | 17 |
| **B. Catalogs and sponsor setup** | Lists, sponsor rules and preferences, dynamic fields | 12 |
| **C. AI pipeline** | Document reading, rubrics, scores | 8 |

Each table is counted once, in the group that owns it. Some tables, such as `sponsors`, `requests` and `files`, also appear in the other diagrams as links.

---

## 2. Why change the current schema

| Today | Problem it causes |
|---|---|
| `requests.data` holds the whole request, chat and offer in one JSON document | Concurrent chat messages overwrite each other. Status, price and signature fields can't be locked down per column. |
| `sponsors.data.listing` holds the public listing, `budget` and `wants` together | Published listings are readable without sign-in, so private data leaks. |
| Event types, benefits, audiences and fields are constants in `data.js` and `reader.js` | Every new field needs a code change and a deploy. |
| No place for AI output | Rubrics, scores, evidence and AI cost have nowhere to go. |
| Files are linked only from the JSON | The storage policy can't tell who a file belongs to, so any signed-in user can read it. |

---

## 3. Design principles

1. **Core fields are typed columns.** Name, dates, venue, guests, audience, age and description are what sorting, filtering and the hard rules use.
2. **Anything that grows is rows.** Messages, offers, tiers, asks, benefits, status history and delivery each get a table, so concurrent writes stop colliding.
3. **Catalogs are data.** Event types, benefits and field definitions are rows, and a sponsor can add its own.
4. **Public and private are separate tables.** Public tables are readable by everyone. Private tables are readable only by their owner.
5. **AI output keeps its evidence.** Every rating stores a quote, whether the quote was found, the model and the prompt version.
6. **Code does the maths and a person decides.** The AI rates and reads. Missing-field checks, hard rules and totals are computed in code.
7. **`jsonb` only where the shape really varies.** That means field options, rule results and agreement snapshots.

---

## 4. ERD 1 · Marketplace core

*People, requests, negotiation, agreement, delivery, files and billing.*

```mermaid
erDiagram
    profiles ||--o| sponsors : "owns (role=sponsor)"
    profiles ||--o{ requests : "submits (organizer)"
    sponsors ||--o{ requests : receives
    event_types ||--o{ requests : "classifies"

    requests ||--|{ request_tiers : "has 1+ tiers"
    request_tiers ||--o{ tier_asks : "asks for"
    request_tiers ||--o{ tier_benefits : "offers"
    benefits ||--o{ tier_benefits : "is"

    requests ||--o{ request_messages : "chat"
    requests ||--o{ request_offers : "counter offers"
    requests ||--o{ status_history : "audit"
    requests ||--o| agreements : "signed as"
    requests ||--o{ delivery_items : "tracked by"
    requests ||--o{ reports : "closes with"
    requests ||--o{ files : "attaches"
    profiles ||--o{ files : "uploads"
    profiles ||--o{ credit_ledger : "spends"
    sponsors ||--o| subscriptions : "pays"
    subscriptions ||--o{ invoices : "bills"
    sponsors ||--o{ activity : "feed"

    profiles {
        uuid id PK
        text role "organizer or sponsor"
        text name
        text email
        text org_name
        text title
        timestamptz created_at
    }
    sponsors {
        uuid id PK
        uuid owner_id FK "unique"
        text name
        text title
        text description
        bool published
        text cities
    }
    requests {
        uuid id PK
        uuid organizer_id FK
        uuid sponsor_id FK
        uuid event_type_id FK
        text status "review negotiating approving agreement ongoing report closed declined"
        text turn "org or sponsor"
        text name
        date date_from
        date date_to
        text venue
        int guests
        int last_year_guests
        text audience
        text age_band
        text description
        text currency
        timestamptz created_at
        timestamptz updated_at
    }
    request_tiers {
        uuid id PK
        uuid request_id FK
        text name
        bool is_main
        numeric cash_usd
    }
    tier_asks {
        uuid id PK
        uuid tier_id FK
        text kind "promo or subs or cash"
        numeric amount
        jsonb detail "pct cap codes services purpose"
    }
    tier_benefits {
        uuid tier_id FK
        uuid benefit_id FK
        int qty
    }
    request_messages {
        uuid id PK
        uuid request_id FK
        uuid author_id FK
        text side "org or sponsor"
        text body
        uuid file_id FK
        timestamptz created_at
    }
    request_offers {
        uuid id PK
        uuid request_id FK
        text from_side
        numeric cash_usd
        jsonb terms
        text state "open accepted superseded"
        timestamptz created_at
    }
    status_history {
        bigint id PK
        uuid request_id FK
        text from_status
        text to_status
        uuid actor_id FK
        timestamptz at
    }
    agreements {
        uuid request_id PK
        jsonb terms_snapshot
        timestamptz sent_at
        timestamptz signed_by_org_at
        timestamptz signed_by_sponsor_at
    }
    delivery_items {
        uuid id PK
        uuid request_id FK
        uuid benefit_id FK
        int qty_promised
        int qty_done
        uuid proof_file_id FK
    }
    reports {
        uuid id PK
        uuid request_id FK
        text summary
        timestamptz submitted_at
    }
    files {
        uuid id PK
        uuid owner_id FK
        uuid request_id FK "nullable until attached"
        text storage_path "uid/folder/time/name"
        text kind "deck chat report agreement"
        text mime
        int bytes
        text sha256
    }
    credit_ledger {
        bigint id PK
        uuid user_id FK
        int delta_fc
        text reason
        uuid request_id FK
        timestamptz at
    }
    subscriptions {
        uuid sponsor_id PK
        text plan
        date renews_on
    }
    invoices {
        uuid id PK
        uuid sponsor_id FK
        numeric amount
        date issued_on
    }
    activity {
        bigint id PK
        uuid sponsor_id FK
        text text
        timestamptz created_at
    }
```

### Tables in this group

| Table | What it is | Replaces |
|---|---|---|
| `profiles` | One row per login, with a role of organizer or sponsor | Same table, trimmed |
| `sponsors` | A sponsor company and its public listing | `sponsors`, minus the private parts |
| `requests` | One sponsorship request, with typed columns for the core fields | `requests.data` (core part) |
| `request_tiers` | The sponsorship levels in a request, with one flagged as the main one | `requests.data.tiers` |
| `tier_asks` | What the organizer asks for in a tier: cash, promo codes or subscriptions | `requests.data.ask` |
| `tier_benefits` | What the sponsor gets in a tier, with quantities | `requests.data.benefits` |
| `request_messages` | One row per chat message | `requests.data.thread` |
| `request_offers` | The counter-offer history | `requests.data.offer` |
| `status_history` | Every status change, with who made it and when (an audit trail) | Nothing |
| `agreements` | The agreement terms at signing, and the two signatures | `requests.data` (agreement part) |
| `delivery_items` | Each promised benefit, how much is done, and the proof file | `requests.data` (delivery part) |
| `reports` | The final report that closes a request | `requests.data` (report part) |
| `files` | Every upload, with its owner and the request it belongs to | Paths stored in JSON |
| `credit_ledger` | Organizer free-credit (FC) spending history | `profiles.data.ledger` |
| `subscriptions`, `invoices` | A sponsor's plan and its bills | `sponsors.data.billing` |
| `activity` | The sponsor's dashboard feed | Unchanged |

---

## 5. ERD 2 · Catalogs, sponsor setup and dynamic fields

*The "fewer fixed fields" idea. Lists live in the database, and sponsors can add their own questions. Public sponsor data and private sponsor data are separate tables.*

```mermaid
erDiagram
    sponsors ||--|| sponsor_rules : "hard rules (public)"
    sponsors ||--|| sponsor_private : "budget goals (private)"
    sponsors ||--o{ sponsor_products : "sells"
    sponsors ||--o{ sponsor_event_types : "accepts"
    sponsors ||--o{ sponsor_focus : "cares about"
    sponsors ||--o{ sponsor_benefit_wants : "rates (private)"
    sponsors ||--o{ field_definitions : "adds (or platform-wide)"
    sponsors ||--o{ benefits : "custom benefits"

    event_types ||--o{ sponsor_event_types : ""
    focus_areas ||--o{ sponsor_focus : ""
    benefits ||--o{ sponsor_benefit_wants : ""
    benefit_groups ||--o{ benefits : "groups"

    requests ||--o{ request_field_values : "custom answers"
    field_definitions ||--o{ request_field_values : "defines"

    sponsor_rules {
        uuid sponsor_id PK
        int min_notice_days
        int min_guests
        numeric max_per_guest
        numeric cash_max
        int promo_pct_min
        int promo_pct_max
        int promo_cap_khr
    }
    sponsor_private {
        uuid sponsor_id PK
        numeric budget
        text goals_text "free-text goals for the rubric"
    }
    sponsor_products {
        uuid id PK
        uuid sponsor_id FK
        text label
    }
    event_types {
        uuid id PK
        text key "unique"
        text label
        bool active
    }
    sponsor_event_types {
        uuid sponsor_id FK
        uuid event_type_id FK
        bool accepted
    }
    focus_areas {
        uuid id PK
        text key
        text label
    }
    sponsor_focus {
        uuid sponsor_id FK
        uuid focus_id FK
        bool on
    }
    benefit_groups {
        text id PK
        text label
    }
    benefits {
        uuid id PK
        text group_id FK
        uuid sponsor_id FK "null = platform-wide"
        text key
        text label
        text qty_unit "null if not countable"
        bool active
    }
    sponsor_benefit_wants {
        uuid sponsor_id FK
        uuid benefit_id FK
        text want "high med low none"
    }
    field_definitions {
        uuid id PK
        uuid sponsor_id FK "null = platform-wide"
        text key "a-z 0-9 underscore, generated in code"
        text label
        text type "text number date yesno choice"
        jsonb options "for choice"
        bool required
        bool is_core "backed by a requests column"
        int sort
        bool active
        int version
    }
    request_field_values {
        uuid request_id FK
        uuid field_id FK
        jsonb value
        text source "ai or organizer"
        timestamptz updated_at
    }
```

### Tables in this group

| Table | What it is | Visible to |
|---|---|---|
| `sponsor_rules` | A sponsor's hard rules: minimum notice, minimum guests, cash limit, promo limits | Everyone (organizers need to see them) |
| `sponsor_private` | Budget and the sponsor's goals in plain words | The sponsor only |
| `sponsor_products` | Products a sponsor offers promo codes for | Everyone |
| `event_types` | The list of event types (conference, festival, …) | Everyone |
| `sponsor_event_types` | Which event types each sponsor accepts | Everyone |
| `focus_areas` | The list of mission focus areas | Everyone |
| `sponsor_focus` | Which focus areas each sponsor cares about | Everyone |
| `benefit_groups` | Groups of benefits (branding, media, …) | Everyone |
| `benefits` | The list of benefits. A row with no sponsor is platform-wide, and a row with a sponsor is that sponsor's custom benefit. | Everyone |
| `sponsor_benefit_wants` | How much each sponsor values each benefit | The sponsor only |
| `field_definitions` | The form fields: key, label, type, required, active. A row with no sponsor applies to everyone. | Everyone |
| `request_field_values` | The answers to added (non-core) fields, and whether the AI or the organizer filled them | Request parties |

**How fields work.** Core fields are rows in `field_definitions` with `is_core = true`, and their values live in `requests` columns. Added fields use `request_field_values`. Missing items become one query: the required definitions for this sponsor, minus the values present. No AI call is needed.

---

## 6. ERD 3 · AI pipeline, rubrics and scoring

*Document reading (`/analyze`), rubric drafting (`/rubric`) and proposal scoring (`/score`), with an audit row for every AI call.*

```mermaid
erDiagram
    profiles ||--o{ ai_runs : "triggers"
    ai_runs ||--o| ai_analyses : "analyze"
    ai_runs ||--o| evaluations : "score"
    ai_runs ||--o| rubrics : "draft"

    files ||--o{ ai_analyses : "read"
    requests ||--o{ ai_analyses : "for"
    ai_analyses ||--o{ analysis_fields : "extracted"
    field_definitions ||--o{ analysis_fields : "fills"

    sponsors ||--o{ rubrics : "versions"
    rubrics ||--|{ rubric_criteria : "has 3-6"
    rubric_criteria ||--|{ rubric_levels : "rating 0-4 guide"

    requests ||--o{ evaluations : "scored"
    rubrics ||--o{ evaluations : "using"
    evaluations ||--|{ evaluation_ratings : "per criterion"
    rubric_criteria ||--o{ evaluation_ratings : "rates"

    ai_runs {
        uuid id PK
        uuid user_id FK
        text kind "validate extract rubric score"
        text model
        text prompt_version
        int tokens_in
        int tokens_out
        numeric cost_usd
        bool ok
        text error_code
        timestamptz created_at
    }
    ai_analyses {
        uuid id PK
        uuid run_id FK
        uuid request_id FK
        uuid file_id FK
        text sponsor_scope "sponsor whose fields were used"
        bool is_valid
        text reason
        text[] missing_keys "computed in code"
        text thread_id "LangGraph checkpoint thread"
    }
    analysis_fields {
        uuid analysis_id FK
        uuid field_id FK
        jsonb value "null if not in document"
        int page
        text quote "short, max 200 chars"
    }
    rubrics {
        uuid id PK
        uuid sponsor_id FK
        int version
        text goals_text
        text status "draft or approved or retired"
        timestamptz approved_at
        uuid approved_by FK
    }
    rubric_criteria {
        uuid id PK
        uuid rubric_id FK
        text key
        text name
        text description
        int weight "1-5"
    }
    rubric_levels {
        uuid criterion_id FK
        int rating "0 to 4"
        text definition
    }
    evaluations {
        uuid id PK
        uuid run_id FK
        uuid request_id FK
        uuid rubric_id FK
        jsonb rule_results "hard rules computed in code"
        bool eligible
        int goal_fit "0-100 computed in code"
        timestamptz created_at
    }
    evaluation_ratings {
        uuid evaluation_id FK
        uuid criterion_id FK
        int rating "0 to 4"
        text reason
        text quote
        bool quote_verified "found in source text"
    }
```

### Tables in this group

| Table | What it is | Endpoint |
|---|---|---|
| `ai_runs` | One row per AI call: who, which model and prompt version, tokens, cost, success. It drives rate limits and budget alerts. | All |
| `ai_analyses` | The result of reading one uploaded file: valid or not, the reason, the missing field keys, and the LangGraph thread id | `/analyze` |
| `analysis_fields` | Each extracted value, with its page and a short quote. A null value means the document didn't contain it. | `/analyze` |
| `rubrics` | A sponsor's scoring criteria, versioned. Only an approved rubric can score. | `/rubric` |
| `rubric_criteria` | The 3 to 6 criteria of a rubric, each with a weight | `/rubric` |
| `rubric_levels` | What each rating from 0 to 4 means for a criterion, so ratings stay consistent | `/rubric` |
| `evaluations` | One scoring of one request: hard-rule results, eligibility and the final goal-fit score (all computed in code) | `/score` |
| `evaluation_ratings` | The AI's rating per criterion, with its reason, its quote and whether the quote was found in the proposal | `/score` |

### How one request flows through these tables

```mermaid
flowchart LR
    A["files<br/>upload"] --> B["ai_runs<br/>validate and extract"]
    B --> C["ai_analyses<br/>analysis_fields"]
    C --> D["Organizer reviews<br/>requests plus request_field_values"]
    D --> E["rubrics<br/>approved"]
    E --> F["ai_runs<br/>score"]
    F --> G["evaluations<br/>evaluation_ratings"]
    G --> H["Sponsor decides<br/>requests.status"]
```

---

## 7. Access rules

Row-level security (RLS) decides who can see which rows. The AI service holds no admin key. It acts as the signed-in user, so these rules apply to it too.

| Table(s) | Who can read | Who can write |
|---|---|---|
| `sponsors`, `sponsor_rules`, `sponsor_products`, `sponsor_event_types`, `sponsor_focus`, catalogs | Everyone, but only when `published` | The owner sponsor, or an admin for platform rows |
| `sponsor_private`, `sponsor_benefit_wants`, `rubrics`, `rubric_*`, `evaluations`, `evaluation_ratings` | Only the owner sponsor | The AI service, acting as the signed-in sponsor |
| `requests` and child tables (`request_tiers`, `tier_*`, `request_messages`, `request_offers`, `delivery_items`, …) | The organizer of the request and the receiving sponsor | Column-level and function-level checks. Status, price and signature changes go through checked functions only. |
| `files` | The owner, plus the organizer and sponsor on the linked request. The storage policy reads this table. | The uploader |
| `ai_runs`, `ai_analyses`, `analysis_fields` | The user who triggered them | The AI service, acting as that user |

---

## 8. How this fixes the known problems

| Known problem | Fix |
|---|---|
| Lost concurrent chat messages | `request_messages` has one row per message. |
| Forged status, price or signature | These are real columns, set only through functions. `status_history` keeps an audit trail. |
| Public leak of budget and wants | They move to `sponsor_private` and `sponsor_benefit_wants`. |
| Any signed-in user can read any file | `files` records the owner and the request, and the storage policy checks it. |
| Fixed fields and lists in code | `field_definitions`, `event_types` and `benefits` are rows. |
| AI scores can't be explained | `evaluation_ratings` stores the rating, quote and `quote_verified` per criterion. `rubric_id` and the prompt version are stored on each run. |
| No rate limit or cost control | `ai_runs` gives per-user counts and spend. |
| Pause and resume of the AI workflow | `ai_analyses.thread_id` points to the LangGraph checkpoint. The checkpointer creates its own tables, so they are not in the ERDs. |

---

## 9. Migration order

| Step | Do | Why this order |
|---|---|---|
| 1 | Create the catalogs and seed them from `data.js` | Everything else points to them |
| 2 | Create `files`, `request_messages` and `status_history` | Closes the file-read and lost-chat gaps first |
| 3 | Split `sponsors.data` into the public and private tables | Stops the budget leak |
| 4 | Backfill `requests` columns, tiers and benefits from `requests.data`, then drop the JSON | The risky step: it rewrites live data |
| 5 | Add the AI tables when `/analyze` ships. Add the rubric and evaluation tables in week 3. | Matches the three-week plan |

---

## 10. Risks and open questions

**Risks**

- Step 4 of the migration rewrites live request data. It needs a backup and a rollback script first.
- Every RLS policy needs an attack test, as CLAUDE.md requires: another user's file, a forged status, a changed price, an unsigned agreement.
- `analysis_fields.quote` stores short pieces of proposal text. That conflicts with the rule "do not log document text" unless the length is capped and a retention period is set.
- Nothing here has been run against Postgres.

**Left out on purpose**

- A separate `organizations` table (an organizer is still one profile).
- Multi-currency tables (a `currency` column is enough).
- Chat threads (there is one thread per request).

**Questions to settle**

- Should organizers ever see a sponsor's goal-fit score? This design says no.
- Is Khmer text expected? If so, the quote check needs to handle Khmer in the test set.
- Should `sponsor_rules` be fully public, or only shown to organizers who have a request open with that sponsor?

## As built (`ai-service/db/schema.sql`)

The schema is implemented in Postgres schema `rs`, beside the old `public` tables. It has **41 tables**, all with row-level security. The ERDs above are the design; these are the differences in the build.

- **Four extra tables:** `settings` (credits, AI limits, KHR rate), `lookup_values` (audiences, age bands), `plans`, `status_transitions` (who may move a request from which status to which; the rules are rows, not code).
- `request_tiers.cash_usd` is gone: asks of every kind live in `tier_asks`.
- `sponsor_focus.on` is named `enabled`.
- `ai_analyses` has no `thread_id` (no LangGraph checkpointer yet); it gains `status`, `source`, `user_id`. `ai_runs` gains `subject_id` and a nullable `ok` that is set when the run finishes. `evaluations` gains `sponsor_id`, `source`, `created_by`.
- `quote_verified` is nullable on `analysis_fields` and `evaluation_ratings`: `NULL` means "nothing to check against" (a scanned PDF), which is different from `false`.
- `benefits` gains `phase` and `key`; platform and custom benefit keys cannot collide (`benefit_guard`). `requests` gains `turn` and contact snapshot columns.
- `field_definitions` has no `core_column`: the mapping of core fields to `requests` columns is in code (`CORE_COLUMNS`).
- Rubric weights are relative integers 1–100; `goal_fit` normalises them.
- Access: the API logs in as `rs_api` and runs each transaction as `rs_app` with the caller's JWT claims. `rs_app` has column-level grants only. Status, turn, price, signatures, credits and AI metering change only through `SECURITY DEFINER` functions. Nothing is granted to Supabase's `anon` or `authenticated` roles.
