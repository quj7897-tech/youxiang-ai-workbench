import io
import json
import time
from pathlib import Path

import pytest
from PIL import Image


def _png_bytes(size=(8, 8), color=(40, 90, 180)):
    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, format="PNG")
    return buf.getvalue()


def _wait_done(client, job_id, timeout=5.0):
    start = time.time()
    while time.time() - start < timeout:
        r = client.get(f"/api/aplus/{job_id}")
        assert r.status_code == 200
        data = r.json()
        if data["status"] in ("COMPLETED", "FAILED"):
            return data
        time.sleep(0.05)
    raise AssertionError("任务未在超时内结束")


def test_create_aplus_default(client):
    r = client.post(
        "/api/aplus",
        files={"file": ("p.png", _png_bytes(), "image/png")},
        data={"brand": "桨桨", "title": "新手竞速桨板", "selling_points": "双层加厚,海上冲浪"},
    )
    assert r.status_code == 202
    body = r.json()
    assert body["status"] == "PENDING"
    assert len(body["images"]) == 4  # 默认 4 张
    assert body["images"][0]["module_type"] == "banner"

    data = _wait_done(client, body["id"])
    assert data["status"] == "COMPLETED"
    assert all(i["status"] == "COMPLETED" for i in data["images"])
    res = client.get(data["images"][0]["result_url"])
    assert res.status_code == 200
    assert res.headers["content-type"].startswith("image/")


def test_create_aplus_custom_ratio_and_count(client):
    r = client.post(
        "/api/aplus",
        files={"file": ("p.png", _png_bytes(), "image/png")},
        data={"ratio": "16:9", "count": 2, "platform": "taobao"},
    )
    assert r.status_code == 202
    body = r.json()
    assert len(body["images"]) == 2
    assert body["ratio"] == "16:9"
    assert body["platform"] == "taobao"
    data = _wait_done(client, body["id"])
    assert data["status"] == "COMPLETED"


def test_reject_bad_ratio(client):
    r = client.post(
        "/api/aplus",
        files={"file": ("p.png", _png_bytes(), "image/png")},
        data={"ratio": "5:7"},
    )
    assert r.status_code == 400
    assert r.json()["error"]["code"] == "INVALID_RATIO"


def test_reject_wrong_extension(client):
    r = client.post("/api/aplus", files={"file": ("a.txt", b"x", "text/plain")})
    assert r.status_code == 400
    assert r.json()["error"]["code"] == "INVALID_FILE_TYPE"


def test_module_plan_preserves_types_order_and_per_frame_references(client, monkeypatch):
    from app.services import processor

    calls = []
    original = processor.generate_with_references

    def capture(paths, prompt, output, size):
        calls.append(([Path(p).name for p in paths], prompt))
        return original(paths, prompt, output, size)

    monkeypatch.setattr(processor, "generate_with_references", capture)
    plan = [{"type":"use","referenceIndex":0,"styleTemplateId":"sample-09","title":"登板"},
            {"type":"spec","previewIndex":0}]
    exact = _png_bytes((17, 8), (0, 255, 155))
    result = client.post("/api/aplus", data={"module_plan":json.dumps(plan),"count":"8"},
                         files=[("file",("product.png",_png_bytes(),"image/png")),
                                ("reference_files",("visual.png",_png_bytes(),"image/png")),
                                ("preview_files",("layout.png",exact,"image/png"))])
    assert result.status_code == 202, result.text
    job = _wait_done(client, result.json()["id"])
    assert [(img["module_type"], img["name"], img["render_mode"]) for img in job["images"]] == [
        ("use", "使用演示", "mock"), ("spec", "规格与选型", "canvas")]
    assert len(calls) == 1
    paths, prompt = calls[0]
    assert paths[0].startswith("09_") and paths[1:] == ["reference-0.png","original.png"]
    assert "使用演示" in prompt and "登板" in prompt
    with Image.open(io.BytesIO(client.get(job["images"][1]["result_url"]).content)) as actual:
        assert actual.size == (17,8)
        assert actual.convert("RGB").tobytes() == Image.open(io.BytesIO(exact)).tobytes()


def test_one_approved_frame_without_model_or_product_upload(client, monkeypatch):
    from app.services import processor

    monkeypatch.setattr(processor, "generate_with_references", lambda *args: pytest.fail("canvas invoked AI"))
    result = client.post("/api/aplus", data={"module_plan":'[{"type":"scene","previewIndex":0}]'},
                         files={"preview_files":("scene.png",_png_bytes(),"image/png")})
    assert result.status_code == 202
    job = _wait_done(client, result.json()["id"])
    assert job["original_url"] is None
    assert [(img["module_type"],img["render_mode"]) for img in job["images"]] == [("scene","canvas")]


