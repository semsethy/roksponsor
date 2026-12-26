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
export AI_BACKEND=gemini              # gemini | ollama (local model, below) | fake (deterministic stand-in, tests and load tests only)

.venv/bin/uvicorn app.main:create_app --factory --port 8000
```

Docs UI: http://localhost:8000/docs. For Bruno or Postman, import `http://localhost:8000/openapi.json` and send the Supabase access token as a Bearer token. Every route except `GET /health`, `GET /catalog`, `GET /sponsors` and `GET /sponsors/{id}` needs `Authorization: Bearer <Supabase access token>`.

On Supabase only, when uploads go through `POST /files`: `db/storage_policies.sql` replaces the "any signed-in user can read any file" rule.

## Switching the model: Gemini or a local Ollama model

One setting, `AI_BACKEND`, picks the model. Nothing else changes: same routes, same checks, same limits.

```bash
# Gemini (needs GEMINI_API_KEY, paid key per CLAUDE.md rule 9)
AI_BACKEND=gemini .venv/bin/uvicorn app.main:create_app --factory --port 8000

# local model, no key, nothing leaves the machine (needs `ollama serve` running and the model pulled)
AI_BACKEND=ollama OLLAMA_MODEL=granite3.3:8b .venv/bin/uvicorn app.main:create_app --factory --port 8000
```

