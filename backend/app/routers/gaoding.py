"""搞定 AI 搜索框后端：目录检索 + 产品编号/以图检索 + 工作台数据检索。

把稿定首页的搜索能力整合进工作台，并在搜索中接入工作台数据
（商品素材库、生成历史、画布素材），实现数据互通。
"""

import base64
import hashlib
import json
from pathlib import Path

from fastapi import APIRouter, Depends
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import AssetGroup, AssetGroupImage
from oioi_canvas import server as oioi_server

router = APIRouter(prefix="/api/gaoding", tags=["gaoding"])

_GAODING_DIR = Path(__file__).resolve().parent.parent / "gaoding_data"
_CATALOG = json.loads((_GAODING_DIR / "catalog.json").read_text(encoding="utf-8"))
_PRODUCTS = json.loads((_GAODING_DIR / "products.json").read_text(encoding="utf-8"))


def _catalog_entries():
    tools = _CATALOG.get("tools", [])
    modules = _CATALOG.get("modules", [])
    return [
        {"id": t.get("id", ""), "title": t.get("title", ""), "description": t.get("description", ""), "image": t.get("image", ""), "color": t.get("color", "#f5f7fa"), "kind": "tool"}
        for t in tools
    ] + [
        {"id": f"module-{i}", "title": m.get("title", ""), "description": "", "image": m.get("image", ""), "color": "#f5f7fa", "kind": "module"}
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


@router.get("/products")
def search_product_by_code(code: str = ""):
    q = code.strip().upper()
    if not q:
        return {"product": None}
    for p in _PRODUCTS:
        if p.get("code", "").upper() == q:
            return {"product": p}
    return {"product": None}


class ImageSearch(BaseModel):
    name: str = Field(default="", max_length=180)
    base64: str = Field(max_length=28_000_000)


@router.post("/products/search-by-image")
def search_product_by_image(body: ImageSearch):
    try:
        raw = base64.b64decode(body.base64, validate=True)
    except Exception:
        return {"product": None, "error": "图片内容无效"}
    if not raw:
        return {"product": None}
    h = hashlib.sha256(raw).hexdigest()
    for p in _PRODUCTS:
        filename = Path(p.get("image", "")).name
        path = _GAODING_DIR / "products" / filename
        try:
            if hashlib.sha256(path.read_bytes()).hexdigest() == h:
                return {"product": p}
        except OSError:
            continue
    return {"product": None}


@router.get("/product-image/{filename}")
def product_image(filename: str):
    path = (_GAODING_DIR / "products" / Path(filename).name).resolve()
    if not path.is_file() or path.parent != (_GAODING_DIR / "products").resolve():
        return FileResponse(str(_GAODING_DIR / "products" / "SKU-1001.png"), media_type="image/png")
    return FileResponse(str(path), media_type="image/png")
