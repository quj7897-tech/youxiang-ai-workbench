import uuid
from pathlib import Path

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from .. import config, models
from ..db import SessionLocal, get_db
from ..errors import err
from ..services import processor
from ..services.files import save_upload, validate_image

router = APIRouter(prefix="/api/remix", tags=["remix"])


def _run_remix(job_id: str):
    db = SessionLocal()
    try:
        job = db.get(models.RemixJob, job_id)
        if job is None:
            return
        job.status = "PROCESSING"
        db.commit()
        out = config.OUTPUT_DIR / "remix" / job_id / "result.png"
        try:
            mode = processor.generate_remix(
                job.prompt, job.reference_path, job.product_path, str(out)
            )
            job.result_path = str(out)
            job.processor_mode = mode
            job.status = "COMPLETED"
            job.error = None
        except Exception as exc:  # 只记一句原因，不泄露堆栈
            job.status = "FAILED"
            job.error = str(exc) or "生成失败"
        db.commit()
    finally:
        db.close()


@router.post("", status_code=202)
def create_remix(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),       # 产品图
    reference: UploadFile = File(...),  # 参考图（热卖主图版式）
    prompt: str = Form(""),
    db: Session = Depends(get_db),
):
    bad = validate_image(file)
    if bad is not None:
        return bad
    bad2 = validate_image(reference)
    if bad2 is not None:
        return bad2

    job_id = str(uuid.uuid4())
    product_path = save_upload(file, config.UPLOAD_DIR / job_id, name="product")
    ref_path = save_upload(reference, config.UPLOAD_DIR / job_id, name="reference")
    final_prompt = prompt.strip() or processor.REMIX_PROMPT

    job = models.RemixJob(
        id=job_id,
        prompt=final_prompt,
        product_filename=Path(file.filename or "upload").name,
        product_path=str(product_path),
        reference_filename=Path(reference.filename or "upload").name,
        reference_path=str(ref_path),
        status="PENDING",
        processor_mode="real" if config.IMAGE_API_KEY else "mock",
    )
    db.add(job)
    db.commit()
    db.refresh(job)
    background_tasks.add_task(_run_remix, job_id)
    return {"id": job.id, "status": job.status, "processor_mode": job.processor_mode}


@router.get("/{job_id}")
def get_remix(job_id: str, db: Session = Depends(get_db)):
    job = db.get(models.RemixJob, job_id)
    if job is None:
        return err(404, "NOT_FOUND", "任务不存在")
    return {
        "id": job.id,
        "status": job.status,
        "processor_mode": job.processor_mode,
        "error": job.error,
        "product_filename": job.product_filename,
        "reference_filename": job.reference_filename,
        "reference_url": f"/api/remix/{job.id}/reference",
        "product_url": f"/api/remix/{job.id}/product",
        "result_url": f"/api/remix/{job.id}/result" if job.status == "COMPLETED" else None,
        "created_at": job.created_at.isoformat() if job.created_at else None,
    }


@router.get("/{job_id}/reference")
def get_reference(job_id: str, db: Session = Depends(get_db)):
    job = db.get(models.RemixJob, job_id)
    if job is None:
        return err(404, "NOT_FOUND", "任务不存在")
    path = Path(job.reference_path)
    if not path.exists():
        return err(404, "NOT_FOUND", "参考图不存在")
    return FileResponse(str(path))


@router.get("/{job_id}/product")
def get_product(job_id: str, db: Session = Depends(get_db)):
    job = db.get(models.RemixJob, job_id)
    if job is None:
        return err(404, "NOT_FOUND", "任务不存在")
    path = Path(job.product_path)
    if not path.exists():
        return err(404, "NOT_FOUND", "产品图不存在")
    return FileResponse(str(path))


@router.get("/{job_id}/result")
def get_result(job_id: str, db: Session = Depends(get_db)):
    job = db.get(models.RemixJob, job_id)
    if job is None:
        return err(404, "NOT_FOUND", "任务不存在")
    if job.status != "COMPLETED" or not job.result_path:
        return err(409, "STATE_CONFLICT", "任务尚未完成")
    path = Path(job.result_path)
    if not path.exists():
        return err(404, "NOT_FOUND", "结果文件不存在")
    return FileResponse(str(path), media_type="image/png", filename="复刻主图.png")
