"""What each AI endpoint does, step by step. Rule of thumb: a database connection is only held for short, separate transactions;
the model call in the middle holds none. The model reads and rates; code types, checks, totals and decides eligibility."""
import uuid
from datetime import date
from typing import Literal

from fastapi import HTTPException
from pydantic import BaseModel, Field

from ..db import Ctx, need
from ..forms import fetch_request, missing_fields, request_values
from ..routers.fields import form_fields
from ..util import slugify, unique_key
from .docs import looks_like_pdf, pdf_pages
from .llm import AiError, Metered
from .pipeline import ANALYZE
from .scoring import clean_rating, eligible, goal_fit, hard_rules, verify_quote


# names matter: the test double picks its answer by class name
class LevelDraft(BaseModel):
    rating: int = Field(ge=0, le=4)
    definition: str


class CriterionDraft(BaseModel):
    name: str
    description: str
    weight: int = Field(ge=1, le=100, description="relative importance, 1 to 100")
    levels: list[LevelDraft] = Field(default_factory=list, description="what each rating from 0 to 4 means for this criterion")


class RubricDraft(BaseModel):
    criteria: list[CriterionDraft]


class Rating(BaseModel):
    criterion_key: str
    rating: int = Field(ge=0, le=4)
    reason: str = ""
    quote: str = Field("", description="exact words copied from the document that justify the rating, or empty")


class Ratings(BaseModel):
    ratings: list[Rating]


class FieldSuggestion(BaseModel):
    label: str
    type: Literal["text", "number", "date", "yesno", "choice"]
    required: bool = False
    options: list[str] | None = None


def meter(c: Ctx, subject=None) -> Metered:
    return Metered(c.request.app.state.llm, c.db, c.user, c.settings, subject)


async def analyze_document(c: Ctx, body) -> dict:
    s = c.settings
    async with c.tx() as db:
        need(await db.fetchval("select 1 from rs.sponsors where id = $1", body.sponsor_id), "sponsor_not_found")
        if await db.fetchval("select rs.my_role()") != "organizer":
            raise HTTPException(403, "organizers_only")
        fields = await form_fields(db, body.sponsor_id)
        path = None
        if body.file_id:
            path = need(await db.fetchval("select storage_path from rs.files where id = $1 and owner_id = rs.uid()", body.file_id), "file_not_found")
        if body.request_id:
            need(await db.fetchval("select 1 from rs.requests where id = $1 and organizer_id = rs.uid()", body.request_id), "request_not_found")
        aid = await db.fetchval("insert into rs.ai_analyses (request_id, file_id, sponsor_id, source) values ($1, $2, $3, $4) returning id",
                                body.request_id, body.file_id, body.sponsor_id, "pdf" if path else "text")
    try:
        if path:
            pdf = await c.request.app.state.storage.download(path, c.user.token, s.max_pdf_bytes)
            if not looks_like_pdf(pdf):
                raise HTTPException(422, "not_a_pdf")
            text, pages = "", await pdf_pages(pdf)
        else:
            pdf, text = b"", body.text.replace("\x00", "")[: s.max_text_chars]
            pages = [(1, text)]
        state = await ANALYZE.ainvoke({"text": text, "pdf": pdf, "pages": pages, "fields": fields}, config={"configurable": {"llm": meter(c, aid)}})
    except Exception as e:
        async with c.tx() as db:
            await db.execute("update rs.ai_analyses set status = 'failed', reason = $2, finished_at = now() where id = $1", aid, str(getattr(e, "code", None) or getattr(e, "detail", None) or type(e).__name__)[:200])
        raise

    valid = bool(state.get("valid"))
    values, evidence, missing = state.get("values", {}), state.get("evidence", {}), state.get("missing", [])
    async with c.tx() as db:
        await db.execute("update rs.ai_analyses set status = 'done', is_valid = $2, reason = $3, missing_keys = $4, finished_at = now() where id = $1",
                         aid, valid, state.get("reason", ""), [m["key"] for m in missing])
        by_key = {f["key"]: f for f in fields}
        rows = [(aid, by_key[k]["id"], values.get(k), e.get("page"), (e.get("quote") or None), e.get("verified")) for k, e in evidence.items() if k in by_key]
        if rows:
            await db.executemany("insert into rs.analysis_fields (analysis_id, field_id, value, page, quote, quote_verified) values ($1, $2, $3, $4, $5, $6)", rows)
    return {"analysis_id": aid, "valid": valid, "reason": state.get("reason", ""), "values": values, "evidence": evidence,
            "dropped": state.get("dropped", []), "missing": missing}


