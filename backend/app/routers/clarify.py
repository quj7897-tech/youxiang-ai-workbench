import uuid
from pathlib import Path

from fastapi import APIRouter, BackgroundTasks, Depends, File, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from .. import config, models
from ..db import SessionLocal, get_db
from ..errors import err
from ..services import processor
from ..services.files import save_upload, validate_image

router = APIRouter(prefix="/api/clarify", tags=["clarify"])


def _run_clarify(job_id: str):
    """后台执行变清晰：PENDING → PROCESSING → COMPLETED / FAILED。"""
    db = SessionLocal()
    try:
        job = db.get(models.ClarifyJob, job_id)
        if job is None:
            return
        job.status = "PROCESSING"
        db.commit()
        out = config.OUTPUT_DIR / "clarify" / job_id / "result.png"
        try:
            mode = processor.clarify_image(job.original_path, str(out))
            job.result_path = str(out)
            job.processor_mode = mode
            job.status = "COMPLETED"
            job.error = None
        except Exception as exc:  # 只记一句原因，不泄露堆栈
            job.status = "FAILED"
            job.error = str(exc) or "处理失败"
        db.commit()
    finally:
        db.close()


@router.post("", status_code=202)
def create_clarify(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    bad = validate_image(file)
    if bad is not None:
        return bad

    job_id = str(uuid.uuid4())
    original_filename = Path(file.filename or "upload").name  # 去路径，防路径遍历
    dest = save_upload(file, config.UPLOAD_DIR / job_id)

    job = models.ClarifyJob(
        id=job_id,
        original_filename=original_filename,
        original_path=str(dest),
        status="PENDING",
        processor_mode="real" if config.IMAGE_API_KEY else "mock",
    )
    db.add(job)
    db.commit()
    db.refresh(job)
    background_tasks.add_task(_run_clarify, job_id)
    return {"id": job.id, "status": job.status, "processor_mode": job.processor_mode}


@router.get("/{job_id}")
def get_clarify(job_id: str, db: Session = Depends(get_db)):
    job = db.get(models.ClarifyJob, job_id)
    if job is None:
        return err(404, "NOT_FOUND", "任务不存在")
    return {
        "id": job.id,
        "status": job.status,
        "original_filename": job.original_filename,
        "processor_mode": job.processor_mode,
        "error": job.error,
        "original_url": f"/api/clarify/{job.id}/original",
        "result_url": f"/api/clarify/{job.id}/result" if job.status == "COMPLETED" else None,
        "created_at": job.created_at.isoformat() if job.created_at else None,
    }


@router.get("/{job_id}/original")
def get_original(job_id: str, db: Session = Depends(get_db)):
    job = db.get(models.ClarifyJob, job_id)
    if job is None:
        return err(404, "NOT_FOUND", "任务不存在")
    path = Path(job.original_path)
    if not path.exists():
        return err(404, "NOT_FOUND", "原图不存在")
    return FileResponse(str(path))


@router.get("/{job_id}/result")
def get_result(job_id: str, db: Session = Depends(get_db)):
    job = db.get(models.ClarifyJob, job_id)
    if job is None:
        return err(404, "NOT_FOUND", "任务不存在")
    if job.status != "COMPLETED" or not job.result_path:
        return err(409, "STATE_CONFLICT", "任务尚未完成")
    path = Path(job.result_path)
    if not path.exists():
        return err(404, "NOT_FOUND", "结果文件不存在")
    return FileResponse(
        str(path), media_type="image/png", filename=f"变清晰-{job.original_filename}"
    )
