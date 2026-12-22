"""Verify the caller's Supabase JWT locally (no network call per request) and hand back who they are."""
import uuid
from dataclasses import dataclass
from functools import lru_cache

import anyio
import jwt
from fastapi import HTTPException, Request

from .config import Settings


@dataclass(frozen=True)
class User:
    id: uuid.UUID
    email: str
    token: str  # kept so Storage calls can run as the same user


@lru_cache
def _jwks(url: str) -> jwt.PyJWKClient:
    return jwt.PyJWKClient(f"{url}/auth/v1/.well-known/jwks.json", cache_keys=True, lifespan=600)


def _decode(token: str, s: Settings) -> dict:
    if s.jwt_secret:
        return jwt.decode(token, s.jwt_secret, algorithms=["HS256"], audience="authenticated")
    if not s.supabase_url:
        raise jwt.InvalidTokenError("no JWT secret or Supabase URL configured")
    key = _jwks(s.supabase_url).get_signing_key_from_jwt(token).key  # may fetch the key set once
    return jwt.decode(token, key, algorithms=["ES256", "RS256", "EdDSA"], audience="authenticated")


async def current_user(request: Request) -> User:
    s: Settings = request.app.state.settings
    header = request.headers.get("authorization", "")
    token = header[7:] if header.lower().startswith("bearer ") else ""
    if not token:
        raise HTTPException(401, "sign_in_required", headers={"WWW-Authenticate": "Bearer"})
    try:
        claims = await anyio.to_thread.run_sync(_decode, token, s)  # JWKS lookups block, so keep them off the event loop
        if claims.get("role") != "authenticated":
            raise jwt.InvalidTokenError("not a user token")
        uid = uuid.UUID(str(claims["sub"]))
    except (jwt.PyJWTError, KeyError, ValueError):
        raise HTTPException(401, "invalid_token", headers={"WWW-Authenticate": "Bearer"})
    return User(id=uid, email=str(claims.get("email") or ""), token=token)


async def optional_user(request: Request) -> User | None:
    if not request.headers.get("authorization"):
        return None
    return await current_user(request)
