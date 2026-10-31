# 桨板 AI 视觉工作平台

为电商企业（桨板类目先行）提供「产品主图 / 详情海报 / 场景图 / 宣传视频」一站式 AI 生成平台。已上线功能：商品精修 / 主图套图 / 爆款复刻 / 图片变清晰 / A+ 详情页 / 爆款视频 / **Oioi 画布**（自由画布编辑器，已并入本工作台、数据互通）/ **生成历史**（工作台 + 画布统一时间线）。

> 本项目按 `AGENTS.md` 六阶段流程开发；进度与决策见 `docs/项目状态.md`。

## 快速启动（本地开发）

### 1. 后端（FastAPI，端口 8011）

```bash
cd backend
python3.12 -m venv .venv            # 首次
.venv/bin/pip install -r requirements.txt   # 首次
.venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8011
```

- 无图像 API Key 时走 mock 链路（仅验证流程，不代表真实效果）。
- 真实图像模型：把 `backend/.env.example` 复制为 `backend/.env`，填入 `IMAGE_API_KEY`（该文件已被 .gitignore 忽略，不会进仓库）。

### 2. 前端（Next.js，端口 3002）

```bash
cd frontend
npm install                         # 首次（如遇 ~/.npm 权限问题见文末）
npm run dev -- -p 3002
```

浏览器打开 http://localhost:3002（前端通过 rewrites 把 `/api/*` 代理到 8011 后端）。

### 3. 一键自检

```bash
./verify.sh 阶段2-1
```

四行结果（mock 测试 / 前端构建 / 密钥排除 / 重启恢复）由脚本判定，输出写入 `docs/evidence/阶段2-1/verify-输出.txt`。

## 环境变量（不含秘密）

| 变量 | 说明 | 默认 |
| --- | --- | --- |
| `DATA_DIR` | 数据目录（上传图、成品、SQLite） | `backend/data` |
| `DATABASE_URL` | 数据库连接 | `sqlite:///{DATA_DIR}/app.db` |
| `IMAGE_API_KEY` | 真实图像模型 Key（留空走 mock） | 空 |
| `IMAGE_API_BASE_URL` | 图像模型接口地址 | 空 |
| `BACKEND_URL`（前端） | 后端地址 | `http://localhost:8010` |

## 端口占用说明

本项目后端固定用 **8011**、前端 dev 用 **3002**。**Oioi 画布已并入后端**（挂在 `/oioi` 路径，无需再单独启动 8768 服务）。

## 常见问题

- **`npm install` 报 EACCES（~/.npm 是 root 属主）**：过去用 `sudo npm` 留下的问题。可运行 `sudo chown -R $(whoami):staff ~/.npm` 一次性修复；不想用 sudo 时，用 `npm install --cache "$HOME/.npm-cache"` 走独立缓存目录。
