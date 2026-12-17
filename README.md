# A 股资讯与分析（第一版真实数据）

A 股基本面资讯与分析网站：**免费公开数据 + SQLite 落库 + ROE 硬门 + 申万一级行业名额 + MACD 规则信号**。
不需要任何 token，不采购付费数据；全站与所有接口都不含股价、收盘价、成交、换手率、市值、估值倍数、K 线等行情字段。

当前版本已接入真实公开数据，覆盖 **全部 A 股（沪深北，约 5,500+ 只）**：
股票列表与申万一级行业分类来自公开源，行业名额分母为行业内全部 A 股（含 ST、次新、未过硬门与无年报者），
年报三大表通过东方财富 F10 批量接口抓取，新闻、公告与业绩预告为全市场增量同步。

## 快速启动

要求 Node.js ≥ 22.5（使用内置 `node:sqlite`）。

```bash
npm install
npm run sync:all -- --mode=full   # 首次全市场抓取（约 1–2 分钟，公开接口限速下可能更久）；之后可省略 --mode，自动增量
npm start
```

默认监听 `0.0.0.0:3000`，本地预览地址：**http://localhost:3000**

仓库内附带一份最近同步的 SQLite 快照 `data/app.db`，直接 `npm start` 也能看到完整页面；定时任务会自动增量更新。

运行测试：

```bash
npm test
```

## 页面

| 路径 | 页面 | 说明 |
| --- | --- | --- |
| `/` | 首页 | 数据批次与更新时间、漏斗总览、最新新闻 / 年报 / 推荐摘要 |
| `/news` | 财经新闻 | 标题、摘要、来源、发布时间、入库时间、外链；小时级增量 |
| `/financials` | 财报中心 | 年报扣非归母净利润、期初/期末/平均归母净资产、ROE 与派生指标 |
| `/disclosures` | 业绩公告 | 业绩预告、业绩公告列表与关键字段；日级增量 |
| `/recommend` | 推荐股票 | 按申万一级行业分组，逐行业展示五级漏斗、淘汰原因与推荐名单 |
| `/stocks/:code` | 股票详情 | 五年 ROE 逐年值、净资产、ROE 硬门、TEAM-W1 拆解、推荐理由 / 失败原因、MACD 信号 |
| `/methodology` | 口径说明 | ROE 公式、评分权重、行业分组与名额、漏斗定义、MACD 参数 |
| `/data-sources` | 数据来源与更新时间 | 真实数据源、字段口径、批次、同步状态、覆盖率、缺失字段 |
| `/disclaimer` | 免责声明 | 仅声明，无反馈渠道 |
| `/sectors` | 板块估值 | P1 占位页，未接入数据，不展示任何估值结果 |

静态站（GitHub Pages）额外提供 `stock.html?code=600519` 形式的个股详情页，见“静态站与 GitHub Pages”一节。

## 已接入的数据源（免费、公开、无 token）

| 数据 | 来源 | 关键字段 / 口径 | 频率 |
| --- | --- | --- | --- |
| 年报三大表 | 东方财富 F10 财报接口 | `DEDUCT_PARENT_NETPROFIT`（扣非归母净利润）、`TOTAL_PARENT_EQUITY`（期末归母净资产）、`TOTAL_ASSETS`、`TOTAL_LIABILITIES`、`MONETARYFUNDS`、`NETCASH_OPERATE`、`TOTAL_OPERATE_INCOME`/`OPERATE_INCOME`、`OPERATE_COST` | 每日 |
| 申万一级行业 | 东方财富 F10 `BOARD_NAME_LEVEL`，抽样用同花顺“所属申万行业”交叉校验 | 首段为申万一级，第二/三段为二/三级 | 每日重取，季度复核 |
| 财经新闻 | 新浪财经滚动新闻公开接口 | 标题、摘要、来源、发布时间、外链 | 每小时 |
| 业绩预告 / 公告 | 东方财富公告接口与业绩预告数据中心 | 公告标题/日期/外链；预告类型、报告期、金额区间、同比区间、说明 | 每日 |
| MACD 信号 | 新浪财经日线公开接口 | 收盘价仅服务端内存计算，落库只保存信号标签、信号日期与计算时间 | 每日 |

**口径约束**

