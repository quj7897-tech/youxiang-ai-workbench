import csv
import functools
import io
import json
import platform
from pathlib import Path
import shutil
import subprocess
import tempfile
import threading

from PIL import Image, ImageOps

from .poster_letters import display_fonts_available, read_poster_letters


class TypographyUnavailable(Exception):
    pass


_build_lock = threading.Lock()


@functools.lru_cache(maxsize=1)
def _vision_helper():
    if platform.system() != "Darwin" or not shutil.which("clang"):
        return None
    # A process-owned temporary directory avoids executing another user's binary.
    # A lock also keeps the first two upload requests from compiling simultaneously.
    directory = tempfile.TemporaryDirectory(prefix="yx-vision-ocr-")
    binary = Path(directory.name) / "recognize"
    source = Path(__file__).with_name("vision_typography.m")
    try:
        subprocess.run(["/usr/bin/clang", "-O2", "-fobjc-arc", "-framework", "Foundation", "-framework", "Vision",
                        "-framework", "CoreGraphics", str(source), "-o", str(binary)],
                       capture_output=True, timeout=35, check=True)
    except (OSError, subprocess.SubprocessError):
        directory.cleanup()
        return None
    return directory, binary


def _vision(png):
    with _build_lock:
        helper = _vision_helper()
    if not helper:
        return None
    try:
        out = subprocess.run([str(helper[1])], input=png, capture_output=True, check=True, timeout=18)
        return json.loads(out.stdout)
    except (OSError, ValueError, subprocess.SubprocessError):
        return None


def _tesseract(png, width, height):
    executable = shutil.which("tesseract")
    if not executable:
        return None
    try:
        languages = subprocess.run([executable, "--list-langs"], capture_output=True, text=True, timeout=5, check=True)
        chosen = [lang for lang in ["eng","chi_sim","chi_tra"] if lang in languages.stdout.splitlines()]
        if not chosen:
            return None
        out = subprocess.run([executable,"stdin","stdout","-l","+".join(chosen),"--psm","11","tsv"],
                             input=png, capture_output=True, check=True, timeout=24)
    except (OSError, subprocess.SubprocessError):
        return None
    groups = {}
    for cell in csv.DictReader(io.StringIO(out.stdout.decode("utf-8")),delimiter="\t"):
        if cell["level"] == "5" and cell["text"].strip() and float(cell['conf'])>=0:
            key=tuple(cell[k] for k in ("block_num","par_num","line_num"))
            groups.setdefault(key,[]).append(cell)
    rows=[]
    for words in groups.values():
        x=min(int(w["left"]) for w in words)
        y=min(int(w["top"]) for w in words)
        r=max(int(w["left"])+int(w["width"]) for w in words)
        b=max(int(w["top"])+int(w["height"]) for w in words)
        rows.append(dict(text=" ".join(w["text"] for w in words),x=x/width,y=y/height,width=(r-x)/width,
                         height=(b-y)/height,confidence=sum(float(w["conf"]) for w in words)/(100*len(words))))
    return rows


def recognize(photo):
    image = ImageOps.exif_transpose(photo).convert("RGB")
    image.thumbnail((2100,2100), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    image.save(buf, format="PNG")
    png = buf.getvalue()
    rows = _vision(png)
    provider = "vision"
    if rows is None:
        rows = _tesseract(png, *image.size)
        provider = "tesseract"
    if rows is None:
        if not display_fonts_available():
            raise TypographyUnavailable
        rows = read_poster_letters(image)
        provider = "display-glyphs"
    found=[]
    for line in rows:
        if len(found)>=64:
            break
        text=str(line.get("text","")).strip()
        confidence=float(line["confidence"])
        x=max(0.0,min(1.0,float(line["x"])))
        y=max(0.0,min(1.0,float(line["y"])))
        w=max(0.0,min(1-x,float(line["width"])))
        h=max(0.0,min(1-y,float(line["height"])))
        if confidence<.52 or not text or h<.012 or w<.012:
            continue
        # Lone background lettering on boats, clothing and equipment is rarely ad copy.
        if h<.035 and w<.075 and " " not in text:
            continue
        found.append(dict(text=text[:400],x=x,y=y,width=w,height=h,confidence=max(0,min(1,confidence))))
    return {"lines":sorted(found,key=lambda line:(line["y"],line["x"])), "engine":provider}
