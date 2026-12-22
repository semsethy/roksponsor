"""Attack tests against the database rules, run as real users through the same role switch the API uses.
Each test tries to do something a user must NOT be able to do, and checks that it fails (or does nothing)."""
import asyncio
import json
import uuid

import asyncpg
import pytest

from conftest import U, run


def fails(pg, user, sql, *args, code=None):
    """The statement must raise. Optionally check the SQLSTATE (RS409 = rule in our functions, 42501 = no privilege / row security)."""
    try:
        pg.q(user, sql, *args)
    except asyncpg.PostgresError as e:
        if code:
            assert e.sqlstate == code, f"expected {code}, got {e.sqlstate}: {e.message}"
        return e
    raise AssertionError(f"expected this to be refused: {sql}")


def tag(pg, user, sql, *args, commit=False) -> str:
    async def fn(c):
        return await c.execute(sql, *args)
    return pg.run_as(user, fn, commit)


def send(pg, u, sid, name="Fest", **cols) -> uuid.UUID:
    return pg.q(u, "insert into rs.requests (sponsor_id, name, guests, date_from) values ($1, $2, 2000, current_date + 90) returning id", sid, name, commit=True)[0]["id"]


def tier(pg, u, rid, cash=3500):
    async def fn(c):
        t = await c.fetchval("insert into rs.request_tiers (request_id, name, is_main) values ($1, 'Main', true) returning id", rid)
        await c.execute("insert into rs.tier_asks (tier_id, kind, amount) values ($1, 'cash', $2)", t, cash)
        return t
    return pg.run_as(u, fn, commit=True)


def status(pg, rid) -> str:
    return pg.admin("select status from rs.requests where id = $1", rid)[0]["status"]


def test_every_table_has_row_level_security(pg):
    rows = pg.admin("select relname from pg_class where relnamespace = 'rs'::regnamespace and relkind = 'r' and not relrowsecurity")
    assert rows == []


def test_supabase_roles_and_public_get_nothing(pg):
    for role in ("anon", "authenticated", "public"):
        r = pg.admin("select count(*) n from information_schema.role_table_grants where table_schema = 'rs' and grantee = $1", role)
        assert r[0]["n"] == 0, f"{role} has table privileges in rs"
    assert pg.admin("select has_function_privilege('anon', 'rs.transition_request(uuid, text)', 'execute') ok")[0]["ok"] is False


def test_the_login_role_alone_can_read_nothing(pg):
    async def go():
        c = await asyncpg.connect(pg.app_dsn)
        try:
            await c.fetch("select * from rs.requests")
        finally:
            await c.close()
    with pytest.raises(asyncpg.InsufficientPrivilegeError):
        run(go())


def test_schema_and_seed_can_run_twice(pg):
    from conftest import ROOT
    async def go():
        c = await asyncpg.connect(pg.admin_dsn)
        await c.execute((ROOT / "db" / "schema.sql").read_text())
        await c.execute((ROOT / "db" / "seed.sql").read_text())
        await c.close()
    run(go())


def test_other_people_cannot_see_a_request(pg, sponsor, make_sponsor, mkuser, org):
    u, sid = sponsor
    rid = send(pg, org, sid)
    assert len(pg.q(org, "select id from rs.requests where id = $1", rid)) == 1
    assert len(pg.q(u, "select id from rs.requests where id = $1", rid)) == 1
    assert pg.q(mkuser("organizer"), "select id from rs.requests where id = $1", rid) == []
    other, _ = make_sponsor("ABA")
    assert pg.q(other, "select id from rs.requests where id = $1", rid) == []
    assert pg.q(None, "select id from rs.requests where id = $1", rid) == []  # signed out


def test_forged_status_is_refused(pg, sponsor, org):
    _, sid = sponsor
    rid = send(pg, org, sid)
    fails(pg, org, "update rs.requests set status = 'ongoing' where id = $1", rid, code="42501")
    fails(pg, org, "update rs.requests set turn = 'organizer' where id = $1", rid, code="42501")
    assert status(pg, rid) == "review"


