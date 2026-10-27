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

router = APIRouter(prefix="/api/aplus", tags=["aplus"])

# A+/详情页的平台风格（参考套图已定的 4 平台视觉）
PLATFORM_STYLES = {
    "amazon": "亚马逊 A+ 详情页：极简专业冷色、留白充足",
    "taobao": "淘宝/天猫详情页：高饱和、角标、卖点大字报",
    "aliexpress": "速卖通详情页：明快促销、价格标签、多语言",
    "walmart": "沃尔玛详情页：稳重零售、专业可信",
}

# 自选尺寸比例 → Seedream 输出尺寸
RATIO_SIZES = {
    "1:1": "2048x2048",
    "3:4": "1536x2048",
    "4:3": "2048x1536",
    "16:9": "2048x1152",
}

MIN_IMAGES, MAX_IMAGES = 1, 8


def _build_prompt(
    module_type: str, brand: str, title: str, sp: str, platform_style: str
) -> str:
    """A+ 模块提示词：banner 突出品牌/标题，图文模块突出卖点。"""
    if module_type == "banner":
        head = f"品牌「{brand}」标题「{title}」" if brand or title else "产品大图"
        return f"{platform_style}，顶部横幅 banner，{head}，产品居中，高端简洁专业电商排版"
    sp = sp or "产品核心特点与细节"
    return f"{platform_style}，图文模块，产品图 + 卖点「{sp}」，简洁专业电商排版"


def _overlay_text_for(img: models.AplusImage, aj: models.AplusJob) -> str | None:
    """决定这张 A+ 图叠什么文字：banner 叠品牌/标题，模块叠对应卖点。"""
    if img.module_type == "banner":
        return " · ".join([x for x in (aj.brand, aj.title) if x]) or None
    idx = img.order - 1  # 第 0 张是 banner，模块从 order=1 起
    sp = aj.selling_points or []
    return sp[idx] if idx < len(sp) else None


def _img_out(img: models.AplusImage) -> dict:
    return {
        "order": img.order,
        "module_type": img.module_type,
        "name": img.name,
        "status": img.status,
        "error": img.error,
        "result_url": (
            f"/api/aplus/{img.aplus_job_id}/images/{img.order}"
            if img.status == "COMPLETED"
            else None
        ),
    }


def _run_aplus(job_id: str):
    """后台逐张生成 A+ 模块；单张失败不中断，继续生成其余。"""
    db = SessionLocal()
    try:
        aj = db.get(models.AplusJob, job_id)
        if aj is None:
            return
        aj.status = "GENERATING"
        db.commit()
        size = RATIO_SIZES.get(aj.ratio, "2048x2048")
        style = PLATFORM_STYLES.get(aj.platform, PLATFORM_STYLES["amazon"])
        imgs = (
            db.query(models.AplusImage)
            .filter(models.AplusImage.aplus_job_id == job_id)
            .order_by(models.AplusImage.order)
            .all()
        )
        for img in imgs:
            img.status = "GENERATING"
            db.commit()
            out = config.OUTPUT_DIR / "aplus" / job_id / f"{img.order}.png"
            try:
                processor.generate_image(img.prompt, aj.original_path, str(out), size)
                text = _overlay_text_for(img, aj)
                if text:
                    pos = "top" if img.module_type == "banner" else "bottom"
                    overlay.overlay_text(str(out), text, str(out), position=pos)
                img.result_path = str(out)
                img.status = "COMPLETED"
                img.error = None
            except Exception as exc:  # 只记一句原因，不泄露堆栈
                img.status = "FAILED"
                img.error = str(exc) or "生成失败"
            db.commit()
        aj.status = "COMPLETED"
        db.commit()
    finally:
        db.close()


@router.post("", status_code=202)
def create_aplus(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    platform: str = Form("amazon"),
    ratio: str = Form("1:1"),
    count: int = Form(4),
    brand: str = Form(""),
    title: str = Form(""),
    selling_points: str = Form(""),
    db: Session = Depends(get_db),
):
    bad = validate_image(file)
    if bad is not None:
        return bad
    if platform not in PLATFORM_STYLES:
        return err(400, "INVALID_PLATFORM", "平台不支持")
    if ratio not in RATIO_SIZES:
        return err(400, "INVALID_RATIO", "尺寸比例不支持")
    count = max(MIN_IMAGES, min(MAX_IMAGES, count))

    job_id = str(uuid.uuid4())
    original_filename = Path(file.filename or "upload").name
    dest = save_upload(file, config.UPLOAD_DIR / job_id)
    sp_list = [s.strip() for s in (selling_points or "").replace("，", ",").split(",") if s.strip()]
    style = PLATFORM_STYLES[platform]

    aj = models.AplusJob(
        id=job_id,
        platform=platform,
        ratio=ratio,
        brand=brand.strip(),
        title=title.strip(),
        selling_points=sp_list,
        original_filename=original_filename,
        original_path=str(dest),
        status="PENDING",
    )
    db.add(aj)
    for order in range(count):
        module_type = "banner" if order == 0 else "module"
        sp = sp_list[order - 1] if order >= 1 and order - 1 < len(sp_list) else ""
        name = "顶部banner" if order == 0 else f"图文模块{order}"
        db.add(
            models.AplusImage(
                aplus_job_id=job_id,
                order=order,
                module_type=module_type,
                name=name,
                prompt=_build_prompt(module_type, brand.strip(), title.strip(), sp, style),
                status="PENDING",
            )
        )
    db.commit()
    db.refresh(aj)
    background_tasks.add_task(_run_aplus, job_id)

    imgs = (
        db.query(models.AplusImage)
        .filter(models.AplusImage.aplus_job_id == job_id)
        .order_by(models.AplusImage.order)
        .all()
    )
    return {
        "id": aj.id,
        "status": aj.status,
        "platform": aj.platform,
        "ratio": aj.ratio,
        "brand": aj.brand,
        "title": aj.title,
        "selling_points": aj.selling_points,
        "images": [_img_out(i) for i in imgs],
    }


@router.get("/{job_id}")
def get_aplus(job_id: str, db: Session = Depends(get_db)):
    aj = db.get(models.AplusJob, job_id)
    if aj is None:
        return err(404, "NOT_FOUND", "任务不存在")
    imgs = (
        db.query(models.AplusImage)
        .filter(models.AplusImage.aplus_job_id == job_id)
        .order_by(models.AplusImage.order)
        .all()
    )
    return {
        "id": aj.id,
        "status": aj.status,
        "platform": aj.platform,
        "ratio": aj.ratio,
        "brand": aj.brand,
        "title": aj.title,
        "selling_points": aj.selling_points,
        "original_filename": aj.original_filename,
        "original_url": f"/api/aplus/{aj.id}/original",
        "images": [_img_out(i) for i in imgs],
        "created_at": aj.created_at.isoformat() if aj.created_at else None,
    }


@router.get("/{job_id}/original")
def get_original(job_id: str, db: Session = Depends(get_db)):
    aj = db.get(models.AplusJob, job_id)
    if aj is None:
        return err(404, "NOT_FOUND", "任务不存在")
    path = Path(aj.original_path)
    if not path.exists():
        return err(404, "NOT_FOUND", "原图不存在")
    return FileResponse(str(path))


@router.get("/{job_id}/images/{order}")
def get_image(job_id: str, order: int, db: Session = Depends(get_db)):
    aj = db.get(models.AplusJob, job_id)
    if aj is None:
        return err(404, "NOT_FOUND", "任务不存在")
    img = (
        db.query(models.AplusImage)
        .filter(models.AplusImage.aplus_job_id == job_id, models.AplusImage.order == order)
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
