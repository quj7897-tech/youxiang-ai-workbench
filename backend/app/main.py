from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from .bestsellers import api as bestsellers_api, store as bestsellers_store
from .db import init_db
from .routers import reference_typography
from .routers import aplus, asset_groups, clarify, gaoding, history, jobs, remix, sam2, setjobs, video
from oioi_canvas import server as oioi_server


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    oioi_server.init()
    bestsellers_store.init()
    yield


app = FastAPI(title="桨板 AI 视觉工作平台", lifespan=lifespan)


@app.exception_handler(StarletteHTTPException)
async def http_exc_handler(request, exc):
    return JSONResponse(
        status_code=exc.status_code,
        content={"error": {"code": "HTTP_ERROR", "message": str(exc.detail)}},
    )


@app.exception_handler(RequestValidationError)
async def validation_exc_handler(request, exc):
    return JSONResponse(
        status_code=422,
        content={"error": {"code": "VALIDATION_ERROR", "message": "请求参数校验失败"}},
    )


app.include_router(jobs.router)
app.include_router(setjobs.router)
app.include_router(remix.router)
app.include_router(clarify.router)
app.include_router(sam2.router)
app.include_router(reference_typography.router)
app.include_router(aplus.router)
app.include_router(video.router)
app.include_router(history.router)
app.include_router(asset_groups.router)
app.include_router(gaoding.router)


@app.get("/api/templates")
def list_templates():
    from .services.templates import list_templates as _list

    return {"templates": _list()}


@app.get("/health")
def health():
    return {"status": "ok"}


# Oioi 画布：作为子应用挂载到 /oioi，与工作台同源（同一后端进程、同一端口、同一数据库目录）
app.mount("/oioi", oioi_server.app)

# Isolated additive template workflow. Existing API contracts remain unchanged.
app.mount("/api/bestsellers", bestsellers_api.app)
