import uuid
from pathlib import Path

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from .. import config, models
from ..db import SessionLocal, get_db
from ..errors import err
from ..services import overlay, processor
from ..services.files import save_upload, validate_image

router = APIRouter(prefix="/api/remix", tags=["remix"])


def _build_prompt(brand: str, title: str, selling_points: list[str], color_desc: str = "") -> str:
    """把用户输入的产品信息 + 产品配色拼进提示词：风格随产品 + 替换图中信息。"""
    parts = []
    if brand.strip():
        parts.append(f"品牌「{brand.strip()}」")
    if title.strip():
        parts.append(f"标题「{title.strip()}」")
    sp = "、".join(selling_points)
    if sp:
        parts.append(f"卖点「{sp}」")
    info = "，".join(parts)

    base = processor.REMIX_PROMPT
    # 按产品主色调，让图中文字/角标/装饰元素配色与产品协调
    if color_desc:
        base = base.replace(
            "并根据用户产品的配色与材质调整画面整体风格与色调",
            f"并根据用户产品的配色与材质（主色调：{color_desc}）调整画面整体风格与色调，图中文字、角标、边框、装饰元素的颜色要与产品配色协调统一",
        )
    if info:
        base = base.replace("超高清商业摄影", f"把图中的文字信息替换为：{info}，文字清晰可读。超高清商业摄影")
    return base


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
            processor.generate_remix(job.prompt, job.reference_path, job.product_path, str(out))
            info = job.product_info or {}
            brand = (info.get("brand") or "").strip()
            title = (info.get("title") or "").strip()
            sp = info.get("selling_points") or []
            top = " · ".join([x for x in (brand, title) if x])
            bottom = "、".join(sp) if sp else ""
            overlay.overlay_two_texts(str(out), top, bottom, str(out))
            job.result_path = str(out)
            job.processor_mode = "real" if config.IMAGE_API_KEY else "mock"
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
    brand: str = Form(""),
    title: str = Form(""),
    selling_points: str = Form(""),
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
    sp_list = [s.strip() for s in (selling_points or "").replace("，", ",").split(",") if s.strip()]

    color_desc = processor.extract_color_desc(str(product_path))
    final_prompt = prompt.strip() or _build_prompt(brand, title, sp_list, color_desc)
    product_info = {"brand": brand.strip(), "title": title.strip(), "selling_points": sp_list}

    job = models.RemixJob(
        id=job_id,
        prompt=final_prompt,
        product_info=product_info,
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
        "product_info": job.product_info or {},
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
