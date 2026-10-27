import shutil
import time
import urllib.request
import uuid
from pathlib import Path

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from .. import config, models
from ..db import SessionLocal, get_db
from ..errors import err
from ..services import video as video_service
from ..services.files import save_upload, validate_image

router = APIRouter(prefix="/api/videos", tags=["videos"])

POLL_INTERVAL = 10  # 轮询间隔（秒）
POLL_TIMEOUT = 600  # 最多轮询 10 分钟


def _download(url: str, dest: str) -> None:
    req = urllib.request.Request(
        url,
        headers={
            "Authorization": f"Bearer {config.IMAGE_API_KEY}",
            "User-Agent": video_service.USER_AGENT,
        },
    )
    with urllib.request.urlopen(req, timeout=120) as r, open(dest, "wb") as f:
        f.write(r.read())


def _run_video(job_id: str):
    """后台执行视频生成：提交 Seedance 任务 + 轮询直到完成/失败/超时。"""
    db = SessionLocal()
    try:
        job = db.get(models.VideoJob, job_id)
        if job is None:
            return
        job.status = "GENERATING"
        db.commit()
        out_dir = config.OUTPUT_DIR / "videos" / job_id
        out_dir.mkdir(parents=True, exist_ok=True)
        try:
            if config.IMAGE_API_KEY:
                task_id = video_service.submit_video(job.prompt, job.original_path)
                job.remote_task_id = task_id
                db.commit()
                deadline = time.time() + POLL_TIMEOUT
                while time.time() < deadline:
                    time.sleep(POLL_INTERVAL)
                    res = video_service.query_video(task_id)
                    st = res["status"]
                    if st in ("succeeded", "success", "completed", "done"):
                        out = out_dir / "result.mp4"
                        if res["video_url"]:
                            _download(res["video_url"], str(out))
                        job.result_path = str(out)
                        job.status = "COMPLETED"
                        job.processor_mode = "real"
                        job.error = None
                        break
                    if st in ("failed", "error", "cancelled", "canceled"):
                        job.status = "FAILED"
                        job.error = "视频生成失败"
                        break
                else:
                    job.status = "FAILED"
                    job.error = "视频生成超时，请重试"
            else:
                # mock：把原图当占位结果，仅验证链路（不代表真实视频）
                placeholder = out_dir / "result.png"
                shutil.copy(job.original_path, str(placeholder))
                job.result_path = str(placeholder)
                job.status = "COMPLETED"
                job.processor_mode = "mock"
                job.error = None
        except Exception as exc:  # 只记一句原因，不泄露堆栈
            job.status = "FAILED"
            job.error = str(exc) or "生成失败"
        db.commit()
    finally:
        db.close()


@router.get("/scenes")
def list_scenes():
    return {"scenes": video_service.VIDEO_SCENES}


@router.post("", status_code=202)
def create_video(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    platform: str = Form("amazon"),
    scene: str = Form(""),
    db: Session = Depends(get_db),
):
    bad = validate_image(file)
    if bad is not None:
        return bad
    if platform not in video_service.VIDEO_PLATFORM_STYLES:
        return err(400, "INVALID_PLATFORM", "平台不支持")

    job_id = str(uuid.uuid4())
    original_filename = Path(file.filename or "upload").name
    dest = save_upload(file, config.UPLOAD_DIR / job_id)
    prompt = video_service.build_video_prompt(platform, scene.strip())

    job = models.VideoJob(
        id=job_id,
        platform=platform,
        scene=scene.strip(),
        prompt=prompt,
        original_filename=original_filename,
        original_path=str(dest),
        status="PENDING",
        processor_mode="real" if config.IMAGE_API_KEY else "mock",
    )
    db.add(job)
    db.commit()
    db.refresh(job)
    background_tasks.add_task(_run_video, job_id)
    return {
        "id": job.id,
        "status": job.status,
        "platform": job.platform,
        "scene": job.scene,
        "processor_mode": job.processor_mode,
        "scenes": video_service.VIDEO_SCENES,
    }


@router.get("/{job_id}")
def get_video(job_id: str, db: Session = Depends(get_db)):
    job = db.get(models.VideoJob, job_id)
    if job is None:
        return err(404, "NOT_FOUND", "任务不存在")
    return {
        "id": job.id,
        "status": job.status,
        "platform": job.platform,
        "scene": job.scene,
        "processor_mode": job.processor_mode,
        "error": job.error,
        "original_filename": job.original_filename,
        "original_url": f"/api/videos/{job.id}/original",
        "result_url": f"/api/videos/{job.id}/result" if job.status == "COMPLETED" else None,
        "created_at": job.created_at.isoformat() if job.created_at else None,
    }


@router.get("/{job_id}/original")
def get_original(job_id: str, db: Session = Depends(get_db)):
    job = db.get(models.VideoJob, job_id)
    if job is None:
        return err(404, "NOT_FOUND", "任务不存在")
    path = Path(job.original_path)
    if not path.exists():
        return err(404, "NOT_FOUND", "原图不存在")
    return FileResponse(str(path))


@router.get("/{job_id}/result")
def get_result(job_id: str, db: Session = Depends(get_db)):
    job = db.get(models.VideoJob, job_id)
    if job is None:
        return err(404, "NOT_FOUND", "任务不存在")
    if job.status != "COMPLETED" or not job.result_path:
        return err(409, "STATE_CONFLICT", "视频尚未生成完成")
    path = Path(job.result_path)
    if not path.exists():
        return err(404, "NOT_FOUND", "结果文件不存在")
    media_type = "video/mp4" if path.suffix == ".mp4" else "image/png"
    return FileResponse(
        str(path), media_type=media_type, filename=f"爆款视频-{job.original_filename}{path.suffix}"
    )
