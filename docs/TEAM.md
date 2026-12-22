# RokSponsor: team and responsibilities

Techpreneur 2.0 × Grab · sprint of December 2026

The roles come from the team. The split of tasks below is a draft: every assignment is marked **[to confirm]** until the team agrees it.

## Members

| Member | Role | Skill area | Responsibilities | Tasks this sprint | Deliverables owned |
|---|---|---|---|---|---|
| **MAO Kolbotr Pissoth** | Team Lead | AI & Data Science | Scope and priorities, trainer and Grab contact, final call on trade-offs, demo flow | Run the review of the new frontend; agree the MoSCoW scope; plan the pilot with 2–3 clubs and 1–2 sponsors; rehearse the demo **[to confirm]** | `PRD.md` (with Lou), demo script, sprint plan **[to confirm]** |
| **Sem Sethy** | Technical Lead | AI & Data Science | Architecture, Supabase, Vercel, the AI service, code review | Run `backend/schema.sql` on Supabase; swap `js/api/local.js` for a Supabase version (see `HANDOFF.md`); deploy to Vercel; build the FastAPI + LangGraph service to `AI_CONTRACT.md` **[to confirm]** | Live URL, Supabase project and RLS, AI service **[to confirm]** |
| **Lou Chumdararith** | Business Strategist | AI & Data Science | Pricing, sponsor value, market sizing, the pitch | Check the credit pricing (10 FC a request, 30 free) with 3 organizers and the sponsor plans with 2 sponsors; write the sponsor value case (cost per guest reached, proof from reports); pitch deck **[to confirm]** | Pricing note, pitch deck, sponsor one-pager **[to confirm]** |
| **Srun Nai Eang** | Product Researcher | Full Stack | User research, seed data, the Telegram bot | Interview 5 organizers and 3 sponsors on the golden paths; turn real proposals into seed data; build the Telegram bot from `telegram_bot_brief.md` (`/start <token>`, desk topics, `/agreed`) **[to confirm]** | Research notes, real seed data, Telegram bot **[to confirm]** |
| **Bunna Sothcheat** | UX/UI Designer | Full Stack | Design system, screens, usability | Review the built screens against the design export; fix copy and spacing; test on phones; design the report and Telegram bot messages **[to confirm]** | Design export, UI fixes, usability test results **[to confirm]** |

## Workstreams

| Workstream | Lead | Support | Status |
|---|---|---|---|
| Frontend (this `frontend/` folder) | Bunna **[to confirm]** | Pissoth | Built, local and seeded; needs review |
| Supabase schema, RLS, storage | Sem **[to confirm]** | Srun | Proposal in `backend/schema.sql`, not run yet |
| AI service (FastAPI, LangGraph, Gemini) | Sem **[to confirm]** | Pissoth | Contract in `AI_CONTRACT.md`; the frontend uses mocks until it's live |
| Telegram bot | Srun **[to confirm]** | Sem | UI and stub routes ready; bot not built |
| Data and seed | Srun **[to confirm]** | Lou | Demo seed in `js/api/seed.js` |
| Docs and pitch | Lou **[to confirm]** | Pissoth | `PRD.md` drafted |

## How we work

- One branch per workstream; nothing is pushed to `main` without the team lead's OK.
- The Technical Lead reviews every change to the database and the AI service.
- A change to pricing or statuses is made in `js/config.js` and in `backend/schema.sql` together.
