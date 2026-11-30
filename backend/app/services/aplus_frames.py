"""Inputs that belong to one selected A+ module, in the submitted order."""
from typing import Literal

from PIL import Image, ImageOps
from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, ValidationError

from .. import config
from ..bestsellers.service import TEMPLATES, reference_path
from ..errors import err
from . import aplus_materials, processor, product_inputs
from .files import save_upload, validate_image


MODULES = {
    "hero": ("首屏·商品全貌", "完整展示商品轮廓及品牌识别点"),
    "detail": ("部件与材质细节", "选取商品实拍中可核实的材质与部件，构建清晰的局部特写"),
    "accessory": ("配件功能", "解释实拍中展示的配件功能与对应部件"),
    "kit": ("套装清单", "根据商品实拍平铺展示可确认的套装物品，不额外增加配件"),
    "scene": ("适用场景", "表现产品的适用场景，保持人物、产品、光影及接触关系自然"),
    "spec": ("规格与选型", "排布已提供的规格或款式选型信息，不编造尺寸或参数"),
    "use": ("使用演示", "清楚展示用户提供的使用方法与相关产品细节"),
}

RATIO_SIZES = {"1:1": "2048x2048", "3:4": "1536x2048", "4:3": "2048x1536",
               "16:9": "2048x1152", "8:5": "2048x1280", "2.4:1": "2400x1000"}