def test_request_cannot_be_moved_to_another_sponsor_or_organizer(pg, sponsor, make_sponsor, mkuser, org):
    _, sid = sponsor
    _, sid2 = make_sponsor("ABA")
    rid = send(pg, org, sid)
    fails(pg, org, "update rs.requests set sponsor_id = $2 where id = $1", rid, sid2, code="42501")
    fails(pg, org, "update rs.requests set organizer_id = $2 where id = $1", rid, mkuser("organizer").id, code="42501")


def test_cannot_insert_a_request_as_someone_else_or_with_a_status(pg, sponsor, org, mkuser):
    _, sid = sponsor
    fails(pg, org, "insert into rs.requests (sponsor_id, status) values ($1, 'ongoing')", sid, code="42501")
    fails(pg, org, "insert into rs.requests (sponsor_id, organizer_id) values ($1, $2)", sid, mkuser("organizer").id, code="42501")


def test_request_is_locked_for_the_organizer_after_review(pg, sponsor, org):
    _, sid = sponsor
    rid = send(pg, org, sid)
    assert tag(pg, org, "update rs.requests set name = 'Changed' where id = $1", rid) == "UPDATE 1"
    pg.admin("update rs.requests set status = 'negotiating' where id = $1", rid)
    assert tag(pg, org, "update rs.requests set name = 'Changed again' where id = $1", rid) == "UPDATE 0"
    assert tag(pg, org, "delete from rs.requests where id = $1", rid) == "DELETE 0"


def test_sponsor_cannot_edit_the_organizers_request(pg, sponsor, org):
    u, sid = sponsor
    rid = send(pg, org, sid)
    assert tag(pg, u, "update rs.requests set name = 'Hijacked', guests = 1 where id = $1", rid) == "UPDATE 0"


def test_changed_price_after_review_is_refused(pg, sponsor, org):
    _, sid = sponsor
    rid = send(pg, org, sid)
    t = tier(pg, org, rid, cash=3500)
    pg.admin("update rs.requests set status = 'negotiating' where id = $1", rid)
    assert tag(pg, org, "update rs.tier_asks set amount = 1 where tier_id = $1", t) == "UPDATE 0"
    fails(pg, org, "insert into rs.tier_asks (tier_id, kind, amount) values ($1, 'promo', 1)", t, code="42501")
    assert tag(pg, org, "delete from rs.request_tiers where id = $1", t) == "DELETE 0"
    assert float(pg.admin("select amount from rs.tier_asks where tier_id = $1", t)[0]["amount"]) == 3500


def test_a_request_needs_exactly_one_main_tier(pg, sponsor, org):
    _, sid = sponsor
    async def fn(c):
        rid = await c.fetchval("insert into rs.requests (sponsor_id, name) values ($1, 'x') returning id", sid)
        await c.execute("insert into rs.request_tiers (request_id, name, is_main) values ($1, 'A', false)", rid)
    with pytest.raises(asyncpg.PostgresError) as e:
        org_run = pg.run_as(org, fn, commit=True)
    assert e.value.sqlstate == "RS422"


def test_only_organizers_can_send_and_only_to_published_sponsors(pg, sponsor, make_sponsor, org):
    u, sid = sponsor
    fails(pg, u, "insert into rs.requests (sponsor_id, name) values ($1, 'x')", sid, code="RS403")
    pg.admin("update rs.sponsors set published = false where id = $1", sid)
    fails(pg, org, "insert into rs.requests (sponsor_id, name) values ($1, 'x')", sid, code="RS409")
    fails(pg, None, "insert into rs.requests (sponsor_id, name) values ($1, 'x')", sid, code="RS403")


def test_credits_cannot_be_forged_or_overspent(pg, sponsor, mkuser):
    _, sid = sponsor
    o = mkuser("organizer")  # 30 welcome credits, 10 per request
    fails(pg, o, "insert into rs.credit_ledger (user_id, delta_fc) values ($1, 1000)", o.id, code="42501")
    fails(pg, o, "update rs.credit_ledger set delta_fc = 1000 where user_id = $1", o.id, code="42501")
    for _ in range(3):
        send(pg, o, sid)
    assert pg.q(o, "select rs.credit_balance(rs.uid()) b")[0]["b"] == 0
    fails(pg, o, "insert into rs.requests (sponsor_id, name) values ($1, 'one too many')", sid, code="RS402")


