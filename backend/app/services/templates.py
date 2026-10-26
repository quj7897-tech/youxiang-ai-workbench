"""海报/提示词模板（槽位填充式）。

槽位：{product} 产品名、{selling_points} 卖点列表（顿号连接）、{sp1} 卖点1、{sp2} 卖点2。
新增平台/类目只需追加一套模板，不改架构。
"""

AMAZON_SUP_MAIN_SET = {
    "id": "amazon-sup-main-set",
    "name": "亚马逊桨板主图套图",
    "platform": "amazon",
    "description": "白底首图 + 场景图×3 + 卖点图×2 + 规格图×1",
    "images": [
        {
            "type": "white_bg",
            "name": "白底首图",
            "prompt": "{product}，纯白背景，亚马逊主图，极简专业冷色调，产品居中，无文字无角标无水印，柔光棚拍，板面纹理与 EVA 防滑垫细节清晰锐利，超高清商业摄影，8K",
        },
        {
            "type": "scene",
            "name": "场景图·湖泊",
            "prompt": "{product} 静静漂浮在碧蓝湖面上，{selling_points}，夏日户外运动场景，亚马逊风格，自然光，纹理细节清晰，超高清商业摄影",
        },
        {
            "type": "scene",
            "name": "场景图·海滩",
            "prompt": "{product} 放在沙滩上，{selling_points}，海边度假场景，亚马逊风格，暖色自然光，纹理细节清晰，超高清商业摄影",
        },
        {
            "type": "scene",
            "name": "场景图·河道",
            "prompt": "{product} 在河道上划行，{selling_points}，户外探险场景，亚马逊风格，自然光，纹理细节清晰，超高清商业摄影",
        },
        {
            "type": "selling_point",
            "name": "卖点图·卖点1",
            "prompt": "{product} 特写，突出{sp1}，亚马逊风格，干净简洁背景，材质纹理与做工细节清晰，超高清商业摄影",
        },
        {
            "type": "selling_point",
            "name": "卖点图·卖点2",
            "prompt": "{product} 特写，突出{sp2}，亚马逊风格，干净简洁背景，材质纹理与做工细节清晰，超高清商业摄影",
        },
        {
            "type": "spec",
            "name": "规格图",
            "prompt": "{product}，纯白背景，展示产品整体轮廓与尺寸比例，亚马逊规格图风格，无文字，细节清晰，超高清商业摄影",
        },
    ],
}

TEMPLATES = {AMAZON_SUP_MAIN_SET["id"]: AMAZON_SUP_MAIN_SET}


def get_template(template_id: str) -> dict:
    t = TEMPLATES.get(template_id)
    if t is None:
        raise ValueError(f"模板不存在：{template_id}")
    return t


def build_prompt(template_prompt: str, product_name: str, selling_points: list[str]) -> str:
    sp = [s.strip() for s in (selling_points or []) if s.strip()]
    return (
        template_prompt.replace("{product}", product_name.strip() or "产品")
        .replace("{selling_points}", "、".join(sp) if sp else "高品质")
        .replace("{sp1}", sp[0] if len(sp) > 0 else "高品质")
        .replace("{sp2}", sp[1] if len(sp) > 1 else (sp[0] if sp else "高品质"))
    )
