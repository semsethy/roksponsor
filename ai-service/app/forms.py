"""Reading a request back as {field key: value}, and the plain-code check for what is still missing.
Shared by the request routes, the AI apply step and scoring, so all of them agree on what "filled in" means."""
from typing import Any

from .util import check_value, is_empty

# core field key -> column on rs.requests. `cash` (main tier's cash ask) and `event_type` (a key, not an id) are handled in request_values.
CORE_COLUMNS = ["name", "date_from", "date_to", "venue", "guests", "last_year_guests", "description", "audience", "age_band"]
DERIVED_CORE = {"cash", "event_type"}

REQUEST_JSON = """
select jsonb_build_object(
  'request', to_jsonb(r),
  'event_type', (select key from rs.event_types where id = r.event_type_id),
  'sponsor', (select jsonb_build_object('id', s.id, 'name', s.name) from rs.sponsors s where s.id = r.sponsor_id),
  'tiers', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'is_main', t.is_main,
        'asks', (select coalesce(jsonb_object_agg(a.kind, a.detail || jsonb_build_object('amount', a.amount)), '{}'::jsonb) from rs.tier_asks a where a.tier_id = t.id),
        'benefits', (select coalesce(jsonb_agg(jsonb_build_object('key', b.key, 'label', b.label, 'qty', tb.qty) order by b.key), '[]'::jsonb)
                     from rs.tier_benefits tb join rs.benefits b on b.id = tb.benefit_id where tb.tier_id = t.id)
      ) order by t.position, t.name), '[]'::jsonb) from rs.request_tiers t where t.request_id = r.id),
  'custom_fields', (select coalesce(jsonb_object_agg(f.key, v.value), '{}'::jsonb) from rs.request_field_values v
                    join rs.field_definitions f on f.id = v.field_id where v.request_id = r.id)
) from rs.requests r where r.id = $1"""


async def fetch_request(db, rid) -> dict | None:
    return await db.fetchval(REQUEST_JSON, rid)


async def request_values(db, rid) -> dict[str, Any]:
    """Every filled-in field of a request, core and custom, keyed by field key. Dates are ISO strings."""
    r = await db.fetchrow(
        """select r.*, (select key from rs.event_types where id = r.event_type_id) as event_type,
                  (select a.amount from rs.request_tiers t join rs.tier_asks a on a.tier_id = t.id
                   where t.request_id = r.id and t.is_main and a.kind = 'cash') as cash
           from rs.requests r where r.id = $1""", rid)
    if r is None:
        return {}
    vals: dict[str, Any] = {}
    for k in [*CORE_COLUMNS, *DERIVED_CORE]:
        v = r[k]
        if not is_empty(v):
            vals[k] = v.isoformat() if hasattr(v, "isoformat") else (float(v) if k == "cash" else v)
    for row in await db.fetch("select f.key, v.value from rs.request_field_values v join rs.field_definitions f on f.id = v.field_id where v.request_id = $1", rid):
        vals[row["key"]] = row["value"]
    return vals


def missing_fields(fields: list[dict], values: dict[str, Any]) -> list[dict]:
    """Required minus filled. Plain code: no model is asked to notice an empty field."""
    return [{"key": f["key"], "label": f["label"]} for f in fields if f["required"] and is_empty(values.get(f["key"]))]


def clean_custom(fields: list[dict], values: dict[str, Any]) -> dict[str, tuple[dict, Any]]:
    """Check custom (non-core) values against their definitions. Returns {key: (field, clean value)}; raises ValueError("key: why")."""
    by_key = {f["key"]: f for f in fields if not f["is_core"] and f["active"]}
    out = {}
    for k, v in values.items():
        if k not in by_key:
            raise ValueError(f"{k}: unknown_field")
        try:
            out[k] = (by_key[k], check_value(by_key[k]["type"], by_key[k]["options"], v))
        except ValueError as e:
            raise ValueError(f"{k}: {e}")
    return out
