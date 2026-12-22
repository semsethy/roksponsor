"""Postgres access. Every transaction runs as the signed-in user: the claims are set and the role is switched to rs_app,
so row-level security applies to every query. A pooled connection is never held while waiting for a model."""
import json
from contextlib import asynccontextmanager

import asyncpg
from fastapi import Depends, HTTPException, Request

from .auth import User, current_user, optional_user
from .config import Settings

# SQLSTATEs raised by the checked functions in schema.sql -> HTTP status
RS_STATUS = {"RS401": 401, "RS402": 402, "RS403": 403, "RS404": 404, "RS409": 409, "RS422": 422, "RS429": 429}
PG_STATUS = {
    "42501": (403, "forbidden"),            # no privilege, or a row-level security check failed
    "23505": (409, "already_exists"),
    "23503": (422, "bad_reference"),
    "23502": (422, "missing_value"),
    "23514": (422, "invalid_value"),
    "22P02": (422, "invalid_value"), "22003": (422, "invalid_value"), "22007": (422, "invalid_value"),
    "22008": (422, "invalid_value"), "22001": (422, "value_too_long"), "22023": (422, "invalid_value"),
}


def http_error(e: asyncpg.PostgresError) -> tuple[int, dict]:
    code = getattr(e, "sqlstate", "") or ""
    if code in RS_STATUS:
        return RS_STATUS[code], {"error": e.message, **({"detail": e.detail} if e.detail else {})}
    if code in PG_STATUS:
        status, name = PG_STATUS[code]
        return status, {"error": name, "constraint": getattr(e, "constraint_name", None)}
    return 500, {"error": "database_error"}  # never leak SQL text to a client


async def _init(conn: asyncpg.Connection) -> None:
    for t in ("json", "jsonb"):
        await conn.set_type_codec(t, encoder=json.dumps, decoder=json.loads, schema="pg_catalog")


class Db:
    def __init__(self, s: Settings):
        self.s = s
        self.pool: asyncpg.Pool | None = None

    async def start(self) -> None:
        self.pool = await asyncpg.create_pool(
            self.s.database_url, min_size=self.s.db_pool_min, max_size=self.s.db_pool_max,
            statement_cache_size=self.s.db_statement_cache, init=_init, command_timeout=30)

    async def stop(self) -> None:
        if self.pool:
            await self.pool.close()

    @asynccontextmanager
    async def session(self, user: User | None):
        """One transaction as `user` (or as a signed-out visitor when None)."""
        claims = json.dumps({"sub": str(user.id), "role": "authenticated", "email": user.email}) if user else "{}"
        async with self.pool.acquire() as conn:
            async with conn.transaction():
                await conn.execute("select set_config('request.jwt.claims', $1, true), set_config('role', 'rs_app', true)", claims)
                yield conn


class Ctx:
    """What a route gets: the caller and a way to open a transaction as them."""
    def __init__(self, request: Request, user: User | None):
        self.request, self.user, self.db = request, user, request.app.state.db
        self.settings: Settings = request.app.state.settings

    def tx(self):
        return self.db.session(self.user)


async def ctx_user(request: Request, user: User = Depends(current_user)) -> Ctx:
    return Ctx(request, user)


async def ctx_public(request: Request, user: User | None = Depends(optional_user)) -> Ctx:
    return Ctx(request, user)


def need(row, what: str = "not_found"):
    if row is None:
        raise HTTPException(404, what)
    return row


async def set_cols(db: asyncpg.Connection, table: str, data: dict, where: str, *args) -> str:
    """UPDATE the given columns. Table and `where` are written in code; column names come from our own models (extra keys are forbidden)
    and are checked again here. Values always go through placeholders."""
    if not data:
        return "UPDATE 0"
    assert all(k.isidentifier() for k in data), "bad column name"
    n = len(args)
    sets = ", ".join(f"{k} = ${n + i}" for i, k in enumerate(data, 1))
    return await db.execute(f"update {table} set {sets} where {where}", *args, *data.values())