class Frame(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    type: Literal["hero", "detail", "accessory", "kit", "scene", "spec", "use"]
    title: str = Field(default="", max_length=200)
    styleTemplateId: str | None = Field(default=None, max_length=100)
    groupId: str | None = Field(default=None, min_length=1, max_length=80,
                                pattern=r"^[A-Za-z0-9_-]+$")
    frameIndex: int | None = Field(default=None, ge=0, le=7, strict=True)
    previewIndex: int | None = Field(default=None, ge=0, strict=True)
    layoutGuideIndex: int | None = Field(default=None, ge=0, strict=True)
    fontOverlayIndex: int | None = Field(default=None, ge=0, strict=True)
    referenceIndex: int | None = Field(default=None, ge=0, strict=True)
    references: list[aplus_materials.StyleReference] = Field(default_factory=list)
    products: list[aplus_materials.ProductView] = Field(default_factory=list)
    brief: str = Field(default="", max_length=65535)
    templateNote: str = Field(default="", max_length=3000)
    composition: str = Field(default="", max_length=200)
    ratio: str | None = None


def parse_plan(raw, previews, references, products=(), guides=(), shared_template="", font_overlays=()):
    if raw is None and not previews and not references and not products and not guides and not font_overlays:
        return None
    if not raw or len(raw.encode()) > 1024 * 1024:
        return err(400, "INVALID_MODULE_PLAN", "请重新选择 A+ 内容分类")
    try:
        frames = TypeAdapter(list[Frame]).validate_json(raw)
    except ValidationError:
        return err(400, "INVALID_MODULE_PLAN", "内容分类或画面设置无效")
    if not 1 <= len(frames) <= 24:
        return err(400, "INVALID_MODULE_PLAN", "请选择 1 至 24 张内容图片")
    group_types: dict[str, str] = {}
    group_indices: dict[str, set[int]] = {}
    for frame in frames:
        frame.groupId = frame.groupId or frame.type
        if group_types.setdefault(frame.groupId, frame.type) != frame.type:
            return err(400, "INVALID_MODULE_PLAN", "同一轮播组只能包含一种内容分类")
        indices = group_indices.setdefault(frame.groupId, set())
        if frame.frameIndex is not None:
            if frame.frameIndex in indices:
                return err(400, "INVALID_MODULE_PLAN", "同一轮播组的帧序号不能重复")
            indices.add(frame.frameIndex)
    for frame in frames:
        if frame.frameIndex is None:
            indices = group_indices[frame.groupId]
            first_free = next((i for i in range(8) if i not in indices), None)
            if first_free is None:
                return err(400, "INVALID_MODULE_PLAN", "单个轮播组最多容纳 8 张图")
            frame.frameIndex = first_free
            indices.add(first_free)
    preview_indices = [f.previewIndex for f in frames if f.previewIndex is not None]
    if len(preview_indices) != len(set(preview_indices)):
        return err(400, "INVALID_MODULE_FILES", "每张确认构图应分别提交")
    ref_indices = [f.referenceIndex for f in frames if f.referenceIndex is not None]
    ref_indices.extend(r.fileIndex for f in frames for r in f.references)
    product_indices = [p.fileIndex for f in frames for p in f.products if p.fileIndex is not None]
    guide_indices = [f.layoutGuideIndex for f in frames if f.layoutGuideIndex is not None]
    overlay_indices = [f.fontOverlayIndex for f in frames if f.fontOverlayIndex is not None]
    for indices, files in ((preview_indices, previews), (ref_indices, references), (product_indices, products),
                           (guide_indices, guides), (overlay_indices, font_overlays)):
        if set(indices) != set(range(len(files))):
            return err(400, "INVALID_MODULE_FILES", "选中的素材与上传图片不对应，请重新选择")
        for file in files:
            bad = validate_image(file)
            if bad is not None:
                return bad
            with Image.open(file.file) as image:
                if image.format not in ("JPEG", "PNG", "WEBP") or image.width * image.height > 40_000_000:
                    return err(400, "INVALID_FILE_TYPE", "请使用 4000 万像素以内的 JPG、PNG 或 WebP 图像")
            file.file.seek(0)
    for f in frames:
        if f.fontOverlayIndex is not None:
            overlay_file = font_overlays[f.fontOverlayIndex]
            with Image.open(overlay_file.file) as image:
                if image.format != "PNG" or "A" not in image.getbands():
                    return err(400, "INVALID_FONT_OVERLAY", "文字图层必须是带透明通道的 PNG")
                if image.getchannel("A").getextrema()[0] == 255:
                    return err(400, "INVALID_FONT_OVERLAY", "文字图层必须包含透明区域")
            overlay_file.file.seek(0)
            if f.previewIndex is not None:
                return err(400, "INVALID_FONT_OVERLAY", "已确认画布不能再次叠加文字图层")
            if f.layoutGuideIndex is None:
                return err(400, "INVALID_FONT_OVERLAY", "文字图层需要对应的构图参考")
            with Image.open(guides[f.layoutGuideIndex].file) as guide, Image.open(overlay_file.file) as overlay:
                if guide.size != overlay.size:
                    return err(400, "INVALID_FONT_OVERLAY", "文字图层与构图参考的尺寸不一致")
            guides[f.layoutGuideIndex].file.seek(0)
            overlay_file.file.seek(0)
        f.styleTemplateId = f.styleTemplateId or shared_template.strip() or None
        if f.previewIndex is not None and f.layoutGuideIndex is not None:
            return err(400, "INVALID_MODULE_FILES", "同一张图请选择构图参考或直接导出已确认的画布")
        if f.ratio is not None and f.ratio not in RATIO_SIZES:
            return err(400, "INVALID_RATIO", "本张画幅不受支持")
        if f.references and f.referenceIndex is not None:
            return err(400, "INVALID_MODULE_FILES", "参考图绑定重复")
        if f.styleTemplateId:
            tpl = TEMPLATES.get(f.styleTemplateId)
            if not tpl or tpl["group"] != "banner":
                return err(400, "INVALID_STYLE_TEMPLATE", "请选择 A+ 详情模板")
            if not reference_path(f.styleTemplateId).is_file():
                return err(409, "STYLE_FILE_MISSING", "模板图片缺失，请重新选择")
    return frames


def save_options(frame, order, directory, previews, references, products, assets, guides, font_overlays=()):
    options = {"title": frame.title, "style_template_id": frame.styleTemplateId,
               "group_id": frame.groupId, "frame_index": frame.frameIndex,
               "brief": frame.brief, "template_note": frame.templateNote,
               "composition": frame.composition, "ratio": frame.ratio}
    if frame.previewIndex is not None:
        options["canvas"] = str(save_upload(previews[frame.previewIndex], directory, f"canvas-{order}"))
    if frame.layoutGuideIndex is not None:
        options["layout_guide"] = guides[frame.layoutGuideIndex]["path"]
    if frame.fontOverlayIndex is not None:
        overlay_file = font_overlays[frame.fontOverlayIndex]
        overlay_file.file.seek(0)
        options["font_overlay"] = str(save_upload(overlay_file, directory, f"font-overlay-{order}"))
    aplus_materials.assign(frame, options, products, references, assets, directory, order)
    return options


def render(frame_options, prompt, original, output, inputs, size):
    if frame_options.get("canvas"):
        # Decode and re-encode the approved pixels. Keep the exact aspect and
        # dimensions, and never stamp the heading or ask a model to redraw it.
        with Image.open(frame_options["canvas"]) as source:
            target = ImageOps.exif_transpose(source).convert("RGBA")
            output.parent.mkdir(parents=True, exist_ok=True)
            target.save(output, "PNG")
        return "canvas"

    style = frame_options.get("style_template_id")
    reference = frame_options.get("reference")
    guide = frame_options.get("layout_guide")
    if style or reference or guide or frame_options.get("products") or frame_options.get("references"):
        products = frame_options.get("products") or []
        refs = frame_options.get("references") or []
        if reference:
            refs = [*refs, {"path": reference, "purposes": [], "note": ""}]
        inherited = inputs.selection.get("style_template_id") if inputs else None
        if not products and inputs:
            views = inputs.reference_paths[1:] if inherited else inputs.reference_paths
            extra_role = ("含同一商品多个视角的拼图，不复制分格" if inputs.selection["reference_layout"] == "sheets"
                          else "辅助视角")
            products = [{"path": views[-1], "role": "主体外观"}] + [
                {"path": path, "role": extra_role} for path in views[:-1]]
        style_path = str(reference_path(style or inherited)) if style or inherited else None
        shared_photo = None if frame_options.get("references_only") else original
        paths, directions = aplus_materials.labeled_inputs(style_path, frame_options.get("template_note"),
                                                          refs, products, shared_photo, output, guide)
        if frame_options.get("font_overlay"):
            prompt += " 只生成场景和商品，不要绘制任何文字、字母、数字或标志性排版；文字将由后续排版添加。"
        if frame_options.get("font_overlay") and guide and not config.IMAGE_API_KEY:
            # The simulator otherwise chooses the last product photo, whose
            # proportions may differ from the approved composition. Reuse the
            # text-free guide only for mock output and keep the mode explicit.
            return processor.generate_with_references([guide], prompt, str(output), size)
        mode = processor.generate_with_references(paths, prompt + " " + directions, str(output), size)
        return "mock" if mode == "mock" else "model"
    mode = product_inputs.generate(prompt, original, str(output), inputs, size)
    return "mock" if mode == "mock" else "model"


def composite_font_overlay(overlay_path, output):
    """Apply the approved transparent text layer in its original relative position."""
    with Image.open(output) as source, Image.open(overlay_path) as overlay_source:
        base = ImageOps.exif_transpose(source).convert("RGBA")
        overlay = ImageOps.exif_transpose(overlay_source).convert("RGBA")
        if abs(base.width / base.height - overlay.width / overlay.height) > 0.02:
            raise ValueError("生成图片比例与文字图层不一致，请重新生成")
        if overlay.size != base.size:
            overlay = overlay.resize(base.size, Image.Resampling.LANCZOS)
        Image.alpha_composite(base, overlay).save(output, "PNG")
