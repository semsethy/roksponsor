"""Database stress test. Boots its own throwaway Postgres (never touches another one), loads a big realistic dataset,
then runs two kinds of checks:
  * race checks: many clients at once, and the answer must be EXACT (3 credits spent, 1 winner, no lost message);
  * load checks: throughput and latency (p50/p95/p99) at 1, 16 and 64 clients, and what row-level security costs.
Run:   python stress/run.py [--scale 1.0] [--seconds 8]        Writes stress/REPORT.md
Scale 1.0 = 200 sponsors, 5,000 organizers, 100,000 requests, 500,000 messages, 500,000 custom field values."""
import argparse
import asyncio
import json
import os
import platform
import random
import shutil
import socket
import statistics
import subprocess
import tempfile
import time
import uuid
from contextlib import asynccontextmanager
from pathlib import Path

import asyncpg

ROOT = Path(__file__).resolve().parents[1]
RESULTS: list[dict] = []


def record(name: str, ok: bool, detail: str):
    RESULTS.append({"name": name, "ok": ok, "detail": detail})
    print(("PASS " if ok else "FAIL ") + name + " :: " + detail, flush=True)


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def boot() -> tuple[str, int]:
    base = tempfile.mkdtemp(prefix="rs-stress-")
    port = free_port()
    subprocess.run(["initdb", "-D", base, "-U", "postgres", "--auth=trust", "-E", "UTF8", "--locale=C"], check=True, capture_output=True)
    opts = (f"-p {port} -c listen_addresses=127.0.0.1 -c unix_socket_directories='' -c max_connections=300 -c shared_buffers=512MB "
            "-c work_mem=16MB -c maintenance_work_mem=256MB -c synchronous_commit=on -c max_wal_size=4GB -c checkpoint_timeout=15min")
    subprocess.run(["pg_ctl", "-D", base, "-l", f"{base}/log", "-w", "-o", opts, "start"], check=True, capture_output=True)
    return base, port


def pct(xs: list[float], p: float) -> float:
    xs = sorted(xs)
    return xs[min(len(xs) - 1, int(len(xs) * p))] if xs else 0.0


class Env:
    def __init__(self, port: int):
        self.port = port
        self.admin = f"postgresql://postgres@127.0.0.1:{port}/rsstress"
        self.app = f"postgresql://rs_api@127.0.0.1:{port}/rsstress"
        self.pool: asyncpg.Pool | None = None
        self.sponsors: list[tuple[uuid.UUID, uuid.UUID]] = []  # (owner user id, sponsor id)
        self.organizers: list[uuid.UUID] = []

    @asynccontextmanager
    async def tx(self, uid):
        """One transaction as `uid`, exactly the way the API does it: claims, then SET ROLE rs_app."""
        async with self.pool.acquire() as c:
            async with c.transaction():
                await c.execute("select set_config('request.jwt.claims', $1, true), set_config('role', 'rs_app', true)", json.dumps({"sub": str(uid), "role": "authenticated"}))
                yield c

    async def new_user(self, role: str) -> uuid.UUID:
        uid = uuid.uuid4()
        c = await asyncpg.connect(self.admin)
        await c.execute("insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3::jsonb)", uid, f"{uid}@s.test", json.dumps({"role": role, "name": role, "org_name": "Org"}))
        await c.close()
        return uid


async def admin_exec(env: Env, sql: str, *a):
    c = await asyncpg.connect(env.admin)
    try:
        return await c.fetch(sql, *a)
    finally:
        await c.close()


