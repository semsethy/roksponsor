"""Supabase Storage, called with the signed-in user's own token so Storage's policies decide what they may read."""
from urllib.parse import quote

import httpx
from fastapi import HTTPException

from .config import Settings


class Storage:
    def __init__(self, s: Settings, client: httpx.AsyncClient | None = None):
        self.s = s
        self.client = client or httpx.AsyncClient(timeout=httpx.Timeout(60, connect=10))

    def _headers(self, token: str) -> dict:
        return {"authorization": f"Bearer {token}", "apikey": self.s.supabase_anon_key}

    def _need_url(self) -> None:
        if not self.s.supabase_url:
            raise HTTPException(503, "storage_not_configured")

    async def download(self, path: str, token: str, max_bytes: int) -> bytes:
        """Fetch an object, stopping as soon as it is over the size limit instead of after it is all in memory."""
        self._need_url()
        url = f"{self.s.supabase_url}/storage/v1/object/authenticated/files/{quote(path)}"
        async with self.client.stream("GET", url, headers=self._headers(token)) as r:
            if r.status_code in (400, 401, 403, 404):
                raise HTTPException(404, "file_not_found")
            if r.status_code != 200:
                raise HTTPException(502, "storage_error")
            if int(r.headers.get("content-length") or 0) > max_bytes:
                raise HTTPException(413, "file_too_large")
            buf = bytearray()
            async for chunk in r.aiter_bytes():
                buf += chunk
                if len(buf) > max_bytes:
                    raise HTTPException(413, "file_too_large")
        return bytes(buf)

    async def sign(self, path: str, token: str, expires: int = 300) -> str:
        self._need_url()
        r = await self.client.post(f"{self.s.supabase_url}/storage/v1/object/sign/files/{quote(path)}",
                                   headers=self._headers(token), json={"expiresIn": expires})
        if r.status_code != 200:
            raise HTTPException(404, "file_not_found")
        return f"{self.s.supabase_url}/storage/v1{r.json()['signedURL']}"

    async def close(self) -> None:
        await self.client.aclose()
