"""Talking to the model. One small interface so tests and load tests can swap in a fake, and a metering wrapper so every
call is counted, capped and priced in the database before and after it runs."""
import base64
import re
from dataclasses import dataclass
from typing import Protocol

import httpx
from pydantic import BaseModel

from ..config import Settings
from ..db import Db
from .docs import pdf_pages
from .prompts import GUARD, PROMPT_VERSION


class AiError(Exception):
    """The model failed or returned something unusable. Becomes HTTP 502 `ai_error`; the details stay in the logs."""

    def __init__(self, code: str = "ai_error"):
        super().__init__(code)
        self.code = code


@dataclass
class Usage:
    tokens_in: int = 0
    tokens_out: int = 0


class LLM(Protocol):
    def model_name(self, tier: str) -> str: ...
    async def structured(self, schema: type[BaseModel], instruction: str, *, text: str = "", pdf: bytes = b"", tier: str = "smart") -> tuple[BaseModel, Usage]: ...


def wrap_document(text: str, limit: int) -> str:
    """Put a document in a delimited block. A document can't close the block early, so it can't talk its way out of being data."""
    body = re.sub(r"</?\s*document\s*>", "[tag removed]", text.replace("\x00", ""), flags=re.I)[:limit]
    return f"<document>\n{body}\n</document>"


def cost_usd(s: Settings, tier: str, u: Usage) -> float:
    if s.ai_backend == "ollama":
        return 0.0  # a local model costs no dollars; the per-minute cap still applies
    pin, pout = (s.price_quick_in, s.price_quick_out) if tier == "quick" else (s.price_smart_in, s.price_smart_out)
    return (u.tokens_in * pin + u.tokens_out * pout) / 1_000_000


class GeminiLLM:
    """Gemini through LangChain. `with_structured_output(..., method="json_schema")` makes the model return the schema's shape."""

    def __init__(self, s: Settings):
        self.s = s
        self._cache: dict[str, object] = {}

    def model_name(self, tier: str) -> str:
        return self.s.gemini_model_quick if tier == "quick" else self.s.gemini_model

    def _model(self, name: str):
        if name not in self._cache:
            from langchain_google_genai import ChatGoogleGenerativeAI  # imported late so tests and load tests don't need the SDK
            kw = {"base_url": self.s.gemini_base_url} if self.s.gemini_base_url else {}
            self._cache[name] = ChatGoogleGenerativeAI(model=name, max_retries=2, timeout=90, **kw)
        return self._cache[name]

    async def structured(self, schema, instruction, *, text="", pdf=b"", tier="smart"):
        from langchain_core.messages import HumanMessage, SystemMessage
        doc = ({"type": "file", "base64": base64.b64encode(pdf).decode(), "mime_type": "application/pdf"} if pdf
               else {"type": "text", "text": wrap_document(text, self.s.max_text_chars)})
        msgs = [SystemMessage(GUARD), HumanMessage(content=[{"type": "text", "text": instruction}, doc])]
        name = self.model_name(tier)
        try:
            res = await self._model(name).with_structured_output(schema, method="json_schema", include_raw=True).ainvoke(msgs)
        except Exception as e:  # the SDK raises many types; one clean error goes up, the cause stays chained for the logs
            raise AiError("ai_error") from e
        if res.get("parsed") is None:
            raise AiError("bad_model_output") from res.get("parsing_error")
        meta = getattr(res.get("raw"), "usage_metadata", None) or {}
        return res["parsed"], Usage(int(meta.get("input_tokens", 0)), int(meta.get("output_tokens", 0)))