async def get_analysis(c: Ctx, aid) -> dict:
    async with c.tx() as db:
        a = need(await db.fetchrow("select * from rs.ai_analyses where id = $1", aid))
        rows = await db.fetch("""select f.key, af.value, af.page, af.quote, af.quote_verified from rs.analysis_fields af
                                 join rs.field_definitions f on f.id = af.field_id where af.analysis_id = $1""", aid)
        fields = await form_fields(db, a["sponsor_id"])
        values = {r["key"]: r["value"] for r in rows if r["value"] is not None}
        return {"analysis_id": aid, "status": a["status"], "valid": a["is_valid"], "reason": a["reason"], "values": values,
                "evidence": {r["key"]: {"page": r["page"], "quote": r["quote"], "verified": r["quote_verified"]} for r in rows},
                "missing": missing_fields(fields, values) if a["is_valid"] else []}


async def apply_analysis(c: Ctx, aid, rid) -> dict:
    """Copy what the analysis found into a request still in review. Only empty fields are filled: the organizer's own entries are never overwritten."""
    from ..forms import CORE_COLUMNS
    async with c.tx() as db:
        a = need(await db.fetchrow("select is_valid, sponsor_id, status from rs.ai_analyses where id = $1", aid))
        if a["status"] != "done" or not a["is_valid"]:
            raise HTTPException(409, "analysis_not_usable")
        r = need(await db.fetchrow("select status, sponsor_id from rs.requests where id = $1 and organizer_id = rs.uid()", rid))
        if r["status"] != "review":
            raise HTTPException(409, "locked_after_review")
        if r["sponsor_id"] != a["sponsor_id"]:
            raise HTTPException(422, "analysis_is_for_another_sponsor")
        have = await request_values(db, rid)
        found = {x["key"]: x["value"] for x in await db.fetch("""select f.key, af.value from rs.analysis_fields af join rs.field_definitions f on f.id = af.field_id
                                                              where af.analysis_id = $1 and af.value is not null""", aid)}
        applied, core, custom = [], {}, {}
        for k, v in found.items():
            if k in have:
                continue
            if k in CORE_COLUMNS:
                core[k] = date.fromisoformat(v) if k.startswith("date_") else v
            elif k == "event_type":
                et = await db.fetchval("select id from rs.event_types where key = $1 and active", v)
                if et:
                    core["event_type_id"] = et
            elif k == "cash":
                tid = await db.fetchval("select id from rs.request_tiers where request_id = $1 and is_main", rid)
                if tid:
                    await db.execute("insert into rs.tier_asks (tier_id, kind, amount) values ($1, 'cash', $2) on conflict (tier_id, kind) do nothing", tid, float(v))
            else:
                custom[k] = v
            applied.append(k)
        from ..db import set_cols
        await set_cols(db, "rs.requests", core, "id = $1", rid)
        if custom:
            fld = {f["key"]: f for f in await form_fields(db, r["sponsor_id"])}
            await db.executemany("""insert into rs.request_field_values (request_id, field_id, value, source) values ($1, $2, $3, 'ai')
                                    on conflict (request_id, field_id) do nothing""", [(rid, fld[k]["id"], v) for k, v in custom.items() if k in fld])
        return {"applied": applied, "kept": sorted(set(found) & set(have))}


def normalize_criteria(draft: RubricDraft) -> list[dict]:
    """Turn a model's draft into rows: keys made by code, weights clamped, at most 6 criteria."""
    keys: set[str] = set()
    out = []
    for i, cr in enumerate(draft.criteria[:6]):
        name = cr.name.strip()[:120] or f"Criterion {i + 1}"
        key = unique_key(slugify(name), keys)
        keys.add(key)
        out.append({"key": key, "name": name, "description": cr.description.strip()[:1000], "weight": max(1, min(100, cr.weight)),
                    "levels": {l.rating: l.definition.strip()[:600] for l in cr.levels if l.definition.strip()}})
    if not out:
        raise AiError("empty_rubric")
    return out


async def save_rubric(db, rubric_id, goals: str, criteria: list[dict]):
    if rubric_id is None:
        rubric_id = await db.fetchval("insert into rs.rubrics (goals_text) values ($1) returning id", goals)
    else:
        await db.execute("delete from rs.rubric_criteria where rubric_id = $1", rubric_id)
        await db.execute("update rs.rubrics set goals_text = $2 where id = $1", rubric_id, goals)
    for pos, cr in enumerate(criteria):
        key = cr.get("key") or slugify(cr["name"])
        cid = await db.fetchval("insert into rs.rubric_criteria (rubric_id, key, name, description, weight, position) values ($1, $2, $3, $4, $5, $6) returning id",
                                rubric_id, key, cr["name"], cr.get("description", ""), cr["weight"], pos)
        if cr.get("levels"):
            await db.executemany("insert into rs.rubric_levels (criterion_id, rating, definition) values ($1, $2, $3)", [(cid, r, d) for r, d in cr["levels"].items()])
    return rubric_id


