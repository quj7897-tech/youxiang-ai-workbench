import shutil
import uuid
from pathlib import Path

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, UploadFile
from fastapi.responses import FileResponse, JSONResponse
from sqlalchemy.orm import Session

from .. import config, models
from ..db import SessionLocal, get_db
from ..errors import err
from ..services import aplus_frames, aplus_materials, overlay, product_inputs

router = APIRouter(prefix="/api/aplus", tags=["aplus"])

# A+/详情页的平台风格
PLATFORM_STYLES = {
    "amazon": "亚马逊 A+ 详情页：极简专业冷色、留白充足",
    "taobao": "淘宝/天猫详情页：高饱和、角标、卖点大字报",
    "ozon": "OZON 商品详情页，产品实拍、卖点特写、规格标注清晰",
    "aliexpress": "速卖通详情页：明快促销、价格标签、多语言",
    "walmart": "沃尔玛详情页：稳重零售、专业可信",
}

# 自选尺寸比例 → Seedream 输出尺寸
RATIO_SIZES = aplus_frames.RATIO_SIZES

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
    if img.frame_options is not None:
        if img.frame_options.get("title") and img.frame_options["title"] != img.name:
            return img.frame_options["title"]
        if img.module_type == "hero":
            return " · ".join([x for x in (aj.brand, aj.title) if x]) or None
        return None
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
        "render_mode": (img.frame_options or {}).get("render_mode"),
        "group_id": (img.frame_options or {}).get("group_id"),
        "frame_index": (img.frame_options or {}).get("frame_index"),
        "ratio": (img.frame_options or {}).get("ratio"),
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
        inputs = db.get(models.ProductGenerationInput, job_id)
        aj.status = "GENERATING"
        db.commit()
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
                options = img.frame_options or {}
                size = RATIO_SIZES.get(options.get("ratio") or aj.ratio, "2048x2048")
                mode = aplus_frames.render(options, img.prompt, aj.original_path, out, inputs, size)
                text = _overlay_text_for(img, aj)
                if options.get("font_overlay"):
                    aplus_frames.composite_font_overlay(options["font_overlay"], out)
                elif text and mode != "canvas":
                    pos = "top" if img.module_type in ("banner", "hero") else "bottom"
                    overlay.overlay_text(str(out), text, str(out), position=pos)
                if img.frame_options is not None:
                    img.frame_options = {**img.frame_options, "render_mode": mode}
                img.result_path = str(out)
                img.status = "COMPLETED"
                img.error = None
            except Exception as exc:  # 只记一句原因，不泄露堆栈
                img.status = "FAILED"
                img.error = str(exc) or "生成失败"
            db.commit()
        aj.status = "COMPLETED" if any(img.status == "COMPLETED" for img in imgs) else "FAILED"
        db.commit()
    finally:
        db.close()


