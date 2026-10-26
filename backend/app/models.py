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
