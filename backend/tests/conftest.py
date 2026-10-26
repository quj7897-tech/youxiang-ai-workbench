import os
import tempfile

import pytest

# 用临时目录做数据与文件存储，避免污染真实数据；必须在导入 app 之前设置
_TMP = tempfile.mkdtemp(prefix="sboard-test-")
os.environ["DATA_DIR"] = _TMP
os.environ["DATABASE_URL"] = f"sqlite:///{_TMP}/test.db"
os.environ["IMAGE_API_KEY"] = ""

from app.main import app  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402


@pytest.fixture()
def client():
    with TestClient(app) as c:
        yield c
