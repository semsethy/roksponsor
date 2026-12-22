"""Request bodies. Limits are set here as well as in the database, so a bad value fails fast with a clear message."""
from datetime import date
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class In(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class ProfilePatch(In):
    name: str | None = Field(None, max_length=120)
    title: str | None = Field(None, max_length=120)
    org_name: str | None = Field(None, max_length=160)


class ListingIn(In):
    name: str | None = Field(None, max_length=160)
    title: str | None = Field(None, max_length=200)
    description: str | None = Field(None, max_length=4000)
    cities: str | None = Field(None, max_length=300)
    reply_days: int | None = Field(None, ge=0, le=365)
    visibility: Literal["public", "private"] | None = None


class RulesIn(In):
    min_notice_days: int | None = Field(None, ge=0, le=3650)
    min_guests: int | None = Field(None, ge=0, le=10_000_000)
    max_per_guest: float | None = Field(None, ge=0, le=1_000_000)
    cash_on: bool | None = None
    cash_max: float | None = Field(None, ge=0, le=100_000_000)
    promo_on: bool | None = None
    promo_pct_min: int | None = Field(None, ge=0, le=100)
    promo_pct_max: int | None = Field(None, ge=0, le=100)
    promo_cap_max_khr: float | None = Field(None, ge=0, le=1_000_000_000)
    subs_on: bool | None = None
    subs_label: str | None = Field(None, max_length=80)
    subs_unit_value: float | None = Field(None, ge=0, le=1_000_000)
    subs_max: int | None = Field(None, ge=0, le=1_000_000)


class PrivateIn(In):
    goals_text: str | None = Field(None, max_length=4000)
    budget_period: str | None = Field(None, max_length=60)
    budget_cash: float | None = Field(None, ge=0)
    budget_inkind: float | None = Field(None, ge=0)
    used_cash: float | None = Field(None, ge=0)
    used_inkind: float | None = Field(None, ge=0)


class ProductsIn(In):
    labels: list[str] = Field(max_length=50)

    @field_validator("labels")
    @classmethod
    def clean(cls, v):
        out = list(dict.fromkeys(x.strip() for x in v if x.strip()))
        if any(len(x) > 80 for x in out):
            raise ValueError("a product name is limited to 80 characters")
        return out


class BenefitIn(In):
    label: str = Field(min_length=1, max_length=120)
    qty_unit: str | None = Field(None, max_length=30)
    phase: Literal["before", "during", "after"] = "during"
    want: Literal["high", "med", "low"] = "med"


class PlanIn(In):
    plan: str = Field(max_length=30)


FieldType = Literal["text", "number", "date", "yesno", "choice"]


class FieldIn(In):
    label: str = Field(min_length=1, max_length=200)
    type: FieldType
    required: bool = False
    options: list[str] | None = Field(None, max_length=50)
    sort: int = Field(100, ge=0, le=10_000)

    @model_validator(mode="after")
    def choice_needs_options(self):
        if self.type == "choice" and not self.options:
            raise ValueError("a choice field needs at least one option")
        if self.type != "choice":
            self.options = None
        return self


class FieldPatch(In):
    label: str | None = Field(None, min_length=1, max_length=200)
    required: bool | None = None
    options: list[str] | None = Field(None, max_length=50)
    sort: int | None = Field(None, ge=0, le=10_000)
    active: bool | None = None


class SuggestIn(In):
    text: str = Field(min_length=3, max_length=1000)


Kind = Literal["cash", "promo", "subs"]


class AskIn(In):
    amount: float = Field(ge=0, le=1_000_000_000)
    detail: dict[str, Any] = Field(default_factory=dict)  # promo: services, pct, cap, per_user; subs: label, purpose; cash: purpose, note


class BenefitQty(In):
    key: str = Field(pattern=r"^[a-z][a-z0-9_]{0,39}$")
    qty: int = Field(1, ge=1, le=99)


class TierIn(In):
    name: str = Field(min_length=1, max_length=60)
    is_main: bool = False
    asks: dict[Kind, AskIn] = Field(default_factory=dict)
    benefits: list[BenefitQty] = Field(default_factory=list, max_length=60)


class RequestCore(In):
    event_type: str | None = Field(None, max_length=40)
    name: str | None = Field(None, max_length=200)
    date_from: date | None = None
    date_to: date | None = None
    venue: str | None = Field(None, max_length=200)
    guests: int | None = Field(None, ge=0, le=10_000_000)
    last_year_guests: int | None = Field(None, ge=0, le=10_000_000)
    audience: str | None = Field(None, max_length=60)
    age_band: str | None = Field(None, max_length=20)
    description: str | None = Field(None, max_length=5000)
    currency: Literal["KHR", "USD"] | None = None
    org_name: str | None = Field(None, max_length=160)
    contact_name: str | None = Field(None, max_length=120)
    contact_role: str | None = Field(None, max_length=120)
    contact_email: str | None = Field(None, max_length=200)


class RequestCreate(RequestCore):
    sponsor_id: UUID
    tiers: list[TierIn] = Field(default_factory=list, max_length=6)
    custom_fields: dict[str, Any] = Field(default_factory=dict, max_length=60)
    file_ids: list[UUID] = Field(default_factory=list, max_length=20)

    @model_validator(mode="after")
    def one_main(self):
        if self.tiers:
            mains = [t for t in self.tiers if t.is_main]
            if len(mains) > 1:
                raise ValueError("only one tier can be the main one")
            if not mains:
                self.tiers[0].is_main = True
        return self


class TiersIn(In):
    tiers: list[TierIn] = Field(min_length=1, max_length=6)

    @model_validator(mode="after")
    def one_main(self):
        mains = [t for t in self.tiers if t.is_main]
        if len(mains) > 1:
            raise ValueError("only one tier can be the main one")
        if not mains:
            self.tiers[0].is_main = True
        return self


class FieldValuesIn(In):
    values: dict[str, Any] = Field(max_length=60)
    source: Literal["ai", "organizer"] = "organizer"


class TransitionIn(In):
    to: Literal["negotiating", "approving", "declined", "closed"]


class MessageIn(In):
    body: str = Field(min_length=1, max_length=4000)
    file_id: UUID | None = None


class OfferIn(In):
    cash_usd: float = Field(ge=0, le=100_000_000)
    terms: dict[str, Any] = Field(default_factory=dict)


class AgreementIn(In):
    extra: dict[str, Any] = Field(default_factory=dict)


class DeliveryPatch(In):
    qty_done: int | None = Field(None, ge=0, le=1_000_000)
    proof_file_id: UUID | None = None


class ReportIn(In):
    summary: str = Field(min_length=1, max_length=8000)


class FileIn(In):
    storage_path: str = Field(min_length=3, max_length=500)
    kind: Literal["deck", "chat", "report", "agreement", "proof", "other"] = "other"
    mime: str = Field("", max_length=100)
    bytes: int | None = Field(None, ge=0)
    sha256: str | None = Field(None, max_length=64)
    request_id: UUID | None = None


class AttachIn(In):
    request_id: UUID


class AnalyzeIn(In):
    sponsor_id: UUID
    file_id: UUID | None = None
    text: str | None = Field(None, max_length=60000)
    request_id: UUID | None = None

    @model_validator(mode="after")
    def one_source(self):
        if bool(self.file_id) == bool(self.text and self.text.strip()):
            raise ValueError("send either file_id or text")
        return self


class ApplyIn(In):
    request_id: UUID


class CriterionIn(In):
    key: str | None = Field(None, pattern=r"^[a-z][a-z0-9_]{0,39}$")
    name: str = Field(min_length=1, max_length=120)
    description: str = Field("", max_length=1000)
    weight: int = Field(ge=1, le=100)
    levels: dict[int, str] = Field(default_factory=dict)  # rating 0-4 -> what it means

    @field_validator("levels")
    @classmethod
    def levels_ok(cls, v):
        if any(k < 0 or k > 4 for k in v) or any(len(x) > 600 for x in v.values()):
            raise ValueError("levels are ratings 0 to 4, each up to 600 characters")
        return v


class RubricIn(In):
    goals_text: str = Field("", max_length=4000)
    criteria: list[CriterionIn] = Field(min_length=1, max_length=12)

    @model_validator(mode="after")
    def unique_keys(self):
        keys = [c.key for c in self.criteria if c.key]
        if len(keys) != len(set(keys)):
            raise ValueError("criterion keys must be unique")
        return self


class DraftIn(In):
    goals_text: str = Field(min_length=10, max_length=4000)


class ScoreIn(In):
    rubric_id: UUID | None = None
