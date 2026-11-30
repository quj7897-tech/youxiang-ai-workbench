import uuid
from pathlib import Path

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, UploadFile
from fastapi.responses import FileResponse, JSONResponse
from sqlalchemy.orm import Session

from .. import config, models
from ..db import SessionLocal, get_db
from ..errors import err
from ..services import overlay, product_inputs
from ..services.templates import build_prompt, get_template

router = APIRouter(prefix="/api/setjobs", tags=["setjobs"])


def _img_out(img: models.SetImage) -> dict:
    return {
        "order": img.order,
        "type": img.img_type,
        "name": img.name,
        "status": img.status,
        "error": img.error,
        "result_url": (
            f"/api/setjobs/{img.set_job_id}/images/{img.order}"
            if img.status == "COMPLETED"
            else None
        ),
    }


def _overlay_text_for(img: models.SetImage, sj: models.SetJob) -> str | None:
    """决定要给这张图叠什么文字（卖点图叠卖点、规格图叠产品名）。"""
    if img.img_type == "selling_point":
        sp = sj.selling_points or []
        idx = 0 if "卖点1" in img.name else 1
        return sp[idx] if idx < len(sp) else None
    if img.img_type == "spec":
        return sj.product_name or None
    return None


def _run_setjob(set_job_id: str):
    """后台逐张生成套图；单张失败不中断，继续生成其余。"""
    db = SessionLocal()
    try:
        sj = db.get(models.SetJob, set_job_id)
        if sj is None:
            return
        inputs = db.get(models.ProductGenerationInput, set_job_id)
        sj.status = "GENERATING"
        db.commit()
        imgs = (
            db.query(models.SetImage)
            .filter(models.SetImage.set_job_id == set_job_id)
            .order_by(models.SetImage.order)
            .all()
        )
        for img in imgs:
            img.status = "GENERATING"
            db.commit()
            out = config.OUTPUT_DIR / "sets" / set_job_id / f"{img.order}.png"
            try:
                product_inputs.generate(img.prompt, sj.original_path, str(out), inputs)
                text = _overlay_text_for(img, sj)
                if text:
                    overlay.overlay_text(str(out), text, str(out))
                img.result_path = str(out)
                img.status = "COMPLETED"
                img.error = None
            except Exception as exc:  # 只记一句原因，不泄露堆栈
                img.status = "FAILED"
                img.error = str(exc) or "生成失败"
            db.commit()
        sj.status = "COMPLETED"
        db.commit()
    finally:
        db.close()


@router.post("", status_code=202)
def create_setjob(
    background_tasks: BackgroundTasks,
    file: UploadFile | None = File(None),
    sku_number: str = Form(""),
    style_template_id: str = Form(""),
    template_id: str = Form("amazon-sup-main-set"),
    product_name: str = Form(""),
    selling_points: str = Form(""),
    db: Session = Depends(get_db),
):
    try:
        tpl = get_template(template_id)
    except ValueError as e:
        return err(400, "TEMPLATE_NOT_FOUND", str(e))

    job_id = str(uuid.uuid4())
    inputs = product_inputs.prepare(db, job_id, file, sku_number, style_template_id, "selling")
    if isinstance(inputs, JSONResponse):
        return inputs
    sp_list = [s.strip() for s in (selling_points or "").replace("，", ",").split(",") if s.strip()]

    sj = models.SetJob(
        id=job_id,
        template_id=template_id,
        platform=tpl.get("platform", ""),
        product_name=product_name.strip(),
        selling_points=sp_list,
        original_filename=inputs.filename,
        original_path=str(inputs.original),
        status="PENDING",
    )
    db.add(sj)
    for idx, spec in enumerate(tpl["images"]):
        db.add(
            models.SetImage(
                set_job_id=job_id,
                order=idx,
                img_type=spec["type"],
                name=spec["name"],
                prompt=build_prompt(spec["prompt"], product_name, sp_list),
                status="PENDING",
            )
        )
    db.commit()
    db.refresh(sj)
    background_tasks.add_task(_run_setjob, job_id)

    imgs = (
        db.query(models.SetImage)
        .filter(models.SetImage.set_job_id == job_id)
        .order_by(models.SetImage.order)
        .all()
    )
    return {
        "id": sj.id,
        "status": sj.status,
        "inputs": inputs.record.selection if inputs.record else None,
        "template_id": sj.template_id,
        "product_name": sj.product_name,
        "images": [_img_out(i) for i in imgs],
    }


@router.get("/{job_id}")
def get_setjob(job_id: str, db: Session = Depends(get_db)):
    sj = db.get(models.SetJob, job_id)
    if sj is None:
        return err(404, "NOT_FOUND", "任务不存在")
    inputs = db.get(models.ProductGenerationInput, job_id)
    imgs = (
        db.query(models.SetImage)
        .filter(models.SetImage.set_job_id == job_id)
        .order_by(models.SetImage.order)
        .all()
    )
    return {
        "id": sj.id,
        "status": sj.status,
        "inputs": inputs.selection if inputs else None,
        "template_id": sj.template_id,
        "platform": sj.platform,
        "product_name": sj.product_name,
        "selling_points": sj.selling_points,
        "original_filename": sj.original_filename,
        "original_url": f"/api/setjobs/{sj.id}/original",
        "images": [_img_out(i) for i in imgs],
        "created_at": sj.created_at.isoformat() if sj.created_at else None,
    }


@router.get("/{job_id}/original")
def get_original(job_id: str, db: Session = Depends(get_db)):
    sj = db.get(models.SetJob, job_id)
    if sj is None:
        return err(404, "NOT_FOUND", "任务不存在")
    path = Path(sj.original_path)
    if not path.exists():
        return err(404, "NOT_FOUND", "原图不存在")
    return FileResponse(str(path))


@router.get("/{job_id}/images/{order}")
def get_image(job_id: str, order: int, db: Session = Depends(get_db)):
    sj = db.get(models.SetJob, job_id)
    if sj is None:
        return err(404, "NOT_FOUND", "任务不存在")
    img = (
        db.query(models.SetImage)
        .filter(models.SetImage.set_job_id == job_id, models.SetImage.order == order)
        .first()
    )
    if img is None:
        return err(404, "NOT_FOUND", "图片不存在")
    if img.status != "COMPLETED" or not img.result_path:
        return err(409, "STATE_CONFLICT", "图片尚未生成完成")
    path = Path(img.result_path)
    if not path.exists():
        return err(404, "NOT_FOUND", "结果文件不存在")
    return FileResponse(str(path), media_type="image/png", filename=f"{img.name}.png")
