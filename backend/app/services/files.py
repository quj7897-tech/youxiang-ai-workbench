"""上传文件校验与存储（供多个路由复用）。"""
import io
from pathlib import Path

from fastapi import UploadFile
from PIL import Image

from .. import config
from ..errors import err


def validate_image(file: UploadFile):
    """校验上传图片：扩展名、大小、真实图片类型；返回错误响应或 None。"""
    filename = Path(file.filename or "").name
    ext = Path(filename).suffix.lower()
    if ext not in config.ALLOWED_EXTENSIONS:
        return err(400, "INVALID_FILE_TYPE", "仅支持 jpg / png / webp 图片")
    data = file.file.read()
    file.file.seek(0)
    if len(data) > config.MAX_UPLOAD_BYTES:
        return err(413, "FILE_TOO_LARGE", "图片不能超过 20MB")
    try:
        Image.open(io.BytesIO(data)).verify()
    except Exception:
        return err(400, "INVALID_FILE_TYPE", "文件不是有效图片")
    return None


def save_upload(file: UploadFile, dest_dir: Path, name: str = "original") -> Path:
    """把上传文件存到 dest_dir（自动建目录），返回保存路径。文件名统一为 {name}.ext。"""
    filename = Path(file.filename or "upload").name
    ext = Path(filename).suffix.lower()
    dest_dir.mkdir(parents=True, exist_ok=True)
    dest = dest_dir / f"{name}{ext}"
    dest.write_bytes(file.file.read())
    return dest
