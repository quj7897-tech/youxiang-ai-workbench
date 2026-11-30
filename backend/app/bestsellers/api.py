import io
import json
import time
import zipfile
from pathlib import Path
from urllib.parse import urlparse

from fastapi import BackgroundTasks, FastAPI, File, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, Response
from PIL import Image, ImageOps
from pydantic import BaseModel, ConfigDict, Field, field_validator
from starlette.exceptions import HTTPException

from . import prompts, service, store

app = FastAPI(title="爆款样板工作流")


def fail(code, message, status=400):
    raise HTTPException(status, {"code": code, "message": message})


@app.exception_handler(HTTPException)
async def error_handler(request, exc):
    value = exc.detail if isinstance(exc.detail, dict) else {"code": "NOT_FOUND", "message": "未找到此内容。"}
    return JSONResponse({"error": value}, status_code=exc.status_code)


@app.exception_handler(RequestValidationError)
async def validation_handler(request, exc):
    return JSONResponse({"error": {"code": "VALIDATION_ERROR", "message": "请检查字段长度、模板数量和图片信息。"}}, status_code=422)


@app.exception_handler(Exception)
async def unexpected_handler(request, exc):
    return JSONResponse({"error": {"code": "INTERNAL_ERROR", "message": "操作未完成，已保存的资料不受影响。"}}, status_code=500)


@app.middleware("http")
async def local_boundary(request, call_next):
    if request.url.hostname not in ("localhost", "127.0.0.1", "::1", "testserver"):
        return JSONResponse({"error": {"code": "LOCAL_ONLY", "message": "当前样板工作流仅供本机使用。"}}, status_code=403)
    if request.method not in ("GET", "HEAD", "OPTIONS"):
        origin = request.headers.get("origin")
        if origin:
            u = urlparse(origin)
            if u.scheme not in ("http", "https") or u.hostname not in ("localhost", "127.0.0.1", "::1", "testserver") or u.port not in (None, 3002, 3003, request.url.port):
                return JSONResponse({"error": {"code": "ORIGIN_REJECTED", "message": "请从本工作台提交。"}}, status_code=403)
        try:
            if int(request.headers.get("content-length", "0")) > 21 * 1024 * 1024:
                return JSONResponse({"error": {"code": "TOO_LARGE", "message": "图片不能超过20MB。"}}, status_code=413)
        except ValueError:
            return JSONResponse({"error": {"code": "BAD_REQUEST", "message": "请求格式无效。"}}, status_code=400)
    return await call_next(request)


def required(c, kind, ident):
    obj = store.get(c, kind, ident)
    if not obj:
        fail("NOT_FOUND", "项目或素材不存在。", 404)
    return obj


class Draft(BaseModel):
    model_config = ConfigDict(extra="forbid")
    template_ids: list[str] = Field(min_length=1, max_length=4)
    asset_id: str | None = Field(default=None, max_length=64)
    brand: str = Field(default="", max_length=30)
    title: str = Field(default="", max_length=60)
    selling_points: str = Field(default="", max_length=240)
    notes: str = Field(default="", max_length=1000)
    ratio: str = "square"
    branch_prompts: dict[str, str] = Field(default_factory=dict, max_length=4)

    @field_validator("branch_prompts")
    @classmethod
    def prompts_valid(cls, value):
        if any(k not in service.TEMPLATES or len(v) > 1000 for k, v in value.items()):
            raise ValueError("invalid branch prompt")
        return value

    @field_validator("template_ids")
    @classmethod
    def templates(cls, value):
        if len(set(value)) != len(value) or any(x not in service.TEMPLATES for x in value):
            raise ValueError("invalid templates")
        return value

    @field_validator("ratio")
    @classmethod
    def ratio_exists(cls, value):
        if value not in service.SIZES:
            raise ValueError("invalid ratio")
        return value


class Save(BaseModel):
    revision: int = Field(ge=1)
    draft: Draft


class Confirm(BaseModel):
    quote_id: str = Field(min_length=32, max_length=32)
    confirmed: bool


class TextEdit(BaseModel):
    brand: str = Field(default="", max_length=30)
    title: str = Field(min_length=1, max_length=60)
    selling_points: str = Field(default="", max_length=240)


@app.get("/catalog")
def catalog():
    cfg = service.provider()
    return {"templates": service.CATALOG, "provider": {"configured": cfg["configured"], "model": cfg["model"],
            "unit_cost": cfg["unitCost"], "max_unit_cost": .5}, "max_batch": 4}