- 只使用年报（`REPORT_DATE` 为 `12-31`）；快报、预告、单季度数据不进入 ROE 硬门或 TEAM-W1。
- 期初归母净资产 = 同源上一年度期末归母净资产；字段缺失记 `null`，页面显示“—”，不插值、不估算。
- 扣非归母净利润只取利润表 `DEDUCT_PARENT_NETPROFIT`，不用合并净利润或归母净利润替代。
- 银行/保险/证券使用东方财富对应的专属报表；银行“现金”取 `CASH_DEPOSIT_PBC`（现金及存放中央银行款项），页面与数据来源页注明。
- 缺失字段写入 `gaps` 表并在数据来源页展示；同步失败保留上一次成功数据，批次状态记 `partial` / `failed`。
- 新闻只保存标题、摘要、来源、发布时间、入库时间与外链，不保存正文。
- 数据库不存任何价格序列；MACD 收盘价只在内存中使用，计算完立即丢弃，接口出口再做一次递归字段脱敏。

## 数据同步

手动命令（与定时任务共用同一套逻辑）：

```bash
npm run sync:universe                      # 全市场股票列表（沪深北）
npm run sync:all                           # 自动判断全量/增量：行业 + 财报 + 新闻 + 公告/预告 + MACD
npm run sync:all -- --mode=full            # 强制全量（首次全市场）
npm run sync:financials -- --mode=incremental   # 只补最新年度缺失的股票
npm run sync:financials -- --mode=full --force  # 强制重抓 6 个年度
npm run sync:news                          # 新闻增量
npm run sync:disclosures                   # 全市场公告 + 业绩预告增量
npm run sync:industry                      # 只补未分类股票；--mode=full 全量重取
npm run sync:macd                          # 仅对 ROE 硬门通过者重算 MACD
npm run coverage                           # 全市场覆盖率报告（JSON + 文本）
npm run refresh                            # 仅重读数据库并重建快照，不抓取
```

服务内定时任务由 `server/jobs/sync-scheduler.js` 执行：

- 新闻：每 `NEWS_INTERVAL_MINUTES`（默认 60）分钟；
- 财报 / 行业 / 公告 / MACD：每 `DAILY_INTERVAL_MINUTES`（默认 1440）分钟；
- 每次同步完成后自动重建快照；
- 可用 `SYNC_JOBS_ENABLED=false` 关闭服务内任务，改用 cron。

cron 示例：

```cron
0 * * * * cd /srv/gupiao && /usr/bin/npm run sync:news >> /var/log/gupiao-sync.log 2>&1
30 6 * * * cd /srv/gupiao && /usr/bin/npm run sync:financials && /usr/bin/npm run sync:disclosures && /usr/bin/npm run sync:macd >> /var/log/gupiao-sync.log 2>&1
```

## 静态站与 GitHub Pages

`npm run build:static` 把现有 Express 页面导出为纯静态站，输出到 `dist/`（已在 `.gitignore` 中忽略）：

```bash
npm run build:static                      # 本地根路径构建（base=/）
SITE_BASE_PATH=/gupiao npm run build:static   # GitHub Pages 项目站，base=/gupiao
npx serve dist                            # 本地预览（node 可用：python3 -m http.server 3100 -d dist）
```

产物结构：

```
dist/index.html                  首页
dist/news/index.html             财经新闻
dist/financials/index.html       财报中心
dist/disclosures/index.html      业绩预告与公告
dist/recommend/index.html        推荐股票（按申万一级行业分组）
dist/methodology/index.html      口径说明
dist/data-sources/index.html     数据来源与更新时间
dist/disclaimer/index.html       免责声明
dist/sectors/index.html          板块估值占位页
dist/stock.html?code=xxx        个股详情壳（客户端读取 JSON 渲染）
dist/data/meta.json              批次、基准日、构建时间
dist/data/news.json              新闻快照
dist/data/financials.json        财报快照（全部年度，页面内筛选/排序/分页）
dist/data/disclosures.json       预告与公告快照
dist/data/stocks/<code>.json     逐只股票详情快照（5,581 份）
dist/data/build-summary.json     构建耗时、文件数、体积
dist/404.html  dist/.nojekyll
```

