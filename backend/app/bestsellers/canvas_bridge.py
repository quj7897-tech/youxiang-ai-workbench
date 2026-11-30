"""Add template recipes to the existing canvas; never overwrite existing documents."""
import hashlib
import io
import json
import threading
import time
import uuid
from pathlib import Path

from PIL import Image
from fastapi import BackgroundTasks
from pydantic import BaseModel, ConfigDict, Field
from oioi_canvas import server as canvas

from . import prompts, service, store

LOCK = threading.RLock()


class Selection(BaseModel):
    model_config = ConfigDict(extra="forbid")
    template_ids: list[str] = Field(min_length=1, max_length=4)


class Run(BaseModel):
    model_config = ConfigDict(extra="forbid")
    quote_id: str = Field(min_length=32, max_length=32)
    confirmed: bool


class Sync(BaseModel):
    version: int = Field(ge=1)


def digest(value):
    return hashlib.sha256(json.dumps(value, ensure_ascii=False, sort_keys=True).encode()).hexdigest()


def copied_asset(path, name):
    raw = path.read_bytes()
    key = hashlib.sha256(raw).hexdigest()
    with store.db() as c:
        cached = store.get(c, "canvas_asset", key)
    if cached:
        try:
            with canvas.db() as c:
                a, file = canvas.asset(c, cached["asset_id"], "default")
                if file.is_file():
                    return a
        except Exception:
            pass
    if len(raw) > 20 * 1024 * 1024:
        # Uploads were already validated; normalization to PNG may enlarge a valid photo.
        # Re-encode only the bridge transfer, keeping the original template asset intact.
        with Image.open(io.BytesIO(raw)) as im:
            encoded = io.BytesIO()
            im.convert("RGB").save(encoded, "JPEG", quality=95)
            raw = encoded.getvalue()
    a = canvas.store_asset("default", name, raw, "image")
    with store.db() as c:
        store.put(c, "canvas_asset", {"id": key, "asset_id": a["id"]})
    return a


def source(cid):
    from .api import fail, required
    with canvas.db() as c:
        p = canvas.project(c, cid, "default")
    meta = p.get("settings", {}).get("bestsellerWorkflow", {})
    if meta.get("schemaVersion") != 1:
        fail("NOT_TEMPLATE_CANVAS", "这个项目不是爆款样板工作流。", 409)
    with store.db() as c:
        s = required(c, "project", meta.get("sourceProjectId", ""))
    # Duplicated canvas projects need a separate source before running, never share paid state.
    if s.get("canvas_project_id") != cid:
        fail("CANVAS_LINK_MISMATCH", "此画布没有独立的样板任务关联，请从样板页重新进入。", 409)
    return p, s


def fingerprint(p):
    return digest({"nodes": [{k: n.get(k) for k in ("id", "type", "assetId", "text", "data")}
                              for n in p["nodes"] if n.get("data", {}).get("bestseller")],
                   "edges": p["edges"], "ratio": p["settings"].get("bestsellerWorkflow", {}).get("ratio")})


def role_node(p, role, tid=None):
    from .api import fail
    nodes = [n for n in p["nodes"] if n.get("data", {}).get("bestseller") == {"role": role, **({"template_id": tid} if tid else {})}]
    if len(nodes) != 1:
        fail("WORKFLOW_NODE_MISSING", "工作流节点缺失或重复，请保留每个分支唯一的商品、参考、提示词和结果节点。", 409)
    return nodes[0]