@router.post("", status_code=202)
def create_aplus(
    background_tasks: BackgroundTasks,
    file: UploadFile | None = File(None),
    sku_number: str = Form(""),
    style_template_id: str = Form(""),
    platform: str = Form("amazon"),
    ratio: str = Form("1:1"),
    count: int = Form(4),
    module_plan: str | None = Form(None),
    preview_files: list[UploadFile] = File(default=[]),
    reference_files: list[UploadFile] = File(default=[]),
    product_files: list[UploadFile] = File(default=[]),
    layout_guide_files: list[UploadFile] = File(default=[]),
    font_overlay_files: list[UploadFile] = File(default=[]),
    brand: str = Form(""),
    title: str = Form(""),
    selling_points: str = Form(""),
    db: Session = Depends(get_db),
):
    if platform not in PLATFORM_STYLES:
        return err(400, "INVALID_PLATFORM", "平台不支持")
    if ratio not in RATIO_SIZES:
        return err(400, "INVALID_RATIO", "尺寸比例不支持")
    count = max(MIN_IMAGES, min(MAX_IMAGES, count))

    frames = aplus_frames.parse_plan(module_plan, preview_files, reference_files, product_files,
                                     layout_guide_files, style_template_id, font_overlay_files)
    if isinstance(frames, JSONResponse):
        return frames
    sku_views = aplus_materials.lookup_product_views(db, frames)
    if isinstance(sku_views, JSONResponse):
        return sku_views
    job_id = str(uuid.uuid4())
    inputs = None
    if file is not None or sku_number.strip() or not frames:
        inputs = product_inputs.prepare(db, job_id, file, sku_number, style_template_id, "banner")
        if isinstance(inputs, JSONResponse):
            return inputs
    elif any(not (f.products or f.references or f.referenceIndex is not None or f.styleTemplateId
                  or f.previewIndex is not None) for f in frames):
        return err(400, "PRODUCT_REQUIRED", "请为每张图添加参考图、产品图或模板，也可输入 SKU 调取产品图")
    sp_list = [s.strip() for s in (selling_points or "").replace("，", ",").split(",") if s.strip()]
    style = PLATFORM_STYLES[platform]

    aj = models.AplusJob(
        id=job_id,
        platform=platform,
        ratio=ratio,
        brand=brand.strip(),
        title=title.strip(),
        selling_points=sp_list,
        original_filename=inputs.filename if inputs else "",
        original_path=str(inputs.original) if inputs else "",
        status="PENDING",
    )
    db.add(aj)
    directory = config.UPLOAD_DIR / job_id
    try:
        uploaded_products = aplus_materials.save_views(product_files, directory, "product")
        uploaded_references = aplus_materials.save_views(reference_files, directory, "reference")
        uploaded_guides = aplus_materials.save_views(layout_guide_files, directory, "guide")
        for order in range(len(frames) if frames else count):
            options = None
            if frames:
                frame = frames[order]
                module_type = frame.type
                name, purpose = aplus_frames.MODULES[module_type]
                options = aplus_frames.save_options(frame, order, directory, preview_files,
                                                    uploaded_references, uploaded_products, sku_views, uploaded_guides,
                                                    font_overlay_files)
                options["references_only"] = not frame.products and inputs is None
                if not aj.original_path and options["products"]:
                    source = options["products"][0]
                    aj.original_path = source["path"]
                    aj.original_filename = source["filename"]
                prompt = (f"为{platform}制作 A+ 商品详情图片。内容提纲：{name}。品牌：{aj.brand}；"
                          f"商品：{aj.title}；商品卖点：{'、'.join(sp_list)}。"
                          "内容提纲是内部分类。根据运营描述和参考素材决定画面构图与文字排版。")
                if not frame.brief:
                    prompt += f"可参考的内容方向：{purpose}。"
                if frame.title and frame.title != name:
                    prompt += f"本图标题：{frame.title}。"
                if frame.composition:
                    layouts = {"product": "商品独立排版", "details": "产品图与部件细节放大窗",
                               "scene": "人物场景与商品文字排版", "scene-details": "人物场景与局部放大窗"}
                    prompt += f"选用构图：{layouts.get(frame.composition, frame.composition)}。"
                if frame.brief:
                    prompt += f"运营对本张的效果要求：{frame.brief}。"
            else:
                module_type = "banner" if order == 0 else "module"
                sp = sp_list[order - 1] if 0 < order <= len(sp_list) else ""
                name = "顶部banner" if order == 0 else f"图文模块{order}"
                prompt = _build_prompt(module_type, brand.strip(), title.strip(), sp, style)
            db.add(models.AplusImage(aplus_job_id=job_id, order=order, module_type=module_type,
                                     name=name, prompt=prompt, frame_options=options, status="PENDING"))
        db.commit()
    except Exception:
        db.rollback()
        shutil.rmtree(directory, ignore_errors=True)
        raise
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
        "inputs": inputs.record.selection if inputs and inputs.record else None,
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
    inputs = db.get(models.ProductGenerationInput, job_id)
    imgs = (
        db.query(models.AplusImage)
        .filter(models.AplusImage.aplus_job_id == job_id)
        .order_by(models.AplusImage.order)
        .all()
    )
    return {
        "id": aj.id,
        "status": aj.status,
        "inputs": inputs.selection if inputs else None,
        "platform": aj.platform,
        "ratio": aj.ratio,
        "brand": aj.brand,
        "title": aj.title,
        "selling_points": aj.selling_points,
        "original_filename": aj.original_filename,
        "original_url": f"/api/aplus/{aj.id}/original" if aj.original_path else None,
        "images": [_img_out(i) for i in imgs],
        "created_at": aj.created_at.isoformat() if aj.created_at else None,
    }


@router.get("/{job_id}/original")
def get_original(job_id: str, db: Session = Depends(get_db)):
    aj = db.get(models.AplusJob, job_id)
    if aj is None:
        return err(404, "NOT_FOUND", "任务不存在")
    path = Path(aj.original_path)
    if not path.is_file():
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
    frame_index = (img.frame_options or {}).get("frame_index")
    filename = f"{img.name}-{frame_index + 1}.png" if frame_index is not None else f"{img.name}.png"
    return FileResponse(str(path), media_type="image/png", filename=filename)
