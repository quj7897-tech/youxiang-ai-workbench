"""Exercise the actual multipart forms and background workers without a paid model call."""
from io import BytesIO
from pathlib import Path
from uuid import uuid4

import pytest
from PIL import Image

from app.services import processor


def photo(name, color=(10, 150, 20)):
    stream = BytesIO()
    Image.new("RGB", (24, 24), color).save(stream, format="PNG")
    return (name, stream.getvalue(), "image/png")


def create_sku(client, images):
    number = f"SUP-{uuid4().hex[:8]}"
    r = client.post("/api/asset-groups", data={"number": number},
                    files=[("files", image) for image in images])
    assert r.status_code == 201
    return number


@pytest.mark.parametrize("endpoint,style,with_upload", [
    ("setjobs", "sample-05", False), ("aplus", "sample-09", True),
])
def test_assets_reach_generation_and_history(client, monkeypatch, endpoint, style, with_upload):
    number = create_sku(client, [photo("front.png"), photo("side.png")])
    calls = []
    generate = processor.generate_with_references

    def capture(paths, prompt, output, size=None):
        calls.append((list(map(Path, paths)), prompt, size))
        return generate(paths, prompt, output, size)

    monkeypatch.setattr(processor, "generate_with_references", capture)
    req = client.post(f"/api/{endpoint}",
                      data={"sku_number": number, "style_template_id": style, "count": 1, "ratio": "16:9"},
                      files={"file": photo("uploaded.png")} if with_upload else None)
    assert req.status_code == 202, req.text
    record = req.json()
    selection = record["inputs"]
    names = (["uploaded.png"] if with_upload else []) + ["front.png", "side.png"]
    assert [p["filename"] for p in selection["product_images"]] == names
    assert selection["style_template_id"] == style
    assert selection["sku_number"] == number
    assert len(calls) == len(record["images"])
    paths, prompt, size = calls[0]
    assert paths[0].name[:2] == style[-2:]
    assert paths[-1].name == ("original.png" if with_upload else "0.png")
    assert len(paths) == len(names) + 1
    assert "第一张为风格模板" in prompt and "最后一张为商品主参考" in prompt
    if endpoint == "aplus":
        assert size == "2048x1152"
    detail = client.get(f"/api/{endpoint}/{record['id']}").json()
    assert detail["inputs"] == selection
    assert detail["original_filename"] == names[0]
    assert all(image["status"] == "COMPLETED" for image in detail["images"])


def test_large_sku_uses_every_photo(client, monkeypatch):
    colors = [(230,10,20), (12,188,80), (130,18,228), (185,98,34), (22,40,60),
              (201,68,85), (87,150,252), (120,215,57), (10,12,165), (117,0,55)]
    number = create_sku(client, [photo(f"{i}.png", color) for i, color in enumerate(colors)])
    used = []
    old_generate = processor.generate_with_references

    def capture(paths, prompt, output, size=None):
        used.extend(Path(path) for path in paths)
        return old_generate(paths, prompt, output, size)

    monkeypatch.setattr(processor, "generate_with_references", capture)
    req = client.post("/api/aplus", data={"sku_number": number, "count": 1, "style_template_id":"sample-13"})
    assert req.status_code == 202
    assert req.json()["inputs"]["reference_layout"] == "sheets"
    assert req.json()["inputs"]["product_count"] == len(colors)
    assert used[0].name.startswith("13_") and used[-1].name == "0.png"
    sheets = used[1:-1]
    assert len(sheets) == 3
    observed = []
    for sheet in sheets:
        with Image.open(sheet) as img:
            cell = img.width // 2
            observed.extend(img.getpixel((col * cell + cell // 2, row * cell + cell // 2))
                            for col, row in ((0,0), (1,0), (0,1)))
    # JPEG packing changes pixel values slightly; each tile must still identify
    # the expected source photo, in order, without dropping or duplicating one.
    def nearest_color(pixel):
        return min(colors, key=lambda value: sum((a-b)**2 for a,b in zip(pixel, value)))

    assert [nearest_color(pixel) for pixel in observed] == colors[1:]


@pytest.mark.parametrize("endpoint,wrong_template", [("setjobs", "sample-09"), ("aplus", "sample-05")])
def test_invalid_or_missing_selection(client, endpoint, wrong_template):
    number = create_sku(client, [photo("one.png")])
    for form, status, code in [
        ({"sku_number": number, "style_template_id": wrong_template}, 400, "INVALID_STYLE_TEMPLATE"),
        ({"sku_number": number[:-1]}, 404, "SKU_NOT_FOUND"),
        ({"style_template_id": wrong_template}, 400, "PRODUCT_REQUIRED"),
    ]:
        response = client.post(f"/api/{endpoint}", data=form)
        assert response.status_code == status
        assert response.json()["error"]["code"] == code


def test_provider_receives_ordered_visual_references(client, monkeypatch):
    import json

    number = create_sku(client, [photo("board.png", (70, 140, 210)), photo("detail.png", (220, 65, 25))])
    requests = []
    monkeypatch.setattr(processor.config, "IMAGE_API_KEY", "local-test-only")
    monkeypatch.setattr(processor.config, "IMAGE_API_BASE_URL", "https://test.invalid")

    def answer(req, timeout=None):
        if req.data:
            requests.append(json.loads(req.data))
            return BytesIO(b'{"data":[{"url":"https://test.invalid/output"}]}')
        return BytesIO(photo("output.png")[1])

    monkeypatch.setattr(processor.urllib.request, "urlopen", answer)
    r = client.post("/api/aplus", data={"sku_number": number, "style_template_id": "sample-13",
                                       "count": 1, "ratio": "16:9"})
    assert r.status_code == 202
    assert len(requests) == 1
    payload = requests[0]
    assert payload["size"] == "2048x1152"
    assert len(set(payload["image"])) == 3
    assert all(uri.startswith("data:image/jpeg;base64,") for uri in payload["image"])
    assert "第一张为风格模板" in payload["prompt"]
    detail = client.get(f"/api/aplus/{r.json()['id']}").json()
    assert detail["images"][0]["status"] == "COMPLETED"