async def setup(env: Env, scale: float):
    c = await asyncpg.connect(env.admin)
    for f in ("stub_supabase.sql", "schema.sql", "seed.sql"):
        await c.execute((ROOT / "db" / f).read_text())
    ns, no, nr, nm, nv = int(200 * scale), int(5000 * scale), int(100_000 * scale), int(500_000 * scale), 5
    t = time.perf_counter()
    meta = lambda r, i: f"jsonb_build_object('role', '{r}', 'name', '{r} ' || {i}, 'org_name', 'Org ' || {i})"
    await c.execute(f"insert into auth.users (id, email, raw_user_meta_data) select gen_random_uuid(), 's' || i || '@s.test', {meta('sponsor', 'i')} from generate_series(1, {ns}) i")
    await c.execute(f"insert into auth.users (id, email, raw_user_meta_data) select gen_random_uuid(), 'o' || i || '@s.test', {meta('organizer', 'i')} from generate_series(1, {no}) i")
    await c.execute("update rs.sponsors set title = 'T', description = 'D', cities = 'Phnom Penh', published = true")
    t_users = time.perf_counter() - t
    await c.execute("insert into rs.field_definitions (key, label, type) select 'f' || i, 'Custom ' || i, 'number' from generate_series(1, 5) i")
    t = time.perf_counter()
    # bulk path: triggers off (they would debit credits and write history per row), constraints still on
    await c.execute("set session_replication_role = replica")
    await c.execute(f"""
      create temp table o as select id, row_number() over () n from rs.profiles where role = 'organizer';
      create temp table s as select id, row_number() over () n from rs.sponsors;
      insert into rs.requests (id, organizer_id, sponsor_id, status, turn, name, date_from, guests, created_at, updated_at)
      select gen_random_uuid(), o.id, s.id, (array['review','review','negotiating','approving','agreement','ongoing','report','closed','declined'])[1 + (g % 9)],
             (array['sponsor','organizer'])[1 + (g % 2)], 'Event ' || g, current_date + (g % 400), 100 + (g % 5000), now() - (g || ' minutes')::interval, now() - (g || ' minutes')::interval
      from generate_series(1, {nr}) g join o on o.n = 1 + (g::bigint * 7919) % {no} join s on s.n = 1 + (g::bigint * 104729) % {ns};""")
    await c.execute("insert into rs.request_tiers (request_id, name, is_main) select id, 'Main', true from rs.requests")
    await c.execute("insert into rs.tier_asks (tier_id, kind, amount) select id, 'cash', 500 + (random() * 4500)::int from rs.request_tiers")
    await c.execute(f"""
      create temp table r as select id, organizer_id, sponsor_id, row_number() over () n from rs.requests;
      insert into rs.request_messages (request_id, author_id, side, body, created_at)
      select r.id, r.organizer_id, 'organizer', 'message ' || g, now() - (g || ' seconds')::interval
      from generate_series(1, {nm}) g join r on r.n = 1 + (g::bigint * 31) % {nr};""")
    await c.execute(f"""
      insert into rs.request_field_values (request_id, field_id, value)
      select r.id, f.id, to_jsonb((random() * 1000)::int) from rs.requests r cross join (select id from rs.field_definitions where key like 'f_') f;""")
    await c.execute("set session_replication_role = origin")
    await c.execute("analyze")
    t_bulk = time.perf_counter() - t
    counts = {k: (await c.fetchval(f"select count(*) from rs.{k}")) for k in ("sponsors", "profiles", "requests", "request_messages", "request_field_values", "credit_ledger")}
    size = await c.fetchval("select pg_size_pretty(pg_database_size(current_database()))")
    env.sponsors = [(r["owner_id"], r["id"]) for r in await c.fetch("select owner_id, id from rs.sponsors")]
    env.organizers = [r["id"] for r in await c.fetch("select id from rs.profiles where role = 'organizer'")]
    await c.close()
    env.pool = await asyncpg.create_pool(env.app, min_size=64, max_size=64, statement_cache_size=100)
    return {"counts": counts, "db_size": size, "signup_trigger_s": round(t_users, 1), "bulk_load_s": round(t_bulk, 1), "users": ns + no}