RUBRIC_JSON = """select jsonb_build_object('id', b.id, 'version', b.version, 'status', b.status, 'goals_text', b.goals_text, 'approved_at', b.approved_at,
  'criteria', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'key', c.key, 'name', c.name, 'description', c.description, 'weight', c.weight,
      'levels', (select coalesce(jsonb_object_agg(l.rating::text, l.definition), '{}'::jsonb) from rs.rubric_levels l where l.criterion_id = c.id)) order by c.position), '[]'::jsonb)
    from rs.rubric_criteria c where c.rubric_id = b.id)) from rs.rubrics b where b.id = $1"""


async def draft_rubric(c: Ctx, goals: str) -> dict:
    async with c.tx() as db:
        if await db.fetchval("select rs.my_sponsor()") is None:
            raise HTTPException(403, "sponsors_only")
    out = await meter(c).call("rubric", RubricDraft,
                              "Turn this sponsor's goals into 3 to 6 measurable criteria for judging event sponsorship proposals. For each give a name, what to look for, "
                              "a relative weight from 1 to 100 and what each rating from 0 (no sign of it) to 4 (clear and strong) means.",
                              text=f"Sponsor goals: {goals}", tier="smart")
    criteria = normalize_criteria(out)
    async with c.tx() as db:
        rid = await save_rubric(db, None, goals, criteria)
        return await db.fetchval(RUBRIC_JSON, rid)


async def suggest_field(c: Ctx, text: str) -> dict:
    out = await meter(c).call("field_suggest", FieldSuggestion,
                              "A sponsor wants to ask organizers this in the application form. Suggest one form field: a short label (a question), a type "
                              "(text, number, date, yesno or choice), whether it should be required, and the options if it is a choice.",
                              text=text, tier="quick")
    ftype = out.type if out.type != "choice" or (out.options and len(out.options) >= 1) else "text"
    async with c.tx() as db:
        sid = await db.fetchval("select rs.my_sponsor()")
        taken = {r["key"] for r in await db.fetch("select key from rs.field_definitions where sponsor_id is null or sponsor_id = $1", sid)}
    return {"key": unique_key(slugify(out.label), taken), "label": out.label.strip()[:200], "type": ftype, "required": out.required,
            "options": [o.strip()[:80] for o in out.options[:50]] if ftype == "choice" else None}


def build_brief(fr: dict, values: dict) -> str:
    """The proposal as text, built from the request's own rows. Used when no deck was uploaded, and as the text quotes are checked against."""
    r = fr["request"]
    main = next((t for t in fr["tiers"] if t["is_main"]), {"asks": {}, "benefits": []})
    lines = [f"Event: {r['name']}", f"Dates: {r['date_from']} to {r['date_to'] or r['date_from']}", f"Venue: {r['venue']}",
             f"Expected guests: {r['guests']}", f"Audience: {r['audience'] or 'not stated'}; ages {r['age_band'] or 'not stated'}", f"Description: {r['description']}"]
    for kind, a in main["asks"].items():
        lines.append(f"Asks for {kind}: {a}")
    if main["benefits"]:
        lines.append("Gives the sponsor: " + "; ".join(f"{b['label']} x{b['qty']}" for b in main["benefits"]))
    lines += [f"{k}: {v}" for k, v in fr["custom_fields"].items()]
    return "\n".join(lines)


def rating_instruction(criteria: list[dict]) -> str:
    out = ["Rate the proposal on each criterion from 0 to 4 using the guide. For each give a short reason and quote the exact words from the document that justify "
           "the rating (leave the quote empty if there is none). Do not calculate any total.", "Criteria:"]
    for c in criteria:
        out.append(f"- {c['key']}: {c['name']}. {c['description']}")
        out += [f"    {r} = {d}" for r, d in sorted(c["levels"].items())]
    return "\n".join(out)


