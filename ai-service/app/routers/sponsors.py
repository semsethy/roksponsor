from fastapi import APIRouter, Depends, HTTPException, Query

from ..db import Ctx, ctx_public, ctx_user, need, set_cols
from ..models import BenefitIn, ListingIn, PlanIn, PrivateIn, ProductsIn, RulesIn
from ..util import slugify, unique_key

router = APIRouter(prefix="/sponsors", tags=["sponsors"])

LISTING = "jsonb_build_object('id', s.id, 'name', s.name, 'title', s.title, 'description', s.description, 'cities', s.cities, 'reply_days', s.reply_days, 'visibility', s.visibility, 'published', s.published)"


async def my_sponsor_id(db) -> str:
    sid = await db.fetchval("select rs.my_sponsor()")
    if sid is None:
        raise HTTPException(403, "sponsors_only")
    return sid


def gaps_of(sp: dict, rules: dict, products: int, accepted: int) -> list[str]:
    """What a listing still needs before it can be published (the rules the browser used to check in EF.listingGaps)."""
    g = []
    if not sp["title"].strip(): g.append("a title")
    if not sp["description"].strip(): g.append("a short description")
    if not sp["cities"].strip(): g.append("the cities you sponsor in")
    kind = rules["cash_on"] or (rules["promo_on"] and products > 0) or (rules["subs_on"] and rules["subs_label"].strip())
    if not kind: g.append("at least one kind of support (cash, promo codes with a product, or a named in-kind item)")
    if accepted < 1: g.append("at least one event type")
    return g


@router.get("")
async def list_sponsors(c: Ctx = Depends(ctx_public), q: str | None = None, limit: int = Query(30, ge=1, le=100), offset: int = Query(0, ge=0)):
    """Published listings, public. Budget, goals and benefit wants are not here: they are in tables only the sponsor can read."""
    async with c.tx() as db:
        rows = await db.fetchval(f"""
            select coalesce(jsonb_agg(x), '[]') from (
              select {LISTING} || jsonb_build_object('rules', to_jsonb(r) - 'sponsor_id') as x
              from rs.sponsors s join rs.sponsor_rules r on r.sponsor_id = s.id
              where s.published and s.visibility = 'public'
                and ($1::text is null or s.name ilike '%' || $1 || '%' or s.title ilike '%' || $1 || '%' or s.cities ilike '%' || $1 || '%')
              order by s.name, s.id limit $2 offset $3) t""", q, limit, offset)
        return rows


@router.get("/me")
async def my_sponsor(c: Ctx = Depends(ctx_user)):
    async with c.tx() as db:
        sid = await my_sponsor_id(db)
        sp = await db.fetchval("select to_jsonb(s) from rs.sponsors s where id = $1", sid)
        rules = await db.fetchval("select to_jsonb(r) - 'sponsor_id' from rs.sponsor_rules r where sponsor_id = $1", sid)
        priv = await db.fetchval("select to_jsonb(p) - 'sponsor_id' from rs.sponsor_private p where sponsor_id = $1", sid)
        products = await db.fetchval("select coalesce(jsonb_agg(label order by label), '[]') from rs.sponsor_products where sponsor_id = $1", sid)
        events = await db.fetchval("""select coalesce(jsonb_agg(jsonb_build_object('key', e.key, 'label', e.label, 'accepted', coalesce(se.accepted, e.default_accepted)) order by e.sort), '[]')
                                      from rs.event_types e left join rs.sponsor_event_types se on se.event_type_id = e.id and se.sponsor_id = $1 where e.active""", sid)
        focus = await db.fetchval("""select coalesce(jsonb_agg(jsonb_build_object('key', f.key, 'label', f.label, 'enabled', coalesce(sf.enabled, false)) order by f.sort), '[]')
                                     from rs.focus_areas f left join rs.sponsor_focus sf on sf.focus_id = f.id and sf.sponsor_id = $1""", sid)
        wants = await db.fetchval("select coalesce(jsonb_object_agg(b.key, w.want), '{}') from rs.sponsor_benefit_wants w join rs.benefits b on b.id = w.benefit_id where w.sponsor_id = $1", sid)
        sub = await db.fetchval("select to_jsonb(s) - 'sponsor_id' from rs.subscriptions s where sponsor_id = $1", sid)
        return {"sponsor": sp, "rules": rules, "private": priv, "products": products, "event_types": events, "focus": focus, "wants": wants,
                "subscription": sub, "gaps": gaps_of(sp, rules, len(products), sum(1 for e in events if e["accepted"]))}


