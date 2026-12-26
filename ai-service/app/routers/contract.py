"""The AI routes the frontend calls (docs/AI_CONTRACT.md in roksponsor-frontend): same paths and response shapes.
Only the ones that need no one else's tables live here: they read a file or some typed text. The routes that look up an event, listing or
request by id (matching, tiers, notes, reports, scoring a request) are not here: the frontend falls back to its built-in answers for those.
The file is read with the caller's own token, so Storage's policies decide what they may open."""
import re
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from ..ai import prompts
from ..ai.docs import looks_like_pdf, pdf_pages
from ..ai.llm import AiError
from ..ai.pipeline import ANALYZE
from ..ai.scoring import norm, verify_quote
from ..ai.service import RubricDraft, meter, normalize_criteria
from ..db import Ctx, ctx_user

# The AI run log only allows its existing kinds (a CHECK in schema.sql), so a rewrite or a requirement is logged as field_suggest and a policy as extract.
router = APIRouter(prefix="/v1", tags=["frontend contract"])

EVENT_TYPES = ["Hackathon", "Youth programme", "Workshop or bootcamp", "Run or sports", "Concert or music", "Food fair", "Startup event",
               "Community or volunteering", "Book or arts event", "Festival"]
CITIES = ["Phnom Penh", "Siem Reap", "Battambang", "Kampot", "Sihanoukville", "Kampong Chhnang", "Kampong Cham", "Online"]
AUDIENCES = ["Students", "Young professionals", "Families", "Founders", "Runners", "Music fans", "Volunteers", "General public"]
AGES = ["Under 18", "18–24", "20–30", "25–40", "All ages"]
EVENT_FIELDS = [{"key": k, "label": l, "type": t, "options": o, "required": True} for k, l, t, o in [
    ("name", "Event name", "text", None), ("type", "Event type", "choice", EVENT_TYPES), ("city", "City", "choice", CITIES), ("venue", "Venue", "text", None),
    ("date_from", "First day of the event", "date", None), ("date_to", "Last day of the event", "date", None), ("description", "Description", "text", None),
    ("guests", "Expected guests", "number", None), ("last_year_guests", "Guests last time", "number", None), ("audience", "Main audience", "choice", AUDIENCES),
    ("age", "Age group", "choice", AGES), ("needs", "What the organizer needs from sponsors, one per line", "text", None),
    ("offers", "What sponsors get in return, one per line", "text", None)]]


class PathIn(BaseModel):
    file_path: str = Field(min_length=1, max_length=500)


class TextIn(BaseModel):
    text: str = Field(max_length=60000)


class ObjectiveIn(BaseModel):
    objective: str = Field(min_length=3, max_length=2000)


class Rewritten(BaseModel):
    text: str = Field(max_length=1500)


class Requirement(BaseModel):  # rule first: a small model that must name the rule before the wording gets it right far more often
    rule_kind: Literal["none", "city", "minGuests", "notice", "need", "maxTotal", "wantsMost"] = Field(description=prompts.RULE_KIND)
    number: float | None = Field(None, description=prompts.RULE_NUMBER)
    words: list[str] = Field([], description=prompts.RULE_WORDS)
    label: str = Field(description=prompts.REQUIREMENT_LABEL)
    type: Literal["yes_no", "number", "choice"] = "yes_no"
    options: list[str] | None = None


class Quoted(BaseModel):  # the quote comes first and is required, so a small model has to find the words before it answers (see prompts.QUOTE)
    quote: str = Field(description=prompts.QUOTE)


class PolicyGive(Quoted):
    category: Literal["cash", "products", "promo", "services"] = Field(description=prompts.CATEGORY)
    label: str
    detail: str = ""
    unit_value: float | None = Field(None, description=prompts.ONLY_IF_STATED)
    max_qty: int | None = Field(None, description=prompts.ONLY_IF_STATED)
    max_value: float | None = Field(None, description=prompts.ONLY_IF_STATED)


class PolicyWant(Quoted):
    label: str
    starred: bool = Field(False, description=prompts.STARRED)


class PolicyReq(Requirement, Quoted):
    pass


class PolicyDraft(BaseModel):
    is_sponsorship_policy: bool
    reason: str = ""
    title: str = ""
    gives: list[PolicyGive] = []
    wants_back: list[PolicyWant] = []
    requirements: list[PolicyReq] = []


async def need_role(c: Ctx, role: str) -> None:
    async with c.tx() as db:
        if await db.fetchval("select rs.my_role()") != role:
            raise HTTPException(403, f"{role}s_only")


