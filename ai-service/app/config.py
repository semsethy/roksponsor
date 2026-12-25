"""Settings, read once from the environment. Nothing secret has a default."""
import os
from dataclasses import dataclass
from datetime import date, datetime
from functools import lru_cache
from zoneinfo import ZoneInfo


def _list(v: str) -> list[str]:
    return [x.strip() for x in v.split(",") if x.strip()]


@dataclass(frozen=True)
class Settings:
    database_url: str            # logs in as rs_api, a role that can only become rs_app (no admin or service key)
    db_pool_min: int
    db_pool_max: int
    db_statement_cache: int      # 0 behind a transaction pooler (Supabase port 6543), 100+ on a direct connection
    jwt_secret: str              # Supabase legacy HS256 secret; empty means "verify with the project's JWKS"
    supabase_url: str            # used for JWKS and Storage
    supabase_anon_key: str
    app_origins: list[str]
    ai_backend: str              # "gemini", "ollama" (local model) or "fake" (fake is for tests and load tests only)
    gemini_model: str
    gemini_model_quick: str
    gemini_base_url: str
    ollama_url: str
    ollama_model: str
    ollama_model_quick: str
    ollama_num_ctx: int          # Ollama's own default (4096) silently cuts long documents
    ollama_timeout: float
    # USD per million tokens, by tier: ESTIMATES, check them against your Gemini bill
    price_quick_in: float
    price_quick_out: float
    price_smart_in: float
    price_smart_out: float
    max_pdf_bytes: int
    max_text_chars: int
    timezone: str

    def today(self) -> date:
        # calendar math in the platform's own time zone, never the server's (CLAUDE.md rule 12)
        return datetime.now(ZoneInfo(self.timezone)).date()


@lru_cache
def get_settings() -> Settings:
    e = os.environ.get
    return Settings(
        database_url=e("DATABASE_URL", ""),
        db_pool_min=int(e("DB_POOL_MIN", "2")),
        db_pool_max=int(e("DB_POOL_MAX", "20")),
        db_statement_cache=int(e("DB_STATEMENT_CACHE", "0")),
        jwt_secret=e("SUPABASE_JWT_SECRET", ""),
        supabase_url=e("SUPABASE_URL", "").rstrip("/"),
        supabase_anon_key=e("SUPABASE_ANON_KEY", ""),
        app_origins=_list(e("APP_ORIGIN", "http://localhost:3000")),
        ai_backend=e("AI_BACKEND", "gemini"),
        gemini_model=e("GEMINI_MODEL", "gemini-3.5-flash"),
        gemini_model_quick=e("GEMINI_MODEL_QUICK", "gemini-3.5-flash-lite"),
        gemini_base_url=e("GEMINI_BASE_URL", ""),
        ollama_url=e("OLLAMA_URL", "http://localhost:11434").rstrip("/"),
        ollama_model=e("OLLAMA_MODEL", "granite3.3:8b"),
        ollama_model_quick=e("OLLAMA_MODEL_QUICK", e("OLLAMA_MODEL", "granite3.3:8b")),
        ollama_num_ctx=int(e("OLLAMA_NUM_CTX", "16384")),
        ollama_timeout=float(e("OLLAMA_TIMEOUT", "300")),
        price_quick_in=float(e("AI_PRICE_QUICK_IN", "0.30")),
        price_quick_out=float(e("AI_PRICE_QUICK_OUT", "2.50")),
        price_smart_in=float(e("AI_PRICE_SMART_IN", "1.50")),
        price_smart_out=float(e("AI_PRICE_SMART_OUT", "7.50")),
        max_pdf_bytes=int(e("MAX_PDF_BYTES", str(15 * 1024 * 1024))),
        max_text_chars=int(e("MAX_TEXT_CHARS", "60000")),
        timezone=e("APP_TIMEZONE", "Asia/Phnom_Penh"),
    )