def as_draft(p, selection):
    from .api import Draft, fail
    ids = selection.template_ids
    allowed = p["settings"]["bestsellerWorkflow"]["templateIds"]
    if len(set(ids)) != len(ids) or any(t not in allowed for t in ids):
        fail("BRANCH_MISMATCH", "只能选择这个画布已有的样板分支。", 409)
    product = role_node(p, "product")
    if product.get("type") != "image" or not product.get("assetId"):
        fail("PRODUCT_REQUIRED", "请先在商品输入节点上传一张真实商品图。")
    with canvas.db() as c:
        a, path = canvas.asset(c, product["assetId"], "default")
    if a["type"] != "image" or not path.is_file():
        fail("PRODUCT_MISSING", "商品图片不可访问，请重新上传。", 409)
    # Check the actual graph rather than treating decorative lines as execution dependencies.
    edges = {(e["from"], e["to"]) for e in p["edges"]}
    branch_prompts = {}
    for tid in ids:
        ref, prompt, result = [role_node(p, r, tid) for r in ("reference", "prompt", "result")]
        if any(edge not in edges for edge in [(product["id"], prompt["id"]), (ref["id"], prompt["id"]), (prompt["id"], result["id"])]):
            fail("DISCONNECTED_BRANCH", "所选分支连线不完整，请连接“商品及参考 → 提示词 → 结果”。", 409)
        # The layout reference stays bound to the catalog identity; silently replacing it would misquote the recipe.
        if ref.get("assetId") != p["settings"]["bestsellerWorkflow"]["references"][tid]:
            fail("REFERENCE_CHANGED", "该分支的版式参考被替换，请恢复原参考或另选样板。", 409)
        branch_prompts[tid] = prompt.get("text", "")
    raw = path.read_bytes()
    key = hashlib.sha256(raw).hexdigest()
    with store.db() as c:
        old = store.get(c, "canvas_product", key)
        existing = store.get(c, "asset", old["asset_id"]) if old else None
        if not existing or not (store.root() / "media" / existing["file"]).is_file():
            ident = store.uid()
            directory = store.root() / "media"
            directory.mkdir(parents=True, exist_ok=True)
            (directory / (ident + ".png")).write_bytes(raw)
            existing = {"id": ident, "file": ident + ".png", "width": a["width"], "height": a["height"],
                        "url": f"/api/bestsellers/assets/{ident}", "created_at": time.time()}
            store.put(c, "asset", existing)
            store.put(c, "canvas_product", {"id": key, "asset_id": ident})
    values = {r: role_node(p, r).get("text", "") for r in ("title", "brand", "selling_points", "notes")}
    return Draft(template_ids=ids, asset_id=existing["id"], ratio=p["settings"]["bestsellerWorkflow"]["ratio"],
                 branch_prompts=branch_prompts, **values)