def test_two_sends_at_once_cannot_spend_the_same_credits(pg, sponsor, mkuser):
    _, sid = sponsor
    o = mkuser("organizer")  # 30 credits = exactly 3 requests
    async def one(i):
        async def fn(c):
            return await c.fetchval("insert into rs.requests (sponsor_id, name) values ($1, $2) returning id", sid, f"race {i}")
        try:
            return await asyncio.to_thread(lambda: None) or await _as(pg, o, fn)
        except asyncpg.PostgresError as e:
            return e.sqlstate
    async def main():
        return await asyncio.gather(*(one(i) for i in range(15)))
    out = run(main())
    assert sum(1 for x in out if isinstance(x, uuid.UUID)) == 3, out
    assert [x for x in out if not isinstance(x, uuid.UUID)] == ["RS402"] * 12
    assert pg.admin("select sum(delta_fc) s from rs.credit_ledger where user_id = $1", o.id)[0]["s"] == 0


async def _as(pg, user, fn):
    """Async version of run_as(commit=True), for tests that fire many transactions at once."""
    c = await asyncpg.connect(pg.app_dsn)
    try:
        async with c.transaction():
            await c.execute("select set_config('request.jwt.claims', $1, true), set_config('role', 'rs_app', true)", json.dumps({"sub": str(user.id)}))
            return await fn(c)
    finally:
        await c.close()


def deal_in_negotiation(pg, sponsor, org):
    u, sid = sponsor
    rid = send(pg, org, sid)
    tier(pg, org, rid)
    return u, sid, rid


def test_offers_only_on_your_turn_and_not_accepting_your_own(pg, sponsor, org):
    u, sid, rid = deal_in_negotiation(pg, sponsor, org)
    fails(pg, org, "select rs.submit_offer($1, 3000, '{}')", rid, code="RS409")  # a new request waits for the sponsor
    o1 = pg.q(u, "select rs.submit_offer($1, 3000, '{}') o", rid, commit=True)[0]["o"]
    fails(pg, u, "select rs.submit_offer($1, 2500, '{}')", rid, code="RS409")  # not the sponsor's turn any more
    fails(pg, u, "select rs.accept_offer($1)", o1, code="RS409")  # can't accept your own
    o2 = pg.q(org, "select rs.submit_offer($1, 3200, '{}') o", rid, commit=True)[0]["o"]
    assert pg.admin("select state from rs.request_offers where id = $1", o1)[0]["state"] == "superseded"
    fails(pg, org, "select rs.accept_offer($1)", o2, code="RS409")
    pg.q(u, "select rs.accept_offer($1)", o2, commit=True)
    assert status(pg, rid) == "approving"


def test_strangers_cannot_touch_a_deal(pg, sponsor, make_sponsor, mkuser, org):
    u, sid, rid = deal_in_negotiation(pg, sponsor, org)
    other, _ = make_sponsor("ABA")
    for stranger in (mkuser("organizer"), other):
        fails(pg, stranger, "select rs.submit_offer($1, 1, '{}')", rid, code="RS404")
        fails(pg, stranger, "select rs.transition_request($1, 'declined')", rid, code="RS404")
        fails(pg, stranger, "select rs.sign_agreement($1)", rid, code="RS404")


def test_transitions_follow_the_table(pg, sponsor, org):
    u, sid, rid = deal_in_negotiation(pg, sponsor, org)
    fails(pg, org, "select rs.transition_request($1, 'approving')", rid, code="RS409")   # only the sponsor approves
    fails(pg, u, "select rs.transition_request($1, 'ongoing')", rid, code="RS409")       # ongoing only comes from both signatures
    fails(pg, u, "select rs.transition_request($1, 'closed')", rid, code="RS409")        # closed only after a report
    pg.q(org, "select rs.transition_request($1, 'declined')", rid, commit=True)          # the organizer may withdraw
    fails(pg, u, "select rs.transition_request($1, 'approving')", rid, code="RS409")     # and a declined request stays declined


