# 有象 AI 电商平台

面向桨板等商品的电商视觉工作台，提供商品精修、主图套图、爆款主图复刻、图片高清修复、A+ 详情页和短视频制作入口。商品素材、平台模板、单张编辑、Agent 画布与生成历史串联在同一工作台中。

当前站点选择包含亚马逊、淘宝 / 天猫与 OZON。前端使用 Next.js 和 React，后端使用 FastAPI 与 SQLite。

## 页面预览

下图采集于 2026 年 11 月 30 日，展示本地运行版本的真实页面与已有示例。点击图片可查看原图。真实模型的可用性取决于本地 API 配置与模型开通状态。

### 首页

从首页进入各项创作工具、商品素材库、生成历史和模板项目。

![有象 AI 电商平台首页](docs/screenshots/01-home-overview.jpg)

<details>
<summary>展开首页完整截图，查看 A+ 详情模板与主副图模板</summary>

![首页完整模板画廊](docs/screenshots/01-home.jpg)

</details>

### 商品精修

上传产品图，进入抠图、白底与高清处理流程。

![商品精修页面](docs/screenshots/02-refine.jpg)

### 主图套图

通过 SKU 或本地上传选择素材，再选择平台与风格模板，制作白底首图、场景图、卖点图和规格图。

![主图套图页面](docs/screenshots/03-sets.jpg)

### 爆款主图复刻

使用参考图的版式，结合产品图、品牌、标题和卖点制作新主图。

![爆款主图复刻页面](docs/screenshots/04-remix.jpg)

### 图片变清晰

上传低清产品图，进入高清修复、放大与去噪流程。

![图片变清晰页面](docs/screenshots/05-clarify.jpg)

### A+ 详情页

先选择销售站点，再组织内容分类并逐张编辑。

![A+ 站点选择页面](docs/screenshots/06-aplus.jpg)

![OZON A+ 内容工作区](docs/screenshots/07-aplus-workspace.jpg)

单张编辑支持参考图、产品素材、商品蒙版、生成要求与文字样式。

![A+ 单张编辑页面](docs/screenshots/15-aplus-editor.jpg)

预览构图可调整人物划桨场景、商品细节放大、文案与位置。

![A+ 预览构图页面](docs/screenshots/16-aplus-composition-preview.png)

### 爆款视频

选择平台风格、场景和产品图，进入图生视频流程。

![爆款视频页面](docs/screenshots/08-video.jpg)

### Agent 画布

在自由画布中组织图片、视频、文字与创作需求。截图展示本地已有项目。

![Agent 自由画布页面](docs/screenshots/09-agent-canvas.jpg)

### 生成历史

统一回看工作台的已有任务，并打开图片结果。

![生成历史页面](docs/screenshots/10-history.jpg)

### 商品素材库

按编号管理商品素材，供各个生成入口复用。

![商品素材库页面](docs/screenshots/11-assets.jpg)

### 模板项目与模板详情

从首页样板进入模板详情，保存商品资料并继续制作。

![我的模板项目页面](docs/screenshots/12-template-projects.jpg)

![模板详情与商品信息页面](docs/screenshots/13-template-detail.jpg)

## API 密钥与本地数据

真实 API 密钥填写在本地的 `backend/.env` 或 `backend/oioi_canvas/.env`，部署时通过平台环境变量配置。`.env` 文件、数据库、上传原图、运行日志和本地模型运行环境均由 `.gitignore` 排除。仓库中的 `.env.example` 提供空白配置示例。

本次同步保留了运行版本的业务源码与静态资源，并补充 README 和页面截图。截图中的历史记录与商品素材用于展示页面，个人运行数据库保存在本机。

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
| `BACKEND_URL`（前端） | 后端地址 | `http://127.0.0.1:8011` |

## 端口占用说明

本项目后端固定用 **8011**、前端 dev 用 **3002**。**Oioi 画布已并入后端**（挂在 `/oioi` 路径，无需再单独启动 8768 服务）。

## 常见问题

- **`npm install` 报 EACCES（~/.npm 是 root 属主）**：过去用 `sudo npm` 留下的问题。可运行 `sudo chown -R $(whoami):staff ~/.npm` 一次性修复；不想用 sudo 时，用 `npm install --cache "$HOME/.npm-cache"` 走独立缓存目录。