@router.put("/me/listing")
async def put_listing(body: ListingIn, c: Ctx = Depends(ctx_user)):
    async with c.tx() as db:
        sid = await my_sponsor_id(db)
        await set_cols(db, "rs.sponsors", body.model_dump(exclude_none=True), "id = $1", sid)
        return await db.fetchval("select to_jsonb(s) from rs.sponsors s where id = $1", sid)


@router.put("/me/rules")
async def put_rules(body: RulesIn, c: Ctx = Depends(ctx_user)):
    async with c.tx() as db:
        sid = await my_sponsor_id(db)
        await set_cols(db, "rs.sponsor_rules", body.model_dump(exclude_none=True), "sponsor_id = $1", sid)
        return await db.fetchval("select to_jsonb(r) - 'sponsor_id' from rs.sponsor_rules r where sponsor_id = $1", sid)


@router.put("/me/private")
async def put_private(body: PrivateIn, c: Ctx = Depends(ctx_user)):
    async with c.tx() as db:
        sid = await my_sponsor_id(db)
        await set_cols(db, "rs.sponsor_private", body.model_dump(exclude_none=True), "sponsor_id = $1", sid)
        return await db.fetchval("select to_jsonb(p) - 'sponsor_id' from rs.sponsor_private p where sponsor_id = $1", sid)


@router.put("/me/products")
async def put_products(body: ProductsIn, c: Ctx = Depends(ctx_user)):
    async with c.tx() as db:
        sid = await my_sponsor_id(db)
        await db.execute("delete from rs.sponsor_products where sponsor_id = $1 and label <> all($2::text[])", sid, body.labels)
        await db.execute("insert into rs.sponsor_products (sponsor_id, label) select $1, unnest($2::text[]) on conflict do nothing", sid, body.labels)
        return {"labels": body.labels}


async def _flags(db, table: str, col: str, ref: str, ref_table: str, sid, flags: dict[str, bool]):
    """Upsert one on/off flag per catalog key. Unknown keys are an error, so a typo can't silently do nothing."""
    keys = list(flags)
    n = await db.fetchval(f"select count(*) from {ref_table} where key = any($1::text[])", keys)
    if n != len(keys):
        raise HTTPException(422, "unknown_key")
    await db.execute(f"""insert into {table} (sponsor_id, {ref}, {col})
                         select $1, r.id, v.on_ from {ref_table} r join unnest($2::text[], $3::bool[]) v(key, on_) on v.key = r.key
                         on conflict (sponsor_id, {ref}) do update set {col} = excluded.{col}""", sid, keys, list(flags.values()))


@router.put("/me/event-types")
async def put_event_types(body: dict[str, bool], c: Ctx = Depends(ctx_user)):
    async with c.tx() as db:
        await _flags(db, "rs.sponsor_event_types", "accepted", "event_type_id", "rs.event_types", await my_sponsor_id(db), body)
        return body


@router.put("/me/focus")
async def put_focus(body: dict[str, bool], c: Ctx = Depends(ctx_user)):
    async with c.tx() as db:
        await _flags(db, "rs.sponsor_focus", "enabled", "focus_id", "rs.focus_areas", await my_sponsor_id(db), body)
        return body


@router.put("/me/wants")
async def put_wants(body: dict[str, str], c: Ctx = Depends(ctx_user)):
    """How much the sponsor values each benefit. Private to the sponsor."""
    if any(v not in ("high", "med", "low") for v in body.values()):
        raise HTTPException(422, "want_must_be_high_med_or_low")
    async with c.tx() as db:
        sid = await my_sponsor_id(db)
        keys = list(body)
        ids = await db.fetch("select id, key from rs.benefits where key = any($1::text[]) and (sponsor_id is null or sponsor_id = $2)", keys, sid)
        if len(ids) != len(keys):
            raise HTTPException(422, "unknown_benefit")
        await db.execute("""insert into rs.sponsor_benefit_wants (sponsor_id, benefit_id, want)
                            select $1, b.id, v.want from rs.benefits b join unnest($2::text[], $3::text[]) v(key, want) on v.key = b.key
                            where b.sponsor_id is null or b.sponsor_id = $1
                            on conflict (sponsor_id, benefit_id) do update set want = excluded.want""", sid, keys, list(body.values()))
        return body


@router.post("/me/benefits", status_code=201)
async def add_benefit(body: BenefitIn, c: Ctx = Depends(ctx_user)):
    """A benefit only this sponsor offers or wants. Its key is made by code and can't clash with a platform benefit."""
    async with c.tx() as db:
        sid = await my_sponsor_id(db)
        taken = {r["key"] for r in await db.fetch("select key from rs.benefits where sponsor_id is null or sponsor_id = $1", sid)}
        key = unique_key(slugify(body.label), taken)
        bid = await db.fetchval("insert into rs.benefits (group_id, sponsor_id, key, label, qty_unit, phase) values ('custom', $1, $2, $3, $4, $5) returning id",
                                sid, key, body.label, body.qty_unit, body.phase)
        await db.execute("insert into rs.sponsor_benefit_wants (sponsor_id, benefit_id, want) values ($1, $2, $3)", sid, bid, body.want)
        return {"id": bid, "key": key, "label": body.label}


