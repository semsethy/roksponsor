import uuid
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query

from ..db import Ctx, ctx_user, need, set_cols
from ..forms import clean_custom, fetch_request, missing_fields, request_values
from ..models import FieldValuesIn, RequestCore, RequestCreate, TierIn, TiersIn, TransitionIn
from .fields import form_fields

router = APIRouter(prefix="/requests", tags=["requests"])

COLS = ["name", "date_from", "date_to", "venue", "guests", "last_year_guests", "audience", "age_band", "description", "currency",
        "org_name", "contact_name", "contact_role", "contact_email"]


async def _event_type_id(db, key: str | None):
    if key is None:
        return None
    eid = await db.fetchval("select id from rs.event_types where key = $1 and active", key)
    if eid is None:
        raise HTTPException(422, "unknown_event_type")
    return eid


async def _write_tiers(db, rid, sponsor_id, tiers) -> None:
    keys = {b.key for t in tiers for b in t.benefits}
    ids = {r["key"]: r["id"] for r in await db.fetch("select key, id from rs.benefits where key = any($1::text[]) and active and (sponsor_id is null or sponsor_id = $2)", list(keys), sponsor_id)}
    if keys - ids.keys():
        raise HTTPException(422, {"error": "unknown_benefit", "keys": sorted(keys - ids.keys())})
    for pos, t in enumerate(tiers):
        tid = await db.fetchval("insert into rs.request_tiers (request_id, name, is_main, position) values ($1, $2, $3, $4) returning id", rid, t.name, t.is_main, pos)
        for kind, ask in t.asks.items():
            await db.execute("insert into rs.tier_asks (tier_id, kind, amount, detail) values ($1, $2, $3, $4)", tid, kind, ask.amount, ask.detail)
        seen = {}
        for b in t.benefits:
            seen[b.key] = b.qty  # a benefit listed twice counts once, the last quantity wins
        if seen:
            await db.executemany("insert into rs.tier_benefits (tier_id, benefit_id, qty) values ($1, $2, $3)", [(tid, ids[k], q) for k, q in seen.items()])


async def _write_custom(db, rid, sponsor_id, values: dict[str, Any], source: str) -> None:
    try:
        clean = clean_custom(await form_fields(db, sponsor_id), values)
    except ValueError as e:
        raise HTTPException(422, {"error": "invalid_field_value", "detail": str(e)})
    if clean:
        await db.executemany("""insert into rs.request_field_values (request_id, field_id, value, source) values ($1, $2, $3, $4)
                                on conflict (request_id, field_id) do update set value = excluded.value, source = excluded.source, updated_at = now()""",
                             [(rid, f["id"], v, source) for f, v in clean.values()])


@router.post("", status_code=201)
async def create_request(body: RequestCreate, c: Ctx = Depends(ctx_user)):
    """Send a request. Costs credits (checked under a lock in the database) and only works for an organizer and a published sponsor."""
    async with c.tx() as db:
        need(await db.fetchval("select 1 from rs.sponsors where id = $1", body.sponsor_id), "sponsor_not_found")
        prof = await db.fetchrow("select name, title, email, org_name from rs.profiles where id = rs.uid()")
        core = body.model_dump(include=set(COLS), exclude_none=True)
        for k, default in (("org_name", prof["org_name"]), ("contact_name", prof["name"]), ("contact_role", prof["title"]), ("contact_email", prof["email"])):
            core.setdefault(k, default)
        cols = ["sponsor_id", "event_type_id", *core]
        rid = await db.fetchval(f"insert into rs.requests ({', '.join(cols)}) values ({', '.join(f'${i}' for i in range(1, len(cols) + 1))}) returning id",
                                body.sponsor_id, await _event_type_id(db, body.event_type), *core.values())
        tiers = body.tiers or [TierIn(name="Partner", is_main=True)]
        await _write_tiers(db, rid, body.sponsor_id, tiers)
        await _write_custom(db, rid, body.sponsor_id, body.custom_fields, "organizer")
        if body.file_ids:
            n = await db.fetchval("with u as (update rs.files set request_id = $1 where id = any($2::uuid[]) and owner_id = rs.uid() returning 1) select count(*) from u", rid, body.file_ids)
            if n != len(set(body.file_ids)):
                raise HTTPException(422, "file_not_found")
        return await fetch_request(db, rid)