@app.post("/assets", status_code=201)
async def upload(file: UploadFile = File(...)):
    ext = Path(file.filename or "").suffix.lower()
    if ext not in (".jpg", ".jpeg", ".png", ".webp"):
        fail("INVALID_IMAGE", "只支持JPG、PNG、WebP图片。")
    raw = await file.read(20 * 1024 * 1024 + 1)
    if len(raw) > 20 * 1024 * 1024:
        fail("TOO_LARGE", "图片不能超过20MB。", 413)
    try:
        with Image.open(io.BytesIO(raw)) as im:
            if im.format not in ("JPEG", "PNG", "WEBP") or im.width * im.height > 32_000_000:
                raise ValueError("invalid image")
            im.load()
            image = ImageOps.exif_transpose(im).convert("RGB")
    except Exception:
        fail("INVALID_IMAGE", "文件不是有效图片，或像素超过3200万。")
    ident = store.uid()
    directory = store.root() / "media"
    directory.mkdir(parents=True, exist_ok=True)
    image.save(directory / (ident + ".png"))
    asset = {"id": ident, "file": ident + ".png", "width": image.width, "height": image.height,
             "url": f"/api/bestsellers/assets/{ident}", "created_at": time.time()}
    with store.db() as c:
        store.put(c, "asset", asset)
    return asset


@app.get("/assets/{asset_id}")
def asset_file(asset_id: str):
    with store.db() as c:
        a = required(c, "asset", asset_id)
    return FileResponse(store.root() / "media" / a["file"], media_type="image/png")


@app.get("/projects")
def projects():
    with store.db() as c:
        return {"items": store.listing(c, "project")}


@app.post("/projects", status_code=201)
def create(body: Draft):
    with store.db() as c:
        if body.asset_id:
            required(c, "asset", body.asset_id)
        now = time.time()
        project = {"id": store.uid(), "schema_version": 1, "revision": 1, "draft": body.model_dump(),
                   "created_at": now, "updated_at": now, "latest_job_id": None}
        store.put(c, "project", project)
    return project


@app.get("/projects/{project_id}")
def project(project_id: str):
    with store.db() as c:
        return required(c, "project", project_id)


@app.put("/projects/{project_id}")
def save(project_id: str, body: Save):
    with store.db() as c:
        c.execute("BEGIN IMMEDIATE")
        p = required(c, "project", project_id)
        if p["revision"] != body.revision:
            fail("REVISION_CONFLICT", "项目已在另一窗口更新，请刷新后继续。", 409)
        if body.draft.asset_id:
            required(c, "asset", body.draft.asset_id)
        p.update(draft=body.draft.model_dump(), revision=p["revision"] + 1, updated_at=time.time())
        p["pending_quote"] = None
        store.put(c, "project", p)
    return p


@app.post("/projects/{project_id}/quote", status_code=201)
def quote(project_id: str):
    cfg = service.provider()
    if not cfg["configured"] or not 0 < cfg["unitCost"] <= .5:
        fail("PROVIDER_NOT_READY", "图像模型或单价未配置，或超出单图0.5元上限；没有发起生成。", 409)
    with store.db() as c:
        p = required(c, "project", project_id)
        if not p["draft"]["asset_id"] or not p["draft"]["title"].strip():
            fail("INPUT_REQUIRED", "请先上传商品图并填写商品标题。")
        a = required(c, "asset", p["draft"]["asset_id"])
        if not (store.root() / "media" / a["file"]).is_file():
            fail("ASSET_MISSING", "商品图片文件不可用，请重新上传。", 409)
        q = {"id": store.uid(), "project_id": project_id, "revision": p["revision"],
             "model": cfg["model"], "unit_cost": cfg["unitCost"], "count": len(p["draft"]["template_ids"]),
             "total_cost": round(cfg["unitCost"] * len(p["draft"]["template_ids"]), 4),
             "expires_at": time.time() + 300, "provider_signature": service.signature(cfg)}
        store.put(c, "quote", q)
        p["pending_quote"] = {k: v for k, v in q.items() if k != "provider_signature"}
        store.put(c, "project", p)
    return {k: v for k, v in q.items() if k != "provider_signature"}


def public_job(j):
    return {k: v for k, v in j.items() if k not in ("provider_signature", "asset_file")}


