"""爆款视频生成：火山方舟 Seedance 图生视频（异步：提交任务 + 轮询）。

注意：视频模型（Seedance）需在火山方舟控制台开通后才能真实生成；
开通前 submit_video 会返回 ModelNotOpen 错误。真实链路待开通后验证。
"""
import base64
import io as _io
import json
import urllib.error
import urllib.request

from PIL import Image

from .. import config

USER_AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36"

# 爆款视频的平台风格
VIDEO_PLATFORM_STYLES = {
    "amazon": "亚马逊主图视频：极简专业冷色，产品静态展示 + 平滑运镜",
    "taobao": "淘宝爆款视频：高饱和、快节奏、促销大字报风格",
    "ozon": "OZON 商品视频，实景展示、产品细节特写、自然光",
    "aliexpress": "速卖通视频：明快促销、价格标签、多语言",
    "walmart": "沃尔玛视频：稳重零售、专业可信、生活场景",
}

# 预设场景（桨板等品类的场景推荐）
VIDEO_SCENES = ["海边", "室内", "户外", "旅行", "运动"]


def build_video_prompt(platform: str, scene: str) -> str:
    style = VIDEO_PLATFORM_STYLES.get(platform, VIDEO_PLATFORM_STYLES["amazon"])
    scene_part = f"，{scene}场景" if scene else ""
    return f"电商爆款产品视频：{style}{scene_part}，产品主体清晰突出，运镜流畅，光影自然，竖屏短视频"


def _image_to_data_uri(image_path: str) -> str:
    with Image.open(image_path) as img:
        img = img.convert("RGB")
        img.thumbnail((1024, 1024), Image.LANCZOS)
        buf = _io.BytesIO()
        img.save(buf, format="JPEG", quality=90)
    return f"data:image/jpeg;base64,{base64.b64encode(buf.getvalue()).decode()}"


def _request(method: str, url: str, payload: dict | None = None, timeout: int = 60):
    headers = {
        "Authorization": f"Bearer {config.IMAGE_API_KEY}",
        "User-Agent": USER_AGENT,
    }
    data = None
    if payload is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(payload).encode()
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"视频模型调用失败（{e.code}）：{e.read().decode()[:200]}") from e
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        reason = getattr(e, "reason", None) or str(e)
        raise RuntimeError(f"视频模型网络错误（{reason}），请重试") from e


def submit_video(prompt: str, image_path: str) -> str:
    """提交图生视频任务，返回 Seedance 远程任务 ID。"""
    base = config.IMAGE_API_BASE_URL or "https://ark.cn-beijing.volces.com/api/v3"
    payload = {
        "model": config.VIDEO_MODEL_NAME,
        "content": [
            {"type": "image_url", "image_url": {"url": _image_to_data_uri(image_path)}},
            {"type": "text", "text": prompt},
        ],
        "parameters": {
            "duration": int(config.VIDEO_DURATION),
            "aspect_ratio": config.VIDEO_RATIO,
        },
    }
    data = _request("POST", f"{base}/contents/generations", payload, timeout=90)
    task_id = data.get("id")
    if not task_id:
        raise RuntimeError("视频模型未返回任务 ID")
    return task_id


def query_video(task_id: str) -> dict:
    """查询 Seedance 任务状态，返回 {"status": str, "video_url": str|None}。"""
    base = config.IMAGE_API_BASE_URL or "https://ark.cn-beijing.volces.com/api/v3"
    data = _request("GET", f"{base}/contents/generations/{task_id}", timeout=30)
    status = (data.get("status") or "").lower()
    video_url = None
    content = data.get("content")
    if isinstance(content, dict):
        video_url = content.get("video_url") or content.get("url")
    if not video_url:
        output = data.get("output")
        if isinstance(output, dict):
            video_url = output.get("video_url") or output.get("url")
    if not video_url:
        # 兜底：从 data 里找任意含 url 的字段
        for key in ("video_url", "url"):
            if isinstance(data.get(key), str):
                video_url = data[key]
                break
    return {"status": status, "video_url": video_url}
