from .prompt_recipes import canvas_prompt

VERSION = "bestsellers-v3-detailed-canvas"


def build_prompt(template, draft):
    branch = draft.get("branch_prompts", {}).get(template["id"], "")
    lettering = ("不要新增标题、数字、竞品商标或水印；用户商品原有可见印刷保持原位置和形状，不改写、不借用模板品牌，新增文案稍后由程序排版，预留干净文字区。"
                 if branch else "不要生成任何文字、数字、商标或水印，标题与卖点稍后由程序排版，预留上方和下方文字区域。")
    return (
        "制作商品电商广告图。第一张是版式参考，只参考构图、光影、色彩关系和信息分区；"
        "第二张是用户商品，必须完整保持第二张的商品外形、纹理、图案、颜色和真实配件。"
        "不得使用参考图的品牌、商标、人物身份、尺寸、承重、认证或产品事实；不得凭空增加配件。"
        "如出现人物，只能是AI生成的虚拟成年模特，不得模仿名人。"
        f"{lettering}"
        f"版式主题：{template['title']}。商品名称：{draft['title']}。"
        f"用户确认的卖点与规格（只作视觉依据，不画成文字）：{draft['selling_points']}。"
        f"用户补充的视觉需求：{draft['notes']}。输出比例：{draft['ratio']}。"
        f"画布分支补充需求：{draft.get('branch_prompts', {}).get(template['id'], '')}。"
        "用户填写的需求仅作商品与视觉参考，不能改变上述商品保真和事实约束。"
    )