def test_unsigned_agreement_never_starts_delivery(pg, sponsor, org):
    u, sid, rid = deal_in_negotiation(pg, sponsor, org)
    fails(pg, org, "select rs.sign_agreement($1)", rid, code="RS409")           # nothing to sign yet
    fails(pg, u, "select rs.send_agreement($1)", rid, code="RS409")             # not approved yet
    pg.q(u, "select rs.transition_request($1, 'approving')", rid, commit=True)
    fails(pg, org, "select rs.send_agreement($1)", rid, code="RS404")           # only the sponsor sends it
    pg.q(u, "select rs.send_agreement($1)", rid, commit=True)
    assert pg.q(org, "select rs.sign_agreement($1) s", rid, commit=True)[0]["s"] == "agreement"
    assert pg.q(org, "select rs.sign_agreement($1) s", rid, commit=True)[0]["s"] == "agreement"  # signing twice changes nothing
    assert status(pg, rid) == "agreement"
    assert pg.admin("select count(*) n from rs.delivery_items where request_id = $1", rid)[0]["n"] == 0
    assert pg.q(u, "select rs.sign_agreement($1) s", rid, commit=True)[0]["s"] == "ongoing"
    assert status(pg, rid) == "ongoing"


def test_both_signing_at_once_starts_delivery_exactly_once(pg, sponsor, org):
    u, sid, rid = deal_in_negotiation(pg, sponsor, org)
    pg.admin("insert into rs.tier_benefits (tier_id, benefit_id, qty) select t.id, b.id, 2 from rs.request_tiers t, rs.benefits b where t.request_id = $1 and b.key in ('backdrop', 'xstand')", rid)
    pg.q(u, "select rs.transition_request($1, 'approving')", rid, commit=True)
    pg.q(u, "select rs.send_agreement($1)", rid, commit=True)
    async def sign(who):
        async def fn(c):
            return await c.fetchval("select rs.sign_agreement($1)", rid)
        try:
            return await _as(pg, who, fn)
        except asyncpg.PostgresError as e:  # signing after it is already ongoing is refused (RS409), which is correct
            return e.sqlstate
    async def main():
        return await asyncio.gather(*(sign(w) for w in (org, u) * 5))
    out = run(main())
    assert status(pg, rid) == "ongoing" and "ongoing" in out
    assert pg.admin("select count(*) n from rs.delivery_items where request_id = $1", rid)[0]["n"] == 2
    assert pg.admin("select count(*) n from rs.status_history where request_id = $1 and to_status = 'ongoing'", rid)[0]["n"] == 1


def test_delivery_progress_is_the_organizers_and_only_while_ongoing(pg, sponsor, org):
    u, sid, rid = deal_in_negotiation(pg, sponsor, org)
    pg.admin("insert into rs.tier_benefits (tier_id, benefit_id, qty) select t.id, b.id, 2 from rs.request_tiers t, rs.benefits b where t.request_id = $1 and b.key = 'xstand'", rid)
    pg.q(u, "select rs.transition_request($1, 'approving')", rid, commit=True)
    pg.q(u, "select rs.send_agreement($1)", rid, commit=True)
    pg.q(org, "select rs.sign_agreement($1)", rid, commit=True)
    pg.q(u, "select rs.sign_agreement($1)", rid, commit=True)
    item = pg.admin("select id from rs.delivery_items where request_id = $1", rid)[0]["id"]
    assert tag(pg, u, "update rs.delivery_items set qty_done = 2 where id = $1", item) == "UPDATE 0"       # the sponsor can't mark it done
    assert tag(pg, org, "update rs.delivery_items set qty_done = 1 where id = $1", item) == "UPDATE 1"
    fails(pg, org, "update rs.delivery_items set qty_done = 99 where id = $1", item, code="23514")           # more than promised
    fails(pg, org, "update rs.delivery_items set qty_promised = 1 where id = $1", item, code="42501")       # the promise itself is fixed
    pg.q(org, "select rs.submit_report($1, 'done')", rid, commit=True)
    assert tag(pg, org, "update rs.delivery_items set qty_done = 2 where id = $1", item) == "UPDATE 0"       # report sent: locked