@pytest.mark.parametrize("plan", ["[]",'[{"type":"banner"}]','[{"type":"scene","previewIndex":0}]',
                                 '[{"type":"kit","referenceIndex":-1}]'])
def test_invalid_module_plans(client, plan):
    result=client.post("/api/aplus", data={"module_plan":plan},files={"file":("p.png",_png_bytes(),"image/png")})
    assert result.status_code == 400


def test_carousel_result_keeps_flat_order_and_parallel_group(client):
    plan = [
        {"type":"hero","groupId":"hero","frameIndex":0},
        {"type":"detail","groupId":"deck","frameIndex":0},
        {"type":"detail","groupId":"deck","frameIndex":1},
        {"type":"kit","groupId":"kit","frameIndex":0},
    ]
    r=client.post("/api/aplus",data={"module_plan":json.dumps(plan)},
                  files={"file":("p.png",_png_bytes(),"image/png")})
    assert r.status_code == 202, r.text
    expected = [(0,"hero",0),(1,"deck",0),(2,"deck",1),(3,"kit",0)]
    for job in (r.json(),_wait_done(client,r.json()["id"])):
        assert [(img["order"],img["group_id"],img["frame_index"]) for img in job["images"]] == expected


def test_one_carousel_frame_keeps_original_index(client):
    r=client.post("/api/aplus",data={"module_plan":'[{"type":"detail","groupId":"deck","frameIndex":7}]'},
                  files={"file":("p.png",_png_bytes(),"image/png")})
    assert r.status_code == 202, r.text
    frame = _wait_done(client,r.json()["id"])["images"][0]
    assert (frame["order"],frame["group_id"],frame["frame_index"]) == (0,"deck",7)


def test_full_three_carousels_can_use_all_24_frames():
    from app.services.aplus_frames import parse_plan

    plan = [{"type":kind} for kind in ("detail","scene","use") for _ in range(8)]
    frames = parse_plan(json.dumps(plan), [], [])
    assert [(item.groupId,item.frameIndex) for item in frames] == [
        (kind, i) for kind in ("detail","scene","use") for i in range(8)]


@pytest.mark.parametrize("plan", [
    [{"type":"hero","groupId":"deck","frameIndex":0},{"type":"detail","groupId":"deck","frameIndex":1}],
    [{"type":"detail","groupId":"deck","frameIndex":1}]*2,
    [{"type":"scene","groupId":"invalid group"}],
    [{"type":"scene","frameIndex":8}],
    [{"type":"detail","groupId":"deck"}]*9,
    [{"type":"detail","groupId":f"deck-{i}"} for i in range(25)],
])
def test_invalid_carousel_plans(client, plan):
    r=client.post("/api/aplus",data={"module_plan":json.dumps(plan)},
                  files={"file":("p.png",_png_bytes(),"image/png")})
    assert r.status_code == 400 and r.json()["error"]["code"] == "INVALID_MODULE_PLAN"


def test_frame_materials_without_sku_reach_model_per_frame(client, monkeypatch):
    from app.services import processor

    calls = []
    generate = processor.generate_with_references

    def capture(paths, prompt, output, size):
        calls.append(([Path(p).name for p in paths], [Image.open(p).size for p in paths], prompt, size))
        return generate(paths, prompt, output, size)

    monkeypatch.setattr(processor, "generate_with_references", capture)
    views = [{"fileIndex": 0, "role": "主体正面"}, {"fileIndex": 1, "role": "EVA 纹理"}]
    refs = [{"fileIndex": 0, "purposes": ["人物动作"], "note": "只参考双脚站位"},
            {"fileIndex": 1, "purposes": ["标题排版"], "note": "仅借右侧标题",
             "region": {"x": 0.5, "y": 0, "width": 0.5, "height": 1}}]
    plan = [{"type": "detail", "products": views, "references": refs, "brief": "把手放在右下",
             "styleTemplateId": "sample-09", "templateNote": "只参考圆窗", "composition": "scene-details",
             "ratio": "2.4:1"},
            {"type": "kit", "products": [views[1]], "references": [refs[0]]}]
    files = [("product_files", ("board.png", _png_bytes((18, 6)), "image/png")),
             ("product_files", ("eva.png", _png_bytes((9, 9)), "image/png")),
             ("reference_files", ("pose.png", _png_bytes((7, 9)), "image/png")),
             ("reference_files", ("layout.png", _png_bytes((16, 8)), "image/png"))]
    r = client.post("/api/aplus", data={"module_plan": json.dumps(plan)}, files=files)
    assert r.status_code == 202, r.text
    job = _wait_done(client, r.json()["id"])
    assert [f["render_mode"] for f in job["images"]] == ["mock", "mock"]
    assert job["original_filename"] == "board.png"
    assert client.get(job["original_url"]).status_code == 200
    names, dimensions, prompt, size = calls[0]
    assert names[0].startswith("09_") and names[1:] == [
        "reference-0.png", "reference-0-1-crop.png", "product-1.png", "product-0.png"]
    assert dimensions[2:] == [(8, 8), (9, 9), (18, 6)] and size == "2400x1000"
    for tokens in (("第1张", "只参考圆窗"), ("第2张", "只参考双脚站位"), ("第3张", "仅借右侧标题"),
                   ("第4张", "EVA 纹理"), ("第5张", "主体正面")):
        binding = prompt.split(tokens[0], 1)[1].split("第", 1)[0]
        assert tokens[1] in binding
    assert "把手放在右下" in prompt and "局部放大窗" in prompt
    assert calls[1][0] == ["reference-0.png", "product-1.png"]
    assert "只参考圆窗" not in calls[1][2] and "把手放在右下" not in calls[1][2]


