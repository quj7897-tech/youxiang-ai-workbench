"""图像生成管线：真实模型走火山方舟 Seedream 图生图，无 Key 走 mock（仅验证链路）。"""
import base64
import io as _io
import json
import logging
import urllib.error
import urllib.request
from pathlib import Path

from PIL import Image, ImageEnhance

from .. import config

logger = logging.getLogger(__name__)

# 商品精修的固定提示词
REFINE_PROMPT = "移除背景，改为纯白背景，保持产品外观与形状不变，商业产品摄影，纹理细节清晰锐利，超高清 8K 细节"


def generate_image(prompt: str, original_path: str, output_path: str) -> str:
    """通用：按给定 prompt 做图生图（以 original_path 为参考图），返回 processor_mode。"""
    if config.IMAGE_API_KEY:
        return _generate_real(prompt, original_path, output_path)
    return _generate_mock(original_path, output_path)


def process_image(job_id: str, original_path: str, output_path: str) -> str:
    """商品精修：固定提示词的图生图。"""
    return generate_image(REFINE_PROMPT, original_path, output_path)


def _generate_mock(original_path: str, output_path: str) -> str:
    """mock：去噪提亮 + 2x 放大。仅验证流程，不代表真实效果。"""
    with Image.open(original_path) as img:
        img = img.convert("RGB")
        img = ImageEnhance.Contrast(img).enhance(1.05)
        img = ImageEnhance.Brightness(img).enhance(1.08)
        w, h = img.size
        img = img.resize((w * 2, h * 2), Image.LANCZOS)
        out = Path(output_path)
        out.parent.mkdir(parents=True, exist_ok=True)
        img.save(out, format="PNG")
    return "mock"


def _downscale_for_api(original_path: str) -> bytes:
    """把原图缩到长边 ≤1536 并转 JPEG，减小 payload 同时保留纹理细节。"""
    with Image.open(original_path) as img:
        img = img.convert("RGB")
        w, h = img.size
        max_dim = 1536
        if max(w, h) > max_dim:
            scale = max_dim / max(w, h)
            img = img.resize((max(1, int(w * scale)), max(1, int(h * scale))), Image.LANCZOS)
        buf = _io.BytesIO()
        img.save(buf, format="JPEG", quality=92)
        return buf.getvalue()


def _generate_real(prompt: str, original_path: str, output_path: str) -> str:
    """真实管线：调用火山方舟图像模型图生图。"""
    base = config.IMAGE_API_BASE_URL or "https://ark.cn-beijing.volces.com/api/v3"
    key = config.IMAGE_API_KEY
    model = config.IMAGE_MODEL_NAME

    image_uri = f"data:image/jpeg;base64,{base64.b64encode(_downscale_for_api(original_path)).decode()}"

    payload = {
        "model": model,
        "prompt": prompt,
        "image": image_uri,
        "size": config.IMAGE_OUTPUT_SIZE,
        "response_format": "url",
    }
    req = urllib.request.Request(
        f"{base}/images/generations",
        data=json.dumps(payload).encode(),
        headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=180) as r:
            data = json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"图像模型调用失败（{e.code}）：{e.read().decode()[:200]}") from e
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        raise RuntimeError("图像模型响应超时，请重试") from e

    url = (data.get("data") or [{}])[0].get("url") if isinstance(data, dict) else None
    if not url:
        raise RuntimeError("图像模型未返回结果")

    req2 = urllib.request.Request(url, headers={"Authorization": f"Bearer {key}"})
    try:
        with urllib.request.urlopen(req2, timeout=60) as r:
            raw = r.read()
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"结果下载失败（{e.code}）") from e

    img = Image.open(_io.BytesIO(raw))
    img = img.convert("RGB")
    out = Path(output_path)
    out.parent.mkdir(parents=True, exist_ok=True)
    img.save(out, format="PNG")
    return "real"