- 数据以**构建时快照**为准，页面顶部固定展示“静态快照 · 数据基准日 · 数据更新时间 · 构建时间 · 批次”。
- 筛选、排序、分页、分组全部在浏览器内完成：`public/js/static-data.js` 覆写 `window.fetch`，把 `/api/news`、`/api/financials`、`/api/disclosures` 映射到 `data/*.json` 并在本地复现同样的过滤、排序与分页规则（财报默认同样只取各股最新年报）。
- 股票详情不预渲染 5,581 个 HTML，而是 `stock.html?code=xxx` + `data/stocks/<code>.json`；推荐名单内每只股票可直接打开，任意其他代码也可按代码查询，无效代码显示“未找到该股票”。
- 静态 JSON 仍走同一份出口脱敏（`stripForbiddenFields`），不含股价、收盘价、成交、市值、估值倍数与 DIF/DEA 数值。
- 实测构建：约 5 秒，产物约 32 MB，5,601 个文件。
- 本地 Express 预览不受影响：`npm start` 仍走实时 API；静态站只是同一套模板与查询逻辑的导出。

### 自动发布（`.github/workflows/deploy.yml`）

使用 GitHub 官方 Pages 部署方式（`configure-pages` → `upload-pages-artifact` → `deploy-pages`），权限仅 `contents: read`、`pages: write`、`id-token: write`：

| 触发 | 时间（UTC） | 动作 |
| --- | --- | --- |
| `schedule` | 每小时第 5 分钟 | `npm run sync:news` 后重建并发布 |
| `schedule` | 每天 21:30（北京时间 05:30） | 新闻 + 股票列表 + 行业 + 财报 + 公告/预告 + MACD，然后重建发布 |
| `push main` | 每次推送 | 用仓库内 `data/app.db` 快照重建并发布 |
| `workflow_dispatch` | 手动 | 可选 `auto` / `news` / `daily` / `full` |

- SQLite 快照通过 `actions/cache` 在运行之间传递（`data/app.db*`），避免每次全量抓取；`daily` 任务为增量模式。
- Pages 源选择 **GitHub Actions**；项目站公开地址为 `https://<owner>.github.io/gupiao/`。
- GitHub 计划任务在高峰期可能延迟数分钟到数十分钟，属平台行为。

## 数据库结构（`data/app.db`）

| 表 | 用途 |
| --- | --- |
| `stocks` | 股票代码、名称、交易所、申万一级/二级/三级、行业来源与校验时间 |
| `financial_reports` | 年报原始字段（营收、成本、毛利、扣非归母净利润、期初/期末归母净资产、总资产、总负债、货币资金、经营现金流）、来源、批次、缺失字段 |
| `news` | 新闻白名单字段 + 批次 |
| `disclosures` | 业绩预告与公告，含类型、报告期、关键金额/同比区间、外链、批次 |
| `batches` | 每个数据集的成功/失败/写入条数、错误信息、起止时间 |
| `gaps` | 缺失字段记录（数据集、字段、原因、批次） |
| `sync_state` | 各数据集最近成功时间与状态，供定时任务判断是否到期 |
| `macd_signals` | 仅信号标签、信号日期、计算时间；无价格字段 |

## 规则口径（已确认，未修改）

规则版本：`TEAM-W1/v1.0.0`，实现集中在 `server/config/rules.js`，页面展示与计算共用同一份常量。

### ROE 硬门（年报口径）

```
ROE = 扣非归母净利润 ÷ ((期初净资产 + 期末净资产) ÷ 2) × 100%
```

- 最近 5 个年度，有效年份平均 ROE ≥ 20%
- 每个有效年份 ROE ≥ 10%
- 有效年份最高与最低差 ≤ 20 个百分点
- 至少 3 个有效年份
- 期初或期末净资产 ≤ 0 的年份无效，不参与均值、极差与有效年数统计
- 数据缺失年份同样无效；有效年数不足 3 年直接不通过

### 金字塔评分 TEAM-W1