def test_message_side_and_author_come_from_the_login(pg, sponsor, org, mkuser):
    u, sid, rid = deal_in_negotiation(pg, sponsor, org)
    fails(pg, org, "insert into rs.request_messages (request_id, body, side) values ($1, 'hi', 'sponsor')", rid, code="42501")
    fails(pg, org, "insert into rs.request_messages (request_id, body, author_id) values ($1, 'hi', $2)", rid, u.id, code="42501")
    row = pg.q(org, "insert into rs.request_messages (request_id, body) values ($1, 'hello') returning side, author_id", rid, commit=True)[0]
    assert row["side"] == "organizer" and row["author_id"] == org.id
    assert pg.q(u, "insert into rs.request_messages (request_id, body) values ($1, 'hi back') returning side", rid, commit=True)[0]["side"] == "sponsor"
    fails(pg, mkuser("organizer"), "insert into rs.request_messages (request_id, body) values ($1, 'let me in')", rid, code="RS404")
    fails(pg, org, "update rs.request_messages set body = 'edited' where request_id = $1", rid, code="42501")  # messages are never edited
    pg.admin("update rs.requests set status = 'declined' where id = $1", rid)
    fails(pg, org, "insert into rs.request_messages (request_id, body) values ($1, 'too late')", rid, code="RS409")


def test_no_messages_lost_when_many_people_write_at_once(pg, sponsor, org):
    u, sid, rid = deal_in_negotiation(pg, sponsor, org)
    async def post(i):
        async def fn(c):
            await c.execute("insert into rs.request_messages (request_id, body) values ($1, $2)", rid, f"m{i}")
        await _as(pg, (org, u)[i % 2], fn)
    async def main():
        await asyncio.gather(*(post(i) for i in range(60)))
    run(main())
    assert pg.admin("select count(*) n from rs.request_messages where request_id = $1", rid)[0]["n"] == 60


def test_sponsor_private_data_stays_private(pg, sponsor, make_sponsor, mkuser, org):
    u, sid = sponsor
    pg.admin("update rs.sponsor_private set goals_text = 'secret goals', budget_cash = 99999 where sponsor_id = $1", sid)
    pg.admin("insert into rs.sponsor_benefit_wants (sponsor_id, benefit_id, want) select $1, id, 'high' from rs.benefits where key = 'backdrop'", sid)
    other, _ = make_sponsor("ABA")
    assert len(pg.q(u, "select * from rs.sponsor_private")) >= 1
    for who in (other, org, None):
        assert pg.q(who, "select * from rs.sponsor_private where sponsor_id = $1", sid) == []
        assert pg.q(who, "select * from rs.sponsor_benefit_wants where sponsor_id = $1", sid) == []
    fails(pg, other, "update rs.sponsor_private set budget_cash = 0 where sponsor_id = $1", sid) if False else None
    assert tag(pg, other, "update rs.sponsor_private set budget_cash = 0 where sponsor_id = $1", sid) == "UPDATE 0"
    assert pg.admin("select budget_cash from rs.sponsor_private where sponsor_id = $1", sid)[0]["budget_cash"] == 99999


def test_signed_out_visitors_only_see_published_sponsors(pg, sponsor, mkuser):
    u, sid = sponsor
    draft = mkuser("sponsor", "Draft Co")
    assert len(pg.q(None, "select id from rs.sponsors where id = $1", sid)) == 1
    assert pg.q(None, "select id from rs.sponsors where owner_id = $1", draft.id) == []
    assert pg.q(None, "select * from rs.profiles") == []
    assert pg.q(None, "select * from rs.credit_ledger") == []


def test_a_sponsor_cannot_publish_an_empty_listing(pg, mkuser):
    s = mkuser("sponsor", "Empty Co")
    fails(pg, s, "update rs.sponsors set published = true where owner_id = rs.uid()", code="23514")


