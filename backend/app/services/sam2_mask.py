"""Local, click-prompted Meta SAM 2.1 Tiny inference for A+ product images."""
import hashlib
import importlib
import importlib.util
import logging
import os
import sys
from pathlib import Path
from threading import Lock

from PIL import Image

from .. import config
from .mask_candidates import edge_opacity, recover_fragmented_mask
from .mask_edges import refine_selection

MODEL = "SAM 2.1 Hiera Tiny"
MODEL_FILE = "sam2.1_hiera_tiny.pt"
CHECKSUM = "7402e0d864fa82708a20fbd15bc84245c2f26dff0eb43a4b5b93452deb34be69"
MODEL_CONFIG = "configs/sam2.1/sam2.1_hiera_t.yaml"
logger = logging.getLogger(__name__)


class Unavailable(Exception):
    pass


class EmptyMask(Exception):
    pass


class Sam2Segmenter:
    def __init__(self):
        self._lock = Lock()
        self._signal = None
        self._predictor = None
        self._image_key = None
        self._encoded_size = None

    def _load_locked(self):
        root = config.BACKEND_DIR / ".sam2-runtime"
        path = Path(os.environ.get("SAM2_CHECKPOINT") or root / "models" / MODEL_FILE)
        try:
            stat = path.stat()
        except OSError:
            raise Unavailable("未找到 SAM 2.1 Tiny 权重。可在 backend 文件夹双击「安装SAM2模型.command」，完成后重新检测。") from None
        signal = (path, stat.st_mtime_ns, stat.st_size)
        if self._signal == signal and self._predictor is not None:
            return self._predictor
        # The optional environment is created with the backend's Python. Keep
        # already installed workbench dependencies ahead of the optional ones.
        packages = root / "venv" / "lib" / f"python{sys.version_info.major}.{sys.version_info.minor}" / "site-packages"
        if packages.is_dir() and str(packages) not in sys.path:
            sys.path.append(str(packages))
            importlib.invalidate_caches()
        if any(importlib.util.find_spec(dep) is None for dep in ("torch", "torchvision", "sam2", "numpy")):
            raise Unavailable("权重已找到，SAM 2 推理依赖尚未就绪。请运行「安装SAM2模型.command」后重新检测。")
        checksum = hashlib.sha256()
        try:
            with path.open("rb") as source:
                for block in iter(lambda: source.read(1024 * 1024), b""):
                    checksum.update(block)
        except OSError:
            raise Unavailable("无法读取本地 SAM 2 权重，请检查文件或重新运行安装程序。") from None
        if checksum.hexdigest() != CHECKSUM:
            raise Unavailable("权重文件不完整或型号不匹配，请重新运行「安装SAM2模型.command」安装官方 Tiny 权重。")
        try:
            import torch
            from sam2.build_sam import build_sam2
            from sam2.sam2_image_predictor import SAM2ImagePredictor
            device = "cuda" if torch.cuda.is_available() else "cpu"
            model = build_sam2(MODEL_CONFIG, str(path), device=device, apply_postprocessing=False)
            self._predictor = SAM2ImagePredictor(model)
        except Exception as exc:
            logger.exception("Cannot initialize local SAM 2.1 Tiny")
            raise Unavailable("SAM 2 模型初始化失败，请通过安装程序校验依赖和权重。") from exc
        self._signal = signal
        self._image_key = None
        return self._predictor

    def status(self):
        with self._lock:
            try:
                self._load_locked()
            except Unavailable as exc:
                return {"available": False, "model": MODEL, "message": str(exc)}
        return {"available": True, "model": MODEL, "message": "SAM 2 已就绪，图片在本机分割。"}

    def mask(self, image, image_key, points):
        with self._lock:
            predictor = self._load_locked()
            import numpy as np
            import torch
            # The network resizes its input to 1024. Cap decoder output size
            # before restoring alpha to the full-resolution photograph.
            with torch.inference_mode():
                if self._image_key != image_key:
                    self._image_key = None
                    source = image.convert("RGB")
                    source.thumbnail((1536, 1536), Image.Resampling.LANCZOS)
                    predictor.set_image(np.asarray(source))
                    self._encoded_size = source.size
                    self._image_key = image_key
                width, height = self._encoded_size
                coords = np.array([(p.x * (width - 1), p.y * (height - 1)) for p in points], dtype=np.float32)
                labels = np.array([p.label for p in points], dtype=np.int32)
                masks, scores, _ = predictor.predict(point_coords=coords, point_labels=labels,
                                                     multimask_output=len(points) == 1, return_logits=True)
                best = masks[int(np.argmax(scores))]
                if not (best > 0).any():
                    raise EmptyMask("没有识别到主体，请在商品内部添加前景点后重试。")
                best = recover_fragmented_mask(predictor, image, best, float(np.max(scores)), coords, labels)
                mask = edge_opacity(best)
        return refine_selection(image, mask, points)


segmenter = Sam2Segmenter()
