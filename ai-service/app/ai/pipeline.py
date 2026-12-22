"""The /analyze graph: validate -> (stop) or extract -> check missing.
The form comes from the database rows (`fields`), so adding a field needs no code change. Only validate and extract call a model;
missing-field detection, quote checking and typing are plain code."""
from datetime import date
from typing import Any, Literal, Optional, TypedDict

from langchain_core.runnables import RunnableConfig
from langgraph.graph import END, START, StateGraph
from pydantic import BaseModel, Field, ValidationError, create_model

from ..forms import missing_fields
from .scoring import verify_quote
from .llm import AiError

TYPES = {"text": str, "number": float, "date": date, "yesno": bool}


class Check(BaseModel):
    is_event_proposal: bool
    reason: str = Field(description="One short sentence for the organizer", max_length=300)


class State(TypedDict, total=False):
    text: str
    pdf: bytes
    pages: list          # [(page number, text)] used only to check quotes; empty for a scanned PDF
    fields: list         # form definitions: [{key, label, type, options, required}]
    valid: bool
    reason: str
    values: dict         # key -> clean value
    evidence: dict       # key -> {page, quote, verified}
    dropped: list        # keys whose value was thrown away because its quote is not in the document
    missing: list        # [{key, label}]


def extract_model(fields: list[dict]) -> type[BaseModel]:
    """A model with one {value, page, quote} slot per field, built from the database rows."""
    slots = {}
    for f in fields:
        t = Literal[tuple(f["options"])] if f["type"] == "choice" else TYPES[f["type"]]
        item = create_model(f"Slot_{f['key']}",
                            value=(Optional[t], Field(None, description=f["label"])),
                            page=(Optional[int], Field(None, description="page number where the value is stated")),
                            quote=(Optional[str], Field(None, description="the exact words in the document that state the value")))
        slots[f["key"]] = (Optional[item], Field(None, description=f["label"]))
    return create_model("Extracted", **slots)


def _json(v: Any) -> Any:
    return v.isoformat() if isinstance(v, date) else v


async def validate(state: State, config: RunnableConfig):
    llm = config["configurable"]["llm"]
    out = await llm.call("validate", Check,
                         "Is this a description of an event that is looking for sponsorship (a sponsorship proposal, deck or request)? "
                         "A shopping list, an assignment, a CV or a menu is not.",
                         text=state.get("text", ""), pdf=state.get("pdf", b""), tier="quick")
    return {"valid": out.is_event_proposal, "reason": out.reason}


async def extract(state: State, config: RunnableConfig):
    llm = config["configurable"]["llm"]
    fields = state["fields"]
    Model = extract_model(fields)
    out = await llm.call("extract", Model,
                         "Fill in the form from the document. For each field give the value, the page and the exact words that state it. "
                         "Leave a field empty if the document does not say. Dates are YYYY-MM-DD. Distinguish the sponsorship amount asked "
                         "of this sponsor from the total event budget.",
                         text=state.get("text", ""), pdf=state.get("pdf", b""))
    source = "\n".join(t for _, t in state.get("pages") or [])
    values, evidence, dropped = {}, {}, []
    for f in fields:
        slot = getattr(out, f["key"], None)
        if slot is None or slot.value is None or (isinstance(slot.value, str) and not slot.value.strip()):
            continue
        quote = (slot.quote or "")[:300]
        verified = verify_quote(quote, source) if quote else (None if not source else False)
        # never invent a number or a date: if there is a text to check and the model's own quote is not in it, drop the value
        if verified is False and f["type"] in ("number", "date"):
            dropped.append(f["key"])
            evidence[f["key"]] = {"page": slot.page, "quote": quote, "verified": False, "dropped": True}
            continue
        values[f["key"]] = _json(slot.value)
        evidence[f["key"]] = {"page": slot.page, "quote": quote, "verified": verified}
    return {"values": values, "evidence": evidence, "dropped": dropped}


def check_missing(state: State):  # plain code: no model is needed to notice an empty field
    return {"missing": missing_fields(state["fields"], state["values"])}


def build():
    g = StateGraph(State)
    g.add_node("validate", validate)
    g.add_node("extract", extract)
    g.add_node("check_missing", check_missing)
    g.add_edge(START, "validate")
    g.add_conditional_edges("validate", lambda s: "extract" if s["valid"] else END, ["extract", END])
    g.add_edge("extract", "check_missing")
    g.add_edge("check_missing", END)
    return g.compile()


ANALYZE = build()

__all__ = ["ANALYZE", "Check", "extract_model", "AiError", "ValidationError"]
