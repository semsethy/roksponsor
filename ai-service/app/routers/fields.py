"""Sponsor-defined form fields: adding one is an INSERT, so no schema change and no deploy."""
import uuid

from fastapi import APIRouter, Depends, HTTPException

from ..db import Ctx, ctx_public, ctx_user, need, set_cols
from ..models import FieldIn, FieldPatch, SuggestIn
from ..util import slugify, unique_key
from .sponsors import my_sponsor_id

router = APIRouter(tags=["fields"])

FIELD_COLS = "id, key, label, type, options, required, is_core, sort, active, version, sponsor_id"


async def form_fields(db, sponsor_id, only_active: bool = True) -> list[dict]:
    """The form a request to this sponsor must fill: platform fields plus the sponsor's own."""
    rows = await db.fetch(f"select {FIELD_COLS} from rs.field_definitions where (sponsor_id is null or sponsor_id = $1) "
                          f"{'and active' if only_active else ''} order by sort, key", sponsor_id)
    return [dict(r) for r in rows]


@router.get("/sponsors/{sponsor_id}/fields")
async def get_fields(sponsor_id: uuid.UUID, c: Ctx = Depends(ctx_public)):
    async with c.tx() as db:
        need(await db.fetchval("select 1 from rs.sponsors where id = $1", sponsor_id))  # hidden unless published or yours
        return await form_fields(db, sponsor_id)


@router.post("/sponsors/me/fields", status_code=201)
async def add_field(body: FieldIn, c: Ctx = Depends(ctx_user)):
    async with c.tx() as db:
        sid = await my_sponsor_id(db)
        taken = {r["key"] for r in await db.fetch("select key from rs.field_definitions where sponsor_id is null or sponsor_id = $1", sid)}
        key = unique_key(slugify(body.label), taken)
        row = await db.fetchrow(f"""insert into rs.field_definitions (sponsor_id, key, label, type, options, required, sort)
                                    values ($1, $2, $3, $4, $5, $6, $7) returning {FIELD_COLS}""",
                                sid, key, body.label, body.type, body.options, body.required, body.sort)
        return dict(row)


@router.patch("/sponsors/me/fields/{field_id}")
async def patch_field(field_id: uuid.UUID, body: FieldPatch, c: Ctx = Depends(ctx_user)):
    """Edit a field, or switch it off with active=false. Fields are never deleted, because old requests still hold answers to them."""
    data = body.model_dump(exclude_none=True)
    async with c.tx() as db:
        sid = await my_sponsor_id(db)
        f = need(await db.fetchrow("select type from rs.field_definitions where id = $1 and sponsor_id = $2", field_id, sid))
        if "options" in data and f["type"] != "choice":
            raise HTTPException(422, "only_choice_fields_have_options")
        await set_cols(db, "rs.field_definitions", data, "id = $1 and sponsor_id = $2", field_id, sid)
        return dict(await db.fetchrow(f"select {FIELD_COLS} from rs.field_definitions where id = $1", field_id))


@router.post("/sponsors/me/fields/suggest")
async def suggest(body: SuggestIn, c: Ctx = Depends(ctx_user)):
    """Plain words in, a suggested field out. Nothing is saved: the sponsor confirms with POST /sponsors/me/fields."""
    async with c.tx() as db:
        await my_sponsor_id(db)
    from ..ai.service import suggest_field  # late import: the AI service imports this module for form_fields
    return await suggest_field(c, body.text)
