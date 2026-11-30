"""Bind each frame's uploaded and library images to their actual model input positions."""
from math import ceil
from pathlib import Path
from typing import Literal

from PIL import Image, ImageOps
from pydantic import BaseModel, ConfigDict, Field, model_validator

from .. import config, models
from ..errors import err
from . import product_inputs
from .files import save_upload


class ProductView(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    fileIndex: int | None = Field(default=None, ge=0, strict=True)
    groupId: str | None = Field(default=None, min_length=1, max_length=64)
    order: int | None = Field(default=None, ge=0, strict=True)
    role: str = Field(default="", max_length=80)
    maskSource: Literal["manual","sam2"] | None = None

    @model_validator(mode="after")
    def require_one_source(self):
        if self.fileIndex is not None and self.groupId is None and self.order is None:
            return self
        if self.fileIndex is None and self.groupId is not None and self.order is not None and self.maskSource is None:
            return self
        raise ValueError("product view requires one uploaded file or one SKU view")


class ReferenceRegion(BaseModel):
    x: float = Field(ge=0, lt=1)
    y: float = Field(ge=0, lt=1)
    width: float = Field(gt=0, le=1)
    height: float = Field(gt=0, le=1)

    @model_validator(mode="after")
    def stays_in_image(self):
        if self.x + self.width > 1.00001 or self.y + self.height > 1.00001:
            raise ValueError("selection exceeds the reference image")
        return self


class StyleReference(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    fileIndex: int = Field(ge=0, strict=True)
    purposes: list[str] = Field(default_factory=list, max_length=16)
    note: str = Field(default="", max_length=3000)
    region: ReferenceRegion | None = None


def lookup_product_views(db, frames):
    """Resolve only selected library views. Never accept client filesystem paths."""
    assets = {}
    for frame in frames or []:
        for view in frame.products:
            if view.groupId is None:
                continue
            key = (view.groupId, view.order)
            if key in assets:
                continue
            row = db.query(models.AssetGroupImage).filter_by(group_id=view.groupId, order=view.order).first()
            if row is None:
                return err(404, "SKU_VIEW_NOT_FOUND", "选中的 SKU 图片不存在，请重新选择本张产品图")
            folder = config.DATA_DIR / "asset_groups" / row.group_id
            path = next((folder / f"{row.order}{ext}" for ext in config.ALLOWED_EXTENSIONS
                         if (folder / f"{row.order}{ext}").is_file()), None)
            if not path:
                return err(409, "ASSET_FILE_MISSING", f"素材「{row.filename}」的图片文件缺失")
            assets[key] = {"path": str(path), "filename": row.filename, "group_id": row.group_id,
                           "order": row.order}
    return assets


def save_views(files, directory, prefix):
    return [{"path": str(save_upload(file, directory, f"{prefix}-{index}")),
             "filename": Path(file.filename or "image").name} for index, file in enumerate(files)]


def assign(frame, options, uploads, references, assets, directory, order):
    options["products"] = []
    options["references"] = []
    for item in frame.products:
        view = uploads[item.fileIndex] if item.fileIndex is not None else assets[(item.groupId, item.order)]
        if item.maskSource:
            # The provider converts references to JPEG. Explicitly composite alpha
            # first so discarded background pixels never reappear in model input.
            cutout = Path(view["path"])
            matte = cutout.with_name(cutout.stem + "-masked-rgb.png")
            if not matte.exists():
                with Image.open(cutout) as source:
                    rgba=ImageOps.exif_transpose(source).convert("RGBA")
                    white=Image.new("RGB",rgba.size,"white")
                    white.paste(rgba,mask=rgba.getchannel("A"))
                    white.save(matte)
            view = {**view, "path": str(matte), "cutout_path": str(cutout), "mask_source": item.maskSource}
        options["products"].append({**view, "role": item.role})
    for index, item in enumerate(frame.references):
        ref = {**references[item.fileIndex], "purposes": item.purposes, "note": item.note}
        if item.region:
            region = item.region
            with Image.open(ref["path"]) as source:
                image = ImageOps.exif_transpose(source)
                w, h = image.size
                left, top = int(w * region.x), int(h * region.y)
                right = min(w, ceil(w * (region.x + region.width)))
                bottom = min(h, ceil(h * (region.y + region.height)))
                crop_file = directory / f"reference-{order}-{index}-crop.png"
                image.crop((left, top, right, bottom)).convert("RGBA").save(crop_file)
            ref.update(path=str(crop_file), region=region.model_dump())
        options["references"].append(ref)
    if frame.referenceIndex is not None:
        options["reference"] = references[frame.referenceIndex]["path"]


def labeled_inputs(template, template_note, references, products, original, output, guide=None):
    """Map the operator's image numbers to model-input positions, including contact sheets."""
    sources = []
    if template:
        label = f"参考图{len(references) + 1}（模板参考），按本张需求借用指定部分"
        if template_note:
            label += "；" + template_note
        sources.append((template, label))
    for number, ref in enumerate(references, 1):
        label = f"参考图{number}，按本张需求借用指定部分"
        if ref["purposes"]:
            label += "；用途：" + "、".join(ref["purposes"])
        if ref["note"]:
            label += "。本图参考范围：" + ref["note"]
        sources.append((ref["path"], label))
    if products or original:
        primary = products[0] if products else {"path": original, "role": ""}
        mask_note = "；已按本张确认的商品蒙版去底，沿真实轮廓保留板面图案、字标和配件" if primary.get("mask_source") else ""
        last_source = (primary["path"], "产品图1，商品主参考，" + (primary["role"] or "主体外观") + mask_note)
        identity = "以产品图核对结构、字标和配色。仅使用运营提供的商品参数及卖点文案。"
    else:
        # The provider's offline simulation uses the last image. Keep the first
        # uploaded reference (or the selected template) full size in that position.
        last_source = sources.pop(1 if template and references else 0)
        identity = "本张未提供商品实拍。依据参考图与运营描述构思画面，避免引入未经提供的品牌、参数及卖点。"
    style_count = len(sources)
    for number, view in enumerate(products[1:], 2):
        mask_note = "；使用已确认蒙版内的细节" if view.get("mask_source") else ""
        sources.append((view["path"], f"产品图{number}，商品实拍，关注：" + (view["role"] or "辅助视角") + mask_note))
    # The provider receives a modest number of images. Preserve *every* role, even
    # when a large collection needs a contact sheet to fit in the request.
    paths = []
    directions = []
    if len(sources) + int(bool(guide)) > 7:
        # Separate style from product detail sheets, retaining positional instructions.
        for group in (sources[:style_count], sources[style_count:]):
            per_sheet = max(6, ceil(len(group) / 3))
            for start in range(0, len(group), per_sheet):
                chunk = group[start:start + per_sheet]
                index = len(paths) + 1
                if len(chunk) == 1:
                    paths.append(chunk[0][0])
                    directions.append(f"第{index}张：{chunk[0][1]}。")
                else:
                    target = output.with_name(f"{output.stem}-views-{index}.jpg")
                    target.parent.mkdir(parents=True, exist_ok=True)
                    product_inputs._make_sheet([Path(path) for path, _ in chunk], target)
                    paths.append(str(target))
                    items = "；".join(f"第{i}格 {label}" for i, (_, label) in enumerate(chunk, 1))
                    directions.append(f"第{index}张为资料拼图，从左至右、从上至下：{items}。不要复制网格。")
    else:
        for index, (path, label) in enumerate(sources, 1):
            paths.append(path)
            directions.append(f"第{index}张：{label}。")
    if guide:
        paths.append(guide)
        directions.append(f"第{len(paths)}张是构图草稿，用于主体位置、比例与文字留白。请结合原始素材重新生成成图。")
    path, label = last_source
    paths.append(path)
    directions.append(f"第{len(paths)}张：{label}。{identity}")
    return paths, "".join(directions)