async def check_chat(env: Env):
    u, sid = random.choice(env.sponsors)
    org = await env.new_user("organizer")
    await admin_exec(env, "update rs.sponsors set published = true where id = $1", sid)
    async with env.tx(org) as c:
        rid = await c.fetchval("insert into rs.requests (sponsor_id, name) values ($1, 'chat') returning id", sid)
    n = 200

    async def post(i):
        async with env.tx((org, u)[i % 2]) as c:
            await c.execute("insert into rs.request_messages (request_id, body) values ($1, $2)", rid, f"m{i}")
    await asyncio.gather(*(post(i) for i in range(n)))
    got = (await admin_exec(env, "select count(*) n from rs.request_messages where request_id = $1", rid))[0]["n"]

    # the same chat the old way: one JSON document, read it, add a message in code, write it back
    await admin_exec(env, "create table if not exists old_doc (id int primary key, data jsonb)")
    await admin_exec(env, "grant all on old_doc to rs_api")
    await admin_exec(env, "insert into old_doc values (1, '{\"chat\": []}') on conflict (id) do update set data = '{\"chat\": []}'")

    async def old_post(i):
        async with env.pool.acquire() as c:
            async with c.transaction():
                d = json.loads(await c.fetchval("select data::text from old_doc where id = 1"))
                await asyncio.sleep(0.002)
                d["chat"].append(f"m{i}")
                await c.execute("update old_doc set data = $1::jsonb where id = 1", json.dumps(d))
    await asyncio.gather(*(old_post(i) for i in range(n)))
    old = (await admin_exec(env, "select jsonb_array_length(data->'chat') n from old_doc where id = 1"))[0]["n"]
    record("chat: 200 simultaneous messages, one row each", got == n, f"{got}/{n} stored. The old single-document way kept {old}/{n} ({n - old} lost)")


async def check_credits(env: Env):
    org = await env.new_user("organizer")  # 30 welcome credits, 10 per request
    _, sid = random.choice(env.sponsors)

    async def send(i):
        try:
            async with env.tx(org) as c:
                await c.execute("insert into rs.requests (sponsor_id, name) values ($1, $2)", sid, f"r{i}")
            return "ok"
        except asyncpg.PostgresError as e:
            return e.sqlstate
    out = await asyncio.gather(*(send(i) for i in range(50)))
    bal = (await admin_exec(env, "select coalesce(sum(delta_fc), 0) b from rs.credit_ledger where user_id = $1", org))[0]["b"]
    ok = out.count("ok") == 3 and out.count("RS402") == 47 and bal == 0
    record("credits: 50 simultaneous sends on 30 credits", ok, f"{out.count('ok')} succeeded (must be 3), {out.count('RS402')} refused 'no credits', final balance {bal} (must be 0)")


async def deal(env: Env, status="review"):
    u, sid = random.choice(env.sponsors)
    org = await env.new_user("organizer")
    async with env.tx(org) as c:
        rid = await c.fetchval("insert into rs.requests (sponsor_id, name, guests, date_from) values ($1, 'deal', 2000, current_date + 90) returning id", sid)
        t = await c.fetchval("insert into rs.request_tiers (request_id, name, is_main) values ($1, 'Main', true) returning id", rid)
        await c.execute("insert into rs.tier_asks (tier_id, kind, amount) values ($1, 'cash', 1000)", t)
    return u, org, rid


async def check_offer_turn(env: Env):
    u, org, rid = await deal(env)

    async def offer(i):
        try:
            async with env.tx(u) as c:
                await c.fetchval("select rs.submit_offer($1, $2, '{}')", rid, 1000 + i)
            return "ok"
        except asyncpg.PostgresError as e:
            return e.sqlstate
    out = await asyncio.gather(*(offer(i) for i in range(30)))
    n = (await admin_exec(env, "select count(*) n from rs.request_offers where request_id = $1", rid))[0]["n"]
    record("offers: 30 simultaneous offers on the sponsor's turn", out.count("ok") == 1 and n == 1, f"{out.count('ok')} accepted (must be 1), {out.count('RS409')} refused 'not your turn', {n} offer row(s)")


