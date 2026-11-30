from fastapi import APIRouter, File, UploadFile
from PIL import Image, UnidentifiedImageError

from ..errors import err
from ..services import reference_typography
from ..services.files import validate_image

router = APIRouter(prefix="/api/aplus")


@router.post("/reference-typography")
def extract_reference_typography(file: UploadFile = File(...)):
    validation = validate_image(file)
    if validation is not None:
        return validation
    try:
        with Image.open(file.file) as image:
            if image.width*image.height>40_000_000:
                return err(400, "INVALID_FILE_TYPE", "请选择 4000 万像素以内的文字参考图。")
            return reference_typography.recognize(image)
    except reference_typography.TypographyUnavailable:
        return err(503, "OCR_UNAVAILABLE", "文字识别引擎暂不可用，可手动填写文案。")
    except (OSError, UnidentifiedImageError, Image.DecompressionBombError):
        return err(400, "INVALID_FILE_TYPE", "无法读取文字参考图，请选择 JPG、PNG 或 WebP 图片。")
