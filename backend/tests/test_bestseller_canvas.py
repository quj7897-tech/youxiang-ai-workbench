"""Offline integration tests: never call a real provider or assess image quality."""
import io

import pytest
from PIL import Image

from app.bestsellers import service, store
from oioi_canvas import server as canvas

BASE = "/api/bestsellers"


@pytest.fixture(autouse=True)
def offline(monkeypatch):
    monkeypatch.setattr(service, "provider", lambda: {"configured": True, "key": "test-only", "model": "test-model",
                        "base": "https://example.invalid", "unitCost": .2})
    monkeypatch.setattr(service, "enqueue", service.run)
    monkeypatch.setattr(service, "generate", lambda *args: Image.new("RGB", args[-1], "teal"))


def new(client, with_product=True, ids=None):
    buf = io.BytesIO()
    Image.new("RGB", (60, 120), "teal").save(buf, "PNG")
    aid = client.post(BASE + "/assets", files={"file": ("product.png", buf.getvalue(), "image/png")}).json()["id"] if with_product else None
    s = client.post(BASE + "/projects", json={"template_ids": ids or ["sample-01", "sample-05"], "asset_id": aid,
                    "title": "真实商品", "selling_points": "已确认卖点", "ratio": "square"}).json()
    r = client.post(BASE + f"/projects/{s['id']}/canvas")
    assert r.status_code == 200, r.text
    p = client.get("/oioi/api/projects/" + r.json()["canvas_project_id"]).json()
    return s, p


def save(client, p):
    response = client.put("/oioi/api/projects/" + p["id"], json={k: p[k] for k in ("version", "name", "nodes", "edges", "settings", "messages")})
    assert response.status_code == 200, response.text
    return response.json()


def quote(client, p, ids=None):
    return client.post(BASE + f"/canvas/{p['id']}/quote", json={"template_ids": ids or ["sample-01", "sample-05"]})


def run(client, p, q):
    return client.post(BASE + f"/canvas/{p['id']}/run", json={"quote_id": q["id"], "confirmed": True})


def test_import_creates_real_owned_assets_and_preserves_original_and_reentry(client):
    old = client.post("/oioi/api/projects", json={"name": "已有用户项目"}).json()
    s, p = new(client)
    assert len(p["edges"]) == 6 and len(p["nodes"]) == 11
    for n in p["nodes"]:
        if n.get("assetId"):
            assert client.get("/oioi/api/assets/" + n["assetId"] + "/file").status_code == 200
    p["nodes"][0]["x"] = 999
    p = save(client, p)
    again = client.post(BASE + f"/projects/{s['id']}/canvas").json()
    assert again["canvas_project_id"] == p["id"]
    assert client.get("/oioi/api/projects/" + p["id"]).json()["nodes"][0]["x"] == 999
    assert client.get("/oioi/api/projects/" + old["id"]).json() == old


def test_missing_product_is_editable_but_cannot_quote(client):
    _, p = new(client, False)
    r = quote(client, p)
    assert r.status_code == 400 and r.json()["error"]["code"] == "PRODUCT_REQUIRED"


def test_graph_dependencies_and_reference_identity_are_enforced(client):
    _, p = new(client)
    edge = p["edges"].pop(0)
    p = save(client, p)
    assert quote(client, p).json()["error"]["code"] == "DISCONNECTED_BRANCH"
    p["edges"].append(edge)
    ref = next(n for n in p["nodes"] if n["data"]["bestseller"].get("role") == "reference")
    ref["assetId"] = p["nodes"][0]["assetId"]
    p = save(client, p)
    assert quote(client, p).json()["error"]["code"] == "REFERENCE_CHANGED"


def test_quote_freezes_content_and_requires_confirmation(client):
    _, p = new(client)
    q = quote(client, p).json()
    assert q["count"] == 2 and q["total_cost"] == .4
    r = client.post(BASE + f"/canvas/{p['id']}/run", json={"quote_id": q["id"], "confirmed": False})
    assert r.status_code == 400
    n = next(n for n in p["nodes"] if n["data"]["bestseller"]["role"] == "prompt")
    n["text"] = "改成清晨湖面"
    p = save(client, p)
    assert run(client, p, q).json()["error"]["code"] == "CANVAS_CHANGED"
    assert client.get(BASE + f"/canvas/{p['id']}/context").json()["job"] is None