class OllamaLLM:
    """A local model through Ollama's HTTP API: no SDK, no key. Same interface as GeminiLLM.
    The schema goes in Ollama's `format` field, so the reply must match it. The model is text-only, so a PDF is read with pypdf first
    and a scanned PDF (no text layer) is refused: use Gemini for those."""

    def __init__(self, s: Settings, transport: httpx.AsyncBaseTransport | None = None):
        self.s, self.transport = s, transport

    def model_name(self, tier: str) -> str:
        return "ollama:" + (self.s.ollama_model_quick if tier == "quick" else self.s.ollama_model)

    async def structured(self, schema, instruction, *, text="", pdf=b"", tier="smart"):
        if pdf:
            pages = await pdf_pages(pdf)
            text = "\n\n".join(t for _, t in pages if t)  # no page markers: a small model copies them as "quotes"; code finds the page later
            if not text:
                raise AiError("scanned_pdf_needs_gemini")
        body = {"model": self.model_name(tier).removeprefix("ollama:"), "stream": False, "format": schema.model_json_schema(),
                "options": {"temperature": 0, "num_ctx": self.s.ollama_num_ctx, "num_predict": 4096},  # num_predict: a model that loops stops here, not at the timeout
                "messages": [{"role": "system", "content": GUARD},
                             {"role": "user", "content": f"{instruction}\n\n{wrap_document(text, self.s.max_text_chars)}"}]}
        try:
            async with httpx.AsyncClient(base_url=self.s.ollama_url, timeout=self.s.ollama_timeout, transport=self.transport) as http:
                r = await http.post("/api/chat", json=body)
            r.raise_for_status()
            res = r.json()
        except httpx.ConnectError as e:
            raise AiError("ollama_unreachable") from e
        except (httpx.HTTPError, ValueError) as e:
            raise AiError("ai_error") from e
        u = Usage(int(res.get("prompt_eval_count") or 0), int(res.get("eval_count") or 0))
        if u.tokens_in >= self.s.ollama_num_ctx - 8:  # Ollama drops the start of an over-long prompt without saying so
            raise AiError("document_too_long")
        try:
            return schema.model_validate_json((res.get("message") or {}).get("content", "")), u
        except ValueError as e:  # pydantic's ValidationError is a ValueError
            raise AiError("bad_model_output") from e


def make_llm(s: Settings) -> LLM:
    """The one place the backend is chosen: AI_BACKEND=gemini | ollama | fake."""
    if s.ai_backend == "gemini":
        return GeminiLLM(s)
    if s.ai_backend == "ollama":
        return OllamaLLM(s)
    if s.ai_backend == "fake":
        from .fake import FakeLLM  # late: fake imports this module
        return FakeLLM()
    raise RuntimeError(f"AI_BACKEND must be gemini, ollama or fake, not {s.ai_backend!r}")


class Metered:
    """Wraps an LLM for one signed-in user. Each call: reserve a run in the database (this is where rate limits and the daily
    budget are enforced), call the model with no connection held, then record tokens and cost."""

    def __init__(self, llm: LLM, db: Db, user, s: Settings, subject=None):
        self.llm, self.db, self.user, self.s, self.subject = llm, db, user, s, subject

    async def call(self, kind: str, schema, instruction, *, text="", pdf=b"", tier="smart") -> BaseModel:
        async with self.db.session(self.user) as c:
            run = await c.fetchval("select rs.begin_ai_run($1, $2, $3)", kind, self.llm.model_name(tier), PROMPT_VERSION)  # raises RS429 when over a limit
        try:
            out, usage = await self.llm.structured(schema, instruction, text=text, pdf=pdf, tier=tier)
        except BaseException as e:
            await self._finish(run, Usage(), 0.0, False, getattr(e, "code", type(e).__name__))
            raise
        await self._finish(run, usage, cost_usd(self.s, tier, usage), True, None)
        return out

    async def _finish(self, run, u: Usage, cost: float, ok: bool, err: str | None):
        async with self.db.session(self.user) as c:
            await c.execute("select rs.finish_ai_run($1, $2, $3, $4, $5, $6, $7)", run, u.tokens_in, u.tokens_out, cost, ok, err, self.subject)
