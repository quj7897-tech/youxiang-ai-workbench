"""Prompt transport checks, not claims that a mocked image is photorealistic."""
import io

from PIL import Image

from app.bestsellers import prompts, service
from app.bestsellers.api import Draft
from app.bestsellers.prompt_recipes import RECIPES, canvas_prompt


def test_all_template_briefs_fit_existing_contract_and_keep_authored_addition():
    assert set(RECIPES) == set(service.TEMPLATES)
    for tid in service.TEMPLATES:
        text = canvas_prompt(tid)
        assert 700 <= len(text) <= 1000
        Draft(template_ids=[tid], branch_prompts={tid: text})
    original = "清晨海面，保留黑青与亮黄配色，不新增座椅。"
    enriched = canvas_prompt("sample-05", original)
    assert original in enriched and "相机底座" in enriched
    assert canvas_prompt("sample-05", enriched) == enriched
    # Never trim an existing authored brief to squeeze in automatic text.
    long_original = "保留我的明确需求" * 90
    assert long_original in canvas_prompt("sample-05", long_original)


def test_visible_detailed_node_is_sent_to_model_without_truncation(client, monkeypatch):
    observed = []
    monkeypatch.setattr(service, "provider", lambda: {"configured": True, "key": "test-only", "model": "offline",
                        "base": "https://example.invalid", "unitCost": .2})
    monkeypatch.setattr(service, "enqueue", service.run)

    def generate(cfg, ref, product, prompt, size):
        observed.append(prompt)
        return Image.new("RGB", size, "teal")

    monkeypatch.setattr(service, "generate", generate)
    base = "/api/bestsellers"
    buf = io.BytesIO()
    Image.new("RGB", (60, 120), "teal").save(buf, "PNG")
    aid = client.post(base + "/assets", files={"file": ("product.png", buf.getvalue(), "image/png")}).json()["id"]
    source = client.post(base + "/projects", json={"template_ids": ["sample-05"], "asset_id": aid, "title": "商品"}).json()
    cid = client.post(base + f"/projects/{source['id']}/canvas").json()["canvas_project_id"]
    p = client.get("/oioi/api/projects/" + cid).json()
    node = next(n for n in p["nodes"] if n["data"]["bestseller"].get("role") == "prompt")
    assert node["text"] == canvas_prompt("sample-05")
    q = client.post(base + f"/canvas/{cid}/quote", json={"template_ids": ["sample-05"]})
    assert q.status_code == 201, q.text
    r = client.post(base + f"/canvas/{cid}/run", json={"quote_id": q.json()["id"], "confirmed": True})
    assert r.status_code == 202, r.text
    assert len(observed) == 1 and node["text"] in observed[0]
    assert "用户商品原有可见印刷保持原位置" in observed[0]
    assert "新增文案稍后由程序排版" in observed[0]
    assert "不得使用参考图的品牌" in observed[0]
    assert len(observed[0]) > len(node["text"])
