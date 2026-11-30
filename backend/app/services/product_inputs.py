"""Resolve the product photos and style sample at submission time for sets and A+."""
import math
import shutil
from dataclasses import dataclass
from pathlib import Path

from fastapi import UploadFile
from fastapi.responses import JSONResponse
from PIL import Image, ImageOps
from sqlalchemy.orm import Session

from .. import config, models
from ..bestsellers.service import TEMPLATES, reference_path
from ..errors import err
from . import processor
from .files import save_upload, validate_image

# Keep a full primary photo and at most three supplemental reference files per call.
# Larger SKU groups are represented by sheets containing every supplemental photo.
EXTRA_REFERENCE_SLOTS = 3


@dataclass
class ProductInput:
    original: Path
    filename: str
    record: models.ProductGenerationInput | None


def _sku_photos(db: Session, number: str):
    rows = (
        db.query(models.AssetGroupImage)
        .join(models.AssetGroup, models.AssetGroup.id == models.AssetGroupImage.group_id)
        .filter(models.AssetGroup.number == number)
        .order_by(models.AssetGroup.created_at, models.AssetGroup.id,
                  models.AssetGroupImage.order, models.AssetGroupImage.id)
        .all()
    )
    photos = []
    seen = set()
    for row in rows:
        slot = (row.group_id, row.order)
        if slot in seen:
            continue
        seen.add(slot)
        folder = config.DATA_DIR / "asset_groups" / row.group_id
        path = next((folder / f"{row.order}{ext}" for ext in config.ALLOWED_EXTENSIONS
                     if (folder / f"{row.order}{ext}").is_file()), None)
        if path is None:
            return err(409, "ASSET_FILE_MISSING", f"素材文件「{row.filename}」缺失，请在素材库补齐后重试")
        photos.append((path, {"source": "sku", "filename": row.filename,
                              "group_id": row.group_id, "order": row.order}))
    if not photos:
        return err(404, "SKU_NOT_FOUND", "这个 SKU 没有可用素材，请重新查找")
    return photos


def _make_sheet(paths: list[Path], target: Path):
    columns = math.ceil(math.sqrt(len(paths)))
    rows = math.ceil(len(paths) / columns)
    cell = max(1, min(768, 1536 // columns))
    with Image.new("RGB", (columns * cell, rows * cell), "white") as sheet:
        for i, source in enumerate(paths):
            with Image.open(source) as image:
                photo = ImageOps.exif_transpose(image).convert("RGBA")
                photo.thumbnail((cell, cell), Image.Resampling.LANCZOS)
                x = (i % columns) * cell + (cell - photo.width) // 2
                y = (i // columns) * cell + (cell - photo.height) // 2
                sheet.paste(photo, (x, y), photo)
        sheet.save(target, "JPEG", quality=88)


def prepare(db: Session, job_id: str, file: UploadFile | None, sku_number: str,
            style_template_id: str, template_group: str) -> ProductInput | JSONResponse:
    number = sku_number.strip()
    style_id = style_template_id.strip()
    if file is not None:
        bad = validate_image(file)
        if bad is not None:
            return bad
    if not number and file is None:
        return err(400, "PRODUCT_REQUIRED", "请上传产品图或选用 SKU 素材")
    if len(number) > 64:
        return err(400, "INVALID_SKU", "SKU 编号不能超过 64 个字符")
    if style_id:
        tpl = TEMPLATES.get(style_id)
        if not tpl or tpl["group"] != template_group:
            return err(400, "INVALID_STYLE_TEMPLATE", "请选择当前模块的风格模板")
        style = reference_path(style_id)
        if not style.is_file():
            return err(409, "STYLE_FILE_MISSING", "模板图片缺失，请重新选择")

    photos = _sku_photos(db, number) if number else []
    if isinstance(photos, JSONResponse):
        return photos
    directory = config.UPLOAD_DIR / job_id
    try:
        if file is not None:
            filename = Path(file.filename or "upload").name
            uploaded = save_upload(file, directory)
            photos.insert(0, (uploaded, {"source": "upload", "filename": filename}))
        primary, primary_info = photos[0]
        if not number and not style_id:
            return ProductInput(primary, primary_info["filename"], None)
        # Asset group files are append-only. Snapshot references rather than duplicate
        # every library photo, and keep derived sheets isolated by job ID.
        extras = [path for path, _ in photos[1:]]
        is_sheet = len(extras) > EXTRA_REFERENCE_SLOTS
        if is_sheet:
            directory.mkdir(parents=True, exist_ok=True)
            pack_size = math.ceil(len(extras) / EXTRA_REFERENCE_SLOTS)
            sheets = []
            for offset in range(0, len(extras), pack_size):
                sheet = directory / f"sku-views-{len(sheets) + 1}.jpg"
                _make_sheet(extras[offset:offset + pack_size], sheet)
                sheets.append(sheet)
            extras = sheets
    except (OSError, Image.DecompressionBombError):
        shutil.rmtree(directory, ignore_errors=True)
        return err(409, "ASSET_READ_ERROR", "素材图片无法读取，请检查原图后重试")

    paths = ([style] if style_id else []) + extras + [primary]
    selection = {
        "sku_number": number,
        "style_template_id": style_id,
        "product_images": [info for _, info in photos],
        "product_count": len(photos),
        "reference_layout": "sheets" if is_sheet else "individual",
    }
    record = models.ProductGenerationInput(job_id=job_id, selection=selection,
                                           reference_paths=[str(path) for path in paths])
    db.add(record)
    return ProductInput(primary, primary_info["filename"], record)


def generate(prompt: str, original: str, output: str, record: models.ProductGenerationInput | None,
             size: str | None = None):
    if record is None:
        return processor.generate_image(prompt, original, output, size)
    directions = ["商品的轮廓、纹理、商标与配色以商品实拍为准，最后一张为商品主参考。"]
    if record.selection["style_template_id"]:
        directions.append("第一张为风格模板，仅参考构图、环境配色与排版，不复制图中商品、品牌或文案。")
    if record.selection["product_count"] > 1:
        directions.append("其余商品实拍仅用于核对同一商品不同视角或配件，不增加产品数量。")
    if record.selection["reference_layout"] == "sheets":
        directions.append("多格拼图是商品参考视图，请勿在出图中复刻这些分格。")
    directions.append("遵循本张成品图的用途、背景及文字要求。")
    return processor.generate_with_references(record.reference_paths, prompt + " " + "".join(directions),
                                              output, size)
