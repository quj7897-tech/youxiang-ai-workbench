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
        r = client.get(f"/api/setjobs/{job_id}")
        assert r.status_code == 200
        data = r.json()
        if data["status"] in ("COMPLETED", "FAILED"):
            return data
        time.sleep(0.1)
    raise AssertionError("套图任务未在超时内结束")


def test_create_and_complete_setjob(client):
    r = client.post(
        "/api/setjobs",
        data={
            "template_id": "amazon-sup-main-set",
            "product_name": "站立式桨板 SUP",
            "selling_points": "便携,稳定",
        },
        files={"file": ("sup.png", _png_bytes(), "image/png")},
    )
    assert r.status_code == 202
    body = r.json()
    job_id = body["id"]
    assert len(body["images"]) == 7

    data = _wait_done(client, job_id)
    assert data["status"] == "COMPLETED"
    assert len(data["images"]) == 7
    # mock 模式下全部完成
    for img in data["images"]:
        assert img["status"] == "COMPLETED"
        assert img["result_url"] is not None
        # 下载其中一张
        res = client.get(img["result_url"])
        assert res.status_code == 200
        assert res.headers["content-type"].startswith("image/")


def test_setjob_reject_bad_template(client):
    r = client.post(
        "/api/setjobs",
        data={"template_id": "not-exist"},
        files={"file": ("sup.png", _png_bytes(), "image/png")},
    )
    assert r.status_code == 400
    assert r.json()["error"]["code"] == "TEMPLATE_NOT_FOUND"


def test_setjob_reject_bad_file(client):
    r = client.post(
        "/api/setjobs",
        data={"template_id": "amazon-sup-main-set"},
        files={"file": ("a.txt", b"hello", "text/plain")},
    )
    assert r.status_code == 400
    assert r.json()["error"]["code"] == "INVALID_FILE_TYPE"
