"""商品素材组：上传商品素材，按编号组织，可搜索跳转。"""

import uuid
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from .. import config, models
from ..db import get_db
from ..errors import err
from ..services.files import save_upload, validate_image

router = APIRouter(prefix="/api/asset-groups", tags=["asset-groups"])

GROUP_DIR = config.DATA_DIR / "asset_groups"


def _images(db: Session, group_id: str):
    return (
        db.query(models.AssetGroupImage)
        .filter(models.AssetGroupImage.group_id == group_id)
        .order_by(models.AssetGroupImage.order, models.AssetGroupImage.id)
        .all()
    )


def _group_dict(g, imgs):
    return {
        "id": g.id,
        "number": g.number,
        "name": g.name,
        "created_at": g.created_at.isoformat() if g.created_at else None,
        "image_count": len(imgs),
        "images": [
            {"order": i.order, "filename": i.filename, "url": f"/api/asset-groups/{g.id}/images/{i.order}"}
            for i in imgs
        ],
    }


@router.post("", status_code=201)
def create_group(
    number: str = Form(...),
    name: str = Form(""),
    files: list[UploadFile] = File(...),
    db: Session = Depends(get_db),
):
    number = (number or "").strip()
    name = (name or "").strip()
    if not number:
        return err(400, "VALIDATION_ERROR", "请输入素材组编号")
    if len(number) > 64:
        return err(400, "VALIDATION_ERROR", "编号不能超过 64 个字符")
    if not files:
        return err(400, "VALIDATION_ERROR", "请至少上传一张图片")
    for f in files:
        bad = validate_image(f)
        if bad is not None:
            return bad

    # 同编号归组：若已存在同编号的组，则把图片追加到该组，而不是新建
    existing = (
        db.query(models.AssetGroup)
        .filter(models.AssetGroup.number == number)
        .first()
    )
    if existing:
        group_id = existing.id
        imgs = _images(db, group_id)
        next_order = max([i.order for i in imgs], default=-1) + 1
        group_dir = GROUP_DIR / group_id
        for i, f in enumerate(files):
            save_upload(f, group_dir, name=str(next_order + i))
            db.add(
                models.AssetGroupImage(
                    id=str(uuid.uuid4()),
                    group_id=group_id,
                    order=next_order + i,
                    filename=Path(f.filename or f"image_{i}").name,
                )
            )
        if name:
            existing.name = name[:255]
        db.commit()
        return _group_dict(existing, _images(db, group_id))

    group_id = str(uuid.uuid4())
    db.add(models.AssetGroup(id=group_id, number=number, name=name[:255]))
    db.commit()

    group_dir = GROUP_DIR / group_id
    for i, f in enumerate(files):
        save_upload(f, group_dir, name=str(i))
        db.add(
            models.AssetGroupImage(
                id=str(uuid.uuid4()),
                group_id=group_id,
                order=i,
                filename=Path(f.filename or f"image_{i}").name,
            )
        )
    db.commit()

    g = db.get(models.AssetGroup, group_id)
    return _group_dict(g, _images(db, group_id))


@router.get("")
def list_groups(search: str = "", db: Session = Depends(get_db), number: str | None = None):
    q = db.query(models.AssetGroup)
    if number is not None:
        number = number.strip()
        if not number:
            return {"items": []}
        q = q.filter(models.AssetGroup.number == number)
        q = q.order_by(models.AssetGroup.created_at, models.AssetGroup.id)
    else:
        if search:
            s = search.strip()
            q = q.filter(
                models.AssetGroup.number.ilike(f"%{s}%")
                | models.AssetGroup.name.ilike(f"%{s}%")
            )
        q = q.order_by(models.AssetGroup.created_at.desc())
    groups = q.all()
    return {"items": [_group_dict(g, _images(db, g.id)) for g in groups]}


@router.get("/{group_id}")
def get_group(group_id: str, db: Session = Depends(get_db)):
    g = db.get(models.AssetGroup, group_id)
    if g is None:
        return err(404, "NOT_FOUND", "素材组不存在")
    return _group_dict(g, _images(db, group_id))


@router.get("/{group_id}/images/{order}")
def get_image(group_id: str, order: int, db: Session = Depends(get_db)):
    g = db.get(models.AssetGroup, group_id)
    if g is None:
        return err(404, "NOT_FOUND", "素材组不存在")
    img = (
        db.query(models.AssetGroupImage)
        .filter(
            models.AssetGroupImage.group_id == group_id,
            models.AssetGroupImage.order == order,
        )
        .first()
    )
    if img is None:
        return err(404, "NOT_FOUND", "图片不存在")
    group_dir = GROUP_DIR / group_id
    for ext in config.ALLOWED_EXTENSIONS:
        path = group_dir / f"{order}{ext}"
        if path.exists():
            media = "image/jpeg" if ext in (".jpg", ".jpeg") else "image/png" if ext == ".png" else "image/webp"
            return FileResponse(str(path), media_type=media, filename=img.filename)
    return err(404, "NOT_FOUND", "图片文件不存在")
