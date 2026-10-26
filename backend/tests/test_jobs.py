import io
import time

from PIL import Image


def _png_bytes(size=(8, 8), color=(200, 30, 30)):
    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, format="PNG")
    return buf.getvalue()


def _wait_done(client, job_id, timeout=5.0):
    start = time.time()
    while time.time() - start < timeout:
        r = client.get(f"/api/jobs/{job_id}")
        assert r.status_code == 200
        data = r.json()
        if data["status"] in ("COMPLETED", "FAILED"):
            return data
        time.sleep(0.05)
    raise AssertionError("任务未在超时内结束")


def test_health(client):
    assert client.get("/health").json()["status"] == "ok"


def test_upload_and_process_png(client):
    r = client.post(
        "/api/jobs",
        files={"file": ("test.png", _png_bytes(), "image/png")},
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
    r = client.post("/api/jobs", files={"file": ("a.txt", b"hello", "text/plain")})
    assert r.status_code == 400
    assert r.json()["error"]["code"] == "INVALID_FILE_TYPE"


def test_reject_fake_image(client):
    r = client.post(
        "/api/jobs",
        files={"file": ("fake.png", b"not an image", "image/png")},
    )
    assert r.status_code == 400
    assert r.json()["error"]["code"] == "INVALID_FILE_TYPE"


def test_reject_oversize(client, monkeypatch):
    from app import config

    monkeypatch.setattr(config, "MAX_UPLOAD_BYTES", 100)
    r = client.post(
        "/api/jobs",
        files={"file": ("big.png", _png_bytes((50, 50)), "image/png")},
    )
    assert r.status_code == 413
    assert r.json()["error"]["code"] == "FILE_TOO_LARGE"


def test_get_nonexistent_job(client):
    r = client.get("/api/jobs/no-such-id")
    assert r.status_code == 404
    assert r.json()["error"]["code"] == "NOT_FOUND"