Optional: `OLLAMA_URL` (default `http://localhost:11434`), `OLLAMA_MODEL_QUICK` (default: same model), `OLLAMA_NUM_CTX` (default 16384; Ollama's own 4096 silently cuts long documents, so a prompt that fills the window is refused as `document_too_long`), `OLLAMA_TIMEOUT` (300 s).

Differences to know about:
- A local model is text-only. A PDF is read with its text layer; a **scanned PDF is refused** (`scanned_pdf_needs_gemini`). Use Gemini for those.
- It costs no dollars, so the daily dollar cap never trips; the per-minute cap still applies.
- It is slower (about 2 to 10 s per call on a laptop) and weaker. Code still checks every quote, drops unprovable numbers and dates, applies hard rules and adds up scores, so a weak model can miss values but cannot invent them past the checks.
- Run the AI tests against it: `TEST_BACKEND=ollama .venv/bin/pytest -q -k "analyze or injected or rubric_draft or score"` (takes about 2 minutes).

## Run it on a server with Docker

One command starts the API and a local model on the GPU. Needs Docker with Compose 2.24+, and for the GPU the NVIDIA Container Toolkit.

```bash
# once, if `docker run --rm --gpus all ubuntu nvidia-smi` does not print your card
curl -fsSL https://nvidia.github.io/libnvidia-container/gpgkey | sudo gpg --dearmor -o /usr/share/keyrings/nvidia-container-toolkit-keyring.gpg
curl -s -L https://nvidia.github.io/libnvidia-container/stable/deb/nvidia-container-toolkit.list | sed 's#deb https://#deb [signed-by=/usr/share/keyrings/nvidia-container-toolkit-keyring.gpg] https://#g' | sudo tee /etc/apt/sources.list.d/nvidia-container-toolkit.list
sudo apt-get update && sudo apt-get install -y nvidia-container-toolkit && sudo nvidia-ctk runtime configure --runtime=docker && sudo systemctl restart docker

git clone -b fastapi-postgres-rows https://github.com/semsethy/roksponsor && cd roksponsor/ai-service
./start.sh
```

`start.sh` checks Docker and the GPU, creates `.env` with random database passwords (first run only), starts everything, downloads `granite3.3:8b` (4.9 GB, first run only), loads it onto the GPU and prints the API address. Run it again after `git pull` or after editing `.env`; it only restarts what changed. Stop with `docker compose down` (add `-v` to also delete the model and the local database).

- **Database.** By default `.env` points at a Postgres that `start.sh` starts for you; it loads `db/stub_supabase.sql`, `schema.sql` and `seed.sql` on its first start (it is not reachable from outside Docker). Without Supabase nobody can sign in, so only `/health`, `/catalog` and `/sponsors` work; every other route needs a token. For real use, put the Supabase pooler URL in `DATABASE_URL` (the local Postgres then stays off) after running `schema.sql` and `seed.sql` there (skip the stub, and set the `rs_api` password as in "Run it locally"). Changing the SQL files later does not reload them: run `docker compose --profile localdb down -v` first, which deletes that database, then `./start.sh`.
- **Tokens.** Put `SUPABASE_JWT_SECRET` (legacy projects) or `SUPABASE_URL` (key-pair projects) in `.env`, and the front end's address in `APP_ORIGIN`.
- **Switching the model.** `AI_BACKEND=gemini` plus `GEMINI_API_KEY` in `.env`, then `./start.sh`.
- **GPU memory.** granite3.3:8b plus the 16k context needs about 8 GB, so it fits an 11 GB card. `OLLAMA_NUM_PARALLEL=1` is set on purpose: requests queue instead of each one reserving its own context memory.
- **Port taken?** If `./start.sh` says port 8000 is already allocated, set `API_PORT=8010` (any free port) in `.env` and run it again.
- **Public HTTPS with Tailscale Funnel.** The API listens on `127.0.0.1` only. Expose it with `sudo tailscale funnel --bg 8010` (use your `API_PORT`); the address `https://<machine>.<tailnet>.ts.net` then reaches it from the internet. Funnel must be enabled for the machine in the Tailscale admin console. Put that address's front end in `APP_ORIGIN`. `tailscale funnel status` shows it and `tailscale funnel --https=443 off` turns it off. Everything except `/health`, `/catalog` and `/sponsors` still needs a Supabase token, but the model runs on your GPU, so keep the per-minute limits.
- **Ollama already installed on the server?** It is left alone and not used: a host Ollama listens on localhost only, so a container cannot reach it. This stack runs its own on the GPU with its models in a Docker volume. The two share the card's 11 GB, so unload a big host model (`ollama stop <name>`) if the first request is slow.

## Test it with Bruno

```bash
.venv/bin/python dev/run.py --backend ollama      # or gemini, or fake
```

This starts a throwaway Postgres and the API on http://localhost:8000 (Ctrl+C deletes the database). An organizer and a sponsor exist with fixed tokens, so the Bruno collection in `../bruno/Fastapi_rokSponsor` works as it is: select the `local` environment and run the folders in order. Requests save `sponsor_id`, `analysis_id`, `request_id` and `rubric_id` for the next ones, and each has checks. The folder "9. Switch model" changes the model while the server runs (`POST /dev/backend`). Gemini needs `GEMINI_API_KEY` in the shell that started the server.

`dev/` is for local use only: its token secret is public and `/dev/backend` has no login. Never run it on a server.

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

**Routes for the frontend.** `roksponsor-frontend` calls the paths in its `docs/AI_CONTRACT.md` when `AI.serviceUrl` points here (set `APP_ORIGIN` to the site's address so the browser may call it). Six are built, with the contract's response shapes (`app/routers/contract.py`): `POST /v1/proposals/process`, `/v1/events/describe`, `/v1/events/rewrite-description`, `/v1/listings/draft-from-policy`, `/v1/listings/interpret-requirement`, `/v1/listings/suggest-criteria`. The ones that look up an event, listing or request by id in the frontend's own database (`match/*`, `requests/suggest-tiers`, `draft-note`, `score`, `draft-decline`, `reports/draft`) are not built; the frontend answers those with its built-in mock. Files: `file_path` is read from Supabase Storage with the caller's own token, so Storage's rules decide access; PDFs and plain text work, Word and PowerPoint get `422 unsupported_file` and the browser reads those itself. Suggested tiers are always empty (a model must not add up prices). A local model reads these less well than Gemini (for example it may file ride codes under cash), so check its drafts.

Errors are `{"error": "<code>", ...}`. Database rule failures map to HTTP: no credits 402, not yours 403, not found 404, wrong state or turn 409, bad input 422, rate or budget limit 429, model failure 502.

## Tests

```bash
.venv/bin/pytest -q          # starts its own throwaway Postgres (initdb/pg_ctl must be on PATH); nothing else is touched
.venv/bin/python stress/run.py --scale 1.0 --seconds 8      # writes stress/REPORT.md
```

- `tests/test_attacks.py`: tries to break the database rules as real users (forged status, changed price, other people's files and requests, unsigned agreement, double-spent credits, forged scores, AI limits).
- `tests/test_api.py`: the HTTP API end to end with forged/expired tokens, hostile text and the AI flow against the fake model.
- `tests/test_routes.py`: the endpoints the other files don't reach (sponsor setup and publish, profile, manual rubrics, files, empty deal reads). Together the tests call all 65 endpoints.
- `tests/test_units.py`: scoring, hard rules, quote checks and the document guard in plain code.
- The fake model proves wiring and safety checks, **not reading quality**. Before trusting it with real proposals, build the 10–20 proposal test set from the plan (scanned PDFs and Khmer ones included) and rerun it after every prompt or model change. All prompts are in `app/ai/prompts.py`; change one, then bump `PROMPT_VERSION` there (it is stored on every AI run).

## Not built yet

Payments and credit top-up, refunds on deleted requests, browser Realtime for `rs` tables (grant a read-only view to `authenticated` and add it to the publication), data migration from the old `public` tables, OCR for scanned PDFs (they are sent to Gemini as PDF; quotes cannot be verified without a text layer, so the API reports them as unverified instead of failing).
