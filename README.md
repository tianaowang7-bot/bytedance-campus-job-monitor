# 届时 · 字节跳动 2027 校招岗位监控

本地运行的字节跳动 2027 届正式校园招聘岗位监控 MVP。后端通过 Playwright Core 调用本机 Chrome，打开字节招聘校园页面，读取官网筛选项，自动选择全部 2027 届正式校招项目并拦截分页职位 API；SQLite 保存基线、差分和检测历史。前端提供统计、趋势、筛选、分页、同步状态与官网跳转。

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
- MVP 不包含登录、收藏、通知、云端部署和多公司监控。
- 字体在可联网时从 Google Fonts 加载；不可访问时自动回退到系统中文字体，不影响功能。
