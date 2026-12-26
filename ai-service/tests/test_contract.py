"""The routes the frontend calls (roksponsor-frontend docs/AI_CONTRACT.md): shapes, roles, and the checks that stop a model inventing things."""
import pytest

from conftest import make_pdf

PROPOSAL = ("ITC Tech Festival 2027\n\nThe festival expects 2,000 students and visitors. It takes place on 2027-03-30 at the Institute of Technology of Cambodia.\n"
            "The audience is university students aged 18 to 24. It is a university event with talks, workshops and a startup showcase in Phnom Penh.\n"
            "We are looking for sponsors to support our event with USD 3500 in cash.")


def test_describe_returns_the_contract_shape(client, org):
    r = client.post("/v1/events/describe", json={"text": PROPOSAL}, headers=org.h)
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["status"] == "valid" and d["reason"] == ""
    by = {f["key"]: f for f in d["fields"]}
    assert list(by) == ["name", "type", "city", "venue", "dates", "description", "guests", "guestsLast", "audience", "age", "needs"]
    assert by["guests"]["value"] == 2000 and by["guests"]["status"] == "found" and by["guests"]["quote"]
    assert by["dates"]["value"] == {"start": "2027-03-30", "end": "2027-03-30"}
    assert by["guestsLast"] == {"key": "guestsLast", "label": "Guests last time", "value": "", "sourcePage": None, "quote": "", "status": "missing"}
    assert "guestsLast" in d["missing"] and "guests" not in d["missing"] and isinstance(d["offers"], list)


def test_describe_refuses_short_text_and_non_proposals(client, org):
    assert client.post("/v1/events/describe", json={"text": "hi"}, headers=org.h).json()["status"] == "rejected"
    r = client.post("/v1/events/describe", json={"text": "Shopping list: eggs, milk, bread, rice, soap and some more things to buy"}, headers=org.h)
    assert r.json()["status"] == "rejected" and r.json()["fields"] == []


def test_proposal_file_from_storage_is_read_with_the_callers_token(client, org, storage):
    path = f"{org.id}/proposals/1/p.pdf"
    storage.files[path] = make_pdf(PROPOSAL.split("\n"))
    storage.calls.clear()
    r = client.post("/v1/proposals/process", json={"file_path": path}, headers=org.h)
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["pages"] == 1 and {f["key"]: f for f in d["fields"]}["guests"]["sourcePage"] == 1
    assert storage.calls and all(tok == f"Bearer {org.token}" for _, tok in storage.calls)


def test_file_path_abuse_and_bad_files(client, org, storage):
    for bad in ["../other/p.pdf", "/abs/p.pdf", "a//b.pdf", "a/./b.pdf"]:
        assert client.post("/v1/proposals/process", json={"file_path": bad}, headers=org.h).status_code == 422, bad
    assert client.post("/v1/proposals/process", json={"file_path": f"{org.id}/nope.pdf"}, headers=org.h).status_code == 404
    storage.files[f"{org.id}/x.docx"] = b"PK\x03\x04\x00\x00binary"
    assert client.post("/v1/proposals/process", json={"file_path": f"{org.id}/x.docx"}, headers=org.h).json() == {"error": "unsupported_file"}


def test_roles_and_login(client, org, sponsor):
    s, _ = sponsor
    assert client.post("/v1/events/describe", json={"text": PROPOSAL}).status_code == 401
    assert client.post("/v1/events/describe", json={"text": PROPOSAL}, headers=s.h).status_code == 403
    assert client.post("/v1/listings/suggest-criteria", json={"objective": "reach students"}, headers=org.h).status_code == 403
    assert client.post("/v1/listings/interpret-requirement", json={"text": "300+ guests"}, headers=org.h).status_code == 403


def test_rewrite_keeps_facts_and_refuses_invented_numbers(client, org):
    ok = client.post("/v1/events/rewrite-description", json={"text": "A weekend hackathon for 300 students in Phnom Penh."}, headers=org.h)
    assert ok.status_code == 200 and "300" in ok.json()["text"]
    assert client.post("/v1/events/rewrite-description", json={"text": "short"}, headers=org.h).status_code == 422
    from app.routers import contract
    assert contract.weights_to_100([1, 1, 1]) == [34, 33, 33] and sum(contract.weights_to_100([35, 30, 20, 10, 5, 5])) == 100