def test_frame_uses_only_chosen_sku_view(client, monkeypatch):
    from app.services import processor
    from uuid import uuid4

    sku = client.post("/api/asset-groups", data={"number": uuid4().hex, "name": "桨板"},
                      files=[("files", ("front.png", _png_bytes((5, 5)), "image/png")),
                             ("files", ("handle.png", _png_bytes((10, 8)), "image/png"))]).json()
    paths_used = []
    generate = processor.generate_with_references

    def capture(paths, prompt, output, size):
        paths_used.extend(Path(p).name for p in paths)
        return generate(paths, prompt, output, size)

    monkeypatch.setattr(processor, "generate_with_references", capture)
    plan = [{"type": "detail", "products": [{"groupId": sku["id"], "order": 1, "role": "把手细节"}]}]
    r = client.post("/api/aplus", data={"module_plan": json.dumps(plan)})
    assert r.status_code == 202, r.text
    job = _wait_done(client, r.json()["id"])
    assert paths_used == ["1.png"] and job["original_filename"] == "handle.png"
    plan[0]["products"][0]["order"] = 999
    r = client.post("/api/aplus", data={"module_plan": json.dumps(plan)})
    assert r.status_code == 404 and r.json()["error"]["code"] == "SKU_VIEW_NOT_FOUND"


def test_frame_needs_own_product_or_shared_unless_approved(client):
    plan = [{"type": "use", "products": [{"fileIndex": 0}]}, {"type": "spec"}]
    product = ("product_files", ("board.png", _png_bytes(), "image/png"))
    r = client.post("/api/aplus", data={"module_plan": json.dumps(plan)}, files=[product])
    assert r.status_code == 400 and r.json()["error"]["code"] == "PRODUCT_REQUIRED"


def test_approved_frame_skips_model_with_many_inputs(client, monkeypatch):
    from app.services import processor
    monkeypatch.setattr(processor, "generate_with_references", lambda *args: pytest.fail("unexpected model call"))
    plan = [{"type": "detail", "products": [{"fileIndex": 0}], "references": [{"fileIndex": 0}],
             "brief": "已确认", "previewIndex": 0}]
    exact = _png_bytes((29, 12), (140, 66, 55))
    r = client.post("/api/aplus", data={"module_plan": json.dumps(plan)}, files=[
        ("product_files", ("product.png", _png_bytes(), "image/png")),
        ("reference_files", ("style.png", _png_bytes(), "image/png")),
        ("preview_files", ("confirmed.png", exact, "image/png"))])
    assert r.status_code == 202, r.text
    item = _wait_done(client, r.json()["id"])["images"][0]
    assert item["render_mode"] == "canvas"
    with Image.open(io.BytesIO(client.get(item["result_url"]).content)) as img:
        assert img.convert("RGB").tobytes() == Image.open(io.BytesIO(exact)).tobytes()


def test_contact_sheets_preserve_instructions_and_main_view(tmp_path):
    from app.services.aplus_materials import labeled_inputs

    def picture(name):
        path = tmp_path / f"{name}.png"
        path.write_bytes(_png_bytes())
        return str(path)

    refs = [{"path": picture(f"r{i}"), "purposes": ["排版"], "note": f"参考说明[{i}]"} for i in range(9)]
    views = [{"path": picture(f"p{i}"), "role": f"产品位置[{i}]"} for i in range(8)]
    paths, guide = labeled_inputs(None, None, refs, views, "", tmp_path / "frame.png")
    assert len(paths) <= 8 and paths[-1] == views[0]["path"]
    assert all(Path(path).is_file() for path in paths)
    assert all(ref["note"] in guide for ref in refs)
    assert all(view["role"] in guide for view in views)


