import io
import json

from PIL import Image
from app.routers import sam2
from app.services.sam2_mask import MODEL


def image_file():
    source = Image.new("RGBA", (6, 4), (11, 44, 70, 255))
    source.putpixel((1, 1), (11, 44, 70, 48))
    stream = io.BytesIO()
    source.save(stream, "PNG")
    return {"file": ("board.png", stream.getvalue(), "image/png")}


def test_no_checkpoint_is_reported_and_never_fakes_inference(client, monkeypatch, tmp_path):
    monkeypatch.setenv("SAM2_CHECKPOINT", str(tmp_path / "absent.pt"))
    assert client.get("/api/aplus/sam2/status").json()["available"] is False
    result = client.post("/api/aplus/sam2/segment", files=image_file(), data={"points": '[{"x":0.5,"y":0.4,"label":1}]'})
    assert result.status_code == 503
    assert result.json()["error"]["code"] == "SAM2_UNAVAILABLE"


def test_bad_clicks_rejected(client):
    for clicks in ([], [{"x": 1.3, "y": 0, "label": 1}], [{"x": 0, "y": 0.3, "label": 0}]):
        r = client.post("/api/aplus/sam2/segment", files=image_file(), data={"points": json.dumps(clicks)})
        assert r.status_code == 422


def test_returns_original_pixels_and_clips_alpha(client, monkeypatch):
    def mask(image, key, points):
        assert image.size == (6, 4) and len(key) == 32
        assert [(p.x, p.y, p.label) for p in points] == [(0.3, 0.2, 1), (1.0, 1.0, 0)]
        result = Image.new("L", image.size, 255)
        result.putpixel((5, 3), 0)
        return result
    monkeypatch.setattr(sam2.segmenter, "mask", mask)
    r = client.post("/api/aplus/sam2/segment", files=image_file(),
                    data={"points": '[{"x":0.3,"y":0.2,"label":1},{"x":1,"y":1,"label":0}]'})
    assert r.status_code == 200 and r.headers["content-type"] == "image/png"
    assert r.headers["x-mask-model"] == MODEL
    with Image.open(io.BytesIO(r.content)) as result:
        assert (result.size, result.mode) == ((6, 4), "RGBA")
        assert result.getpixel((1, 1)) == (11, 44, 70, 48)
        assert result.getpixel((5, 3)) == (11, 44, 70, 0)
