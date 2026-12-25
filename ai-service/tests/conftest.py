"""Test setup. Starts its own throwaway Postgres on a free port (never touches any other database), applies the stub Supabase pieces,
the schema and the seed, and gives tests two ways in: direct SQL as a given user (to attack the rules) and the real HTTP API."""
import asyncio
import json
import os
import shutil
import socket
import subprocess
import tempfile
import time
import uuid
from dataclasses import dataclass
from pathlib import Path

import asyncpg
import httpx
import jwt
import pytest
from fastapi.testclient import TestClient

from app.ai.llm import make_llm
from app.config import Settings
from app.main import create_app
from app.storage import Storage

ROOT = Path(__file__).resolve().parents[1]
SECRET = "test-secret-test-secret-test-secret-123456"
LOOP = asyncio.new_event_loop()


def run(coro):
    return LOOP.run_until_complete(coro)


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def make_pdf(lines: list[str]) -> bytes:
    """A real one-page PDF with a text layer, so the PDF path (storage, pypdf, quote checks) is tested end to end."""
    esc = lambda t: t.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
    content = "BT /F1 12 Tf 50 750 Td 16 TL " + " ".join(f"({esc(t)}) Tj T*" for t in lines) + " ET"
    objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
            f"<< /Length {len(content)} >>\nstream\n{content}\nendstream", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]
    out, offs = b"%PDF-1.4\n", []
    for i, o in enumerate(objs, 1):
        offs.append(len(out))
        out += f"{i} 0 obj\n{o}\nendobj\n".encode()
    x = len(out)
    out += f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode() + b"".join(f"{o:010d} 00000 n \n".encode() for o in offs)
    return out + f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{x}\n%%EOF\n".encode()


@dataclass
class U:
    id: uuid.UUID
    token: str
    role: str

    @property
    def h(self) -> dict:
        return {"authorization": f"Bearer {self.token}"}


class Pg:
    def __init__(self, port: int):
        self.port = port
        self.admin_dsn = f"postgresql://postgres@127.0.0.1:{port}/rstest"
        self.app_dsn = f"postgresql://rs_api@127.0.0.1:{port}/rstest"

    def admin(self, sql: str, *args):
        async def go():
            c = await asyncpg.connect(self.admin_dsn)
            try:
                return await c.fetch(sql, *args)
            finally:
                await c.close()
        return run(go())

    def run_as(self, user: "U | uuid.UUID | None", fn, commit: bool = False):
        """Open a connection as the app's login role, become rs_app with this user's claims, run `fn(conn)`. Rolled back unless commit=True."""
        uid = getattr(user, "id", user)

        class _Rollback(Exception):
            pass

        async def go():
            c = await asyncpg.connect(self.app_dsn)
            try:
                claims = json.dumps({"sub": str(uid), "role": "authenticated"}) if uid else "{}"
                try:
                    async with c.transaction():
                        await c.execute("select set_config('request.jwt.claims', $1, true), set_config('role', 'rs_app', true)", claims)
                        r = await fn(c)
                        if not commit:
                            raise _Rollback()
                        return r
                except _Rollback:
                    return r
            finally:
                await c.close()
        return run(go())

    def q(self, user, sql: str, *args, commit: bool = False):
        async def fn(c):
            return await c.fetch(sql, *args)
        return self.run_as(user, fn, commit)


@pytest.fixture(scope="session")
def pg():
    base = tempfile.mkdtemp(prefix="rs-pg-")
    port = _free_port()
    subprocess.run(["initdb", "-D", base, "-U", "postgres", "--auth=trust", "-E", "UTF8", "--locale=C"], check=True, capture_output=True)
    subprocess.run(["pg_ctl", "-D", base, "-l", f"{base}/log", "-w", "-o",
                    f"-p {port} -c listen_addresses=127.0.0.1 -c unix_socket_directories='' -c max_connections=200", "start"], check=True, capture_output=True)
    p = Pg(port)
    try:
        async def setup():
            c = await asyncpg.connect(f"postgresql://postgres@127.0.0.1:{port}/postgres")
            await c.execute("create database rstest")
            await c.close()
            c = await asyncpg.connect(p.admin_dsn)
            for f in ("stub_supabase.sql", "schema.sql", "seed.sql"):
                await c.execute((ROOT / "db" / f).read_text())
            await c.close()
        run(setup())
        yield p
    finally:
        subprocess.run(["pg_ctl", "-D", base, "-m", "immediate", "stop"], capture_output=True)
        shutil.rmtree(base, ignore_errors=True)