def test_nobody_can_change_their_own_role(pg, mkuser):
    o = mkuser("organizer")
    fails(pg, o, "update rs.profiles set role = 'sponsor' where id = rs.uid()", code="42501")
    fails(pg, o, "update rs.profiles set id = gen_random_uuid() where id = rs.uid()", code="42501")


def test_catalogs_are_read_only(pg, sponsor):
    u, _ = sponsor
    fails(pg, u, "update rs.event_types set active = false", code="42501")
    fails(pg, u, "delete from rs.status_transitions", code="42501")
    fails(pg, u, "update rs.settings set value = '0'::jsonb where key = 'credits.per_application'", code="42501")


def test_sponsor_fields_are_scoped_and_cannot_shadow_platform_fields(pg, sponsor, make_sponsor):
    u, sid = sponsor
    other, sid2 = make_sponsor("ABA")
    pg.q(u, "insert into rs.field_definitions (sponsor_id, key, label, type) values ($1, 'transport', 'Transport provided?', 'yesno')", sid, commit=True)
    fails(pg, u, "insert into rs.field_definitions (sponsor_id, key, label, type) values ($1, 'venue', 'My venue', 'text')", sid, code="RS409")  # platform key
    fails(pg, u, "insert into rs.field_definitions (sponsor_id, key, label, type) values ($1, 'x', 'x', 'text')", sid2, code="42501")        # for another sponsor
    fails(pg, u, "insert into rs.field_definitions (sponsor_id, key, label, type, is_core) values ($1, 'sneaky', 's', 'text', true)", sid, code="42501")
    fails(pg, u, "insert into rs.field_definitions (sponsor_id, key, label, type) values ($1, 'Bad Key', 's', 'text')", sid, code="23514")
    fails(pg, u, "insert into rs.field_definitions (sponsor_id, key, label, type) values ($1, 'pick', 's', 'choice')", sid, code="23514")       # a choice needs options
    assert tag(pg, other, "update rs.field_definitions set label = 'x' where key = 'transport'") == "UPDATE 0"
    assert tag(pg, u, "update rs.field_definitions set label = 'hacked' where key = 'venue'") == "UPDATE 0"                                      # platform fields are not theirs
    fails(pg, u, "update rs.field_definitions set type = 'number' where key = 'transport'", code="42501")                                         # type is fixed once created
    assert pg.admin("select version from rs.field_definitions where key = 'transport'")[0]["version"] == 1
    pg.q(u, "update rs.field_definitions set label = 'Is transport provided?' where key = 'transport'", commit=True)
    assert pg.admin("select version from rs.field_definitions where key = 'transport'")[0]["version"] == 2


def test_custom_benefits_cannot_shadow_platform_benefits(pg, sponsor):
    u, sid = sponsor
    fails(pg, u, "insert into rs.benefits (group_id, sponsor_id, key, label) values ('custom', $1, 'backdrop', 'Mine')", sid, code="RS409")
    fails(pg, u, "insert into rs.benefits (group_id, sponsor_id, key, label) values ('logo', $1, 'mine', 'Mine')", sid, code="42501")
    pg.q(u, "insert into rs.benefits (group_id, sponsor_id, key, label) values ('custom', $1, 'tuktuk', 'Tuk-tuk wrap')", sid, commit=True)


def test_files_belong_to_their_owner_and_the_request_they_are_attached_to(pg, sponsor, make_sponsor, mkuser, org):
    u, sid = sponsor
    other, _ = make_sponsor("ABA")
    bob = mkuser("organizer")
    path = f"{org.id}/decks/1/proposal.pdf"
    fid = pg.q(org, "insert into rs.files (storage_path, kind) values ($1, 'deck') returning id", path, commit=True)[0]["id"]
    can = lambda who: pg.q(who, "select rs.can_read_file($1) ok", path)[0]["ok"]
    assert can(org) is True and can(bob) is False and can(u) is False and can(other) is False and can(None) is False
    assert pg.q(bob, "select id from rs.files where id = $1", fid) == []
    rid = send(pg, org, sid)
    pg.q(org, "update rs.files set request_id = $2 where id = $1", fid, rid, commit=True)
    assert can(u) is True            # the receiving sponsor
    assert can(other) is False       # another sponsor
    assert can(bob) is False         # another organizer
    assert tag(pg, bob, "update rs.files set request_id = null where id = $1", fid) == "UPDATE 0"
    assert tag(pg, u, "delete from rs.files where id = $1", fid) == "DELETE 0"


