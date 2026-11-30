"""海报/提示词模板（槽位填充式）。

槽位：{product} 产品名、{selling_points} 卖点列表（顿号连接）、{sp1} 卖点1、{sp2} 卖点2。
在选平台：亚马逊、淘宝/天猫、OZON。原有模板编号继续可用。
新增平台/类目只需追加一套模板，不改架构。
"""

_IMAGES = [
    ("white_bg", "白底首图"),
    ("scene", "场景图·湖泊"),
    ("scene", "场景图·海滩"),
    ("scene", "场景图·河道"),
    ("selling_point", "卖点图·卖点1"),
    ("selling_point", "卖点图·卖点2"),
    ("spec", "规格图"),
]


def _tpl(pid, name, platform, desc, prompts):
    return {
        "id": pid,
        "name": name,
        "platform": platform,
        "description": desc,
        "images": [
            {"type": t, "name": n, "prompt": p}
            for (t, n), p in zip(_IMAGES, prompts)
        ],
    }


AMAZON = _tpl(
    "amazon-sup-main-set",
    "亚马逊桨板主图套图",
    "amazon",
    "极简专业冷色，首图纯白底无文字",
    [
        "{product}，纯白背景，亚马逊主图，极简专业冷色调，产品居中，无文字无角标无水印，柔光棚拍，板面纹理与 EVA 防滑垫细节清晰锐利，超高清商业摄影，8K",
        "{product} 静静漂浮在碧蓝湖面上，{selling_points}，夏日户外运动场景，亚马逊风格，自然光，纹理细节清晰，超高清商业摄影",
        "{product} 放在沙滩上，{selling_points}，海边度假场景，亚马逊风格，暖色自然光，纹理细节清晰，超高清商业摄影",
        "{product} 在河道上划行，{selling_points}，户外探险场景，亚马逊风格，自然光，纹理细节清晰，超高清商业摄影",
        "{product} 特写，突出{sp1}，亚马逊风格，干净简洁背景，材质纹理与做工细节清晰，超高清商业摄影",
        "{product} 特写，突出{sp2}，亚马逊风格，干净简洁背景，材质纹理与做工细节清晰，超高清商业摄影",
        "{product}，纯白背景，展示产品整体轮廓与尺寸比例，亚马逊规格图风格，无文字，细节清晰，超高清商业摄影",
    ],
)

TAOBAO = _tpl(
    "taobao-sup-main-set",
    "淘宝/天猫桨板主图套图",
    "taobao",
    "会吆喝：高饱和、角标、卖点大字报",
    [
        "{product}，纯白背景首图，淘宝主图，高饱和暖色调，产品居中，画面醒目，卖点突出，柔光棚拍，纹理细节清晰，超高清商业摄影，8K",
        "{product} 在碧蓝湖面上，{selling_points}，夏日热卖氛围，淘宝风格，高饱和鲜艳，动感构图，超高清商业摄影",
        "{product} 在海滩上，{selling_points}，度假热卖场景，淘宝风格，暖色高饱和，超高清商业摄影",
        "{product} 在河道上，{selling_points}，户外运动热卖，淘宝风格，高饱和醒目，超高清商业摄影",
        "{product} 特写，突出{sp1}，淘宝大字报风格，高饱和背景，卖点醒目，超高清商业摄影",
        "{product} 特写，突出{sp2}，淘宝大字报风格，高饱和背景，卖点醒目，超高清商业摄影",
        "{product}，白底，展示产品尺寸规格，淘宝详情规格图风格，清晰醒目，超高清商业摄影",
    ],
)