def test_suggest_criteria_weights_total_100(client, sponsor):
    s, _ = sponsor
    d = client.post("/v1/listings/suggest-criteria", json={"objective": "reach students, get brand visibility, support youth tech"}, headers=s.h).json()
    assert 3 <= len(d["criteria"]) <= 6 and sum(c["weight"] for c in d["criteria"]) == 100
    assert all(set(c) == {"name", "description", "weight"} for c in d["criteria"])


def test_interpret_requirement_builds_the_rule_in_code(client, sponsor):
    s, _ = sponsor
    d = client.post("/v1/listings/interpret-requirement", json={"text": "At least 300 guests"}, headers=s.h).json()
    assert d["type"] == "number" and d["rule"] == {"kind": "minGuests", "value": 300}
    assert "rule" not in client.post("/v1/listings/interpret-requirement", json={"text": "Alcohol-free event"}, headers=s.h).json()
    from app.routers.contract import Requirement, requirement_json
    r = requirement_json(Requirement(label="x", rule_kind="need", words=["a.b", "(evil+)+"]))["rule"]
    assert r == {"kind": "need", "value": r"\b(?:a\.b|\(evil\+\)\+)\b"}  # escaped: a model cannot hand the browser a regex
    assert requirement_json(Requirement(label="x", rule_kind="none", type="choice", options=["only one"]))["type"] == "yes_no"


POLICY = ("Grab Cambodia sponsorship policy. We give support to events that reach young people.\n"
          "- give: Ride codes for guests, up to 1000 codes per event\n- want: Pick-up zone at the entrance (most important)\n"
          "Events need 500 guests at least.")


def test_policy_draft_keeps_only_what_it_can_quote(client, sponsor, storage):
    s, _ = sponsor
    path = f"{s.id}/policies/1/policy.pdf"
    storage.files[path] = make_pdf(POLICY.split("\n"))
    d = client.post("/v1/listings/draft-from-policy", json={"file_path": path}, headers=s.h).json()
    assert d["status"] == "valid" and d["tiers"] == []
    assert d["gives"][0]["category"] == "promo" and d["gives"][0]["maxQty"] == 1000 and d["gives"][0]["sourcePage"] == 1
    assert d["wantsBack"][0]["starred"] is True
    assert d["requirements"][0]["rule"] == {"kind": "minGuests", "value": 500}
    storage.files[path] = make_pdf(["Dinner menu: soup, rice and fish. Nothing about events at all, just food."])
    assert client.post("/v1/listings/draft-from-policy", json={"file_path": path}, headers=s.h).json()["status"] == "rejected"


def test_policy_items_with_a_made_up_quote_or_number_are_dropped(client, sponsor, storage, monkeypatch):
    s, _ = sponsor
    from app.ai.llm import Metered
    from app.routers import contract
    path = f"{s.id}/policies/2/p.pdf"
    storage.files[path] = make_pdf(POLICY.split("\n"))
    fake = contract.PolicyDraft(is_sponsorship_policy=True, gives=[
        contract.PolicyGive(category="cash", label="Cash", quote="We give a million dollars"),
        contract.PolicyGive(category="promo", label="Ride codes", quote="- give: Ride codes for guests, up to 1000 codes per event", max_qty=1000, unit_value=9.99)])

    async def fixed(*a, **k):
        return fake
    monkeypatch.setattr(Metered, "call", fixed)
    d = client.post("/v1/listings/draft-from-policy", json={"file_path": path}, headers=s.h).json()
    assert [g["label"] for g in d["gives"]] == ["Ride codes"] and d["gives"][0]["unitValue"] is None and d["gives"][0]["maxQty"] == 1000


def test_a_label_that_is_an_identifier_is_replaced_by_the_typed_text():
    from app.routers.contract import Requirement, requirement_json
    assert requirement_json(Requirement(label="atLeast300Guests", type="yes_no", rule_kind="minGuests", number=300), "At least 300 guests") == \
        {"label": "At least 300 guests", "type": "number", "rule": {"kind": "minGuests", "value": 300}}
