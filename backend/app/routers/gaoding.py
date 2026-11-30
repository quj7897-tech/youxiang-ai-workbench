"""搞定 AI 搜索框后端：目录检索 + 产品编号/以图检索 + 工作台数据检索。

把稿定首页的搜索能力整合进工作台，并在搜索中接入工作台数据
（商品素材库、生成历史、画布素材），实现数据互通。
"""

import base64
import hashlib
import json
from pathlib import Path

from fastapi import APIRouter, Depends, File, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from .. import config
from ..db import get_db
from ..errors import err
from ..models import AssetGroup, AssetGroupImage
from oioi_canvas import server as oioi_server

_GROUP_DIR = config.DATA_DIR / "asset_groups"

router = APIRouter(prefix="/api/gaoding", tags=["gaoding"])

_GAODING_DIR = Path(__file__).resolve().parent.parent / "gaoding_data"
_CATALOG = json.loads((_GAODING_DIR / "catalog.json").read_text(encoding="utf-8"))
_PRODUCTS = json.loads((_GAODING_DIR / "products.json").read_text(encoding="utf-8"))

# 目录工具/模块 → 工作台对应功能页路由（搜索结果可点击跳转）
TOOL_ROUTES = {
    "商品精修": "/refine",
    "电商主图套图": "/sets",
    "主图套图": "/sets",
    "爆款主图复刻": "/remix",
    "爆款复刻": "/remix",
    "商品详情页/A+": "/aplus",
    "A+ 详情页": "/aplus",
    "图片变清晰": "/clarify",
    "UGC口播视频生成": "/video",
    "爆款视频": "/video",
    "Agent 画布": "/oioi",
    "图片创作": "/oioi",
    "视频创作": "/video",
    "AI 电商": "/sets",
    "SKILL HUB": "/oioi",
}


def _catalog_entries():
    tools = _CATALOG.get("tools", [])
    modules = _CATALOG.get("modules", [])
    return [
        {"id": t.get("id", ""), "title": t.get("title", ""), "description": t.get("description", ""), "image": t.get("image", ""), "color": t.get("color", "#f5f7fa"), "kind": "tool", "route": TOOL_ROUTES.get(t.get("title", ""), "")}
        for t in tools
    ] + [
        {"id": f"module-{i}", "title": m.get("title", ""), "description": "", "image": m.get("image", ""), "color": "#f5f7fa", "kind": "module", "route": TOOL_ROUTES.get(m.get("title", ""), "")}
        for i, m in enumerate(modules)
    ]


@router.get("/catalog")
def get_catalog():
    return {"catalog": _CATALOG}


@router.get("/search")
def unified_search(q: str = "", db: Session = Depends(get_db)):
    query = q.strip().lower()
    results = {
        "catalog": [],
        "asset_groups": [],
        "history": [],
        "canvas_assets": [],
        "products": [],
    }
    if not query:
        return results

    # 1) 目录检索（稿定工具/栏目）
    results["catalog"] = [
        e for e in _catalog_entries()
        if query in (e["title"] + " " + e["description"]).lower()
    ]

    # 2) 工作台商品素材库（按编号/名称）
    groups = (
        db.query(AssetGroup)
        .filter(
            AssetGroup.number.ilike(f"%{q}%") | AssetGroup.name.ilike(f"%{q}%")
        )
        .order_by(AssetGroup.created_at.desc())
        .all()
    )
    for g in groups:
        imgs = (
            db.query(AssetGroupImage)
            .filter(AssetGroupImage.group_id == g.id)
            .order_by(AssetGroupImage.order)
            .all()
        )
        results["asset_groups"].append(
            {
                "id": g.id,
                "number": g.number,
                "name": g.name,
                "image_count": len(imgs),
                "images": [{"order": i.order, "url": f"/api/asset-groups/{g.id}/images/{i.order}"} for i in imgs],
            }
        )

    # 3) 工作台生成历史（按类型/名称）——复用 history 模块的合并逻辑
    from .history import _workbench_entries, _canvas_entries  # noqa: F401

    try:
        for e in _workbench_entries(db) + _canvas_entries():
            if query in (e["type"] + " " + e["name"]).lower():
                results["history"].append(
                    {
                        "id": e["id"],
                        "source": e["source"],
                        "type": e["type"],
                        "name": e["name"],
                        "status": e["status"],
                    }
                )
    except Exception:
        pass

    # 4) 画布素材（按名称）
    try:
        with oioi_server.db() as c:
            for (payload,) in c.execute("SELECT payload FROM assets WHERE owner='default'"):
                a = json.loads(payload)
                if query in (a.get("name") or "").lower():
                    results["canvas_assets"].append(
                        {
                            "id": a.get("id"),
                            "name": a.get("name"),
                            "type": a.get("type"),
                            "url": a.get("url"),
                        }
                    )
    except Exception:
        pass

    # 5) 产品编号匹配
    results["products"] = [
        p for p in _PRODUCTS if query in p.get("code", "").lower() or query in p.get("name", "").lower()
    ]
    return results


