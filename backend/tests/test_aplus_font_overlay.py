import io
import json
from pathlib import Path

from PIL import Image


def image_bytes(image):
    output = io.BytesIO()
    image.save(output, format="PNG")
    return output.getvalue()


def test_font_overlay_applies_after_generation_and_survives_reload(client, monkeypatch):
    from app.services import processor

    prompt_seen = []

    def generate(paths, prompt, output, size):
        prompt_seen.append(prompt)
        Path(output).parent.mkdir(parents=True, exist_ok=True)
        Image.new("RGB", (40, 20), (5, 60, 90)).save(output)
        return "model"

    monkeypatch.setattr(processor, "generate_with_references", generate)
    guide = image_bytes(Image.new("RGB", (20, 10), (50, 100, 120)))
    overlay = Image.new("RGBA", (20, 10), (0, 0, 0, 0))
    for x in range(2, 8):
        for y in range(2, 6):
            overlay.putpixel((x, y), (255, 255, 255, 255))
    plan = [{"type": "scene", "layoutGuideIndex": 0, "fontOverlayIndex": 0,
             "products": [{"fileIndex": 0, "role": "主体正面"}]}]
    result = client.post("/api/aplus", data={"module_plan": json.dumps(plan)}, files=[
        ("layout_guide_files", ("guide.png", guide, "image/png")),
        ("font_overlay_files", ("text.png", image_bytes(overlay), "image/png")),
        ("product_files", ("product.png", guide, "image/png")),
    ])
    assert result.status_code == 202, result.text
    job = client.get("/api/aplus/" + result.json()["id"]).json()
    assert job["status"] == "COMPLETED", job["images"][0]["error"]
    assert "不要绘制任何文字" in prompt_seen[0]
    image = Image.open(io.BytesIO(client.get(job["images"][0]["result_url"]).content)).convert("RGB")
    assert image.size == (40, 20)
    assert image.getpixel((10, 6)) == (255, 255, 255)
    assert image.getpixel((30, 15)) == (5, 60, 90)


def test_font_overlay_must_have_matching_transparent_png(client):
    guide = image_bytes(Image.new("RGB", (20, 10), (0, 0, 0)))
    plan = [{"type": "scene", "layoutGuideIndex": 0, "fontOverlayIndex": 0}]
    for overlay in (Image.new("RGB", (20, 10)), Image.new("RGBA", (10, 10))):
        result = client.post("/api/aplus", data={"module_plan": json.dumps(plan)}, files=[
            ("layout_guide_files", ("guide.png", guide, "image/png")),
            ("font_overlay_files", ("text.png", image_bytes(overlay), "image/png")),
        ])
        assert result.status_code == 400
        assert result.json()["error"]["code"] == "INVALID_FONT_OVERLAY"


def test_mock_uses_guide_as_background_when_product_has_different_aspect(client, monkeypatch):
    from app import config

    monkeypatch.setattr(config, "IMAGE_API_KEY", "")
    guide = image_bytes(Image.new("RGB", (20, 10), (20, 80, 120)))
    product = image_bytes(Image.new("RGB", (10, 20), (0, 0, 0)))
    overlay = Image.new("RGBA", (20, 10), (0, 0, 0, 0))
    for x in range(2, 8):
        for y in range(2, 6):
            overlay.putpixel((x, y), (255, 255, 255, 255))
    plan = [{"type": "scene", "layoutGuideIndex": 0, "fontOverlayIndex": 0,
             "products": [{"fileIndex": 0, "role": "主体正面"}]}]
    result = client.post("/api/aplus", data={"module_plan": json.dumps(plan)}, files=[
        ("layout_guide_files", ("guide.png", guide, "image/png")),
        ("font_overlay_files", ("text.png", image_bytes(overlay), "image/png")),
        ("product_files", ("product.png", product, "image/png")),
    ])
    assert result.status_code == 202
    job = client.get("/api/aplus/" + result.json()["id"]).json()
    assert job["status"] == "COMPLETED", job["images"][0]["error"]
    assert job["images"][0]["render_mode"] == "mock"
    image = Image.open(io.BytesIO(client.get(job["images"][0]["result_url"]).content)).convert("RGB")
    assert image.size == (40, 20)
    assert image.getpixel((10, 6)) == (255, 255, 255)