async def load(c: Ctx, path: str) -> tuple[str, bytes, list]:
    """(text, pdf, pages) of a file in Storage. A PDF goes to the model whole; plain text is read as it is."""
    if path.startswith("/") or "\x00" in path or any(p in ("", "..", ".") for p in path.split("/")):
        raise HTTPException(422, "bad_path")
    s = c.settings
    data = await c.request.app.state.storage.download(path, c.user.token, s.max_pdf_bytes)
    if looks_like_pdf(data):
        return "", data, await pdf_pages(data)
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError:
        raise HTTPException(422, "unsupported_file")  # Word and PowerPoint: the browser reads those itself
    if "\x00" in text:
        raise HTTPException(422, "unsupported_file")
    text = text[: s.max_text_chars]
    return text, b"", [(1, text)]


def lines(v: Any, page: int | None, limit: int) -> list[dict]:
    parts = [re.sub(r"^[\s\-•*·\d.)]+", "", x).strip().rstrip(".") for x in re.split(r"[\n;]+", str(v or ""))]
    return [{"label": x[:120], "on": True, "source": {"page": page} if page else None} for x in parts if x][:limit]


def event_json(state: dict, pages: int | None) -> dict:
    if not state.get("valid"):
        return {"status": "rejected", "reason": state.get("reason") or "This does not look like a sponsorship proposal.", "pages": pages, "fields": [], "missing": [], "offers": []}
    v, ev = state.get("values", {}), state.get("evidence", {})
    out = []

    def add(key, label, value, src):
        e = ev.get(src, {})
        found = value not in (None, "", [])
        out.append({"key": key, "label": label, "value": value if found else "", "sourcePage": e.get("page") if found else None,
                    "quote": e.get("quote", "") if found else "", "status": "found" if found else "missing"})

    for key, label, src in [("name", "Event name", "name"), ("type", "Event type", "type"), ("city", "City", "city"), ("venue", "Venue", "venue")]:
        add(key, label, v.get(src), src)
    start = v.get("date_from")
    add("dates", "Dates", {"start": start, "end": v.get("date_to") or start} if start else "", "date_from")
    add("description", "Description", v.get("description"), "description")
    for key, label, src in [("guests", "Expected guests", "guests"), ("guestsLast", "Guests last time", "last_year_guests")]:
        n = v.get(src)
        add(key, label, int(n) if isinstance(n, float) and n.is_integer() else n, src)
    add("audience", "Main audience", v.get("audience"), "audience")
    add("age", "Age group", v.get("age"), "age")
    add("needs", "What you need from sponsors", lines(v.get("needs"), ev.get("needs", {}).get("page"), 6), "needs")
    return {"status": "valid", "reason": "", "pages": pages, "fields": out, "missing": [f["key"] for f in out if f["status"] == "missing"],
            "offers": [x["label"] for x in lines(v.get("offers"), None, 10)]}


async def read_event(c: Ctx, text: str, pdf: bytes, pages: list) -> dict:
    state = await ANALYZE.ainvoke({"text": text, "pdf": pdf, "pages": pages, "fields": EVENT_FIELDS}, config={"configurable": {"llm": meter(c)}})
    return event_json(state, len(pages) if pdf else None)


@router.post("/proposals/process")
async def process_proposal(body: PathIn, c: Ctx = Depends(ctx_user)):
    await need_role(c, "organizer")
    return await read_event(c, *await load(c, body.file_path))


@router.post("/events/describe")
async def describe_event(body: TextIn, c: Ctx = Depends(ctx_user)):
    await need_role(c, "organizer")
    text = body.text.replace("\x00", "").strip()
    if len(text) < 15:
        return {"status": "rejected", "reason": "Write a few more words about the event.", "pages": None, "fields": [], "missing": [], "offers": []}
    return await read_event(c, text, b"", [(1, text)])


@router.post("/events/rewrite-description")
async def rewrite_description(body: TextIn, c: Ctx = Depends(ctx_user)):
    await need_role(c, "organizer")
    if len(body.text.strip()) < 15:
        raise HTTPException(422, "text_too_short")
    out = await meter(c).call("field_suggest", Rewritten, prompts.REWRITE, text=body.text, tier="quick")
    digits = lambda t: set(re.findall(r"\d+", t))
    if not digits(out.text) <= digits(body.text):  # a rewrite must not bring in a number the organizer never wrote
        raise AiError("bad_model_output")
    return {"text": out.text.strip()}


def weights_to_100(ws: list[int]) -> list[int]:
    raw = [w * 100 / sum(ws) for w in ws]
    out = [int(r) for r in raw]
    for i in sorted(range(len(ws)), key=lambda i: raw[i] - out[i], reverse=True)[: 100 - sum(out)]:
        out[i] += 1
    return out