async def score_request(c: Ctx, rid, rubric_id) -> dict:
    s = c.settings
    async with c.tx() as db:
        sid = await db.fetchval("select rs.my_sponsor()")
        if sid is None:
            raise HTTPException(403, "sponsors_only")
        fr = need(await fetch_request(db, rid), "request_not_found")
        if fr["request"]["sponsor_id"] != str(sid):  # the JSON has the id as text
            raise HTTPException(404, "request_not_found")
        rb = await db.fetchrow("select id, version from rs.rubrics where sponsor_id = $1 and status = 'approved' and ($2::uuid is null or id = $2)", sid, rubric_id)
        if rb is None:
            raise HTTPException(409, "no_approved_rubric")
        criteria = [dict(x) | {"levels": dict(zip(x["lr"], x["ld"]))} for x in await db.fetch(
            """select c.id, c.key, c.name, c.description, c.weight,
                      coalesce(array_agg(l.rating order by l.rating) filter (where l.rating is not null), '{}') lr,
                      coalesce(array_agg(l.definition order by l.rating) filter (where l.rating is not null), '{}') ld
               from rs.rubric_criteria c left join rs.rubric_levels l on l.criterion_id = c.id where c.rubric_id = $1 group by c.id order by c.position""", rb["id"])]
        rules = dict(await db.fetchrow("select * from rs.sponsor_rules where sponsor_id = $1", sid))
        req = await db.fetchrow("select guests, date_from, event_type_id from rs.requests where id = $1", rid)
        accepted = None if req["event_type_id"] is None else await db.fetchval(
            "select coalesce((select accepted from rs.sponsor_event_types where sponsor_id = $1 and event_type_id = e.id), e.default_accepted) from rs.event_types e where e.id = $2", sid, req["event_type_id"])
        values = await request_values(db, rid)
        missing = missing_fields(await form_fields(db, sid), values)
        deck = await db.fetchval("select storage_path from rs.files where request_id = $1 and kind = 'deck' order by created_at desc limit 1", rid)
        brief = build_brief(fr, values)
    main = next((t for t in fr["tiers"] if t["is_main"]), {"asks": {}})
    khr = float(await _khr(c))
    results = hard_rules(dict(req), rules, accepted_type=accepted, asks=main["asks"], missing=missing, today=s.today(), khr_per_usd=khr)

    ratings: dict[str, dict] = {}
    source = "brief"
    if eligible(results):
        pdf, pages = b"", [(1, brief)]
        if deck:
            try:
                pdf = await c.request.app.state.storage.download(deck, c.user.token, s.max_pdf_bytes)
                if not looks_like_pdf(pdf):
                    pdf = b""
            except HTTPException:
                pdf = b""  # the deck could not be fetched: score the request's own rows instead of failing
        if pdf:
            source, pages = "pdf", await pdf_pages(pdf)
        out = await meter(c).call("score", Ratings, rating_instruction(criteria), text="" if pdf else brief, pdf=pdf)
        text = "\n".join(t for _, t in pages)
        for r in out.ratings:
            ratings[r.criterion_key] = {"rating": clean_rating(r.rating), "reason": r.reason[:1000], "quote": r.quote[:400],
                                        "verified": verify_quote(r.quote, text) if r.quote.strip() else None}
    fit = goal_fit(criteria, {k: v["rating"] for k, v in ratings.items()}) if ratings or eligible(results) else None

    async with c.tx() as db:
        eid = await db.fetchval("insert into rs.evaluations (request_id, rubric_id, eligible, rule_results, goal_fit, source) values ($1, $2, $3, $4, $5, $6) returning id",
                                rid, rb["id"], eligible(results), results, fit if eligible(results) else None, source)
        rows = []
        for cr in criteria if eligible(results) else []:
            r = ratings.get(cr["key"]) or {"rating": 0, "reason": "not rated by the model", "quote": "", "verified": None}
            rows.append((eid, cr["id"], r["rating"], r["reason"], r["quote"], r["verified"]))
        if rows:
            await db.executemany("insert into rs.evaluation_ratings (evaluation_id, criterion_id, rating, reason, quote, quote_verified) values ($1, $2, $3, $4, $5, $6)", rows)
    return {"evaluation_id": eid, "eligible": eligible(results), "goal_fit": fit if eligible(results) else None, "rule_results": results, "source": source,
            "rubric_version": rb["version"],
            "ratings": [{"key": cr["key"], "name": cr["name"], "weight": cr["weight"], **{k: v for k, v in (ratings.get(cr["key"]) or {"rating": 0, "reason": "not rated by the model", "quote": "", "verified": None}).items()}}
                        for cr in criteria] if eligible(results) else []}


async def _khr(c: Ctx):
    async with c.tx() as db:
        return await db.fetchval("select (rs.cfg('khr_per_usd') #>> '{}')::numeric")


EVALUATIONS_JSON = """select coalesce(jsonb_agg(x order by (x->>'created_at') desc), '[]'::jsonb) from (
  select jsonb_build_object('id', e.id, 'created_at', e.created_at, 'eligible', e.eligible, 'goal_fit', e.goal_fit, 'source', e.source, 'rule_results', e.rule_results,
    'rubric_version', b.version,
    'ratings', (select coalesce(jsonb_agg(jsonb_build_object('key', c.key, 'name', c.name, 'weight', c.weight, 'rating', er.rating, 'reason', er.reason,
                'quote', er.quote, 'verified', er.quote_verified) order by c.position), '[]'::jsonb)
                from rs.evaluation_ratings er join rs.rubric_criteria c on c.id = er.criterion_id where er.evaluation_id = e.id)) x
  from rs.evaluations e join rs.rubrics b on b.id = e.rubric_id where e.request_id = $1 order by e.created_at desc limit 20) t"""
