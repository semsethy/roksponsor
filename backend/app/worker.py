"""The worker: runs queued jobs and the schedule. Start it with `python -m app.worker` (a second service next to the
API), or set WORKER_IN_API=true to run it inside the API process on small deployments.

Schedule (each one just queues a job, so several workers never double up):
    every 30 s   deliver_notifications   in-app notifications → Telegram
    every hour   refunds                 credits back for requests not opened in time
    every hour   follow_up_scan          quiet requests → follow-up drafts for the organizer's OK
    every 6 h    rematch                 re-run matching for listings (new events appear, old ones close)
"""
from __future__ import annotations

import asyncio
import logging
import signal
import time

from . import db, jobs
from .agents import followup, matching, screening  # noqa: F401  (registers their job handlers)
from .jobs import handler
from .services import money, telegram

log = logging.getLogger("roksponsor.worker")

SCHEDULE = [("deliver_notifications", 30), ("refunds", 3600), ("follow_up_scan", 3600), ("rematch", 6 * 3600)]


@handler("deliver_notifications")
async def deliver(payload: dict):
    return await telegram.deliver_notifications()


@handler("refunds")
async def refunds(payload: dict):
    async with db.tx() as c:
        return {"refunded": await money.refund_unopened(c)}


@handler("rematch")
async def rematch(payload: dict):
    rows = await db.all("select id from listings where published")
    for r in rows:
        await jobs.enqueue("match_listing", {"listing_id": r["id"]}, dedupe_key=f"match_listing:{r['id']}")
    return {"listings": len(rows)}


async def tick(last: dict[str, float]) -> None:
    now = time.monotonic()
    for kind, every in SCHEDULE:
        if kind not in last or now - last[kind] >= every:   # everything runs once at start, then on its schedule
            last[kind] = now
            await jobs.enqueue(kind, {}, dedupe_key=f"schedule:{kind}")


async def loop(stop: asyncio.Event, idle_s: float = 2.0) -> None:
    await db.open_pool()
    last: dict[str, float] = {}
    log.info("worker started")
    while not stop.is_set():
        try:
            await tick(last)
            if not await jobs.run_one():
                try:
                    await asyncio.wait_for(stop.wait(), timeout=idle_s)
                except asyncio.TimeoutError:
                    pass
        except Exception as e:  # e.g. the database restarting: wait and carry on
            log.warning("worker loop: %s", e)
            await asyncio.sleep(5)
    log.info("worker stopped")


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    stop = asyncio.Event()

    async def run():
        loop_ = asyncio.get_running_loop()
        for sig in (signal.SIGINT, signal.SIGTERM):
            loop_.add_signal_handler(sig, stop.set)
        try:
            await loop(stop)
        finally:
            await db.close_pool()

    asyncio.run(run())


if __name__ == "__main__":
    main()