def test_single_branch_prompt_duplicate_confirmation_and_result_sync(client, monkeypatch):
    calls = []

    def generate(cfg, reference, product, prompt, size):
        calls.append((reference, prompt))
        return Image.new("RGB", size, "teal")

    monkeypatch.setattr(service, "generate", generate)
    _, p = new(client)
    n = next(n for n in p["nodes"] if n["data"]["bestseller"] == {"role": "prompt", "template_id": "sample-05"})
    n["text"] = "清晨海边，保留真实纹理"
    p = save(client, p)
    q = quote(client, p, ["sample-05"]).json()
    # Moving nodes after a quote is harmless; changing executable content is not.
    p["nodes"][0]["x"] = 456
    p = save(client, p)
    r = run(client, p, q)
    assert r.status_code == 202, r.text
    assert run(client, p, q).json()["id"] == r.json()["id"]
    assert len(calls) == 1 and calls[0][0] == service.reference_path("sample-05")
    assert n["text"] in calls[0][1]
    context = client.get(BASE + f"/canvas/{p['id']}/context").json()
    assert context["job"]["status"] == "completed"
    r = client.post(BASE + f"/canvas/{p['id']}/sync", json={"version": p["version"]})
    assert r.status_code == 200, r.text
    p = r.json()["project"]
    assert p["nodes"][0]["x"] == 456
    result = next(n for n in p["nodes"] if n["data"]["bestseller"] == {"role": "result", "template_id": "sample-05"})
    assert client.get("/oioi/api/assets/" + result["assetId"] + "/file").status_code == 200
    # Free typography operates on the prior real/mock raw image, never resubmits it.
    title = next(n for n in p["nodes"] if n["data"]["bestseller"]["role"] == "title")
    title["text"] = "新标题 335cm"
    p = save(client, p)
    assert client.post(BASE + f"/canvas/{p['id']}/text", json={}).status_code == 200
    assert len(calls) == 1
    linked = client.get(BASE + f"/canvas/{p['id']}/context").json()["source_project_id"]
    assert client.get(BASE + "/projects/" + linked).json()["draft"]["title"] == title["text"]


def test_stale_sync_does_not_overwrite_drag_or_old_projects(client):
    _, p = new(client)
    stale = p["version"]
    p["nodes"][0]["x"] = 789
    p = save(client, p)
    assert client.post(BASE + f"/canvas/{p['id']}/sync", json={"version": stale}).status_code == 409
    assert client.get("/oioi/api/projects/" + p["id"]).json()["nodes"][0]["x"] == 789
    old = client.post("/oioi/api/projects", json={"name": "普通项目"}).json()
    assert client.get(BASE + f"/canvas/{old['id']}/context").json()["error"]["code"] == "NOT_TEMPLATE_CANVAS"


def test_duplicate_canvas_cannot_share_source_paid_state(client):
    _, p = new(client)
    duplicate = client.post("/oioi/api/projects/" + p["id"] + "/duplicate").json()
    assert quote(client, duplicate).json()["error"]["code"] == "CANVAS_LINK_MISMATCH"


def test_source_missing_asset_aborts_without_creating_partial_canvas(client):
    s, p = new(client)
    body = {"template_ids": ["sample-01"], "asset_id": s["draft"]["asset_id"]}
    other = client.post(BASE + "/projects", json=body).json()
    with store.db() as c:
        asset = store.get(c, "asset", body["asset_id"])
    (store.root() / "media" / asset["file"]).unlink()
    response = client.post(BASE + f"/projects/{other['id']}/canvas")
    assert response.status_code == 409
    assert client.get(BASE + "/projects/" + other["id"]).json().get("canvas_project_id") is None


def test_cancelled_quote_cannot_run_or_reopen(client):
    _, p = new(client)
    q = quote(client, p).json()
    r = client.post(BASE + f"/canvas/{p['id']}/quote/cancel", json={"quote_id": q["id"], "confirmed": False})
    assert r.status_code == 200
    assert run(client, p, q).json()["error"]["code"] == "QUOTE_STALE"
    assert client.get(BASE + f"/canvas/{p['id']}/context").json()["pending_quote"] is None


def test_large_normalized_image_import_keeps_original(client, tmp_path):
    from app.bestsellers.canvas_bridge import copied_asset
    raw = io.BytesIO()
    Image.new("RGB", (80, 120), "teal").save(raw, "PNG")
    path = tmp_path / "normalized.png"
    payload = raw.getvalue() + bytes(20 * 1024 * 1024)
    path.write_bytes(payload)
    a = copied_asset(path, "商品.png")
    assert a["width"] == 80 and a["height"] == 120
    assert path.read_bytes() == payload
    assert client.get(a["url"]).status_code == 200
