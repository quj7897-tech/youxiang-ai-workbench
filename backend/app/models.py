import uuid
from datetime import datetime, timezone

from sqlalchemy import JSON, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base


def _now() -> datetime:
    return datetime.now(timezone.utc)


class Job(Base):
    """一次图片精修任务。当前阶段暂不登录，归属先写默认 owner_id。"""

    __tablename__ = "jobs"

    id: Mapped[str] = mapped_column(
        String(36), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    owner_id: Mapped[str] = mapped_column(String(64), default="default", index=True)
    status: Mapped[str] = mapped_column(String(20), default="PENDING")
    original_filename: Mapped[str] = mapped_column(String(255), default="")
    original_path: Mapped[str] = mapped_column(Text, default="")
    result_path: Mapped[str] = mapped_column(Text, default="")
    processor_mode: Mapped[str] = mapped_column(String(20), default="mock")
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=_now, onupdate=_now)


class SetJob(Base):
    """一次主图套图任务：一次生成多张图（按模板）。"""

    __tablename__ = "set_jobs"

    id: Mapped[str] = mapped_column(
        String(36), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    owner_id: Mapped[str] = mapped_column(String(64), default="default", index=True)
    status: Mapped[str] = mapped_column(String(20), default="PENDING")
    template_id: Mapped[str] = mapped_column(String(64), default="")
    platform: Mapped[str] = mapped_column(String(20), default="amazon")
    product_name: Mapped[str] = mapped_column(String(255), default="")
    selling_points: Mapped[list] = mapped_column(JSON, default=list)
    original_filename: Mapped[str] = mapped_column(String(255), default="")
    original_path: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=_now, onupdate=_now)


class SetImage(Base):
    """套图任务里的单张图（白底首图/场景图/卖点图/规格图）。"""

    __tablename__ = "set_images"

    id: Mapped[str] = mapped_column(
        String(36), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    set_job_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("set_jobs.id"), index=True
    )
    order: Mapped[int] = mapped_column(Integer, default=0)
    img_type: Mapped[str] = mapped_column(String(20), default="")
    name: Mapped[str] = mapped_column(String(255), default="")
    prompt: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(20), default="PENDING")
    result_path: Mapped[str] = mapped_column(Text, default="")
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=_now, onupdate=_now)


class RemixJob(Base):
    """一次爆款主图复刻任务：参考图 + 产品图 → 同风格新主图。"""

    __tablename__ = "remix_jobs"

    id: Mapped[str] = mapped_column(
        String(36), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    owner_id: Mapped[str] = mapped_column(String(64), default="default", index=True)
    status: Mapped[str] = mapped_column(String(20), default="PENDING")
    prompt: Mapped[str] = mapped_column(Text, default="")
    product_info: Mapped[dict] = mapped_column(JSON, default=dict)
    reference_filename: Mapped[str] = mapped_column(String(255), default="")
    reference_path: Mapped[str] = mapped_column(Text, default="")
    product_filename: Mapped[str] = mapped_column(String(255), default="")
    product_path: Mapped[str] = mapped_column(Text, default="")
    result_path: Mapped[str] = mapped_column(Text, default="")
    processor_mode: Mapped[str] = mapped_column(String(20), default="mock")
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=_now, onupdate=_now)


class ClarifyJob(Base):
    """一次图片变清晰任务：高清修复 + 2x 放大。"""

    __tablename__ = "clarify_jobs"

    id: Mapped[str] = mapped_column(
        String(36), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    owner_id: Mapped[str] = mapped_column(String(64), default="default", index=True)
    status: Mapped[str] = mapped_column(String(20), default="PENDING")
    original_filename: Mapped[str] = mapped_column(String(255), default="")
    original_path: Mapped[str] = mapped_column(Text, default="")
    result_path: Mapped[str] = mapped_column(Text, default="")
    processor_mode: Mapped[str] = mapped_column(String(20), default="mock")
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=_now, onupdate=_now)


class AplusJob(Base):
    """一次 A+/详情页任务：产品图 + 品牌/标题/卖点 → 多张图文模块（自选比例与张数）。"""

    __tablename__ = "aplus_jobs"

    id: Mapped[str] = mapped_column(
        String(36), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    owner_id: Mapped[str] = mapped_column(String(64), default="default", index=True)
    status: Mapped[str] = mapped_column(String(20), default="PENDING")
    platform: Mapped[str] = mapped_column(String(20), default="amazon")
    ratio: Mapped[str] = mapped_column(String(10), default="1:1")
    brand: Mapped[str] = mapped_column(String(255), default="")
    title: Mapped[str] = mapped_column(String(255), default="")
    selling_points: Mapped[list] = mapped_column(JSON, default=list)
    original_filename: Mapped[str] = mapped_column(String(255), default="")
    original_path: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=_now, onupdate=_now)


class AplusImage(Base):
    """A+ 任务里的单张图（banner 或图文模块）。"""

    __tablename__ = "aplus_images"

    id: Mapped[str] = mapped_column(
        String(36), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    aplus_job_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("aplus_jobs.id"), index=True
    )
    order: Mapped[int] = mapped_column(Integer, default=0)
    module_type: Mapped[str] = mapped_column(String(20), default="module")
    frame_options: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    name: Mapped[str] = mapped_column(String(255), default="")
    prompt: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(20), default="PENDING")
    result_path: Mapped[str] = mapped_column(Text, default="")
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=_now, onupdate=_now)


class VideoJob(Base):
    """一次爆款视频任务：产品图 → 平台风格短视频（图生视频，异步）。"""

    __tablename__ = "video_jobs"

    id: Mapped[str] = mapped_column(
        String(36), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    owner_id: Mapped[str] = mapped_column(String(64), default="default", index=True)
    status: Mapped[str] = mapped_column(String(20), default="PENDING")
    platform: Mapped[str] = mapped_column(String(20), default="amazon")
    scene: Mapped[str] = mapped_column(String(30), default="")
    prompt: Mapped[str] = mapped_column(Text, default="")
    original_filename: Mapped[str] = mapped_column(String(255), default="")
    original_path: Mapped[str] = mapped_column(Text, default="")
    remote_task_id: Mapped[str] = mapped_column(String(64), default="")
    result_path: Mapped[str] = mapped_column(Text, default="")
    processor_mode: Mapped[str] = mapped_column(String(20), default="mock")
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=_now, onupdate=_now)


class AssetGroup(Base):
    """商品素材组：上传商品素材，按编号组织，可搜索。"""

    __tablename__ = "asset_groups"

    id: Mapped[str] = mapped_column(
        String(36), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    number: Mapped[str] = mapped_column(String(64), index=True, default="")
    name: Mapped[str] = mapped_column(String(255), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=_now, onupdate=_now)


class AssetGroupImage(Base):
    """素材组里的单张图。"""

    __tablename__ = "asset_group_images"

    id: Mapped[str] = mapped_column(
        String(36), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    group_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("asset_groups.id"), index=True
    )
    order: Mapped[int] = mapped_column(Integer, default=0)
    filename: Mapped[str] = mapped_column(String(255), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=_now)


class ProductGenerationInput(Base):
    """The immutable product and style references used by a set or A+ job."""

    __tablename__ = "product_generation_inputs"

    job_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    selection: Mapped[dict] = mapped_column(JSON)
    reference_paths: Mapped[list] = mapped_column(JSON)