@router.post("/listings/suggest-criteria")
async def suggest_criteria(body: ObjectiveIn, c: Ctx = Depends(ctx_user)):
    await need_role(c, "sponsor")
    crit = normalize_criteria(await meter(c).call("rubric", RubricDraft, prompts.RUBRIC, text=f"Sponsor goals: {body.objective}", tier="smart"))
    return {"criteria": [{"name": x["name"], "description": x["description"], "weight": w} for x, w in zip(crit, weights_to_100([x["weight"] for x in crit]))]}


def rule_of(r: Requirement, typed: str = "") -> dict | None:
    """The rule is built here, never taken from the model as code: a model-written regex would run in the browser.
    A number the model left out is read from the sponsor's own words."""
    num = r.number if r.number is not None else (float(m[0].replace(",", "")) if (m := re.search(r"\d[\d,]*(?:\.\d+)?", typed)) else None)
    n = int(num) if num is not None and num > 0 else None
    words = [w.strip()[:60] for w in r.words if w.strip()][:10]
    if r.rule_kind in ("minGuests", "notice", "maxTotal") and n:
        return {"kind": r.rule_kind, "value": n}
    if r.rule_kind == "city" and words:
        return {"kind": "city", "value": words}
    if r.rule_kind == "need" and words:
        return {"kind": "need", "value": r"\b(?:" + "|".join(re.sub(r"[.*+?^${}()|\[\]\\]", r"\\\g<0>", w) for w in words) + r")\b"}
    if r.rule_kind == "wantsMost":
        return {"kind": "wantsMost"}
    return None


def requirement_json(r: Requirement, typed: str = "") -> dict:
    options = [o.strip()[:80] for o in (r.options or []) if o.strip()][:20]
    rule = rule_of(r, typed)
    typ = "number" if rule and rule["kind"] in ("minGuests", "notice", "maxTotal") else r.type if r.type != "choice" or len(options) >= 2 else "yes_no"
    label = r.label.strip()
    if " " not in label:  # a rule name or an identifier such as alcohol_free: use the sponsor's own words instead
        label = typed.strip() or label
    out = {"label": label[:120], "type": typ}
    if typ == "choice":
        out["options"] = options
    if rule:
        out["rule"] = rule
    return out


@router.post("/listings/interpret-requirement")
async def interpret_requirement(body: TextIn, c: Ctx = Depends(ctx_user)):
    await need_role(c, "sponsor")
    if len(body.text.strip()) < 3:
        raise HTTPException(422, "text_too_short")
    return requirement_json(await meter(c).call("field_suggest", Requirement, prompts.REQUIREMENT, text=body.text, tier="quick"), body.text)


def proven(n: float | None, quote: str) -> float | None:
    """A number the model gives is kept only if its digits are in the quote it copied."""
    return n if n is not None and f"{n:.10g}" in quote.replace(",", "") else None


@router.post("/listings/draft-from-policy")
async def draft_from_policy(body: PathIn, c: Ctx = Depends(ctx_user)):
    await need_role(c, "sponsor")
    text, pdf, pages = await load(c, body.file_path)
    out = await meter(c).call("extract", PolicyDraft, prompts.POLICY, text=text, pdf=pdf)
    n = len(pages) if pdf else None
    if not out.is_sponsorship_policy:
        return {"status": "rejected", "reason": out.reason or "This does not look like a sponsorship policy.", "pages": n, "title": "", "gives": [], "wantsBack": [], "requirements": [], "tiers": []}
    source = "\n".join(t for _, t in pages)
    page_of = lambda q: next((p for p, t in pages if norm(q) in norm(t)), None)
    kept = lambda x: verify_quote(x.quote, source) is not False  # None: a scanned file has no text to check against
    gives = [{"category": g.category, "label": g.label.strip()[:120], "detail": g.detail.strip()[:200], "unitValue": proven(g.unit_value, g.quote),
              "maxQty": proven(g.max_qty, g.quote), "max": proven(g.max_value, g.quote) or 0, "sourcePage": page_of(g.quote), "quote": g.quote[:300]}
             for g in out.gives[:20] if kept(g)]
    wants = [{"label": w.label.strip()[:120], "starred": w.starred, "sourcePage": page_of(w.quote), "quote": w.quote[:300]} for w in out.wants_back[:20] if kept(w)]
    reqs = [{**requirement_json(r, r.quote), "sourcePage": page_of(r.quote), "quote": r.quote[:300]} for r in out.requirements[:20] if kept(r)]
    return {"status": "valid", "reason": "", "pages": n, "title": out.title.strip()[:120], "gives": gives, "wantsBack": wants, "requirements": reqs, "tiers": []}