ALIEXPRESS = _tpl(
    "aliexpress-sup-main-set",
    "速卖通桨板主图套图",
    "aliexpress",
    "国际促销：明快、价格标签、多语言",
    [
        "{product}，纯白或浅色背景首图，速卖通主图，明快国际风，产品居中，可带促销角标，柔光棚拍，纹理细节清晰，超高清商业摄影，8K",
        "{product} 在碧蓝湖面上，{selling_points}，国际运动热卖场景，速卖通风格，明快清新，超高清商业摄影",
        "{product} 在海滩上，{selling_points}，度假热卖场景，速卖通风格，明快亮丽，超高清商业摄影",
        "{product} 在河道上，{selling_points}，户外探险，速卖通风格，明快国际风，超高清商业摄影",
        "{product} 特写，突出{sp1}，速卖通促销风格，明快背景，卖点清晰，超高清商业摄影",
        "{product} 特写，突出{sp2}，速卖通促销风格，明快背景，卖点清晰，超高清商业摄影",
        "{product}，白底，展示尺寸规格，速卖通规格图风格，明快清晰，超高清商业摄影",
    ],
)

WALMART = _tpl(
    "walmart-sup-main-set",
    "沃尔玛桨板主图套图",
    "walmart",
    "可信零售：稳重、白底、规格标注",
    [
        "{product}，纯白背景首图，沃尔玛主图，稳重专业，可信零售风，产品居中，柔光棚拍，纹理细节清晰，超高清商业摄影，8K",
        "{product} 在碧蓝湖面上，{selling_points}，家庭户外场景，沃尔玛风格，稳重专业，自然光，超高清商业摄影",
        "{product} 在海滩上，{selling_points}，家庭度假场景，沃尔玛风格，稳重暖色，超高清商业摄影",
        "{product} 在河道上，{selling_points}，户外休闲，沃尔玛风格，稳重自然，超高清商业摄影",
        "{product} 特写，突出{sp1}，沃尔玛风格，简洁稳重背景，细节清晰，超高清商业摄影",
        "{product} 特写，突出{sp2}，沃尔玛风格，简洁稳重背景，细节清晰，超高清商业摄影",
        "{product}，白底，展示尺寸与规格参数，沃尔玛规格图风格，专业清晰，超高清商业摄影",
    ],
)

OZON = _tpl(
    "ozon-sup-main-set",
    "OZON 浆板主图套图",
    "ozon",
    "白底首图，搭配户外实景、卖点特写和尺寸规格图",
    [
        "{product}，OZON 商品首图，纯白背景，桨板完整居中，无文字无角标，柔光棚拍，板面纹理清晰",
        "{product} 漂浮在碧蓝湖面上，{selling_points}，OZON 户外运动场景，自然光，产品细节清晰",
        "{product} 放在沙滩上，{selling_points}，OZON 海边度假场景，暖色自然光，突出板面花纹",
        "{product} 在河道上划行，{selling_points}，OZON 户外划行场景，自然光，保留完整板形",
        "{product} 特写，突出{sp1}，OZON 商品卖点图，简洁背景，清晰呈现材质与做工",
        "{product} 特写，突出{sp2}，OZON 商品卖点图，简洁背景，清晰呈现产品细节",
        "{product}，OZON 商品规格图，白底平视，完整展示板身轮廓和尺寸比例",
    ],
)

LISTED_TEMPLATES = (AMAZON, TAOBAO, OZON)
TEMPLATES = {t["id"]: t for t in (*LISTED_TEMPLATES, ALIEXPRESS, WALMART)}


def get_template(template_id: str) -> dict:
    t = TEMPLATES.get(template_id)
    if t is None:
        raise ValueError(f"模板不存在：{template_id}")
    return t


def list_templates() -> list[dict]:
    return [
        {"id": t["id"], "name": t["name"], "platform": t["platform"], "description": t["description"]}
        for t in LISTED_TEMPLATES
    ]


def build_prompt(template_prompt: str, product_name: str, selling_points: list[str]) -> str:
    sp = [s.strip() for s in (selling_points or []) if s.strip()]
    return (
        template_prompt.replace("{product}", product_name.strip() or "产品")
        .replace("{selling_points}", "、".join(sp) if sp else "高品质")
        .replace("{sp1}", sp[0] if len(sp) > 0 else "高品质")
        .replace("{sp2}", sp[1] if len(sp) > 1 else (sp[0] if sp else "高品质"))
    )
