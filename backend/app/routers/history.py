"""统一生成历史：把工作台各功能任务与 Oioi 画布任务合并成一份时间线。

数据互通的核心之一——生成历史互通。工作台任务存于 app.db（SQLAlchemy），
画布任务存于 oioi_canvas/data/workspace.sqlite3（raw SQLite），这里合并返回。
"""

import json

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import AplusJob, ClarifyJob, Job, RemixJob, SetJob, VideoJob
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


def _workbench_entries(db: Session):
    entries = []

    def add(model, label, name_fn):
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
                }
            )

    add(Job, "商品精修", lambda r: r.original_filename)
    add(SetJob, "主图套图", lambda r: r.original_filename)
    add(RemixJob, "爆款复刻", lambda r: r.product_filename or r.reference_filename)
    add(ClarifyJob, "图片变清晰", lambda r: r.original_filename)
    add(AplusJob, "A+ 详情页", lambda r: r.original_filename)
    add(VideoJob, "爆款视频", lambda r: r.original_filename)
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
        entries.append(
            {
                "id": j.get("id"),
                "source": "canvas",
                "type": CANVAS_KIND_LABEL.get(j.get("kind"), f"画布·{j.get('kind')}"),
                "status": j.get("status"),
                "name": j.get("kind") or "",
                "created_at": _from_ts(created),
            }
        )
    return entries


def _from_ts(ts):
    from datetime import datetime, timezone

    # SQLite 读取的工作台 created_at 是 naive datetime，这里也转成 naive UTC，
    # 避免排序时 offset-naive 与 offset-aware 混用报错。
    return datetime.fromtimestamp(ts, tz=timezone.utc).replace(tzinfo=None)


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
