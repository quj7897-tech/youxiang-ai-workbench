from sqlalchemy import create_engine, text
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from . import config

_connect_args = (
    {"check_same_thread": False} if config.DATABASE_URL.startswith("sqlite") else {}
)
engine = create_engine(config.DATABASE_URL, connect_args=_connect_args)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


class Base(DeclarativeBase):
    pass


def init_db():
    from . import models  # noqa: F401  确保模型注册

    config.DATA_DIR.mkdir(parents=True, exist_ok=True)
    Base.metadata.create_all(bind=engine)
    _migrate()


def _migrate():
    """轻量迁移：给已有表补新列（SQLite ALTER TABLE，不丢数据）。"""
    with engine.begin() as conn:
        cols = [r[1] for r in conn.execute(text("PRAGMA table_info(remix_jobs)")).fetchall()]
        if "product_info" not in cols:
            conn.execute(text("ALTER TABLE remix_jobs ADD COLUMN product_info JSON"))
        aplus_cols = {row[1] for row in conn.execute(text("PRAGMA table_info(aplus_images)"))}
        if "frame_options" not in aplus_cols:
            conn.execute(text("ALTER TABLE aplus_images ADD COLUMN frame_options JSON"))


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