def create_canvas(s):
    from .api import fail
    if s.get("canvas_project_id"):
        with canvas.db() as c:
            p = canvas.project(c, s["canvas_project_id"], "default")
        return p
    cid = uuid.uuid5(uuid.NAMESPACE_URL, "bestseller:" + s["id"]).hex
    with canvas.db() as c:
        row = c.execute("SELECT payload FROM projects WHERE id=? AND owner='default'", (cid,)).fetchone()
    if row:
        p = json.loads(row[0])
        if p.get("settings", {}).get("bestsellerWorkflow", {}).get("sourceProjectId") != s["id"]:
            fail("PROJECT_CONFLICT", "画布项目关联冲突，未覆盖任何内容。", 409)
    else:
        draft = s["draft"]
        nodes, edges, references = [], [], {}

        def node(role, title, x, y, w, h, tid=None, asset=None, text=""):
            n = {"id": store.uid(), "type": "image" if role in ("product", "reference", "result") else "text",
                 "title": title, "x": x, "y": y, "width": w, "height": h, "text": text, "prompt": "",
                 "data": {"bestseller": {"role": role, **({"template_id": tid} if tid else {})}}}
            if asset:
                n["assetId"] = asset["id"]
            nodes.append(n)
            return n

        product = None
        if draft.get("asset_id"):
            with store.db() as c:
                a = store.get(c, "asset", draft["asset_id"])
            if not a or not (store.root() / "media" / a["file"]).is_file():
                fail("PRODUCT_MISSING", "商品图片不可访问，请重新上传。", 409)
            product = copied_asset(store.root() / "media" / a["file"], "商品输入.png")
        inp = node("product", "01 商品输入 · 在此上传或替换", 60, 160, 360, 400, asset=product)
        for i, (role, title) in enumerate([(r, t) for r, t in [("title", "商品标题"), ("brand", "品牌"), ("selling_points", "真实卖点"), ("notes", "视觉补充")]]):
            node(role, title + " · 双击编辑", 60, 640 + i * 200, 360, 150, text=draft.get(role, ""))
        for i, tid in enumerate(draft["template_ids"]):
            template = service.TEMPLATES[tid]
            image = copied_asset(service.reference_path(tid), template["title"] + ".jpg")
            references[tid] = image["id"]
            y = 160 + i * 700
            ref = node("reference", "02 版式参考 · " + template["title"], 560, y, 360, 260, tid, image)
            prompt = node("prompt", "03 提示词 · 双击修改", 1060, y, 400, 410, tid,
                          text=prompts.canvas_prompt(tid, draft.get("branch_prompts", {}).get(tid, "")))
            result = node("result", "04 制作结果 · 等待确认费用", 1610, y, 480, 480, tid)
            for a, b in [(inp, prompt), (ref, prompt), (prompt, result)]:
                edges.append({"id": store.uid(), "from": a["id"], "to": b["id"]})
        meta = {"schemaVersion": 1, "sourceProjectId": s["id"], "templateIds": draft["template_ids"],
                "ratio": draft["ratio"], "references": references}
        p = {"id": cid, "name": ("爆款样板 · " + (draft["title"] or service.TEMPLATES[draft["template_ids"][0]]["title"]))[:100],
             "version": 1, "nodes": nodes, "edges": edges, "messages": [], "updatedAt": time.time(),
             "settings": {"panX": 30, "panY": 130, "zoom": .45, "grid": True, "minimap": True,
                          "chatExpanded": False, "confirmAi": True, "bestsellerWorkflow": meta}}
        canvas.validate_project(p, "default")
        with canvas.db() as c:
            c.execute("INSERT INTO projects VALUES(?,?,?,?)", (cid, "default", json.dumps(p, ensure_ascii=False), 1))
    with store.db() as c:
        current = store.get(c, "project", s["id"])
        current["canvas_project_id"] = cid
        store.put(c, "project", current)
    return p