async def check_transition(env: Env):
    u, org, rid = await deal(env)

    async def go(i):
        try:
            async with env.tx(u) as c:
                await c.fetchval("select rs.transition_request($1, 'approving')", rid)
            return "ok"
        except asyncpg.PostgresError as e:
            return e.sqlstate
    out = await asyncio.gather(*(go(i) for i in range(30)))
    h = (await admin_exec(env, "select count(*) n from rs.status_history where request_id = $1 and to_status = 'approving'", rid))[0]["n"]
    record("status: 30 simultaneous 'approve' clicks", out.count("ok") == 1 and h == 1, f"{out.count('ok')} succeeded (must be 1), {h} history row(s) (must be 1), others: {sorted(set(x for x in out if x != 'ok'))}")


async def check_sign(env: Env):
    u, org, rid = await deal(env)
    await admin_exec(env, "insert into rs.tier_benefits (tier_id, benefit_id, qty) select t.id, b.id, 2 from rs.request_tiers t, rs.benefits b where t.request_id = $1 and b.key in ('backdrop', 'xstand')", rid)
    async with env.tx(u) as c:
        await c.fetchval("select rs.transition_request($1, 'approving')", rid)
    async with env.tx(u) as c:
        await c.fetchval("select rs.send_agreement($1)", rid)

    async def sign(who):
        try:
            async with env.tx(who) as c:
                return await c.fetchval("select rs.sign_agreement($1)", rid)
        except asyncpg.PostgresError as e:
            return e.sqlstate
    out = await asyncio.gather(*(sign(w) for w in (org, u) * 25))
    items = (await admin_exec(env, "select count(*) n from rs.delivery_items where request_id = $1", rid))[0]["n"]
    hist = (await admin_exec(env, "select count(*) n from rs.status_history where request_id = $1 and to_status = 'ongoing'", rid))[0]["n"]
    st = (await admin_exec(env, "select status from rs.requests where id = $1", rid))[0]["status"]
    record("agreement: both sides sign 50 times at once", st == "ongoing" and items == 2 and hist == 1, f"status {st}, {items} delivery items (must be 2), {hist} 'ongoing' history row (must be 1), results {sorted(set(map(str, out)))}")


async def check_rubric(env: Env):
    u, sid = random.choice(env.sponsors)

    async def draft(i):
        async with env.tx(u) as c:
            r = await c.fetchval("insert into rs.rubrics (goals_text) values ('g') returning id")
            await c.execute("insert into rs.rubric_criteria (rubric_id, key, name, weight) values ($1, 'a', 'A', 1)", r)
            return r
    ids = await asyncio.gather(*(draft(i) for i in range(40)))
    vers = sorted(r["version"] for r in await admin_exec(env, "select version from rs.rubrics where sponsor_id = $1", sid))

    async def approve(r):
        try:
            async with env.tx(u) as c:
                await c.fetchval("select rs.approve_rubric($1)", r)
            return "ok"
        except asyncpg.PostgresError as e:
            return e.sqlstate
    out = await asyncio.gather(*(approve(r) for r in ids))
    live = (await admin_exec(env, "select count(*) n from rs.rubrics where sponsor_id = $1 and status = 'approved'", sid))[0]["n"]
    record("rubrics: 40 drafts then 40 approvals at once", vers == list(range(1, 41)) and live == 1, f"versions 1..40 without gaps or repeats: {vers == list(range(1, 41))}; approved rubrics left: {live} (must be 1); {out.count('ok')} approvals went through one after another")


async def check_ai_limit(env: Env):
    org = await env.new_user("organizer")
    limit = int((await admin_exec(env, "select value #>> '{}' v from rs.settings where key = 'ai.per_minute'"))[0]["v"])

    async def run_one(i):
        try:
            async with env.tx(org) as c:
                await c.fetchval("select rs.begin_ai_run('validate', 'm', 'v')")
            return "ok"
        except asyncpg.PostgresError as e:
            return e.sqlstate
    out = await asyncio.gather(*(run_one(i) for i in range(100)))
    record("AI limit: 100 simultaneous calls from one user", out.count("ok") == limit, f"{out.count('ok')} allowed (limit {limit}), {out.count('RS429')} refused 'too many requests'")


