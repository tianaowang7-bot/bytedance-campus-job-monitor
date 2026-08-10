# 届时 · 字节跳动 2027 校招岗位监控

字节跳动 2027 届正式校园招聘岗位监控。完整本地版通过 Express + SQLite 提供动态查询和手动检测；公开版由 GitHub Actions 定时采集、导出公开 JSON，并部署到 GitHub Pages。两种模式共用同一套前端。

## 已实现

- 自动识别官网当前所有“2027 届 + 正式”校招项目，不硬编码项目 ID
- 拦截由官网页面生成签名的职位 API，按官网 UI 逐页采集
- 首次同步建立基线，不将存量岗位计为今日新增
- 后续按官网稳定职位 ID 识别新增、字段更新和缺失
- 连续 3 次缺失才下线；零结果、超时和数量骤降自动熔断
- 北京时间每天 09:00、18:00 定时检测，以及互斥的手动检测
- 关键词、城市、职类、发现日期和状态筛选，服务端分页
- 米白、墨灰、雾蓝响应式工作台，每个岗位直达官网详情
- 稳定错误码、失败原因留存、事务回滚与原始响应审计
- GitHub Pages 静态模式，浏览器端完成搜索、筛选、日期过滤和分页
- 每天北京时间 09:00、18:00 自动更新，也支持 Actions 手动触发
- 静态发布只包含公开岗位字段，不上传 SQLite、原始响应或运行日志

## 环境要求

- Node.js 22.5 或更高版本（使用 `node:sqlite`）
- npm 10 或更高版本
- 本机 Google Chrome
- 可访问 `https://jobs.bytedance.com`

## 启动

```bash
cp .env.example .env
npm install
npm run dev
```

开发地址：

- 前端：`http://localhost:5173`
- 后端：`http://localhost:4100`

首次使用点击页面“立即检测”，或执行：

```bash
npm run sync
```

真实全量同步需要由 Chrome 逐页触发官网签名请求，通常需要数分钟。同步过程中请保持网络可用。

## 生产构建

```bash
npm run build
npm start
```

生产服务会同时提供 API 和 `client/dist` 静态资源，默认地址为 `http://localhost:4100`。

## 静态构建

先从本地 SQLite 导出公开数据，再以静态模式构建：

```bash
npm run export:static -- client/public/data/jobs.json
VITE_BASE_PATH=/your-repository/ npm run build:static
```

产物位于 `client/dist`。静态模式从 `data/jobs.json` 读取数据，不请求 Express API；“立即检测”会替换为刷新页面。本地动态模式及其 API 不受影响。

如需在空数据库上延续上次公开快照的基线，可执行：

```bash
DATABASE_PATH=/tmp/jobs.db npm run restore:static -- previous-jobs.json
```

该恢复过程仅使用公开 JSON。跨 run 最多保留静态快照内的最近 30 次检测记录；不会下载或发布 SQLite。

## GitHub Pages 部署

工作流位于 `.github/workflows/deploy-pages.yml`，支持：

- `schedule`：UTC 01:00、10:00，即北京时间 09:00、18:00。
- `workflow_dispatch`：在 GitHub Actions 页面手动触发。
- 发布前从当前 Pages 地址读取上一份 `data/jobs.json` 作为差分基线。
- 采集失败、零结果、数量骤降、空 JSON 或构建失败时立即终止，不执行 Pages 部署，因此保留最后一次成功页面。

首次部署前需要：

1. 将仓库托管到 GitHub，并确保默认分支包含本项目文件。
2. 在仓库 **Settings → Pages → Build and deployment → Source** 中选择 **GitHub Actions**。
3. 在 **Settings → Actions → General** 中允许 Actions 运行；工作流需要 `pages: write` 和 `id-token: write`，已在 YAML 中声明。
4. GitHub-hosted `ubuntu-latest` runner 需要能够访问 `jobs.bytedance.com`，并提供 `/usr/bin/google-chrome`。
5. 若使用 GitHub Free，请确保仓库的 Pages 可用性符合当前套餐要求；公开仓库无需额外密钥。

首次运行没有历史公开 JSON，会建立新基线；之后运行会从已发布 JSON 恢复岗位与有限历史。工作流不会修改源码分支，也不会提交数据库。部署地址由 GitHub Pages 按账号和仓库名生成。

## 验证

```bash
npm test
npm run typecheck
npm run build
```

本仓库最后一次真实同步（2026-08-05）得到 2,036 个唯一职位；同日连续两次同步准确识别出 4 个新增岗位：

| 正式校招项目 | 岗位数 |
| --- | ---: |
| 2027 届校园招聘 | 1,815 |
| 2027 届前沿技术领域人才校招 | 136 |
| 2027 届 Seed 大模型人才校招 | 85 |

数量来自当时的官网实时结果，会随官网上下线变化。

## 配置

配置模板见 `.env.example`。

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `4100` | 后端端口 |
| `DATABASE_PATH` | `server/data/jobs.db` | SQLite 路径 |
| `CLIENT_ORIGIN` | `http://localhost:5173` | 开发环境 CORS 来源 |
| `CHROME_EXECUTABLE_PATH` | macOS Chrome 默认路径 | Chrome 可执行文件 |
| `BYTEDANCE_JOBS_URL` | 字节校园职位页 | 官网入口 |
| `SYNC_CRON` | `0 9,18 * * *` | 五段 cron 表达式 |
| `SYNC_TIMEZONE` | `Asia/Shanghai` | 定时任务时区 |
| `REQUEST_TIMEOUT_MS` | `120000` | 单次页面/API 等待超时 |
| `DROP_THRESHOLD` | `0.45` | 相比上次骤降熔断比例 |
| `MISSING_RUNS_TO_CLOSE` | `3` | 连续缺失多少次后下线 |

## API

- `GET /api/health`
- `GET /api/stats`
- `GET /api/jobs?keyword=&city=&category=&date=&status=&page=&pageSize=`
- `GET /api/jobs/:id`
- `GET /api/history`
- `GET /api/filters`
- `POST /api/sync`
- `GET /api/sync/current`

## 数据文件

SQLite 默认保存在 `server/data/jobs.db`，已被 Git 忽略。删除该文件会清空基线和历史；请在服务停止后再备份或迁移。

## 已知限制

- 采集依赖官网 DOM、筛选标签和分页组件；官网改版后可能需要更新适配器。
- 官网签名由页面运行时生成，因此不能用普通 HTTP 客户端替代，也使全量同步速度受官网分页和网络延迟影响。
- 运行环境必须允许 Chrome 启动并读写其必要的本机运行目录；严格沙箱中可能需要额外授权。
- 本地单实例通过内存锁保证同步互斥，不适用于多进程或多机器部署。
- 不包含登录、收藏、通知和多公司监控；公开版不能由访客直接触发采集。
- Pages 跨 run 历史来自上一份公开 JSON，保留范围有限，不等同于本地 SQLite 的完整审计历史。
- 字体在可联网时从 Google Fonts 加载；不可访问时自动回退到系统中文字体，不影响功能。