@router.get("")
async def list_requests(
    c: Ctx = Depends(ctx_user), status: str | None = None, q: str | None = Query(None, max_length=100),
    field: str | None = Query(None, max_length=40), op: str = Query("eq", pattern="^(eq|gte|lte)$"), value: str | None = Query(None, max_length=200),
    limit: int = Query(30, ge=1, le=100), offset: int = Query(0, ge=0),
):
    """My requests (organizer) or the requests sent to me (sponsor): row-level security picks which. Optionally filter by a custom field's answer."""
    num = None
    if field:
        if value is None:
            raise HTTPException(422, "value_required_with_field")
        if op != "eq":
            try:
                num = float(value)
            except ValueError:
                raise HTTPException(422, "value_must_be_a_number")
    async with c.tx() as db:
        rows = await db.fetchval("""
            select coalesce(jsonb_agg(x), '[]'::jsonb) from (
              select jsonb_build_object('id', r.id, 'name', r.name, 'status', r.status, 'turn', r.turn, 'sponsor_id', r.sponsor_id, 'sponsor_name', s.name,
                       'org_name', r.org_name, 'guests', r.guests, 'date_from', r.date_from, 'created_at', r.created_at, 'updated_at', r.updated_at,
                       'cash', (select a.amount from rs.request_tiers t join rs.tier_asks a on a.tier_id = t.id where t.request_id = r.id and t.is_main and a.kind = 'cash')) as x
              from rs.requests r left join rs.sponsors s on s.id = r.sponsor_id
              where ($1::text is null or r.status = $1)
                and ($2::text is null or r.name ilike '%' || $2 || '%' or r.org_name ilike '%' || $2 || '%')
                and ($3::text is null or exists (
                      select 1 from rs.request_field_values v join rs.field_definitions f on f.id = v.field_id
                      where v.request_id = r.id and f.key = $3 and (f.sponsor_id is null or f.sponsor_id = r.sponsor_id)
                        and case $4::text when 'eq' then (v.value = to_jsonb($5::text) or v.value_num = $6::numeric or v.value::text = $5::text)
                                          when 'gte' then v.value_num >= $6::numeric else v.value_num <= $6::numeric end))
              order by r.updated_at desc, r.id limit $7 offset $8) t""",
            status, q, field, op, value, _as_num(value) if op == "eq" else num, limit, offset)
        return rows


def _as_num(v: str | None):
    try:
        return float(v) if v is not None else None
    except ValueError:
        return None


@router.get("/{request_id}")
async def get_request(request_id: uuid.UUID, c: Ctx = Depends(ctx_user)):
    async with c.tx() as db:
        return need(await fetch_request(db, request_id))


async def _editable(db, rid) -> dict:
    r = need(await db.fetchrow("select status, sponsor_id, organizer_id = rs.uid() as mine from rs.requests where id = $1", rid))
    if not r["mine"]:
        raise HTTPException(403, "only_the_organizer_can_edit")
    if r["status"] != "review":
        raise HTTPException(409, "locked_after_review")
    return dict(r)


@router.patch("/{request_id}")
async def patch_request(request_id: uuid.UUID, body: RequestCore, c: Ctx = Depends(ctx_user)):
    """Edit the core fields. Only the organizer, and only while the request is still in review: after that, changes go through offers."""
    data = body.model_dump(exclude_none=True)
    async with c.tx() as db:
        await _editable(db, request_id)
        if "event_type" in data:
            data["event_type_id"] = await _event_type_id(db, data.pop("event_type"))
        await set_cols(db, "rs.requests", data, "id = $1", request_id)
        return await fetch_request(db, request_id)


@router.put("/{request_id}/tiers")
async def put_tiers(request_id: uuid.UUID, body: TiersIn, c: Ctx = Depends(ctx_user)):
    async with c.tx() as db:
        r = await _editable(db, request_id)
        await db.execute("delete from rs.request_tiers where request_id = $1", request_id)
        await _write_tiers(db, request_id, r["sponsor_id"], body.tiers)
        return await fetch_request(db, request_id)


@router.put("/{request_id}/fields")
async def put_field_values(request_id: uuid.UUID, body: FieldValuesIn, c: Ctx = Depends(ctx_user)):
    """Answers to the sponsor's own questions. A null value clears an answer."""
    async with c.tx() as db:
        r = await _editable(db, request_id)
        clears = [k for k, v in body.values.items() if v is None]
        if clears:
            await db.execute("""delete from rs.request_field_values where request_id = $1 and field_id in
                                (select id from rs.field_definitions where key = any($2::text[]) and (sponsor_id is null or sponsor_id = $3))""", request_id, clears, r["sponsor_id"])
        await _write_custom(db, request_id, r["sponsor_id"], {k: v for k, v in body.values.items() if v is not None}, body.source)
        return (await fetch_request(db, request_id))["custom_fields"]


@router.delete("/{request_id}", status_code=204)
async def delete_request(request_id: uuid.UUID, c: Ctx = Depends(ctx_user)):
    async with c.tx() as db:
        await _editable(db, request_id)
        await db.execute("delete from rs.requests where id = $1", request_id)


@router.post("/{request_id}/transition")
async def transition(request_id: uuid.UUID, body: TransitionIn, c: Ctx = Depends(ctx_user)):
    """Move a request along. Who may do which move is a table in the database (status_transitions), not code here."""
    async with c.tx() as db:
        return {"status": await db.fetchval("select rs.transition_request($1, $2)", request_id, body.to)}


@router.get("/{request_id}/missing")
async def missing(request_id: uuid.UUID, c: Ctx = Depends(ctx_user)):
    """Required fields still empty for this sponsor's form. Computed in code from the field definitions: no AI call, same answer every time."""
    async with c.tx() as db:
        r = need(await db.fetchrow("select sponsor_id from rs.requests where id = $1", request_id))
        fields = await form_fields(db, r["sponsor_id"])
        return {"missing": missing_fields(fields, await request_values(db, request_id))}