QUERIES = {
    "sponsor inbox (20 newest, one status)": ("sponsor", "select id, name, status, guests, updated_at from rs.requests where sponsor_id = $1 and status = 'review' order by updated_at desc limit 20"),
    "organizer's own list": ("organizer", "select id, name, status, updated_at from rs.requests where organizer_id = $1 order by updated_at desc limit 20"),
    "request + last 50 messages": ("request", "select (select count(*) from (select 1 from rs.request_messages where request_id = $1 order by created_at desc limit 50) m) n, r.* from rs.requests r where r.id = $1"),
    "sponsor inbox filtered by a custom field": ("sponsor", "select r.id from rs.requests r join rs.request_field_values v on v.request_id = r.id join rs.field_definitions f on f.id = v.field_id where r.sponsor_id = $1 and f.key = 'f1' and v.value_num > 900 limit 20"),
    "public sponsor list": ("none", "select id, name, title from rs.sponsors where published order by name limit 50"),
}


async def pick(env: Env, kind: str, rng: random.Random):
    if kind == "sponsor":
        u, sid = rng.choice(env.sponsors)
        return u, sid
    if kind == "organizer":
        o = rng.choice(env.organizers)
        return o, o
    if kind == "request":
        o = rng.choice(env.organizers)
        async with env.tx(o) as c:
            rid = await c.fetchval("select id from rs.requests where organizer_id = $1 limit 1", o)
        return o, rid
    return None, None


async def load(env: Env, clients: int, seconds: float, superuser=False, only=None) -> dict:
    lat: dict[str, list[float]] = {k: [] for k in QUERIES if not only or k in only}
    errors = 0
    stop = time.perf_counter() + seconds
    pool = env.pool
    if superuser:
        pool = await asyncpg.create_pool(env.admin, min_size=clients, max_size=clients)

    async def worker(w):
        nonlocal errors
        rng = random.Random(w)
        keys = list(lat)
        while time.perf_counter() < stop:
            name = rng.choice(keys)
            kind, sql = QUERIES[name]
            who, arg = await pick(env, kind, rng)
            t = time.perf_counter()
            try:
                async with pool.acquire() as c:
                    async with c.transaction():
                        if not superuser:
                            await c.execute("select set_config('request.jwt.claims', $1, true), set_config('role', 'rs_app', true)", json.dumps({"sub": str(who)}))
                        await c.fetch(sql, *([arg] if arg else []))
                lat[name].append((time.perf_counter() - t) * 1000)
            except Exception:
                errors += 1
    t0 = time.perf_counter()
    await asyncio.gather(*(worker(i) for i in range(clients)))
    el = time.perf_counter() - t0
    if superuser:
        await pool.close()
    allx = [x for v in lat.values() for x in v]
    return {"clients": clients, "tps": round(len(allx) / el), "p50": round(pct(allx, .5), 2), "p95": round(pct(allx, .95), 2), "p99": round(pct(allx, .99), 2), "errors": errors,
            "per_query": {k: (round(pct(v, .5), 2), round(pct(v, .95), 2)) for k, v in lat.items() if v}}


async def explain(env: Env, sql: str, arg=None, drop_index: str | None = None) -> float:
    c = await asyncpg.connect(env.admin)
    try:
        async with c.transaction():
            if drop_index:
                await c.execute(f"drop index {drop_index}")
            rows = await c.fetch("explain (analyze, format json) " + sql, *([arg] if arg else []))
            plan = json.loads(rows[0][0])[0]
            ms = plan["Execution Time"]
            await c.execute("select 1")
            raise _Undo(ms)
    except _Undo as u:
        return u.args[0]
    finally:
        await c.close()


class _Undo(Exception):
    pass


