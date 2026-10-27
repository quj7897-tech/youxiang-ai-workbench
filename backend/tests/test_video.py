import io
import time

from PIL import Image


def _png_bytes(size=(8, 8), color=(40, 90, 180)):
    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, format="PNG")
    return buf.getvalue()


def _wait_done(client, job_id, timeout=5.0):
    start = time.time()
    while time.time() - start < timeout:
        r = client.get(f"/api/videos/{job_id}")
        assert r.status_code == 200
        data = r.json()
        if data["status"] in ("COMPLETED", "FAILED"):
            return data
        time.sleep(0.05)
    raise AssertionError("任务未在超时内结束")


def test_list_scenes(client):
    r = client.get("/api/videos/scenes")
    assert r.status_code == 200
    assert "海边" in r.json()["scenes"]


def test_create_video_mock(client):
    r = client.post(
        "/api/videos",
        files={"file": ("p.png", _png_bytes(), "image/png")},
        data={"platform": "taobao", "scene": "海边"},
    )
    assert r.status_code == 202
    body = r.json()
    assert body["platform"] == "taobao"
    assert body["scene"] == "海边"
    assert body["processor_mode"] == "mock"

    data = _wait_done(client, body["id"])
    assert data["status"] == "COMPLETED"
    assert data["result_url"] is not None
    assert client.get(data["result_url"]).status_code == 200


def test_reject_bad_platform(client):
    r = client.post(
        "/api/videos",
        files={"file": ("p.png", _png_bytes(), "image/png")},
        data={"platform": "ebay"},
    )
    assert r.status_code == 400
    assert r.json()["error"]["code"] == "INVALID_PLATFORM"


def test_reject_wrong_extension(client):
    r = client.post("/api/videos", files={"file": ("a.txt", b"x", "text/plain")})
    assert r.status_code == 400
    assert r.json()["error"]["code"] == "INVALID_FILE_TYPE"
