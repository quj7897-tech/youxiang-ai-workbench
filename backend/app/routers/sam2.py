import hashlib
import io
import logging
from typing import Annotated, Literal

from fastapi import APIRouter, File, Form, UploadFile
from fastapi.responses import Response
from PIL import Image, ImageChops, ImageOps, UnidentifiedImageError
from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, ValidationError

from .. import config
from ..errors import err
from ..services.sam2_mask import EmptyMask, MODEL, Unavailable, segmenter

router = APIRouter(prefix="/api/aplus/sam2", tags=["A+ masks"])
logger = logging.getLogger(__name__)


class Click(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    x: float = Field(ge=0, le=1, allow_inf_nan=False)
    y: float = Field(ge=0, le=1, allow_inf_nan=False)
    label: Literal[0, 1]


clicks = TypeAdapter(Annotated[list[Click], Field(min_length=1, max_length=256)])


@router.get("/status")
def status():
    return segmenter.status()


@router.post("/segment")
def segment(file: UploadFile = File(...), points: str = Form(...)):
    try:
        if len(points) > 40000:
            raise ValueError()
        prompts = clicks.validate_json(points)
        if not any(p.label == 1 for p in prompts):
            raise ValueError()
    except (ValidationError, ValueError):
        return err(422, "INVALID_MASK_POINTS", "请在商品内部添加至少一个前景点，最多支持 256 个有效点击点。")
    raw = file.file.read(config.MAX_UPLOAD_BYTES + 1)
    if len(raw) > config.MAX_UPLOAD_BYTES:
        return err(413, "FILE_TOO_LARGE", "产品图不能超过 20 MB")
    try:
        with Image.open(io.BytesIO(raw)) as source:
            if source.format not in {"JPEG", "PNG", "WEBP"} or source.width * source.height > 40000000:
                return err(400, "INVALID_FILE_TYPE", "请使用 4000 万像素以内的 JPG、PNG 或 WebP 商品图。")
            photo = ImageOps.exif_transpose(source).convert("RGBA")
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError):
        return err(400, "INVALID_FILE_TYPE", "商品图片无法读取")
    try:
        alpha = segmenter.mask(photo, hashlib.sha256(raw).digest(), prompts)
    except Unavailable as exc:
        return err(503, "SAM2_UNAVAILABLE", str(exc))
    except EmptyMask as exc:
        return err(422, "EMPTY_MASK", str(exc))
    except Exception:
        logger.exception("SAM 2 image prediction failed")
        return err(503, "SAM2_INFERENCE_FAILED", "本地 SAM 2 推理失败，请重新检测模型或缩小商品图后再试。")
    alpha = ImageChops.multiply(photo.getchannel("A"), alpha)
    if not alpha.getbbox():
        return err(422, "EMPTY_MASK", "当前选区内没有可见商品，请在商品内部添加前景点。")
    photo.putalpha(alpha)
    output = io.BytesIO()
    photo.save(output, "PNG", compress_level=3)
    return Response(output.getvalue(), media_type="image/png",
                    headers={"Cache-Control": "no-store", "X-Mask-Model": MODEL})
