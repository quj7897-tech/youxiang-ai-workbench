import base64
import hashlib
import io
import json
import time
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor

import httpx
from PIL import Image, ImageDraw, ImageFont, ImageOps
from pydantic import BaseModel, Field, ValidationError

from oioi_canvas import server as canvas
from ..services.processor import _downscale_for_api
from ..services.overlay import _find_font
from . import prompts, store

CATALOG = json.loads((Path(__file__).parent / "catalog.json").read_text())
TEMPLATES = {x["id"]: x for x in CATALOG}
SIZES = {"banner": (3072, 1264), "square": (2048, 2048), "portrait": (1792, 2240)}
POOL = ThreadPoolExecutor(max_workers=2, thread_name_prefix="samples")


def enqueue(ident):
    POOL.submit(run, ident)


def provider():
    return canvas.config()["image"]


def signature(cfg):
    return hashlib.sha256((cfg["model"] + cfg["base"] + hashlib.sha256(cfg["key"].encode()).hexdigest()
                           + str(cfg["unitCost"])).encode()).hexdigest()


def reference_path(tid):
    # The same authored asset is served by Next.js; never accept arbitrary paths.
    return Path(__file__).resolve().parents[3] / "frontend/public/bestsellers" / TEMPLATES[tid]["file"]


class ImageItem(BaseModel):
    b64_json: str | None = Field(default=None, max_length=60_000_000)
    url: str | None = Field(default=None, max_length=4000)


class ImageOutput(BaseModel):
    data: list[ImageItem] = Field(min_length=1, max_length=1)


def generate(cfg, reference, product, prompt, size):
    uris = ["data:image/jpeg;base64," + base64.b64encode(_downscale_for_api(str(p))).decode()
            for p in (reference, product)]
    # Exactly one submission per confirmed branch. A timeout has an unknown billing outcome;
    # it is never automatically submitted again. A human can request a new quote.
    with httpx.Client(timeout=httpx.Timeout(240, connect=15), trust_env=False) as client:
        r = client.post(cfg["base"] + "/images/generations",
                        headers={"Authorization": "Bearer " + cfg["key"], "User-Agent": "Mozilla/5.0"},
                        json={"model": cfg["model"], "prompt": prompt, "image": uris,
                              "size": f"{size[0]}x{size[1]}", "response_format": "b64_json"})
        r.raise_for_status()
        item = ImageOutput.model_validate(r.json()).data[0]
    raw = base64.b64decode(item.b64_json, validate=True) if item.b64_json else canvas.safe_download(item.url or "")
    if len(raw) > 40 * 1024 * 1024:
        raise ValueError("invalid result size")
    with Image.open(io.BytesIO(raw)) as im:
        if im.width * im.height > 40_000_000 or min(im.size) < 256:
            raise ValueError("invalid image dimensions")
        if abs(im.width / im.height - size[0] / size[1]) > .08:
            raise ValueError("invalid aspect ratio")
        return ImageOps.exif_transpose(im).convert("RGB")


def font(size):
    candidates = [Path(_find_font() or "/nonexistent"), Path(__file__).resolve().parents[1] / "services/fonts/NotoSansSC-Regular.ttf",
                  Path("/System/Library/Fonts/PingFang.ttc"),
                  Path("/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc")]
    for path in candidates:
        if path.is_file():
            return ImageFont.truetype(str(path), size)
    raise RuntimeError("CJK font unavailable")


def wrap(draw, text, f, width):
    lines, line = [], ""
    for char in text:
        if char == "\n" or draw.textlength(line + char, font=f) > width:
            if line:
                lines.append(line)
            line = "" if char == "\n" else char
        else:
            line += char
    if line:
        lines.append(line)
    return lines


def compose(im, draft):
    """Deterministic text, preserving the exact human-approved words and digits."""
    w, h = im.size
    # Text is outside the generated image, so it never obscures product details.
    f = font(max(20, int(w * .019)))
    heading = font(max(28, int(w * .029)))
    measure = ImageDraw.Draw(im)
    title_lines = wrap(measure, " · ".join(x for x in (draft["brand"], draft["title"]) if x), heading, w * .9)
    body_lines = wrap(measure, draft["selling_points"], f, w * .9)
    th, bh = heading.size + 12, f.size + 12
    band = max(80, len(title_lines) * th + len(body_lines) * bh + int(w * .05))
    # The requested ratio is kept exactly; reserve a text band within that canvas.
    out = Image.new("RGB", (w, h), "#faf8ff")
    image = ImageOps.contain(im, (w, max(1, h - band)), Image.Resampling.LANCZOS)
    out.paste(image, ((w - image.width) // 2, 0))
    draw = ImageDraw.Draw(out)
    y = h - band + int(w * .018)
    for line in title_lines:
        draw.text((w * .05, y), line, font=heading, fill="#272031")
        y += th
    for line in body_lines:
        draw.text((w * .05, y), line, font=f, fill="#665773")
        y += bh
    return out


def run(job_id):
    with store.db() as c:
        job = store.get(c, "job", job_id)
        if not job or job["status"] != "queued":
            return
        job["status"] = "running"
        store.put(c, "job", job)
    cfg = provider()
    if signature(cfg) != job["provider_signature"]:
        for branch in job["branches"]:
            branch.update(status="failed", error="模型配置已变化，请重新报价。")
    else:
        for branch in job["branches"]:
            branch["status"] = "running"
            with store.db() as c:
                store.put(c, "job", job)
            try:
                result = generate(cfg, reference_path(branch["template_id"]),
                                  store.root() / "media" / job["asset_file"],
                                  prompts.build_prompt(TEMPLATES[branch["template_id"]], job["draft"]),
                                  SIZES[job["draft"]["ratio"]])
                directory = store.root() / "results" / job_id
                directory.mkdir(parents=True, exist_ok=True)
                raw_path = directory / (branch["template_id"] + "-raw.png")
                result.save(raw_path)
                composed = compose(result, job["draft"])
                path = directory / (branch["template_id"] + ".png")
                composed.save(path)
                branch.update(status="completed", error=None,
                              result_url=f"/api/bestsellers/jobs/{job_id}/images/{branch['template_id']}",
                              width=composed.width, height=composed.height)
            except (httpx.TimeoutException, TimeoutError):
                branch.update(status="failed", error="模型响应超时，是否计费需核对；没有自动重复提交。")
            except Exception:
                # Provider bodies and request data never reach logs or user-visible errors.
                branch.update(status="failed", error="该样板未生成成功，商品资料已保留。可检查配置或重新报价后再试。")
            job["updated_at"] = time.time()
            with store.db() as c:
                store.put(c, "job", job)
    completed = sum(b["status"] == "completed" for b in job["branches"])
    job["status"] = "completed" if completed == len(job["branches"]) else "partial" if completed else "failed"
    job["updated_at"] = time.time()
    with store.db() as c:
        store.put(c, "job", job)
