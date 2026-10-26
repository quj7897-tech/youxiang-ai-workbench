"""文字叠加：把文字用 PIL 渲染到图片上（规避模型画字乱码）。"""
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


def overlay_text(image_path: str, text: str, output_path: str, position: str = "bottom") -> None:
    """在图片顶部或底部叠加一行居中文字（白色半透明底条 + 深色文字）。"""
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
        top_y = 0 if position == "top" else h - bar_h
        d.rectangle([0, top_y, w, top_y + bar_h], fill=(255, 255, 255, 215))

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
            ((w - tw) // 2, top_y + (bar_h - th) // 2),
            text,
            font=font,
            fill=(25, 25, 25, 255),
        )
        out = Image.alpha_composite(img, overlay).convert("RGB")
        out.save(output_path, format="PNG")


def overlay_two_texts(
    image_path: str, top_text: str, bottom_text: str, output_path: str
) -> None:
    """顶部叠一行 + 底部叠一行（用于爆款复刻：品牌/标题 + 卖点）。"""
    top_text = (top_text or "").strip()
    bottom_text = (bottom_text or "").strip()
    # 先叠底部，再叠顶部（都用临时文件，避免重复读原始）
    if bottom_text:
        overlay_text(image_path, bottom_text, output_path, position="bottom")
    else:
        import shutil

        shutil.copy(image_path, output_path)
    if top_text:
        overlay_text(output_path, top_text, output_path, position="top")
