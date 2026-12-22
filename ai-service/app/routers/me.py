from fastapi import APIRouter, Depends

from ..db import Ctx, ctx_public, ctx_user, need
from ..models import ProfilePatch

router = APIRouter(tags=["me"])


@router.get("/catalog")
async def catalog(c: Ctx = Depends(ctx_public)):
    """Everything the forms need that used to be constants in the browser. Public."""
    async with c.tx() as db:
        j = lambda q: db.fetchval(f"select coalesce(jsonb_agg(to_jsonb(x)), '[]') from ({q}) x")
        return {
            "event_types": await j("select key, label, default_accepted from rs.event_types where active order by sort"),
            "focus_areas": await j("select key, label from rs.focus_areas order by sort"),
            "benefit_groups": await j("select id, label from rs.benefit_groups where id <> 'custom' order by sort"),
            "benefits": await j("select b.key, b.label, b.group_id, b.qty_unit, b.phase from rs.benefits b join rs.benefit_groups g on g.id = b.group_id where b.sponsor_id is null and b.active order by g.sort, b.key"),
            "audiences": await db.fetchval("select coalesce(jsonb_agg(key order by sort), '[]') from rs.lookup_values where kind = 'audience'"),
            "age_bands": await db.fetchval("select coalesce(jsonb_agg(key order by sort), '[]') from rs.lookup_values where kind = 'age_band'"),
            "plans": await j("select id, name, price_usd, max_active from rs.plans order by price_usd"),
            "credits": {"per_application": await db.fetchval("select (rs.cfg('credits.per_application') #>> '{}')::int"),
                        "welcome": await db.fetchval("select (rs.cfg('credits.welcome') #>> '{}')::int")},
        }


@router.get("/me")
async def me(c: Ctx = Depends(ctx_user)):
    async with c.tx() as db:
        p = need(await db.fetchval("select to_jsonb(p) from rs.profiles p where id = rs.uid()"), "profile_missing")
        out = {"profile": p}
        if p["role"] == "organizer":
            out["credits"] = await db.fetchval("select rs.credit_balance(rs.uid())")
        else:
            out["sponsor_id"] = await db.fetchval("select rs.my_sponsor()")
        return out


@router.patch("/me")
async def patch_me(body: ProfilePatch, c: Ctx = Depends(ctx_user)):
    data = body.model_dump(exclude_none=True)
    async with c.tx() as db:
        if data:
            sets = ", ".join(f"{k} = ${i}" for i, k in enumerate(data, 1))  # keys come from the model, never from the client
            await db.execute(f"update rs.profiles set {sets} where id = rs.uid()", *data.values())
        return need(await db.fetchval("select to_jsonb(p) from rs.profiles p where id = rs.uid()"), "profile_missing")


@router.get("/credits")
async def credits(c: Ctx = Depends(ctx_user), limit: int = 50):
    async with c.tx() as db:
        rows = await db.fetch("select delta_fc, reason, request_id, at from rs.credit_ledger where user_id = rs.uid() order by id desc limit $1", min(max(limit, 1), 200))
        return {"balance": await db.fetchval("select rs.credit_balance(rs.uid())"), "ledger": [dict(r) for r in rows]}
