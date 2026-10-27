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