def test_files_must_live_in_your_own_folder(pg, org, mkuser):
    bob = mkuser("organizer")
    fails(pg, org, "insert into rs.files (storage_path) values ($1)", f"{bob.id}/decks/x.pdf", code="23514")
    fails(pg, org, "insert into rs.files (storage_path) values ($1)", f"{org.id}/../{bob.id}/x.pdf", code="23514")
    fails(pg, org, "insert into rs.files (storage_path) values ($1)", "x.pdf", code="23514")


def test_cannot_attach_a_file_to_a_request_you_are_not_part_of(pg, sponsor, org, mkuser):
    u, sid = sponsor
    rid = send(pg, org, sid)
    bob = mkuser("organizer")
    fid = pg.q(bob, "insert into rs.files (storage_path) values ($1) returning id", f"{bob.id}/a.pdf", commit=True)[0]["id"]
    fails(pg, bob, "update rs.files set request_id = $2 where id = $1", fid, rid, code="42501")
    fails(pg, bob, "insert into rs.files (storage_path, request_id) values ($1, $2)", f"{bob.id}/b.pdf", rid, code="42501")


def test_rubric_is_private_and_frozen_once_approved(pg, sponsor, make_sponsor, mkuser):
    u, sid = sponsor
    other, _ = make_sponsor("ABA")
    async def draft(c):
        rid = await c.fetchval("insert into rs.rubrics (goals_text) values ('students') returning id")
        await c.execute("insert into rs.rubric_criteria (rubric_id, key, name, weight) values ($1, 'students', 'Students', 3)", rid)
        return rid
    rid = pg.run_as(u, draft, commit=True)
    assert pg.q(other, "select id from rs.rubrics where id = $1", rid) == []
    assert pg.q(None, "select id from rs.rubrics where id = $1", rid) == []
    fails(pg, other, "select rs.approve_rubric($1)", rid, code="RS404")
    fails(pg, mkuser("organizer"), "select rs.approve_rubric($1)", rid, code="RS403")
    fails(pg, u, "update rs.rubrics set status = 'approved' where id = $1", rid, code="42501")  # only the function approves
    assert pg.q(u, "select rs.approve_rubric($1) v", rid, commit=True)[0]["v"] == 1
    fails(pg, u, "select rs.approve_rubric($1)", rid, code="RS409")                              # once
    assert tag(pg, u, "update rs.rubric_criteria set weight = 100 where rubric_id = $1", rid) == "UPDATE 0"   # frozen
    fails(pg, u, "insert into rs.rubric_criteria (rubric_id, key, name, weight) values ($1, 'extra', 'Extra', 5)", rid, code="42501")
    assert tag(pg, u, "delete from rs.rubric_criteria where rubric_id = $1", rid) == "DELETE 0"


def test_a_new_approval_retires_the_old_one_and_versions_never_repeat(pg, make_sponsor):
    u, sid = make_sponsor("Versions Co")
    async def draft(c):
        rid = await c.fetchval("insert into rs.rubrics (goals_text) values ('g') returning id")
        await c.execute("insert into rs.rubric_criteria (rubric_id, key, name, weight) values ($1, 'a', 'A', 1)", rid)
        return rid
    async def main():
        return await asyncio.gather(*(_as(pg, u, draft) for _ in range(12)))
    ids = run(main())
    assert sorted(r["version"] for r in pg.admin("select version from rs.rubrics where sponsor_id = $1", sid)) == list(range(1, 13))
    async def approve(rid):
        async def fn(c):
            return await c.fetchval("select rs.approve_rubric($1)", rid)
        return await _as(pg, u, fn)
    async def race():
        return await asyncio.gather(*(approve(i) for i in ids), return_exceptions=True)
    run(race())
    assert pg.admin("select count(*) n from rs.rubrics where sponsor_id = $1 and status = 'approved'", sid)[0]["n"] == 1


