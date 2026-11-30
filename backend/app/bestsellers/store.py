import json
import sqlite3
import time
import uuid
from contextlib import contextmanager
from pathlib import Path

from .. import config


def uid():
    return uuid.uuid4().hex


def root():
    return config.DATA_DIR / "bestsellers"


@contextmanager
def db():
    root().mkdir(parents=True, exist_ok=True)
    c = sqlite3.connect(root() / "workflows.sqlite3", timeout=20)
    c.row_factory = sqlite3.Row
    try:
        with c:
            yield c
    finally:
        c.close()


def init():
    with db() as c:
        c.execute("PRAGMA journal_mode=WAL")
        c.executescript("""
        CREATE TABLE IF NOT EXISTS records(kind TEXT,id TEXT,owner TEXT,payload TEXT NOT NULL,
          PRIMARY KEY(kind,id,owner));
        CREATE TABLE IF NOT EXISTS submissions(owner TEXT,quote_id TEXT,job_id TEXT,
          PRIMARY KEY(owner,quote_id));
        """)
        for row in c.execute("SELECT id,owner,payload FROM records WHERE kind='job'").fetchall():
            j = json.loads(row["payload"])
            if j["status"] in ("queued", "running"):
                for branch in j["branches"]:
                    if branch["status"] in ("queued", "running"):
                        branch.update(status="interrupted", error="服务重启，未自动重复提交。请核对结果后重新报价。")
                j.update(status="interrupted", updated_at=time.time())
                put(c, "job", j, row["owner"])


def put(c, kind, obj, owner="default"):
    c.execute("INSERT OR REPLACE INTO records VALUES(?,?,?,?)",
              (kind, obj["id"], owner, json.dumps(obj, ensure_ascii=False)))


def get(c, kind, ident, owner="default"):
    row = c.execute("SELECT payload FROM records WHERE kind=? AND id=? AND owner=?",
                    (kind, ident, owner)).fetchone()
    return json.loads(row[0]) if row else None


def listing(c, kind, owner="default"):
    rows = c.execute("SELECT payload FROM records WHERE kind=? AND owner=? ORDER BY rowid DESC LIMIT 100",
                     (kind, owner)).fetchall()
    return [json.loads(row[0]) for row in rows]
