"""Offline contract tests; provider output is mocked, never a real quality assessment."""
import io
import time

import pytest
from PIL import Image

from app.bestsellers import service, store

BASE = "/api/bestsellers"


@pytest.mark.parametrize("origin", ["http://localhost:3003", "http://127.0.0.1:3003"])
def test_local_3003_origin_reaches_request_validation(client, origin):
    response = client.post(BASE + "/projects", json={}, headers={"origin": origin})
    assert response.status_code == 422


@pytest.mark.parametrize("origin", ["https://evil.example:3003", "http://localhost:3004"])
def test_foreign_or_unapproved_origin_is_rejected(client, origin):
    response = client.post(BASE + "/projects", json={}, headers={"origin": origin})
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "ORIGIN_REJECTED"


@pytest.fixture(autouse=True)
def mock_provider(monkeypatch):
    monkeypatch.setattr(service, "provider", lambda: {"configured": True, "key": "test-only",
                        "model": "test-model", "base": "https://example.invalid", "unitCost": .2})
    monkeypatch.setattr(service, "enqueue", service.run)
    monkeypatch.setattr(service, "generate", lambda *args: Image.new("RGB", args[-1], "#287c8e"))


def asset(client):
    out = io.BytesIO()
    Image.new("RGB", (64, 128), "#287c8e").save(out, format="PNG")
    response = client.post(BASE + "/assets", files={"file": ("../../board.png", out.getvalue(), "image/png")})
    assert response.status_code == 201
    return response.json()["id"]


def project(client, ids=None):
    data = {"template_ids": ids or ["sample-01"], "asset_id": asset(client), "title": "真实测试商品",
            "brand": "测试", "selling_points": "305cm 宽78cm", "ratio": "square"}
    response = client.post(BASE + "/projects", json=data)
    assert response.status_code == 201
    return response.json()


def run(client, p):
    q = client.post(BASE + f"/projects/{p['id']}/quote").json()
    response = client.post(BASE + f"/projects/{p['id']}/run", json={"quote_id": q["id"], "confirmed": True})
    assert response.status_code == 202
    return q, client.get(BASE + "/jobs/" + response.json()["id"]).json()


def test_catalog_group_counts(client):
    data = client.get(BASE + "/catalog").json()
    assert len(data["templates"]) == 27
    assert sum(t["group"] == "banner" for t in data["templates"]) == 12
    assert "key" not in data["provider"]


def test_validation_and_local_boundary(client):
    assert client.post(BASE + "/assets", files={"file": ("bad.png", b"not an image")}).status_code == 400
    assert client.post(BASE + "/assets", files={"file": ("bad.svg", b"<svg/>")}).status_code == 400
    assert client.post(BASE + "/projects", json={"template_ids": ["unknown"]}).status_code == 422
    assert client.post(BASE + "/projects", json={"template_ids": ["sample-01"] * 5}).status_code == 422
    assert client.post(BASE + "/projects", json={"template_ids": ["sample-01"]}, headers={"origin": "https://evil.example"}).status_code == 403
    assert client.get(BASE + "/projects", headers={"host": "evil.example"}).status_code == 403


def test_draft_revisions_and_missing_asset(client):
    p = project(client)
    body = {"revision": p["revision"], "draft": {**p["draft"], "title": "已修改"}}
    response = client.put(BASE + f"/projects/{p['id']}", json=body)
    assert response.status_code == 200
    assert client.get(BASE + f"/projects/{p['id']}").json()["draft"]["title"] == "已修改"
    assert client.put(BASE + f"/projects/{p['id']}", json=body).status_code == 409
    assert client.post(BASE + "/projects", json={"template_ids": ["sample-01"], "asset_id": "missing"}).status_code == 404


