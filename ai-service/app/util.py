"""Small pure helpers: field keys, value checks. Nothing here touches the database or a model."""
import math
import re
from datetime import date
from typing import Any

KEY_RE = re.compile(r"^[a-z][a-z0-9_]{0,39}$")


def slugify(label: str) -> str:
    """A field key from a label: letters, digits and underscores only, decided by code and not by a model."""
    s = re.sub(r"[^a-z0-9]+", "_", label.lower().strip()).strip("_")[:40].strip("_")
    if not s or not s[0].isalpha():
        s = ("f_" + s)[:40].strip("_")
    return s if KEY_RE.match(s) else "field"


def unique_key(base: str, taken: set[str]) -> str:
    key, n = base, 2
    while key in taken:
        suffix = f"_{n}"
        key, n = base[: 40 - len(suffix)] + suffix, n + 1
    return key


def check_value(ftype: str, options: list | None, v: Any) -> Any:
    """Return a clean, JSON-safe value for a field of this type, or raise ValueError."""
    if v is None:
        raise ValueError("value_required")
    if ftype == "text":
        if not isinstance(v, str) or not v.strip():
            raise ValueError("expected_text")
        return v.strip()[:1000]
    if ftype == "number":
        if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v):
            raise ValueError("expected_number")
        return v
    if ftype == "date":
        try:
            return date.fromisoformat(str(v)).isoformat()
        except ValueError:
            raise ValueError("expected_date_yyyy_mm_dd")
    if ftype == "yesno":
        if not isinstance(v, bool):
            raise ValueError("expected_true_or_false")
        return v
    if ftype == "choice":
        if v not in (options or []):
            raise ValueError("not_one_of_the_options")
        return v
    raise ValueError("unknown_field_type")


def is_empty(v: Any) -> bool:
    return v is None or (isinstance(v, str) and not v.strip())