def _group_result(db: Session, g: AssetGroup):
    imgs = (
        db.query(AssetGroupImage)
        .filter(AssetGroupImage.group_id == g.id)
        .order_by(AssetGroupImage.order)
        .all()
    )
    return {
        "code": g.number,
        "name": g.name or g.number,
        "image": f"/api/asset-groups/{g.id}/images/{imgs[0].order}" if imgs else "",
        "images": [
            {"order": i.order, "url": f"/api/asset-groups/{g.id}/images/{i.order}"}
            for i in imgs
        ],
        "image_count": len(imgs),
        "group_id": g.id,
    }


@router.post("/upload-image")
async def upload_image(file: UploadFile = File(...)):
    """搜索框「添加图片」：上传图片到画布素材库，返回资产 id，供生成时引用。"""
    raw = await file.read(20 * 1024 * 1024 + 1)
    if len(raw) > 20 * 1024 * 1024:
        return err(413, "FILE_TOO_LARGE", "图片不能超过 20MB")
    if not raw:
        return err(400, "EMPTY_FILE", "文件不能为空")
    try:
        asset = oioi_server.store_asset("default", file.filename or "图片", raw)
    except Exception:
        return err(400, "INVALID_FILE", "文件不是有效的图片或媒体")
    return asset


@router.get("/products")
def search_product_by_code(code: str = "", db: Session = Depends(get_db)):
    """按编号检索商品素材库（工作台素材组）。“"""
    q = code.strip()
    if not q:
        return {"product": None}
    g = db.query(AssetGroup).filter(AssetGroup.number == q).first()
    if g is None:
        return {"product": None}
    return {"product": _group_result(db, g)}


class ImageSearch(BaseModel):
    name: str = Field(default="", max_length=180)
    base64: str = Field(max_length=28_000_000)


@router.post("/products/search-by-image")
def search_product_by_image(body: ImageSearch, db: Session = Depends(get_db)):
    """以图检索：用上传图片匹配素材库里的图，找到对应素材组。"""
    try:
        raw = base64.b64decode(body.base64, validate=True)
    except Exception:
        return {"product": None, "error": "图片内容无效"}
    if not raw:
        return {"product": None}
    h = hashlib.sha256(raw).hexdigest()
    for g in db.query(AssetGroup).all():
        for img in db.query(AssetGroupImage).filter(AssetGroupImage.group_id == g.id).all():
            for ext in config.ALLOWED_EXTENSIONS:
                path = _GROUP_DIR / g.id / f"{img.order}{ext}"
                try:
                    if path.is_file() and hashlib.sha256(path.read_bytes()).hexdigest() == h:
                        return {"product": _group_result(db, g)}
                except OSError:
                    continue
    return {"product": None}


@router.get("/product-image/{filename}")
def product_image(filename: str):
    path = (_GAODING_DIR / "products" / Path(filename).name).resolve()
    if not path.is_file() or path.parent != (_GAODING_DIR / "products").resolve():
        return FileResponse(str(_GAODING_DIR / "products" / "SKU-1001.png"), media_type="image/png")
    return FileResponse(str(path), media_type="image/png")