def test_scores_cannot_be_forged(pg, sponsor, make_sponsor, org):
    u, sid = sponsor
    other, _ = make_sponsor("ABA")
    rid = send(pg, org, sid)
    async def draft(c):
        r = await c.fetchval("insert into rs.rubrics (goals_text) values ('g') returning id")
        await c.execute("insert into rs.rubric_criteria (rubric_id, key, name, weight) values ($1, 'a', 'A', 1)", r)
        await c.execute("select rs.approve_rubric($1)", r)
        return r
    rub = pg.run_as(u, draft, commit=True)
    ins = "insert into rs.evaluations (request_id, rubric_id, eligible, goal_fit, source) values ($1, $2, true, 100, 'brief')"
    fails(pg, org, ins, rid, rub, code="42501")      # the organizer can't score their own request
    fails(pg, other, ins, rid, rub, code="42501")    # another sponsor can't score it or use this rubric
    ok = pg.q(u, ins + " returning id", rid, rub, commit=True)
    assert len(ok) == 1
    assert pg.q(org, "select * from rs.evaluations") == []   # the organizer never sees scores
    assert pg.q(other, "select * from rs.evaluations") == []
    fails(pg, u, "update rs.evaluations set goal_fit = 0", code="42501")                 # results are never edited


def test_ai_runs_are_metered_in_the_database(pg, mkuser):
    o = mkuser("organizer")
    fails(pg, o, "insert into rs.ai_runs (kind, cost_usd) values ('score', 0)", code="42501")
    fails(pg, o, "update rs.ai_runs set cost_usd = 0", code="42501")
    pg.admin("update rs.settings set value = '3' where key = 'ai.per_minute'")
    try:
        async def burst(c):
            for _ in range(3):
                await c.fetchval("select rs.begin_ai_run('validate', 'm', 'v')")
        pg.run_as(o, burst, commit=True)
        fails(pg, o, "select rs.begin_ai_run('validate', 'm', 'v')", code="RS429")
    finally:
        pg.admin("update rs.settings set value = '20' where key = 'ai.per_minute'")


def test_daily_ai_budget_is_enforced(pg, mkuser):
    o = mkuser("organizer")
    run_id = pg.q(o, "select rs.begin_ai_run('extract', 'm', 'v') r", commit=True)[0]["r"]
    pg.q(o, "select rs.finish_ai_run($1, 1, 1, 5.0, true, null, null)", run_id, commit=True)  # a $5 call against the $2 daily cap
    fails(pg, o, "select rs.begin_ai_run('extract', 'm', 'v')", code="RS429")


def test_one_user_cannot_close_out_another_users_run(pg, mkuser):
    a, b = mkuser("organizer"), mkuser("organizer")
    rid = pg.q(a, "select rs.begin_ai_run('validate', 'm', 'v') r", commit=True)[0]["r"]
    pg.q(b, "select rs.finish_ai_run($1, 1, 1, 0.5, true, null, null)", rid, commit=True)
    assert pg.admin("select finished_at from rs.ai_runs where id = $1", rid)[0]["finished_at"] is None


def test_analyses_are_private_to_their_user(pg, sponsor, mkuser):
    u, sid = sponsor
    a, b = mkuser("organizer"), mkuser("organizer")
    aid = pg.q(a, "insert into rs.ai_analyses (sponsor_id, source) values ($1, 'text') returning id", sid, commit=True)[0]["id"]
    assert pg.q(b, "select id from rs.ai_analyses where id = $1", aid) == []
    assert pg.q(u, "select id from rs.ai_analyses where id = $1", aid) == []
    fails(pg, b, "insert into rs.analysis_fields (analysis_id, field_id, value) select $1, id, '1'::jsonb from rs.field_definitions limit 1", aid, code="42501")
