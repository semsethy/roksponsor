# RokSponsor API (FastAPI)

A separate service from the Node functions in `../api`. It owns the v2 data model (Postgres schema `rs`, rows instead of JSON blobs) and the AI pipeline. The old app keeps working on the `public` tables until you switch it over.

```
browser ──(Supabase JWT)──▶ FastAPI ──(SET ROLE rs_app + the user's claims)──▶ Postgres (RLS on every table)
                               └──▶ Gemini (through LangGraph/LangChain), metered and capped in the database
```

## Why it is built this way

- **No service key anywhere** (CLAUDE.md rule 2). The API connects as `rs_api`, a login role that can do one thing: `SET ROLE rs_app`. Each transaction sets the caller's JWT claims first, so row-level security decides what every query can see. A bug in a route cannot read another user's data.
- **Rules live in the database.** Status, whose turn, price, signatures, credits and AI limits change only through checked `SECURITY DEFINER` functions. A client that skips the API gets the same answers.
- **Sponsors add criteria and questions with an `INSERT`.** `field_definitions` + `request_field_values` for form questions, `rubrics` → `rubric_criteria` → `rubric_levels` for scoring. No migration, no deploy.
- **The model reads, code decides.** The model extracts values and rates evidence 0–4 with a quote. Code checks the quote is really in the document, drops numbers and dates it cannot prove, applies the hard rules and adds up the score. A person decides.
- **No connection is held during a model call.** Each AI step is: short transaction (permission + reserve a metered run), model call, short transaction (save).

## Run it locally

```bash
cd ai-service
uv venv --python 3.12 .venv && uv pip install --python .venv/bin/python -r requirements.txt

# 1. a Postgres (14+). On plain Postgres, load the Supabase stand-ins first; on Supabase skip stub_supabase.sql.
psql "$ADMIN_URL" -f db/stub_supabase.sql
psql "$ADMIN_URL" -f db/schema.sql -f db/seed.sql
psql "$ADMIN_URL" -c "alter role rs_api password '<choose one>'"     # the API logs in as rs_api, never as postgres

# 2. environment (never commit .env)
export DATABASE_URL=postgresql://rs_api:<password>@host:5432/db
export SUPABASE_JWT_SECRET=...        # Project Settings > API > JWT secret (or leave empty to verify through JWKS)
export SUPABASE_URL=https://xxxx.supabase.co
export SUPABASE_ANON_KEY=...          # public key; used for Storage calls together with the user's token
export APP_ORIGIN=http://localhost:3000
export GEMINI_API_KEY=...             # paid key with billing on before real proposals go through it
export AI_BACKEND=gemini              # or "fake" for a deterministic stand-in (tests and load tests only)

.venv/bin/uvicorn app.main:create_app --factory --port 8000
```

Docs UI: http://localhost:8000/docs. Every route except `GET /health`, `GET /catalog`, `GET /sponsors` and `GET /sponsors/{id}` needs `Authorization: Bearer <Supabase access token>`.

On Supabase only, when uploads go through `POST /files`: `db/storage_policies.sql` replaces the "any signed-in user can read any file" rule.

## Routes in one glance

| Area | Routes |
| --- | --- |
| Account | `GET/PATCH /me`, `GET /credits`, `GET /catalog` |
| Sponsor profile | `GET /sponsors`, `GET /sponsors/{id}`, `PUT /sponsors/me/{listing,rules,private,products,event-types,focus,wants}`, `POST /sponsors/me/{benefits,publish,unpublish}` |
| Sponsor's own questions | `GET /sponsors/{id}/fields`, `POST /sponsors/me/fields`, `PATCH /sponsors/me/fields/{id}`, `POST /sponsors/me/fields/suggest` (AI) |
| Requests | `POST/GET /requests`, `GET/PATCH/DELETE /requests/{id}`, `PUT /requests/{id}/{tiers,fields}`, `POST /requests/{id}/transition`, `GET /requests/{id}/missing` |
| Deal | `/requests/{id}/{messages,offers,agreement,agreement/sign,delivery,report,history}`, `POST /offers/{id}/accept`, `PATCH /delivery/{id}` |
| Files | `POST/GET /files`, `GET /files/{id}`, `GET /files/{id}/url`, `POST /files/{id}/attach`, `DELETE /files/{id}` |
| AI, organizer | `POST /analyze`, `GET /analyses/{id}`, `POST /analyses/{id}/apply` |
| AI, sponsor | `POST /rubrics/draft`, `POST/GET/PUT/DELETE /rubrics…`, `POST /rubrics/{id}/approve`, `POST /requests/{id}/score`, `GET /requests/{id}/evaluations` |

Errors are `{"error": "<code>", ...}`. Database rule failures map to HTTP: no credits 402, not yours 403, not found 404, wrong state or turn 409, bad input 422, rate or budget limit 429, model failure 502.

## Tests

```bash
.venv/bin/pytest -q          # starts its own throwaway Postgres (initdb/pg_ctl must be on PATH); nothing else is touched
.venv/bin/python stress/run.py --scale 1.0 --seconds 8      # writes stress/REPORT.md
```

- `tests/test_attacks.py`: tries to break the database rules as real users (forged status, changed price, other people's files and requests, unsigned agreement, double-spent credits, forged scores, AI limits).
- `tests/test_api.py`: the HTTP API end to end with forged/expired tokens, hostile text and the AI flow against the fake model.
- `tests/test_units.py`: scoring, hard rules, quote checks and the document guard in plain code.
- The fake model proves wiring and safety checks, **not reading quality**. Before trusting it with real proposals, build the 10–20 proposal test set from the plan (scanned PDFs and Khmer ones included) and rerun it after every prompt or model change. `PROMPT_VERSION` in `app/ai/llm.py` is stored on every AI run.

## Not built yet

Payments and credit top-up, refunds on deleted requests, browser Realtime for `rs` tables (grant a read-only view to `authenticated` and add it to the publication), data migration from the old `public` tables, OCR for scanned PDFs (they are sent to Gemini as PDF; quotes cannot be verified without a text layer, so the API reports them as unverified instead of failing).