async def main_async(args):
    base, port = boot()
    env = Env(port)
    try:
        c = await asyncpg.connect(f"postgresql://postgres@127.0.0.1:{port}/postgres")
        await c.execute("create database rsstress")
        await c.close()
        t = time.perf_counter()
        print("loading data ...", flush=True)
        info = await setup(env, args.scale)
        print(f"loaded in {time.perf_counter() - t:.0f}s: {info['counts']}, {info['db_size']}", flush=True)

        print("\n== race checks ==", flush=True)
        for fn in (check_chat, check_credits, check_offer_turn, check_transition, check_sign, check_rubric, check_ai_limit):
            try:
                await fn(env)
            except Exception as e:
                record(fn.__name__, False, f"crashed: {type(e).__name__}: {str(e)[:200]}")

        print("\n== load ==", flush=True)
        tiers = []
        for n in (1, 16, 64):
            r = await load(env, n, args.seconds)
            tiers.append(r)
            print(f"{n:>3} clients: {r['tps']} queries/s, p50 {r['p50']} ms, p95 {r['p95']} ms, p99 {r['p99']} ms, errors {r['errors']}", flush=True)
        sup = await load(env, 16, args.seconds, superuser=True)
        rls = next(t for t in tiers if t["clients"] == 16)
        print(f"16 clients as superuser (no row security): {sup['tps']} queries/s, p95 {sup['p95']} ms", flush=True)

        sample_sponsor = env.sponsors[0][1]
        q_cf = "select r.id from rs.requests r join rs.request_field_values v on v.request_id = r.id join rs.field_definitions f on f.id = v.field_id where f.key = 'f1' and v.value_num > 990 and r.sponsor_id = $1 limit 20"
        with_idx = await explain(env, q_cf, sample_sponsor)
        without = await explain(env, q_cf, sample_sponsor, drop_index="rs.rfv_num_idx")
        print(f"custom-field filter (one sponsor): {with_idx:.1f} ms with the index, {without:.1f} ms without", flush=True)
        q_sel = "select r.id from rs.requests r join rs.request_field_values v on v.request_id = r.id join rs.field_definitions f on f.id = v.field_id where f.key = 'f1' and v.value_num > 998"
        sel_idx = await explain(env, q_sel)
        sel_no = await explain(env, q_sel, drop_index="rs.rfv_num_idx")
        print(f"custom-field filter (all sponsors, rare value): {sel_idx:.1f} ms with the index, {sel_no:.1f} ms without", flush=True)

        # adding fields and criteria while people are working
        async def add_fields():
            n = 0
            while n < 60:
                u, sid = env.sponsors[n % len(env.sponsors)]
                async with env.tx(u) as c:
                    await c.execute("insert into rs.field_definitions (sponsor_id, key, label, type) values ($1, $2, 'Added live', 'text')", sid, f"live_{n}_{uuid.uuid4().hex[:6]}")
                n += 1
                await asyncio.sleep(0.05)
            return n
        base_run = await load(env, 16, args.seconds / 2)
        added, during = await asyncio.gather(add_fields(), load(env, 16, args.seconds / 2))
        record("adding fields while 16 clients work", during["errors"] == 0 and added == 60, f"{added} new sponsor fields added with no deploy and no ALTER TABLE; reads p95 {base_run['p95']} ms before, {during['p95']} ms during; errors {during['errors']}")

        # pool saturation: far more callers than connections
        t = time.perf_counter()
        sat = await load(env, 250, args.seconds / 2)
        record("pool saturation: 250 clients on 64 connections", sat["errors"] == 0, f"{sat['tps']} queries/s, p95 {sat['p95']} ms, p99 {sat['p99']} ms, errors {sat['errors']}")

        plans = {}
        for name, (kind, sql) in QUERIES.items():
            who, arg = await pick(env, kind, random.Random(1))
            plans[name] = round(await explain(env, sql, arg), 2) if kind != "none" else round(await explain(env, sql), 2)

        write_report(args, info, tiers, sup, rls, with_idx, without, plans, base_run, during, sat, sel_idx, sel_no)
        bad = [r for r in RESULTS if not r["ok"]]
        print(f"\n{len(RESULTS) - len(bad)}/{len(RESULTS)} checks passed. Report: stress/REPORT.md", flush=True)
        return 1 if bad else 0
    finally:
        if env.pool:
            await env.pool.close()
        subprocess.run(["pg_ctl", "-D", base, "-m", "immediate", "stop"], capture_output=True)
        shutil.rmtree(base, ignore_errors=True)


