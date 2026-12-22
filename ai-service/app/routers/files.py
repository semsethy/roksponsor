"""The browser uploads straight to Supabase Storage, then registers the file here. A registered file records who owns it and
which request it belongs to, and the Storage read policy (db/storage_policies.sql) uses that, so a file is readable only by its
owner and the two sides of its request."""
import uuid

from fastapi import APIRouter, Depends, HTTPException

from ..db import Ctx, ctx_user, need
from ..models import AttachIn, FileIn

router = APIRouter(prefix="/files", tags=["files"])
COLS = "id, owner_id, request_id, storage_path, kind, mime, bytes, sha256, created_at"


@router.post("", status_code=201)
async def register(body: FileIn, c: Ctx = Depends(ctx_user)):
    if not body.storage_path.startswith(f"{c.user.id}/") or ".." in body.storage_path:
        raise HTTPException(403, "not_your_folder")  # paths look like <user id>/<folder>/<time>/<name>
    async with c.tx() as db:
        return await db.fetchval(
            f"""with f as (insert into rs.files (request_id, storage_path, kind, mime, bytes, sha256) values ($1, $2, $3, $4, $5, $6)
                returning {COLS}) select to_jsonb(f) from f""",
            body.request_id, body.storage_path, body.kind, body.mime, body.bytes, body.sha256)


@router.get("")
async def list_files(request_id: uuid.UUID | None = None, c: Ctx = Depends(ctx_user)):
    async with c.tx() as db:
        return await db.fetchval(f"select coalesce(jsonb_agg(to_jsonb(f) order by f.created_at desc), '[]'::jsonb) from (select {COLS} from rs.files where ($1::uuid is null or request_id = $1) limit 200) f", request_id)


@router.get("/{file_id}")
async def get_file(file_id: uuid.UUID, c: Ctx = Depends(ctx_user)):
    async with c.tx() as db:
        return need(await db.fetchval(f"select to_jsonb(f) from (select {COLS} from rs.files where id = $1) f", file_id))


@router.get("/{file_id}/url")
async def file_url(file_id: uuid.UUID, c: Ctx = Depends(ctx_user)):
    """A short-lived download link, made by Storage as the signed-in user."""
    async with c.tx() as db:
        path = need(await db.fetchval("select storage_path from rs.files where id = $1", file_id))
    return {"url": await c.request.app.state.storage.sign(path, c.user.token)}


@router.post("/{file_id}/attach")
async def attach(file_id: uuid.UUID, body: AttachIn, c: Ctx = Depends(ctx_user)):
    async with c.tx() as db:
        n = await db.fetchval("with u as (update rs.files set request_id = $2 where id = $1 and owner_id = rs.uid() returning 1) select count(*) from u", file_id, body.request_id)
        if n != 1:
            raise HTTPException(404, "file_not_found")
        return await db.fetchval(f"select to_jsonb(f) from (select {COLS} from rs.files where id = $1) f", file_id)


@router.delete("/{file_id}", status_code=204)
async def delete_file(file_id: uuid.UUID, c: Ctx = Depends(ctx_user)):
    async with c.tx() as db:
        if await db.execute("delete from rs.files where id = $1 and owner_id = rs.uid()", file_id) == "DELETE 0":
            raise HTTPException(404, "file_not_found")