@app.post("/projects/{project_id}/run", status_code=202)
def submit(project_id: str, body: Confirm, background_tasks: BackgroundTasks):
    if not body.confirmed:
        fail("CONFIRM_REQUIRED", "请先确认本次生成费用。")
    with store.db() as c:
        c.execute("BEGIN IMMEDIATE")
        existing = c.execute("SELECT job_id FROM submissions WHERE owner='default' AND quote_id=?", (body.quote_id,)).fetchone()
        if existing:
            j = required(c, "job", existing[0])
            if j["project_id"] != project_id:
                fail("QUOTE_MISMATCH", "报价不属于当前项目。", 409)
            return public_job(j)
        q = required(c, "quote", body.quote_id)
        p = required(c, "project", project_id)
        if q["project_id"] != project_id or q["revision"] != p["revision"] or q["expires_at"] < time.time():
            fail("QUOTE_STALE", "商品资料或报价已更新，请重新查看费用。", 409)
        cfg = service.provider()
        if not cfg["configured"] or service.signature(cfg) != q["provider_signature"]:
            fail("PROVIDER_CHANGED", "模型配置已变化，请重新报价。", 409)
        old = store.get(c, "job", p.get("latest_job_id") or "")
        if old and old["status"] in ("queued", "running"):
            fail("BUSY", "当前项目仍在生成，请等待结果。", 409)
        a = required(c, "asset", p["draft"]["asset_id"])
        j = {"id": store.uid(), "project_id": project_id, "status": "queued", "mode": "real",
             "quote_id": q["id"],
             "draft": p["draft"], "model": q["model"], "prompt_version": prompts.VERSION,
             "total_cost": q["total_cost"], "confirmed_at": time.time(),
             "provider_signature": q["provider_signature"], "asset_file": a["file"],
             "created_at": time.time(), "updated_at": time.time(),
             "branches": [{"template_id": tid, "status": "queued", "error": None, "result_url": None}
                          for tid in p["draft"]["template_ids"]]}
        store.put(c, "job", j)
        c.execute("INSERT INTO submissions VALUES('default',?,?)", (body.quote_id, j["id"]))
        p["latest_job_id"] = j["id"]
        p["pending_quote"] = None
        store.put(c, "project", p)
    background_tasks.add_task(service.enqueue, j["id"])
    return public_job(j)


@app.get("/projects/{project_id}/jobs")
def project_jobs(project_id: str):
    with store.db() as c:
        required(c, "project", project_id)
        return {"items": [public_job(j) for j in store.listing(c, "job") if j["project_id"] == project_id]}


@app.get("/jobs/{job_id}")
def job(job_id: str):
    with store.db() as c:
        return public_job(required(c, "job", job_id))


@app.get("/jobs/{job_id}/images/{template_id}")
def result(job_id: str, template_id: str):
    with store.db() as c:
        j = required(c, "job", job_id)
    if not any(b["template_id"] == template_id and b["status"] == "completed" for b in j["branches"]):
        fail("RESULT_NOT_READY", "该图尚未完成。", 409)
    path = store.root() / "results" / j["id"] / (template_id + ".png")
    if not path.is_file():
        fail("RESULT_MISSING", "结果文件不可用。", 404)
    return FileResponse(path, media_type="image/png", filename=template_id + ".png")


@app.post("/jobs/{job_id}/text")
def render_text(job_id: str, body: TextEdit):
    with store.db() as c:
        j = required(c, "job", job_id)
        if j["status"] in ("queued", "running"):
            fail("BUSY", "请等本次生成结束后再更新文案。", 409)
        for b in j["branches"]:
            if b["status"] == "completed":
                path = store.root() / "results" / j["id"] / (b["template_id"] + "-raw.png")
                with Image.open(path) as im:
                    image = service.compose(im.convert("RGB"), {**j["draft"], **body.model_dump()})
                dest = path.with_name(b["template_id"] + ".png")
                temp = dest.with_suffix(".tmp")
                image.save(temp, format="PNG")
                temp.replace(dest)
        j["text_override"] = body.model_dump()
        j["updated_at"] = time.time()
        store.put(c, "job", j)
    return public_job(j)


@app.get("/jobs/{job_id}/download")
def download(job_id: str):
    with store.db() as c:
        j = required(c, "job", job_id)
    out = io.BytesIO()
    count = 0
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for b in j["branches"]:
            if b["status"] == "completed":
                path = store.root() / "results" / j["id"] / (b["template_id"] + ".png")
                if path.is_file():
                    z.write(path, path.name)
                    count += 1
    if not count:
        fail("RESULT_NOT_READY", "还没有可以下载的结果。", 409)
    return Response(out.getvalue(), media_type="application/zip", headers={"Content-Disposition": 'attachment; filename="bestsellers.zip"'})


from . import canvas_bridge  # noqa: E402
canvas_bridge.install(app)
