"""文字叠加：把卖点/规格文字用 PIL 渲染到图片上（规避模型画字乱码）。"""
import os

from PIL import Image, ImageDraw, ImageFont

_FONT_CANDIDATES = [
    "/System/Library/Fonts/Supplemental/Arial Unicode.ttf",
    "/System/Library/Fonts/Hiragino Sans GB.ttc",
    "/System/Library/Fonts/STHeiti Medium.ttc",
]


def _find_font() -> str | None:
    for p in _FONT_CANDIDATES:
        if os.path.exists(p):
            return p
    return None


def overlay_text(image_path: str, text: str, output_path: str) -> None:
    """在图片底部叠加一行居中文字（白色半透明底条 + 深色文字）。"""
    text = (text or "").strip()
    if not text:
        return
    font_path = _find_font()
    if not font_path:
        return

    with Image.open(image_path) as img:
        img = img.convert("RGBA")
        w, h = img.size
        bar_h = max(60, int(h * 0.10))
        font_size = max(28, int(bar_h * 0.42))
        try:
            font = ImageFont.truetype(font_path, font_size)
        except Exception:
            return

        overlay = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        d = ImageDraw.Draw(overlay)
        d.rectangle([0, h - bar_h, w, h], fill=(255, 255, 255, 210))

        bbox = d.textbbox((0, 0), text, font=font)
        tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
        if tw > w - 60:
            font_size = max(20, int(font_size * (w - 60) / tw))
            try:
                font = ImageFont.truetype(font_path, font_size)
            except Exception:
                pass
            bbox = d.textbbox((0, 0), text, font=font)
            tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]

        d.text(
            ((w - tw) // 2, h - bar_h + (bar_h - th) // 2),
            text,
            font=font,
            fill=(25, 25, 25, 255),
        )
        out = Image.alpha_composite(img, overlay).convert("RGB")
        out.save(output_path, format="PNG")
