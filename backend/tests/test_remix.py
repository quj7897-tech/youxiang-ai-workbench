import io
import time

from PIL import Image


def _png_bytes(size=(8, 8), color=(30, 90, 140)):
    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, format="PNG")
    return buf.getvalue()


def _wait_done(client, job_id, timeout=10.0):
    start = time.time()
    while time.time() - start < timeout:
        r = client.get(f"/api/remix/{job_id}")
        assert r.status_code == 200
        data = r.json()
        if data["status"] in ("COMPLETED", "FAILED"):
            return data
        time.sleep(0.1)
    raise AssertionError("复刻任务未在超时内结束")


def test_create_and_complete_remix(client):
    r = client.post(
        "/api/remix",
        data={"brand": "SUPGO", "title": "全能桨板", "selling_points": "便携,稳定"},
        files={
            "file": ("product.png", _png_bytes(color=(30, 90, 140)), "image/png"),
            "reference": ("ref.png", _png_bytes(color=(180, 120, 40)), "image/png"),
        },
    )
    assert r.status_code == 202
    job_id = r.json()["id"]

    data = _wait_done(client, job_id)
    assert data["status"] == "COMPLETED"
    assert data["result_url"] is not None
    assert data["reference_url"] is not None
    assert data["product_url"] is not None
    assert data["product_info"]["brand"] == "SUPGO"
    assert data["product_info"]["selling_points"] == ["便携", "稳定"]

    res = client.get(data["result_url"])
    assert res.status_code == 200
    assert res.headers["content-type"].startswith("image/")
    assert client.get(data["reference_url"]).status_code == 200
    assert client.get(data["product_url"]).status_code == 200


def test_remix_reject_bad_reference(client):
    r = client.post(
        "/api/remix",
        data={},
        files={
            "file": ("product.png", _png_bytes(), "image/png"),
            "reference": ("a.txt", b"hello", "text/plain"),
        },
    )
    assert r.status_code == 400
    assert r.json()["error"]["code"] == "INVALID_FILE_TYPE"


def test_remix_without_optional_info(client):
    """不填品牌/标题/卖点也能正常完成（回归：修复空文字时文件同路径复制报错）。"""
    r = client.post(
        "/api/remix",
        data={},
        files={
            "file": ("product.png", _png_bytes(color=(30, 90, 140)), "image/png"),
            "reference": ("ref.png", _png_bytes(color=(180, 120, 40)), "image/png"),
        },
    )
    assert r.status_code == 202
    job_id = r.json()["id"]
    data = _wait_done(client, job_id)
    assert data["status"] == "COMPLETED"
    assert data["result_url"] is not None