def test_confirmation_idempotency_and_output(client):
    p = project(client)
    q = client.post(BASE + f"/projects/{p['id']}/quote").json()
    assert client.get(BASE + f"/projects/{p['id']}").json()["pending_quote"]["id"] == q["id"]
    route = BASE + f"/projects/{p['id']}/run"
    assert client.post(route, json={"quote_id": q["id"], "confirmed": False}).status_code == 400
    first = client.post(route, json={"quote_id": q["id"], "confirmed": True}).json()
    second = client.post(route, json={"quote_id": q["id"], "confirmed": True}).json()
    assert first["id"] == second["id"]
    j = client.get(BASE + "/jobs/" + first["id"]).json()
    assert j["status"] == "completed"
    assert "provider_signature" not in j and "asset_file" not in j
    response = client.get(j["branches"][0]["result_url"])
    assert response.status_code == 200
    assert Image.open(io.BytesIO(response.content)).size == (2048, 2048)
    assert client.get(BASE + f"/jobs/{j['id']}/download").headers["content-type"] == "application/zip"


def test_stale_quotes_and_budget(client, monkeypatch):
    p = project(client)
    q = client.post(BASE + f"/projects/{p['id']}/quote").json()
    client.put(BASE + f"/projects/{p['id']}", json={"revision": p["revision"], "draft": {**p["draft"], "brand": "新品牌"}})
    assert client.post(BASE + f"/projects/{p['id']}/run", json={"quote_id": q["id"], "confirmed": True}).status_code == 409
    monkeypatch.setattr(service, "provider", lambda: {"configured": True, "unitCost": .6})
    assert client.post(BASE + f"/projects/{p['id']}/quote").status_code == 409


def test_expired_quote_and_changed_provider(client, monkeypatch):
    p = project(client)
    q = client.post(BASE + f"/projects/{p['id']}/quote").json()
    with store.db() as c:
        stored = store.get(c, "quote", q["id"]); stored["expires_at"] = time.time() - 1; store.put(c, "quote", stored)
    assert client.post(BASE + f"/projects/{p['id']}/run", json={"quote_id": q["id"], "confirmed": True}).status_code == 409
    q = client.post(BASE + f"/projects/{p['id']}/quote").json()
    old = service.provider()
    monkeypatch.setattr(service, "provider", lambda: {**old, "model": "changed"})
    assert client.post(BASE + f"/projects/{p['id']}/run", json={"quote_id": q["id"], "confirmed": True}).status_code == 409


def test_partial_failure_sanitized_and_history(client, monkeypatch):
    calls = []
    def generate(*args):
        calls.append(1)
        if len(calls) == 2:
            raise RuntimeError("private provider body must not reach UI")
        return Image.new("RGB", args[-1])
    monkeypatch.setattr(service, "generate", generate)
    p = project(client, ["sample-09", "sample-10"])
    q, j = run(client, p)
    assert q["total_cost"] == .4 and j["status"] == "partial"
    assert [b["status"] for b in j["branches"]] == ["completed", "failed"]
    assert "private provider" not in str(j)
    assert client.get(BASE + f"/projects/{p['id']}/jobs").json()["items"][0]["id"] == j["id"]


def test_restart_does_not_resubmit_paid_jobs(client, monkeypatch):
    monkeypatch.setattr(service, "enqueue", lambda ident: None)
    p = project(client)
    q, j = run(client, p)
    assert j["status"] == "queued"
    store.init()
    j = client.get(BASE + f"/jobs/{j['id']}").json()
    assert j["status"] == "interrupted"
    assert j["branches"][0]["status"] == "interrupted"
    assert client.get(BASE + f"/projects/{p['id']}").json()["latest_job_id"] == j["id"]


def test_text_edit_without_second_generation(client, monkeypatch):
    p = project(client)
    _, j = run(client, p)
    monkeypatch.setattr(service, "generate", lambda *args: pytest.fail("must not call model"))
    response = client.post(BASE + f"/jobs/{j['id']}/text", json={"title": "准确数字 335cm", "selling_points": "宽86cm"})
    assert response.status_code == 200
    assert response.json()["text_override"]["title"] == "准确数字 335cm"


def test_model_schema_and_prompt_constraints():
    with pytest.raises(Exception):
        service.ImageOutput.model_validate({"data": []})
    from app.bestsellers.prompts import build_prompt
    prompt = build_prompt(service.CATALOG[0], {"title": "商品", "selling_points": "尺寸", "notes": "", "ratio": "banner"})
    assert "不得使用参考图的品牌" in prompt and "不要生成任何文字" in prompt