| 指标 | 权重 | 方向 |
| --- | --- | --- |
| ROE（近 5 年有效年度均值） | 35% | 越高越好 |
| 净利率（扣非归母净利润 ÷ 营业收入） | 21% | 越高越好 |
| 毛利率 | 16% | 越高越好 |
| 现金占比（货币资金 ÷ 总资产） | 14% | 越高越好 |
| 经营现金流（经营现金流净额 ÷ 营业收入） | 9% | 越高越好 |
| 周转率（营业收入 ÷ 平均总资产） | 3% | 越高越好 |
| 负债率（总负债 ÷ 总资产） | 2% | 越低越好 |

各项先折算为**所属申万一级行业内百分位**（0~100），再按权重求和；缺失指标该项计 0 分，权重不重分配。

### 行业名额

- 分组：申万一级行业，分类由公开源抓取
- 分母：行业内全部 A 股（含 ST、次新、未过硬门与无年报者）
- 名额：`floor(行业样本数 × 10%)`
- 排序：仅在该行业 ROE 硬门通过者内按 TEAM-W1 得分降序
- 名额不递补：复核或 MACD 淘汰后的空缺保留

### MACD

- 参数 12 / 26 / 9，最近 10 个交易日
- 买点：最近 10 个交易日内 DIF 上穿 DEA（金叉），且金叉当日 DIF > 0
- 只展示“买点 / 多头 / 无买点”标签与信号日期，不展示任何行情数值

## 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `HOST` | `0.0.0.0` | 监听地址 |
| `PORT` | `3000` | 监听端口 |
| `NODE_ENV` | `development` | 运行环境 |
| `DATA_PROVIDER` | `public` | `public` 真实公开数据；`seed` 离线样例 |
| `UNIVERSE_MODE` | `full` | `full` 全市场；`sample` 仅 50 只样本池 |
| `DB_PATH` | `data/app.db` | SQLite 路径 |
| `SEED_DIR` | `data/seed` | 离线样例目录（仅 seed 模式） |
| `REFRESH_INTERVAL_MINUTES` | `60` | 快照重读周期（分钟），`0` 关闭 |
| `SYNC_JOBS_ENABLED` | `true` | 是否启用服务内定时同步 |
| `NEWS_INTERVAL_MINUTES` | `60` | 新闻任务间隔 |
| `DAILY_INTERVAL_MINUTES` | `1440` | 财报/行业/公告/MACD 任务间隔 |
| `FETCH_DELAY_MS` | `120` | 每次抓取请求间隔，限速用 |
| `FETCH_CONCURRENCY` | `5` | 批量抓取并发数 |
| `FINANCIAL_BATCH_SIZE` | `40` | 单次年报批量股票数 |
| `INDUSTRY_BATCH_SIZE` | `50` | 单次行业分类批量股票数 |
| `ANNOUNCEMENT_DAYS` | `14` | 首次公告回看天数 |
| `FORECAST_DAYS` | `30` | 首次业绩预告回看天数 |
| `FETCH_TIMEOUT_MS` | `20000` | 单次请求超时 |
| `FETCH_RETRIES` | `3` | 单次请求重试次数 |
| `HISTORY_YEARS` | `6` | 抓取年报年数（含期初基期） |
| `ADMIN_TOKEN` | 空 | 手动刷新接口令牌；为空时接口禁用 |

使用 `.env` 文件启动：

```bash
cp .env.example .env
node --env-file=.env server.js
```

## API

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 健康检查（数据未就绪返回 503） |
| GET | `/api/meta` | 批次、行业、报告期、数据源、同步状态、覆盖率 |
| GET | `/api/overview` | 首页聚合数据 |
| GET | `/api/news` | 新闻列表，支持 `q` / `source` / `range=all\|24h\|7d\|30d` / `limit` |
| GET | `/api/financials` | 财报列表，支持 `q` / `industry` / `year` / `sort` / `page` / `pageSize` |
| GET | `/api/disclosures` | 业绩预告/公告，支持 `kind=announcement\|forecast` / `q` / `limit` |
| GET | `/api/recommendations` | 按行业分组的漏斗与推荐结果；默认不返回 members，`?includeMembers=1` 返回逐只评分 |
| GET | `/api/stocks/:code` | 个股财务、评分、漏斗与失败原因 |
| GET | `/api/methodology` | 规则版本与评分权重 |
| GET | `/api/data-sources` | 数据源、更新任务、批次、缺失字段与覆盖率 |
| POST | `/api/admin/refresh` | 手动重算，需 `x-admin-token`（配置 `ADMIN_TOKEN` 后启用） |