def install(app):
    from . import api

    @app.post("/projects/{project_id}/canvas")
    def open_canvas(project_id: str):
        with LOCK:
            with store.db() as c:
                s = api.required(c, "project", project_id)
            p = create_canvas(s)
        return {"canvas_project_id": p["id"], "url": "/oioi?project=" + p["id"]}

    @app.get("/canvas/{cid}/context")
    def context(cid: str):
        p, s = source(cid)
        with store.db() as c:
            j = store.get(c, "job", s.get("latest_job_id", ""))
            q = s.get("pending_quote")
            link = store.get(c, "canvas_quote", q["id"]) if q else None
        valid_quote = q and link and link["canvas_id"] == cid and link["fingerprint"] == fingerprint(p) and q["expires_at"] > time.time()
        return {"source_project_id": s["id"], "template_ids": p["settings"]["bestsellerWorkflow"]["templateIds"],
                "job": api.public_job(j) if j else None, "pending_quote": q if valid_quote else None}

    @app.post("/canvas/{cid}/quote", status_code=201)
    def prepare(cid: str, selection: Selection):
        with LOCK:
            p, s = source(cid)
            with store.db() as c:
                j = store.get(c, "job", s.get("latest_job_id", ""))
            if j and j["status"] in ("queued", "running"):
                api.fail("BUSY", "本画布仍有制作任务，请等待结果。", 409)
            draft = as_draft(p, selection)
            api.save(s["id"], api.Save(revision=s["revision"], draft=draft))
            q = api.quote(s["id"])
            with store.db() as c:
                store.put(c, "canvas_quote", {"id": q["id"], "canvas_id": cid, "fingerprint": fingerprint(p)})
        return q

    @app.post("/canvas/{cid}/quote/cancel")
    def cancel(cid: str, body: Run):
        with LOCK:
            p, s = source(cid)
            with store.db() as c:
                link = api.required(c, "canvas_quote", body.quote_id)
                if link["canvas_id"] != cid:
                    api.fail("QUOTE_MISMATCH", "报价不属于此画布。", 409)
                q = api.required(c, "quote", body.quote_id)
                used = c.execute("SELECT job_id FROM submissions WHERE owner='default' AND quote_id=?", (body.quote_id,)).fetchone()
                if not used:
                    q["expires_at"] = 0
                    store.put(c, "quote", q)
                if (s.get("pending_quote") or {}).get("id") == body.quote_id:
                    s["pending_quote"] = None
                    store.put(c, "project", s)
        return {"cancelled": True}

    @app.post("/canvas/{cid}/run", status_code=202)
    def run(cid: str, body: Run, tasks: BackgroundTasks):
        with LOCK:
            p, s = source(cid)
            with store.db() as c:
                link = api.required(c, "canvas_quote", body.quote_id)
                existing = c.execute("SELECT job_id FROM submissions WHERE owner='default' AND quote_id=?", (body.quote_id,)).fetchone()
            if link["canvas_id"] != cid:
                api.fail("QUOTE_MISMATCH", "报价不属于此画布。", 409)
            if not existing and link["fingerprint"] != fingerprint(p):
                api.fail("CANVAS_CHANGED", "节点内容或连线已经修改，请重新查看费用。", 409)
            return api.submit(s["id"], api.Confirm(quote_id=body.quote_id, confirmed=body.confirmed), tasks)

    @app.post("/canvas/{cid}/text")
    def text(cid: str):
        with LOCK:
            p, s = source(cid)
            if not s.get("latest_job_id"):
                api.fail("RESULT_NOT_READY", "还没有可更新的制作结果。", 409)
            values = {r: role_node(p, r).get("text", "") for r in ("title", "brand", "selling_points")}
            with store.db() as c:
                j = api.required(c, "job", s["latest_job_id"])
            if j["status"] in ("queued", "running"):
                api.fail("BUSY", "请等制作结束后再更新文字。", 409)
            text = api.TextEdit(**values)
            api.save(s["id"], api.Save(revision=s["revision"], draft=api.Draft(**{**s["draft"], **text.model_dump()})))
            return api.render_text(s["latest_job_id"], text)

    @app.post("/canvas/{cid}/sync")
    def sync(cid: str, body: Sync):
        with LOCK:
            p, s = source(cid)
            if p["version"] != body.version:
                api.fail("REVISION_CONFLICT", "画布已在其他窗口修改，请先保存或重新打开。", 409)
            with store.db() as c:
                j = store.get(c, "job", s.get("latest_job_id", ""))
            assets = []
            if j:
                for b in j["branches"]:
                    nodes = [n for n in p["nodes"] if n.get("data", {}).get("bestseller") == {"role": "result", "template_id": b["template_id"]}]
                    if len(nodes) != 1:
                        continue
                    n = nodes[0]
                    n["title"] = "04 " + {"completed": "已完成 · 核对后使用", "failed": "失败 · 可单独重试", "interrupted": "已中断 · 未重复提交", "running": "制作中", "queued": "已排队"}.get(b["status"], "状态待核对")
                    if b["status"] == "completed":
                        path = store.root() / "results" / j["id"] / (b["template_id"] + ".png")
                        if path.is_file():
                            a = copied_asset(path, service.TEMPLATES[b["template_id"]]["title"] + ".png")
                            assets.append(a)
                            n["assetId"] = a["id"]
                            n["data"]["sourceJob"] = j["id"]
                p["settings"]["bestsellerWorkflow"]["synced"] = str(j["id"]) + ":" + str(j["updated_at"])
            # Existing validator and optimistic save remain authoritative.
            p = canvas.save_project(cid, canvas.ProjectSave(**{k: p[k] for k in ("version", "name", "nodes", "edges", "settings", "messages")}),
                                    type("LocalOwner", (), {"state": type("State", (), {"owner": "default"})()})())
        return {"project": p, "assets": assets}
