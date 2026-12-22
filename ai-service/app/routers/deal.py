"""After a request is sent: chat, offers, the agreement, delivery and the closing report.
Every state change goes through a checked function in the database, so the rules (whose turn, which stage, who signs) hold no matter which client calls."""
import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Query

from ..db import Ctx, ctx_user, need, set_cols
from ..models import AgreementIn, DeliveryPatch, MessageIn, OfferIn, ReportIn

router = APIRouter(tags=["deal"])


async def _visible(db, rid) -> None:
    need(await db.fetchval("select 1 from rs.requests where id = $1", rid), "request_not_found")


@router.get("/requests/{rid}/messages")
async def messages(rid: uuid.UUID, c: Ctx = Depends(ctx_user), before: datetime | None = None, limit: int = Query(50, ge=1, le=200)):
    """The latest messages, oldest first. Pass `before` (a created_at) to page back."""
    async with c.tx() as db:
        await _visible(db, rid)
        return await db.fetchval("""select coalesce(jsonb_agg(to_jsonb(m) order by m.created_at, m.id), '[]'::jsonb) from (
            select id, side, author_id, body, file_id, created_at from rs.request_messages
            where request_id = $1 and ($2::timestamptz is null or created_at < $2) order by created_at desc, id desc limit $3) m""", rid, before, limit)


@router.post("/requests/{rid}/messages", status_code=201)
async def send_message(rid: uuid.UUID, body: MessageIn, c: Ctx = Depends(ctx_user)):
    async with c.tx() as db:
        return await db.fetchval("""with m as (insert into rs.request_messages (request_id, body, file_id) values ($1, $2, $3)
                                    returning id, side, author_id, body, file_id, created_at) select to_jsonb(m) from m""", rid, body.body, body.file_id)


@router.get("/requests/{rid}/offers")
async def offers(rid: uuid.UUID, c: Ctx = Depends(ctx_user)):
    async with c.tx() as db:
        await _visible(db, rid)
        return await db.fetchval("select coalesce(jsonb_agg(to_jsonb(o) - 'request_id' order by o.created_at), '[]'::jsonb) from rs.request_offers o where request_id = $1", rid)


@router.post("/requests/{rid}/offers", status_code=201)
async def submit_offer(rid: uuid.UUID, body: OfferIn, c: Ctx = Depends(ctx_user)):
    """Only the side whose turn it is can offer. The turn passes to the other side."""
    async with c.tx() as db:
        return {"offer_id": await db.fetchval("select rs.submit_offer($1, $2, $3)", rid, body.cash_usd, body.terms)}


@router.post("/offers/{offer_id}/accept")
async def accept_offer(offer_id: uuid.UUID, c: Ctx = Depends(ctx_user)):
    """The other side accepts an open offer; the request moves to sponsor approval."""
    async with c.tx() as db:
        await db.execute("select rs.accept_offer($1)", offer_id)
        return {"status": "approving"}


@router.get("/requests/{rid}/agreement")
async def agreement(rid: uuid.UUID, c: Ctx = Depends(ctx_user)):
    async with c.tx() as db:
        await _visible(db, rid)
        return need(await db.fetchval("select to_jsonb(a) from rs.agreements a where request_id = $1", rid), "no_agreement_yet")


@router.post("/requests/{rid}/agreement")
async def send_agreement(rid: uuid.UUID, body: AgreementIn, c: Ctx = Depends(ctx_user)):
    """The sponsor sends the agreement. The terms are copied from the request and the accepted offer by the database, not typed in."""
    async with c.tx() as db:
        await db.execute("select rs.send_agreement($1, $2)", rid, body.extra)
        return await db.fetchval("select to_jsonb(a) from rs.agreements a where request_id = $1", rid)


@router.post("/requests/{rid}/agreement/sign")
async def sign(rid: uuid.UUID, c: Ctx = Depends(ctx_user)):
    """Each side signs for itself. When both have signed the request becomes `ongoing` and the delivery checklist is created."""
    async with c.tx() as db:
        return {"status": await db.fetchval("select rs.sign_agreement($1)", rid)}


@router.get("/requests/{rid}/delivery")
async def delivery(rid: uuid.UUID, c: Ctx = Depends(ctx_user)):
    async with c.tx() as db:
        await _visible(db, rid)
        return await db.fetchval("""select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'benefit', b.key, 'label', b.label, 'qty_promised', d.qty_promised,
                                    'qty_done', d.qty_done, 'proof_file_id', d.proof_file_id) order by b.key), '[]'::jsonb)
                                    from rs.delivery_items d join rs.benefits b on b.id = d.benefit_id where d.request_id = $1""", rid)


@router.patch("/delivery/{item_id}")
async def patch_delivery(item_id: uuid.UUID, body: DeliveryPatch, c: Ctx = Depends(ctx_user)):
    """The organizer records progress and proof while the event is ongoing."""
    data = body.model_dump(exclude_none=True)
    async with c.tx() as db:
        need(await db.fetchval("select 1 from rs.delivery_items where id = $1", item_id))
        if "proof_file_id" in data and not await db.fetchval("select 1 from rs.files where id = $1 and owner_id = rs.uid()", data["proof_file_id"]):
            raise HTTPException(422, "proof_file_not_yours")
        if await set_cols(db, "rs.delivery_items", data, "id = $1", item_id) == "UPDATE 0":
            raise HTTPException(409, "not_ongoing_or_not_yours")
        return await db.fetchval("select to_jsonb(d) from rs.delivery_items d where id = $1", item_id)


@router.get("/requests/{rid}/report")
async def get_report(rid: uuid.UUID, c: Ctx = Depends(ctx_user)):
    async with c.tx() as db:
        await _visible(db, rid)
        return need(await db.fetchval("select to_jsonb(r) - 'request_id' from rs.reports r where request_id = $1", rid), "no_report_yet")


@router.post("/requests/{rid}/report", status_code=201)
async def submit_report(rid: uuid.UUID, body: ReportIn, c: Ctx = Depends(ctx_user)):
    async with c.tx() as db:
        await db.execute("select rs.submit_report($1, $2)", rid, body.summary)
        return {"status": "report"}


@router.get("/requests/{rid}/history")
async def history(rid: uuid.UUID, c: Ctx = Depends(ctx_user)):
    async with c.tx() as db:
        await _visible(db, rid)
        return await db.fetchval("select coalesce(jsonb_agg(jsonb_build_object('from', from_status, 'to', to_status, 'at', at) order by id), '[]'::jsonb) from rs.status_history where request_id = $1", rid)
