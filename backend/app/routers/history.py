"""统一生成历史：把工作台各功能任务与 Oioi 画布任务合并成一份时间线。

数据互通的核心之一——生成历史互通。工作台任务存于 app.db（SQLAlchemy），
画布任务存于 oioi_canvas/data/workspace.sqlite3（raw SQLite），这里合并返回。
每条记录附带 results（生图结果地址），供前端点击查看结果。
"""

import json

import httpx
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..db import get_db
from ..errors import err
from ..models import (
    AplusImage,
    AplusJob,
    ClarifyJob,
    Job,
    RemixJob,
    SetImage,
    SetJob,
    VideoJob,
)
from oioi_canvas import server as oioi_server

router = APIRouter(prefix="/api", tags=["history"])

# Oioi 画布任务 kind → 中文
CANVAS_KIND_LABEL = {
    "image": "画布·图片生成",
    "layers": "画布·图层拆分",
    "chat": "画布·Agent 对话",
    "reverse": "画布·反推提示词",
    "video": "画布·视频生成",
    "tts": "画布·配音",
    "trim": "画布·视频剪辑",
    "extract-audio": "画布·提取音频",
    "replace-audio": "画布·替换音频",
}


def _from_ts(ts):
    from datetime import datetime, timezone

    # SQLite 读取的工作台 created_at 是 naive datetime，这里也转成 naive UTC，
    # 避免排序时 offset-naive 与 offset-aware 混用报错。
    return datetime.fromtimestamp(ts, tz=timezone.utc).replace(tzinfo=None)


def _workbench_entries(db: Session):
    entries = []

    def add(model, label, name_fn, results_fn):
        for row in db.query(model).all():
            created = getattr(row, "created_at", None)
            if created is None:
                continue
            entries.append(
                {
                    "id": row.id,
                    "source": "workbench",
                    "type": label,
                    "status": row.status,
                    "name": name_fn(row),
                    "created_at": created,
                    "results": results_fn(row),
                }
            )

    def single_result(url_template, kind="image"):
        def fn(row):
            if row.status != "COMPLETED":
                return []
            return [{"type": kind, "url": url_template.format(id=row.id)}]
        return fn

    def set_results(db, model, job_attr, url_template):
        def fn(row):
            imgs = (
                db.query(model)
                .filter(getattr(model, job_attr) == row.id, model.status == "COMPLETED")
                .order_by(model.order)
                .all()
            )
            return [
                {"type": "image", "url": url_template.format(job_id=row.id, order=i.order)}
                for i in imgs
            ]
        return fn

    add(
        Job,
        "商品精修",
        lambda r: r.original_filename,
        single_result("/api/jobs/{id}/result"),
    )
    add(
        SetJob,
        "主图套图",
        lambda r: r.original_filename,
        set_results(db, SetImage, "set_job_id", "/api/setjobs/{job_id}/images/{order}"),
    )
    add(
        RemixJob,
        "爆款复刻",
        lambda r: r.product_filename or r.reference_filename,
        single_result("/api/remix/{id}/result"),
    )
    add(
        ClarifyJob,
        "图片变清晰",
        lambda r: r.original_filename,
        single_result("/api/clarify/{id}/result"),
    )
    add(
        AplusJob,
        "A+ 详情页",
        lambda r: r.original_filename,
        set_results(db, AplusImage, "aplus_job_id", "/api/aplus/{job_id}/images/{order}"),
    )
    add(
        VideoJob,
        "爆款视频",
        lambda r: r.original_filename,
        single_result("/api/videos/{id}/result", kind="video"),
    )
    return entries


def _canvas_entries():
    entries = []
    try:
        with oioi_server.db() as c:
            rows = c.execute(
                "SELECT payload FROM jobs WHERE owner='default'"
            ).fetchall()
    except Exception:
        return entries
    for (payload,) in rows:
        j = json.loads(payload)
        created = j.get("createdAt")
        if not created:
            continue
        results = [
            {"type": a.get("type", "image"), "url": a.get("url")}
            for a in j.get("resultAssets", [])
            if a.get("url")
        ]
        entries.append(
            {
                "id": j.get("id"),
                "source": "canvas",
                "type": CANVAS_KIND_LABEL.get(j.get("kind"), f"画布·{j.get('kind')}"),
                "status": j.get("status"),
                "name": j.get("kind") or "",
                "created_at": _from_ts(created),
                "results": results,
            }
        )
    return entries


@router.get("/history")
def unified_history(db: Session = Depends(get_db)):
    entries = _workbench_entries(db) + _canvas_entries()
    entries.sort(key=lambda e: e["created_at"], reverse=True)
    return {
        "items": [
            {
                **e,
                "created_at": e["created_at"].isoformat(),
            }
            for e in entries
        ]
    }


@router.get("/canvas/assets")
def canvas_assets():
    """工作台可读取画布素材库（用户数据互通：画布上传的图片/视频可供工作台使用）。"""
    items = []
    try:
        with oioi_server.db() as c:
            rows = c.execute(
                "SELECT payload FROM assets WHERE owner='default'"
            ).fetchall()
    except Exception:
        return {"items": items}
    for (payload,) in rows:
        a = json.loads(payload)
        items.append(
            {
                "id": a.get("id"),
                "name": a.get("name"),
                "type": a.get("type"),
                "url": a.get("url"),
                "width": a.get("width"),
                "height": a.get("height"),
                "duration": a.get("duration"),
            }
        )
    items.sort(key=lambda x: x.get("name") or "", reverse=True)
    return {"items": items}


class CanvasImport(BaseModel):
    url: str = Field(min_length=1, max_length=500)
    name: str = Field(default="工作台结果", max_length=150)


@router.post("/canvas/import")
def import_to_canvas(body: CanvasImport):
    """把工作台的生图结果导入画布素材库（用户数据互通的反向：工作台图进画布）。"""
    # 安全约束：只允许导入工作台自己的结果路径（/api/...），防 SSRF
    if not body.url.startswith("/api/"):
        return err(400, "INVALID_URL", "只能导入工作台生成结果")
    try:
        with httpx.Client(base_url="http://127.0.0.1:8011", timeout=120, trust_env=False) as client:
            resp = client.get(body.url)
            if resp.status_code != 200:
                return err(404, "RESULT_NOT_FOUND", "结果不存在")
            raw = resp.content
    except httpx.HTTPError:
        return err(502, "FETCH_FAILED", "读取结果失败")
    if not raw:
        return err(400, "EMPTY_RESULT", "结果内容为空")
    try:
        asset = oioi_server.store_asset("default", body.name, raw)
    except Exception:
        return err(400, "IMPORT_FAILED", "导入画布素材库失败")
    return asset
