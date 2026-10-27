import os
from pathlib import Path

from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BACKEND_DIR / ".env")

# 数据目录由环境变量指定（默认 backend/data），不在导入时创建（对线上只读文件系统友好）
DATA_DIR = Path(os.getenv("DATA_DIR", str(BACKEND_DIR / "data")))
UPLOAD_DIR = DATA_DIR / "uploads"
OUTPUT_DIR = DATA_DIR / "outputs"

DATABASE_URL = os.getenv("DATABASE_URL", f"sqlite:///{DATA_DIR / 'app.db'}")

# 图像处理模型配置（商品精修：抠图/去噪/白底/4K）。留空走 mock 链路。
IMAGE_API_KEY = os.getenv("IMAGE_API_KEY", "")
IMAGE_API_BASE_URL = os.getenv("IMAGE_API_BASE_URL", "").rstrip("/")
# 图像模型名：用 flash 快速版（~19s 出 2048），pro 版 >60s 会被火山方舟 60s 超时截断
IMAGE_MODEL_NAME = os.getenv("IMAGE_MODEL_NAME", "doubao-seedream-5-0-flash-260915")
# 出图尺寸：2048 更清晰（Seedream 5.0 Pro 上限 2048，4096 不支持）。
# 注意：火山方舟同步接口有 ~60s 服务端超时，真实照片生成若 >60s 会被断开；曾试 1024 亦无法规避（是服务端限制，非尺寸问题）
IMAGE_OUTPUT_SIZE = os.getenv("IMAGE_OUTPUT_SIZE", "2048x2048")

# 视频生成模型配置（爆款视频：图生视频）。视频模型需在火山方舟控制台开通后才可真实生成。
VIDEO_MODEL_NAME = os.getenv("VIDEO_MODEL_NAME", "doubao-seedance-2-0-mini-260615")
VIDEO_DURATION = os.getenv("VIDEO_DURATION", "8")  # 秒
VIDEO_RATIO = os.getenv("VIDEO_RATIO", "9:16")  # 竖屏

# 上传限制
MAX_UPLOAD_BYTES = 20 * 1024 * 1024  # 20MB
ALLOWED_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp"}
