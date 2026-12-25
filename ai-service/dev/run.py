"""Local API for testing with Bruno: a throwaway Postgres plus the API, in one command. No web page.
    .venv/bin/python dev/run.py [--backend ollama|gemini|fake] [--port 8000]
Needs initdb/pg_ctl on PATH. The database is deleted on exit (Ctrl+C). The organizer and sponsor below are created on every start with
fixed ids and fixed tokens, so one Bruno environment keeps working. The tokens are signed with a throwaway secret that only this script knows.
LOCAL USE ONLY: the secret is public in this file and POST /dev/backend has no login, so never run this on a server."""
import argparse
import asyncio
import json
import os
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import uuid
from dataclasses import replace
from pathlib import Path

import asyncpg
import jwt
import uvicorn
from fastapi import Request

ROOT = Path(__file__).parent.parent
sys.path.insert(0, str(ROOT))
SECRET = "dev-secret-dev-secret-dev-secret-123456"
SPONSOR_ID = uuid.UUID("00000000-0000-4000-8000-000000000003")  # fixed so Bruno needs no setup request to learn it
USERS = {"organizer": uuid.UUID("00000000-0000-4000-8000-000000000001"), "sponsor": uuid.UUID("00000000-0000-4000-8000-000000000002")}
TOKENS = {r: jwt.encode({"sub": str(u), "role": "authenticated", "aud": "authenticated", "exp": 4102444800, "email": f"{r}@dev.test"}, SECRET, algorithm="HS256") for r, u in USERS.items()}


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


async def setup(port: int):
    c = await asyncpg.connect(f"postgresql://postgres@127.0.0.1:{port}/postgres")
    await c.execute("create database rsdev")
    await c.close()
    c = await asyncpg.connect(f"postgresql://postgres@127.0.0.1:{port}/rsdev")
    for f in ("stub_supabase.sql", "schema.sql", "seed.sql"):
        await c.execute((ROOT / "db" / f).read_text())
    await c.execute(f"alter table rs.sponsors alter column id set default '{SPONSOR_ID}'")  # only for the one sponsor row made below
    for role, name in (("organizer", "ITC Club"), ("sponsor", "Demo Sponsor")):
        await c.execute("insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3::jsonb)", USERS[role], f"{role}@dev.test",
                        json.dumps({"role": role, "name": f"Demo {role}", "org_name": name}))
    await c.execute("alter table rs.sponsors alter column id set default gen_random_uuid()")
    sid = await c.fetchval("select id from rs.sponsors where owner_id = $1", USERS["sponsor"])
    assert sid == SPONSOR_ID
    await c.execute("update rs.sponsors set title = 'Back student events', description = 'We back youth and tech events.', cities = 'Phnom Penh', published = true where id = $1", sid)
    await c.execute("update rs.sponsor_rules set min_guests = 500, min_notice_days = 30, max_per_guest = 10, cash_on = true, cash_max = 5000 where sponsor_id = $1", sid)
    await c.close()
    return sid


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--backend", default="ollama", choices=["ollama", "gemini", "fake"])
    ap.add_argument("--port", type=int, default=8000)
    a = ap.parse_args()

    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))  # so `kill` cleans up the database like Ctrl+C does
    base, pgport = tempfile.mkdtemp(prefix="rs-dev-"), free_port()
    subprocess.run(["initdb", "-D", base, "-U", "postgres", "--auth=trust", "-E", "UTF8", "--locale=C"], check=True, capture_output=True)
    subprocess.run(["pg_ctl", "-D", base, "-l", f"{base}/log", "-w", "-o", f"-p {pgport} -c listen_addresses=127.0.0.1 -c unix_socket_directories=''", "start"],
                   check=True, capture_output=True)
    try:
        sponsor_id = asyncio.run(setup(pgport))
        os.environ.update(DATABASE_URL=f"postgresql://rs_api@127.0.0.1:{pgport}/rsdev", SUPABASE_JWT_SECRET=SECRET, AI_BACKEND=a.backend, APP_ORIGIN=f"http://localhost:{a.port}")
        from app.ai.llm import make_llm
        from app.main import create_app

        app = create_app()

        @app.post("/dev/backend", include_in_schema=True, tags=["dev"])
        async def set_backend(request: Request, body: dict):
            """Switch the model while running: {"backend": "ollama" | "gemini" | "fake"}."""
            s = replace(request.app.state.settings, ai_backend=body.get("backend"))
            request.app.state.llm, request.app.state.settings = make_llm(s), s  # make_llm rejects an unknown name before anything changes
            return {"backend": s.ai_backend, "model": request.app.state.llm.model_name("smart")}

        print(f"\n  API:  http://localhost:{a.port}      docs: http://localhost:{a.port}/docs      model: {a.backend}")
        print(f"  Database: postgresql://postgres@127.0.0.1:{pgport}/rsdev   (psql or TablePlus; schema `rs`; deleted on exit)")
        print(f"  Sponsor id: {sponsor_id}   (fixed; already in the Bruno environment)")
        print("  Ctrl+C stops it and deletes the database.\n", flush=True)
        uvicorn.run(app, host="127.0.0.1", port=a.port, log_level="warning")
    finally:
        subprocess.run(["pg_ctl", "-D", base, "-m", "immediate", "stop"], capture_output=True)
        shutil.rmtree(base, ignore_errors=True)


if __name__ == "__main__":
    main()
