"""RokSponsor API service (FastAPI). Runs beside, not inside, the Node functions in ../api.
Run: uvicorn app.main:create_app --factory --port 8000   (see README.md for the environment)"""
import logging
from contextlib import asynccontextmanager

import asyncpg
from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .ai.fake import FakeLLM
from .ai.llm import AiError, GeminiLLM
from .config import Settings, get_settings
from .db import Db, http_error
from .routers import ai_routes, deal, fields, files, me, requests, sponsors
from .storage import Storage

log = logging.getLogger("roksponsor")


def create_app(settings: Settings | None = None, llm=None, storage: Storage | None = None) -> FastAPI:
    s = settings or get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        if not s.database_url:
            raise RuntimeError("DATABASE_URL is not set")
        app.state.settings = s
        app.state.db = Db(s)
        await app.state.db.start()
        app.state.llm = llm or (FakeLLM() if s.ai_backend == "fake" else GeminiLLM(s))
        app.state.storage = storage or Storage(s)
        yield
        await app.state.storage.close()
        await app.state.db.stop()

    app = FastAPI(title="RokSponsor API", version="2.0", lifespan=lifespan)
    app.add_middleware(CORSMiddleware, allow_origins=s.app_origins, allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
                       allow_headers=["authorization", "content-type"], max_age=600)

    @app.exception_handler(asyncpg.PostgresError)
    async def pg_error(request: Request, e: asyncpg.PostgresError):
        status, body = http_error(e)
        if status == 500:
            log.error("database error %s on %s", getattr(e, "sqlstate", "?"), request.url.path)  # no SQL text and no user data in the log
        return JSONResponse(body, status_code=status)

    @app.exception_handler(AiError)
    async def ai_error(request: Request, e: AiError):
        log.warning("model error %s on %s: %r", e.code, request.url.path, e.__cause__)
        return JSONResponse({"error": "ai_error", "detail": e.code}, status_code=502)

    @app.exception_handler(HTTPException)
    async def http_exc(request: Request, e: HTTPException):
        body = e.detail if isinstance(e.detail, dict) else {"error": e.detail}
        return JSONResponse(body, status_code=e.status_code, headers=e.headers)

    @app.exception_handler(RequestValidationError)
    async def invalid(request: Request, e: RequestValidationError):
        # report where and what, never echo the submitted value back
        return JSONResponse({"error": "invalid_request", "detail": [{"at": ".".join(str(x) for x in er["loc"][1:]), "why": er["msg"]} for er in e.errors()]}, status_code=422)

    @app.get("/health", tags=["ops"])
    async def health(request: Request):
        async with request.app.state.db.session(None) as c:
            await c.fetchval("select 1")
        return {"ok": True}

    for r in (me.router, sponsors.router, fields.router, requests.router, deal.router, files.router, ai_routes.router):
        app.include_router(r)
    return app


# run with:  uvicorn app.main:create_app --factory --port 8000
# (there is no module-level `app`, so importing this file never needs a database)
