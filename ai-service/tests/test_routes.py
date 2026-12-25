"""The endpoints the other API tests never call: sponsor setup, profile, manual rubrics, files and the empty deal reads.
Each has a normal call and at least one call that must be refused."""
from conftest import proposal


def test_sponsor_setup_to_publish_and_back(client, mkuser, org):
    u = mkuser("sponsor", "New Sponsor")
    cat = client.get("/catalog").json()
    ev, focus, ben = cat["event_types"][0]["key"], cat["focus_areas"][0]["key"], cat["benefits"][0]["key"]

    me = client.get("/sponsors/me", headers=u.h).json()
    sid = me["sponsor"]["id"]
    assert me["gaps"] and me["sponsor"]["published"] is False
    r = client.post("/sponsors/me/publish", headers=u.h)
    assert r.status_code == 422 and r.json()["error"] == "listing_incomplete" and r.json()["gaps"]

    assert client.put("/sponsors/me/listing", json={"title": "Back events", "description": "We back youth events.", "cities": "Phnom Penh", "reply_days": 5}, headers=u.h).json()["title"] == "Back events"
    assert client.put("/sponsors/me/rules", json={"cash_on": True, "cash_max": 2000, "min_guests": 300}, headers=u.h).json()["cash_max"] == 2000
    assert client.put("/sponsors/me/private", json={"goals_text": "reach students", "budget_cash": 9000}, headers=u.h).json()["budget_cash"] == 9000
    assert client.put("/sponsors/me/products", json={"labels": ["Rides", " Rides ", "Food"]}, headers=u.h).json() == {"labels": ["Rides", "Food"]}
    assert client.put("/sponsors/me/event-types", json={ev: True}, headers=u.h).status_code == 200
    assert client.put("/sponsors/me/focus", json={focus: True}, headers=u.h).status_code == 200
    assert client.put("/sponsors/me/wants", json={ben: "high"}, headers=u.h).status_code == 200

    # typos and bad values are refused, not ignored
    assert client.put("/sponsors/me/event-types", json={"no_such_type": True}, headers=u.h).status_code == 422
    assert client.put("/sponsors/me/focus", json={"no_such_area": True}, headers=u.h).status_code == 422
    assert client.put("/sponsors/me/wants", json={ben: "very high"}, headers=u.h).status_code == 422
    assert client.put("/sponsors/me/wants", json={"no_such_benefit": "low"}, headers=u.h).status_code == 422
    assert client.put("/sponsors/me/rules", json={"cash_max": -1}, headers=u.h).status_code == 422
    assert client.put("/sponsors/me/listing", json={"published": True}, headers=u.h).status_code == 422  # can't be set around the publish check

    assert client.get(f"/sponsors/{sid}").status_code == 404                      # not published yet: invisible to the public
    assert client.post("/sponsors/me/publish", headers=u.h).json() == {"published": True}
    pub = client.get(f"/sponsors/{sid}").json()
    assert pub["title"] == "Back events" and pub["products"] == ["Food", "Rides"]
    assert "reach students" not in client.get(f"/sponsors/{sid}").text and "reach students" not in client.get("/sponsors?q=Back events").text   # private goals never leak
    assert sid in [s["id"] for s in client.get("/sponsors?q=Back events").json()]
    assert client.post("/sponsors/me/unpublish", headers=u.h).json() == {"published": False}
    assert client.get(f"/sponsors/{sid}").status_code == 404

    # an organizer can't touch any of it
    for m, p, b in (("put", "/sponsors/me/rules", {"cash_max": 1}), ("put", "/sponsors/me/listing", {"title": "x"}), ("post", "/sponsors/me/publish", None),
                    ("get", "/sponsors/me", None), ("get", "/sponsors/me/activity", None), ("get", "/sponsors/me/subscription", None)):
        assert getattr(client, m)(p, headers=org.h, **({"json": b} if b is not None else {})).status_code == 403, (m, p)


def test_custom_benefit_activity_and_plan(client, sponsor, org):
    u, _ = sponsor
    r = client.post("/sponsors/me/benefits", json={"label": "Intern day", "phase": "after", "want": "high"}, headers=u.h)
    assert r.status_code == 201 and r.json()["key"] == "intern_day"
    assert client.get("/sponsors/me", headers=u.h).json()["wants"]["intern_day"] == "high"
    assert client.post("/sponsors/me/benefits", json={"label": "x", "want": "huge"}, headers=u.h).status_code == 422
    assert client.post("/sponsors/me/benefits", json={"label": "Intern day"}, headers=org.h).status_code == 403

    sub = client.get("/sponsors/me/subscription", headers=u.h).json()
    assert "subscription" in sub and isinstance(sub["invoices"], list)
    plan = next(p["id"] for p in client.get("/catalog").json()["plans"] if p["id"] != sub["subscription"]["plan"])
    assert client.put("/sponsors/me/subscription", json={"plan": plan}, headers=u.h).json()["plan"] == plan
    assert client.put("/sponsors/me/subscription", json={"plan": "free-forever-xyz"}, headers=u.h).status_code in (409, 422)
    assert isinstance(client.get("/sponsors/me/activity?limit=5", headers=u.h).json(), list)