def test_reference_only_uses_numbered_sources_and_layout_guide(client, monkeypatch):
    from app.services import processor

    calls = []
    generate = processor.generate_with_references

    def capture(paths, prompt, output, size):
        calls.append(([Path(path).name for path in paths], prompt))
        return generate(paths, prompt, output, size)

    monkeypatch.setattr(processor, "generate_with_references", capture)
    brief = "参考图1取人物，参考图2取标题，模板参考只取色调。"
    plan = [{"type": "scene", "references": [{"fileIndex": 0}, {"fileIndex": 1}],
             "styleTemplateId": "sample-09", "brief": brief, "layoutGuideIndex": 0}]
    r = client.post("/api/aplus", data={"module_plan": json.dumps(plan)}, files=[
        ("reference_files", ("pose.png", _png_bytes((24, 12)), "image/png")),
        ("reference_files", ("type.png", _png_bytes((6, 9)), "image/png")),
        ("layout_guide_files", ("layout.png", _png_bytes((80, 45)), "image/png")),
    ])
    assert r.status_code == 202, r.text
    job = _wait_done(client, r.json()["id"])
    assert job["original_url"] is None and job["inputs"] is None
    assert job["images"][0]["render_mode"] == "mock"
    paths, prompt = calls[0]
    assert paths[0].startswith("09_") and paths[1:] == ["reference-1.png", "guide-0.png", "reference-0.png"]
    for expected in (brief, "第1张：参考图3（模板参考）", "第2张：参考图2",
                     "第3张是构图草稿", "第4张：参考图1", "本张未提供商品实拍"):
        assert expected in prompt
    assert "商品主参考" not in prompt
    with Image.open(io.BytesIO(client.get(job["images"][0]["result_url"]).content)) as result:
        assert result.size == (48, 24)  # mock transforms the first reference, never the guide


def test_reference_only_frames_are_independent_from_other_products(client, monkeypatch):
    from app.services import processor

    calls = []
    generate = processor.generate_with_references

    def capture(paths, prompt, output, size):
        calls.append(([Path(path).name for path in paths], prompt))
        return generate(paths, prompt, output, size)

    monkeypatch.setattr(processor, "generate_with_references", capture)
    plan = [{"type": "hero", "products": [{"fileIndex": 0}]},
            {"type": "use", "references": [{"fileIndex": 0}], "brief": "参考图1仅参考手势"},
            {"type": "detail", "styleTemplateId": "sample-09", "brief": "模板参考只取纹理"}]
    r = client.post("/api/aplus", data={"module_plan": json.dumps(plan)}, files=[
        ("product_files", ("board.png", _png_bytes(), "image/png")),
        ("reference_files", ("hand.png", _png_bytes(), "image/png")),
    ])
    assert r.status_code == 202, r.text
    done = _wait_done(client, r.json()["id"])
    assert [i["render_mode"] for i in done["images"]] == ["mock"] * 3
    assert calls[0][0] == ["product-0.png"] and "产品图1，商品主参考" in calls[0][1]
    assert calls[1][0] == ["reference-0.png"] and "第1张：参考图1" in calls[1][1]
    assert len(calls[2][0]) == 1 and calls[2][0][0].startswith("09_")
    assert "第1张：参考图1（模板参考）" in calls[2][1]
    assert all("商品主参考" not in prompt for _, prompt in calls[1:])


def test_confirmed_product_mask_is_used_before_model_jpeg_conversion(client, monkeypatch):
    from app.services import processor

    captured = []
    generate = processor.generate_with_references

    def capture(paths, prompt, output, size):
        with Image.open(paths[-1]) as photo:
            captured.append((photo.getpixel((0, 0)), photo.getpixel((4, 4)), prompt))
        return generate(paths, prompt, output, size)

    monkeypatch.setattr(processor, "generate_with_references", capture)
    # Invisible pixels still have RGB values in a PNG. They must never leak
    # into the JPEG reference that reaches a generator.
    cutout = Image.new("RGBA", (8, 8), (226, 15, 40, 0))
    cutout.paste((20, 116, 155, 255), (2, 2, 6, 6))
    buf = io.BytesIO()
    cutout.save(buf, format="PNG")
    plan = [{"type": "detail", "products": [{"fileIndex": 0, "maskSource": "manual"}]}]
    response = client.post("/api/aplus", data={"module_plan": json.dumps(plan)},
                           files=[("product_files", ("masked.png", buf.getvalue(), "image/png"))])
    assert response.status_code == 202, response.text
    assert _wait_done(client, response.json()["id"])["status"] == "COMPLETED"
    assert captured[0][:2] == ((255, 255, 255), (20, 116, 155))
    assert "已按本张确认的商品蒙版去底" in captured[0][2]