def settings_for(pg: Pg, **over) -> Settings:
    base = dict(database_url=pg.app_dsn, db_pool_min=1, db_pool_max=12, db_statement_cache=100, jwt_secret=SECRET,
                supabase_url="http://storage.test", supabase_anon_key="anon", app_origins=["http://localhost:3000"], ai_backend="fake",
                gemini_model="m", gemini_model_quick="mq", gemini_base_url="", ollama_url="http://localhost:11434", ollama_model="granite3.3:8b", ollama_model_quick="granite3.3:8b",
                ollama_num_ctx=16384, ollama_timeout=300.0, price_quick_in=0.3, price_quick_out=2.5,
                price_smart_in=1.5, price_smart_out=7.5, max_pdf_bytes=2_000_000, max_text_chars=60000, timezone="Asia/Phnom_Penh")
    base.update(over)
    return Settings(**base)


class FakeStorage:
    """Stands in for Supabase Storage over a mock HTTP transport, and records what the service asked for."""
    def __init__(self):
        self.files: dict[str, bytes] = {}
        self.calls: list[tuple[str, str]] = []

    def handler(self, req: httpx.Request) -> httpx.Response:
        self.calls.append((req.url.path, req.headers.get("authorization", "")))
        path = req.url.path.split("/files/", 1)[-1]
        from urllib.parse import unquote
        path = unquote(path)
        if "/object/sign/" in req.url.path:
            return httpx.Response(200, json={"signedURL": f"/object/sign/files/{path}?token=t"}) if path in self.files else httpx.Response(404)
        if path in self.files:
            return httpx.Response(200, content=self.files[path], headers={"content-type": "application/pdf"})
        return httpx.Response(404)


@pytest.fixture(scope="session")
def storage():
    return FakeStorage()


@pytest.fixture(scope="session")
def client(pg, storage):
    s = settings_for(pg, ai_backend=os.environ.get("TEST_BACKEND", "fake"))  # TEST_BACKEND=ollama runs the AI routes against the real local model
    st = Storage(s, httpx.AsyncClient(transport=httpx.MockTransport(storage.handler)))
    with TestClient(create_app(s, llm=make_llm(s), storage=st)) as c:
        c.settings = s
        yield c


def _token(uid: uuid.UUID, role: str = "authenticated", exp: int = 3600, secret: str = SECRET, aud: str = "authenticated") -> str:
    return jwt.encode({"sub": str(uid), "role": role, "aud": aud, "exp": int(time.time()) + exp, "email": f"{uid}@t.test"}, secret, algorithm="HS256")


@pytest.fixture(scope="session")
def mkuser(pg):
    def make(role: str = "organizer", org: str = "Test Org") -> U:
        uid = uuid.uuid4()
        pg.admin("insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3::jsonb)", uid, f"{uid}@t.test",
                 json.dumps({"role": role, "name": f"{role} {uid.hex[:4]}", "org_name": org}))
        return U(uid, _token(uid), role)
    return make


@pytest.fixture(scope="session")
def make_sponsor(pg, mkuser):
    """A published sponsor with typical rules: cash up to $5,000, 500+ guests, 30 days notice."""
    def make(name: str = "Grab", **rules) -> tuple[U, uuid.UUID]:
        u = mkuser("sponsor", name)
        sid = pg.admin("select id from rs.sponsors where owner_id = $1", u.id)[0]["id"]
        pg.admin("update rs.sponsors set title = 'Back student events', description = 'We back youth and tech events.', cities = 'Phnom Penh', published = true where id = $1", sid)
        r = dict(min_guests=500, min_notice_days=30, max_per_guest=10, cash_on=True, cash_max=5000, promo_on=True, promo_pct_min=10, promo_pct_max=50, promo_cap_max_khr=8000)
        r.update(rules)
        pg.admin(f"update rs.sponsor_rules set {', '.join(f'{k} = ${i}' for i, k in enumerate(r, 2))} where sponsor_id = $1", sid, *r.values())
        pg.admin("insert into rs.sponsor_products (sponsor_id, label) values ($1, 'Rides')", sid)
        return u, sid
    return make


@pytest.fixture
def sponsor(make_sponsor):
    return make_sponsor()


@pytest.fixture
def org(mkuser):
    return mkuser("organizer", "ITC Club")


def future(days: int) -> str:
    from datetime import date, timedelta
    return (date.today() + timedelta(days=days)).isoformat()


def proposal(sponsor_id, **over) -> dict:
    body = {"sponsor_id": str(sponsor_id), "event_type": "university_event", "name": "ITC Tech Festival 2027", "date_from": future(90), "venue": "Institute of Technology of Cambodia",
            "guests": 2000, "audience": "Students", "age_band": "18–24", "description": "A university technology festival with talks and workshops.",
            "tiers": [{"name": "Main", "is_main": True, "asks": {"cash": {"amount": 3500}}, "benefits": [{"key": "backdrop"}, {"key": "xstand", "qty": 2}]}]}
    body.update(over)
    return body
