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
        r = client.get(f"/api/clarify/{job_id}")
        assert r.status_code == 200
        data = r.json()
        if data["status"] in ("COMPLETED", "FAILED"):
            return data
        time.sleep(0.05)
    raise AssertionError("任务未在超时内结束")


def test_upload_and_clarify_png(client):
    r = client.post(
        "/api/clarify",
        files={"file": ("blurry.png", _png_bytes(), "image/png")},
    )
    assert r.status_code == 202
    body = r.json()
    job_id = body["id"]
    assert body["status"] == "PENDING"

    data = _wait_done(client, job_id)
    assert data["status"] == "COMPLETED"
    assert data["result_url"] is not None
    assert data["processor_mode"] == "mock"

    res = client.get(data["result_url"])
    assert res.status_code == 200
    assert res.headers["content-type"].startswith("image/")
    assert client.get(data["original_url"]).status_code == 200


def test_reject_wrong_extension(client):
    r = client.post("/api/clarify", files={"file": ("a.txt", b"hello", "text/plain")})
    assert r.status_code == 400
    assert r.json()["error"]["code"] == "INVALID_FILE_TYPE"