错误响应统一为 `{ "error": { "code": "...", "message": "..." } }`。

## 部署

- 常驻进程：`node server.js`（或 systemd / PM2），`NODE_ENV=production`
- Docker：`docker build -t gupiao . && docker run -p 3000:3000 -v $(pwd)/data:/app/data gupiao`
  （挂载 `data` 目录以保留 SQLite 数据与同步状态）
- 健康检查：`curl -f http://localhost:3000/api/health`
- 同步失败时服务仍可用：保留上次快照，`/api/meta` 的 `status` 为 `stale` 并暴露 `lastError`
- 公开接口可能调整字段或限流；如遇到字段变化，`batches.error` 与 `gaps` 表会记录具体原因

## 目录结构

```
server.js                     # 启动入口（含定时同步）
server/app.js                 # Express 应用装配
server/config/rules.js        # 已确认规则常量
server/config/pool.js         # 申万一级行业顺序与 50 只样本兜底
server/config/sources.js      # 真实数据源、字段口径、更新任务
server/data/db.js             # node:sqlite 建表与连接
server/data/repository.js     # 落库、批次、缺失、覆盖率
server/data/sync.js           # 各数据集同步逻辑
server/data/sources/          # 东方财富 / 新浪 / HTTP 客户端
server/data/providers/        # public（SQLite）与 seed（离线）
server/data/store.js          # 快照构建、定时重读、状态管理
server/jobs/sync-scheduler.js # 新闻每小时、财报/公告每日
server/services/              # ROE、评分、名额漏斗、MACD、查询
server/routes/                # 页面与 API 路由
server/lib/sanitize.js        # 出口字段脱敏
views/                        # EJS 页面模板
scripts/sync.mjs              # 手动同步命令
scripts/coverage.mjs          # 覆盖率报告
data/app.db                   # 最近同步快照（可用 sync 刷新）
data/seed/                    # 离线样例（测试/演示）
tests/                        # 规则、漏斗、接口、数据映射与脱敏测试
```

## 测试覆盖

`npm test`（45 项）覆盖：

- ROE 公式、负净资产无效、五项硬门条件
- TEAM-W1 权重合计与行业内百分位
- 行业名额取整、漏斗人数自洽、名额内筛选与失败原因
- MACD 参数、买点窗口、数据不足处理
- 真实数据映射：银行专属报表、扣非净利润/归母净资产字段、预告与公告映射、新闻去重
- SQLite 落库 → public provider → 快照的端到端路径、覆盖率统计
- 所有核心接口 200、新闻字段白名单、无行情字段扫描
- 页面可访问、详情页字段、免责页无反馈渠道、板块估值占位页

## 已知边界

- 全市场股票列表来自新浪行情接口（只取代码/名称，价格字段立即丢弃）；申万分类来自东方财富 F10 `BOARD_NAME_LEVEL`，为公开行业层级，不等同于申万宏源官方授权数据。
- 年报通过 F10 批量接口抓取，单批 40 只、并发 5；首次全量约 400+ 次请求，实测 5,500+ 只股票约 30 秒完成。同步按“股票是否已有目标年度”跳过，支持断点续跑；重复执行会显示“跳过已完成”。
- 全市场公告首次回看 14 天、业绩预告回看 30 天；之后按上次成功时间做增量，不回溯全部历史。
- 银行等金融行业没有“营业成本”概念，毛利率记缺失（该项 TEAM-W1 得 0 分），不构造替代值。
- MACD 只对通过 ROE 硬门的股票计算（未过硬门者不会进入买点判断），收盘价仅内存使用，不落库、不返回。
- 推荐页每级淘汰明细最多展示前 10 条；完整逐只数据可通过 `/api/stocks/:code` 与 `/api/recommendations?includeMembers=1` 获取。
- 公开接口可能调整字段、限流或延迟；个别公司的年报字段可能存在来源侧异常（例如最新年度营收明显低于上年），系统按来源原样保留、不做修正或估算，用户应回查原始披露文件。
- 板块估值区间为 P1，尚未接入，不展示任何估值结果。
- 本站为规则演示，不构成投资建议。
