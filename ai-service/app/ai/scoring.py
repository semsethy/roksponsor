"""The parts a model must never do: hard rules, weighted totals, and checking that a quote is really in the document.
Everything here is plain code with no database and no model, so it is cheap to test."""
import re
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from typing import Any

# unicode letters and digits are kept (so Khmer and other scripts still match); everything else collapses to one space
_NON_WORD = re.compile(r"[\W_]+", re.UNICODE)


def norm(t: str) -> str:
    return _NON_WORD.sub(" ", t).strip().lower()


def verify_quote(quote: str, source: str | None) -> bool | None:
    """True if the quote appears in the source, False if not, None if there was nothing to check it against (scanned PDF)."""
    if not source or len(source.strip()) < 40:
        return None
    q = norm(quote)
    return bool(q) and q in norm(source)


def goal_fit(criteria: list[dict], ratings: dict[str, int]) -> int:
    """0-100, rounded half up. criteria: [{key, weight}], ratings: {key: 0..4}. A criterion nobody rated counts as 0."""
    total = sum(c["weight"] for c in criteria)
    if total <= 0:
        raise ValueError("a rubric needs a positive total weight")
    got = sum(Decimal(c["weight"]) * Decimal(max(0, min(4, int(ratings.get(c["key"], 0))))) / 4 for c in criteria)
    return int((Decimal(100) * got / Decimal(total)).quantize(Decimal(1), rounding=ROUND_HALF_UP))


def rule(name: str, ok: bool, detail: str) -> dict:
    return {"rule": name, "ok": bool(ok), "detail": detail}


def hard_rules(req: dict, rules: dict, *, accepted_type: bool | None, asks: dict, missing: list, today: date, khr_per_usd: float) -> list[dict]:
    """The sponsor's mandatory limits. `req` has guests/date_from; `asks` is the main tier's {kind: {amount, ...detail}}.
    A failed rule makes the request ineligible: no model score can override it."""
    out = []
    guests = req.get("guests")
    out.append(rule("complete", not missing, "all required fields are filled" if not missing else "missing: " + ", ".join(m["label"] for m in missing)))
    out.append(rule("min_guests", guests is not None and guests >= rules["min_guests"],
                    f"{guests if guests is not None else 'no number of'} guests, the sponsor needs at least {rules['min_guests']}"))
    d = req.get("date_from")
    days = (d - today).days if d else None
    out.append(rule("min_notice_days", days is not None and days >= rules["min_notice_days"],
                    f"{days if days is not None else 'unknown'} days notice, the sponsor needs at least {rules['min_notice_days']}"))
    if accepted_type is not None:
        out.append(rule("event_type", accepted_type, "the sponsor accepts this type of event" if accepted_type else "the sponsor does not support this type of event"))
    value = 0.0
    cash = asks.get("cash")
    if cash and cash["amount"] > 0:
        ok = rules["cash_on"] and cash["amount"] <= rules["cash_max"]
        out.append(rule("cash", ok, f"asks ${cash['amount']:,.0f}; " + (f"the sponsor gives cash up to ${rules['cash_max']:,.0f}" if rules["cash_on"] else "the sponsor does not give cash")))
        value += cash["amount"]
    promo = asks.get("promo")
    if promo and promo["amount"] > 0:
        pct, cap = float(promo.get("pct") or 0), float(promo.get("cap") or 0)
        ok = rules["promo_on"] and rules["promo_pct_min"] <= pct <= rules["promo_pct_max"] and cap <= rules["promo_cap_max_khr"]
        out.append(rule("promo", ok, f"{pct:g}% off capped at {cap:,.0f} KHR; allowed {rules['promo_pct_min']}-{rules['promo_pct_max']}% and up to {rules['promo_cap_max_khr']:,.0f} KHR"
                        if rules["promo_on"] else "the sponsor does not give promo codes"))
        value += promo["amount"] * cap / khr_per_usd  # codes x cap, valued at full use
    subs = asks.get("subs")
    if subs and subs["amount"] > 0:
        out.append(rule("subs", rules["subs_on"] and subs["amount"] <= rules["subs_max"],
                        f"asks {subs['amount']:g} items; the sponsor gives up to {rules['subs_max']}" if rules["subs_on"] else "the sponsor does not give in-kind items"))
        value += subs["amount"] * rules["subs_unit_value"]
    if guests and value:
        per = value / guests
        out.append(rule("max_per_guest", per <= rules["max_per_guest"], f"${per:,.2f} of support per guest, the sponsor's limit is ${rules['max_per_guest']:,.2f}"))
    return out


def eligible(results: list[dict]) -> bool:
    return all(r["ok"] for r in results)


def clean_rating(r: Any) -> int:
    try:
        return max(0, min(4, int(r)))
    except (TypeError, ValueError):
        return 0