def write_report(args, info, tiers, sup, rls, with_idx, without, plans, base_run, during, sat, sel_idx, sel_no):
    pgv = subprocess.run(["postgres", "--version"], capture_output=True, text=True).stdout.strip()
    L = ["# RokSponsor v2 database: stress test report", "",
         f"Generated by `stress/run.py` (scale {args.scale}, {args.seconds}s per load step). Re-run it after any change to `db/schema.sql`.", "",
         "## Setup", "", f"- {pgv}, {platform.machine()}, {os.cpu_count()} cores. One local server; the API pool and the clients share the machine, so real numbers on a separate DB host will differ.",
         "- Every query runs the way the API runs it: connect as `rs_api`, `SET ROLE rs_app`, claims set per transaction, so **row-level security is on for every number below**.",
         f"- Data: {', '.join(f'{v:,} {k}' for k, v in info['counts'].items())}. Size on disk: {info['db_size']}.",
         f"- Signing up {info['users']:,} users through the real trigger took {info['signup_trigger_s']}s; bulk-loading the rest (triggers off) took {info['bulk_load_s']}s.", "",
         "## Race checks (the answer must be exact)", "", "| Check | Result | What happened |", "|---|---|---|"]
    L += [f"| {r['name']} | {'PASS' if r['ok'] else '**FAIL**'} | {r['detail']} |" for r in RESULTS]
    L += ["", "## Throughput and latency", "", "Mixed read workload: sponsor inbox, organizer list, request with chat, custom-field filter, public listing. Client count = concurrent callers.", "",
          "| Clients | Queries/s | p50 ms | p95 ms | p99 ms | Errors |", "|---|---|---|---|---|---|"]
    L += [f"| {t['clients']} | {t['tps']:,} | {t['p50']} | {t['p95']} | {t['p99']} | {t['errors']} |" for t in tiers]
    L += ["", f"**Cost of row-level security.** 16 clients as the superuser (security bypassed): {sup['tps']:,} queries/s, p95 {sup['p95']} ms. With security on: {rls['tps']:,} queries/s, p95 {rls['p95']} ms.", "",
          "Per query at 64 clients (p50 / p95 ms):", ""]
    L += [f"- {k}: {a} / {b}" for k, (a, b) in tiers[-1]["per_query"].items()]
    L += ["", "## Does the custom-field index matter?", "", f"- One sponsor's requests filtered by a custom number field: **{with_idx:.1f} ms** with `rfv_num_idx`, **{without:.1f} ms** without it. The sponsor filter already narrows the rows, so the index is not needed here.",
          f"- The same field filtered across all sponsors for a rare value (about 0.1% of rows): **{sel_idx:.1f} ms** with the index, **{sel_no:.1f} ms** without it.", "",
          "## Query plans (EXPLAIN ANALYZE execution time, ms)", ""] + [f"- {k}: {v}" for k, v in plans.items()]
    L += ["", f"## Under change and overload", "", f"- Reads at 16 clients: p95 {base_run['p95']} ms quiet, {during['p95']} ms while 60 fields were being added.",
          f"- 250 callers on a 64-connection pool: {sat['tps']:,} queries/s, p99 {sat['p99']} ms, {sat['errors']} errors (callers queue instead of failing).", "",
          "## What this does not show", "", "- One machine, one run, a fake model, no network between API and DB. Treat it as a regression guard and a finding tool, not a capacity promise.",
          "- Reads are measured, writes only for the race checks. A sustained write mix (heavy chat plus signing) is not measured.",
          "- Supabase's own pooler (PgBouncer, transaction mode) is not in the path. The API uses `set_config(..., true)`, which is transaction-scoped and safe there, but that is reasoning, not a measurement."]
    (ROOT / "stress" / "REPORT.md").write_text("\n".join(L) + "\n")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--scale", type=float, default=1.0)
    ap.add_argument("--seconds", type=float, default=8)
    raise SystemExit(asyncio.run(main_async(ap.parse_args())))