@router.post("/me/publish")
async def publish(c: Ctx = Depends(ctx_user)):
    async with c.tx() as db:
        sid = await my_sponsor_id(db)
        sp = await db.fetchval("select to_jsonb(s) from rs.sponsors s where id = $1", sid)
        rules = await db.fetchval("select to_jsonb(r) from rs.sponsor_rules r where sponsor_id = $1", sid)
        products = await db.fetchval("select count(*) from rs.sponsor_products where sponsor_id = $1", sid)
        accepted = await db.fetchval("""select count(*) from rs.event_types e left join rs.sponsor_event_types se on se.event_type_id = e.id and se.sponsor_id = $1
                                        where e.active and coalesce(se.accepted, e.default_accepted)""", sid)
        gaps = gaps_of(sp, rules, products, accepted)
        if gaps:
            raise HTTPException(422, {"error": "listing_incomplete", "gaps": gaps})
        await db.execute("update rs.sponsors set published = true where id = $1", sid)
        return {"published": True}


@router.post("/me/unpublish")
async def unpublish(c: Ctx = Depends(ctx_user)):
    async with c.tx() as db:
        await db.execute("update rs.sponsors set published = false where id = $1", await my_sponsor_id(db))
        return {"published": False}


@router.get("/me/subscription")
async def subscription(c: Ctx = Depends(ctx_user)):
    async with c.tx() as db:
        sid = await my_sponsor_id(db)
        inv = await db.fetchval("select coalesce(jsonb_agg(to_jsonb(i) - 'sponsor_id' order by issued_on desc), '[]') from rs.invoices i where sponsor_id = $1", sid)
        return {"subscription": await db.fetchval("select to_jsonb(s) - 'sponsor_id' from rs.subscriptions s where sponsor_id = $1", sid), "invoices": inv}


@router.put("/me/subscription")
async def change_plan(body: PlanIn, c: Ctx = Depends(ctx_user)):
    """Plan changes are recorded and invoiced here; taking payment is not built."""
    async with c.tx() as db:
        sid = await my_sponsor_id(db)
        await db.execute("update rs.subscriptions set plan = $2 where sponsor_id = $1", sid, body.plan)
        return await db.fetchval("select to_jsonb(s) - 'sponsor_id' from rs.subscriptions s where sponsor_id = $1", sid)


@router.get("/me/activity")
async def activity(c: Ctx = Depends(ctx_user), limit: int = Query(30, ge=1, le=200)):
    async with c.tx() as db:
        rows = await db.fetch("select text, created_at from rs.activity where sponsor_id = $1 order by id desc limit $2", await my_sponsor_id(db), limit)
        return [dict(r) for r in rows]


@router.get("/{sponsor_id}")
async def get_sponsor(sponsor_id: str, c: Ctx = Depends(ctx_public)):
    """One published listing (or your own), with what an organizer needs to fill the form: products, accepted event types, custom benefits, fields."""
    import uuid
    try:
        sid = uuid.UUID(sponsor_id)
    except ValueError:
        raise HTTPException(404, "not_found")
    async with c.tx() as db:
        sp = need(await db.fetchval(f"select {LISTING} from rs.sponsors s where s.id = $1", sid))
        return sp | {
            "rules": await db.fetchval("select to_jsonb(r) - 'sponsor_id' from rs.sponsor_rules r where sponsor_id = $1", sid),
            "products": await db.fetchval("select coalesce(jsonb_agg(label order by label), '[]') from rs.sponsor_products where sponsor_id = $1", sid),
            "event_types": await db.fetchval("""select coalesce(jsonb_agg(e.key order by e.sort), '[]') from rs.event_types e
                                                left join rs.sponsor_event_types se on se.event_type_id = e.id and se.sponsor_id = $1
                                                where e.active and coalesce(se.accepted, e.default_accepted)""", sid),
            "focus": await db.fetchval("select coalesce(jsonb_agg(f.label order by f.sort), '[]') from rs.sponsor_focus sf join rs.focus_areas f on f.id = sf.focus_id where sf.sponsor_id = $1 and sf.enabled", sid),
            "custom_benefits": await db.fetchval("select coalesce(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'qty_unit', qty_unit, 'phase', phase) order by label), '[]') from rs.benefits where sponsor_id = $1 and active", sid),
        }