def test_edit_my_profile(client, org):
    assert client.patch("/me", json={"name": "Dara", "org_name": "ITC Club 2"}, headers=org.h).json()["name"] == "Dara"
    assert client.get("/me", headers=org.h).json()["profile"]["org_name"] == "ITC Club 2"
    assert client.patch("/me", json={}, headers=org.h).status_code == 200
    assert client.patch("/me", json={"role": "sponsor"}, headers=org.h).status_code == 422     # can't promote yourself
    assert client.patch("/me", json={"name": "x"}).status_code == 401


def test_sponsor_field_edit_suggest_and_isolation(client, sponsor, make_sponsor):
    u, _ = sponsor
    other, _ = make_sponsor("Other")
    f = client.post("/sponsors/me/fields", json={"label": "Sound system provided?", "type": "yesno"}, headers=u.h).json()
    assert client.patch(f"/sponsors/me/fields/{f['id']}", json={"label": "Is a sound system provided?", "required": True}, headers=u.h).json()["required"] is True
    assert client.patch(f"/sponsors/me/fields/{f['id']}", json={"options": ["a"]}, headers=u.h).status_code == 422   # only choice fields have options
    assert client.patch(f"/sponsors/me/fields/{f['id']}", json={"label": "hijack"}, headers=other.h).status_code == 404
    assert client.patch(f"/sponsors/me/fields/{f['id']}", json={"active": False}, headers=u.h).json()["active"] is False
    s = client.post("/sponsors/me/fields/suggest", json={"text": "How many volunteers will help?"}, headers=u.h)
    assert s.status_code == 200 and {"key", "label", "type", "required"} <= set(s.json())
    assert client.post("/sponsors/me/fields/suggest", json={"text": "How many volunteers will help?"}, headers=other.h).status_code == 200
    assert client.post("/sponsors/me/fields/suggest", json={"text": "hi"}, headers=u.h).status_code == 422


def test_write_a_rubric_by_hand_list_and_delete(client, sponsor, org):
    u, _ = sponsor
    body = {"goals_text": "reach students", "criteria": [{"name": "Student reach", "weight": 60, "levels": {"0": "none", "4": "thousands"}}, {"name": "Brand visibility", "weight": 40}]}
    r = client.post("/rubrics", json=body, headers=u.h)
    assert r.status_code == 201 and [c["key"] for c in r.json()["criteria"]] == ["student_reach", "brand_visibility"]
    rid = r.json()["id"]
    assert rid in [x["id"] for x in client.get("/rubrics", headers=u.h).json()]
    assert client.post("/rubrics", json={"criteria": []}, headers=u.h).status_code == 422
    assert client.post("/rubrics", json=body, headers=org.h).status_code == 403
    assert client.get("/rubrics", headers=org.h).status_code == 403
    assert client.delete(f"/rubrics/{rid}", headers=org.h).status_code == 403
    assert client.delete(f"/rubrics/{rid}", headers=u.h).status_code == 204
    assert client.delete(f"/rubrics/{rid}", headers=u.h).status_code == 404
    kept = client.post("/rubrics", json=body, headers=u.h).json()["id"]
    assert client.post(f"/rubrics/{kept}/approve", headers=u.h).status_code == 200
    assert client.delete(f"/rubrics/{kept}", headers=u.h).status_code == 404                  # an approved rubric is kept for the record


def test_register_list_attach_and_delete_a_file(client, sponsor, org, mkuser):
    _, sid = sponsor
    req = client.post("/requests", json=proposal(sid), headers=org.h).json()["request"]["id"]
    path = f"{org.id}/decks/1/deck.pdf"
    f = client.post("/files", json={"storage_path": path, "kind": "deck", "mime": "application/pdf"}, headers=org.h)
    assert f.status_code == 201 and f.json()["request_id"] is None
    fid = f.json()["id"]
    assert fid in [x["id"] for x in client.get("/files", headers=org.h).json()]
    assert client.post(f"/files/{fid}/attach", json={"request_id": req}, headers=org.h).json()["request_id"] == req
    assert fid in [x["id"] for x in client.get(f"/files?request_id={req}", headers=org.h).json()]
    stranger = mkuser("organizer")
    assert fid not in [x["id"] for x in client.get("/files", headers=stranger.h).json()]
    assert client.post(f"/files/{fid}/attach", json={"request_id": req}, headers=stranger.h).status_code == 404
    assert client.delete(f"/files/{fid}", headers=stranger.h).status_code == 404
    assert client.delete(f"/files/{fid}", headers=org.h).status_code == 204
    assert client.delete(f"/files/{fid}", headers=org.h).status_code == 404
    assert client.post("/files", json={"storage_path": f"{stranger.id}/decks/1/x.pdf"}, headers=org.h).status_code == 403


def test_deal_reads_are_empty_before_anything_happens_and_private_to_the_two_sides(client, sponsor, org, mkuser):
    u, sid = sponsor
    req = client.post("/requests", json=proposal(sid), headers=org.h).json()["request"]["id"]
    for who in (org, u):
        assert client.get(f"/requests/{req}/offers", headers=who.h).json() == []
        for p in ("agreement", "report"):
            r = client.get(f"/requests/{req}/{p}", headers=who.h)
            assert r.status_code == 404 and r.json()["error"] in ("no_agreement_yet", "no_report_yet")
    stranger = mkuser("organizer")
    for p in ("offers", "agreement", "report"):
        assert client.get(f"/requests/{req}/{p}", headers=stranger.h).status_code == 404, p
