# A 股资讯与分析（MVP · P0）

股票资讯与分析网站的第一阶段可运行版本：**样例数据 + 规则引擎 + P0 页面**，不接入实时行情或付费数据源。
全站与所有接口都不含股价、收盘价、成交、换手率、市值、估值倍数、K 线等行情字段。

## 快速启动

要求 Node.js ≥ 20（推荐 22）。

```bash
npm install
npm run seed     # 可选：重新生成确定性样例数据（已随仓库提交）
npm start
```

默认监听 `0.0.0.0:3000`，本地预览地址：**http://localhost:3000**

开发模式（文件变更自动重启）：

```bash
npm run dev
```

运行测试：

```bash
npm test
```

当前环境已启动服务，可直接访问：`http://localhost:3000`（端口 3000）。

## 页面范围

| 路径 | 页面 | 说明 |
| --- | --- | --- |
| `/` | 首页 | 数据批次与更新时间、全站漏斗总览、最新新闻 / 年报 / 推荐摘要 |
| `/news` | 财经新闻 | 仅标题、摘要、来源、发布时间、入库时间、外链；支持关键词 / 来源 / 时间筛选 |
| `/financials` | 财报中心 | 年报口径的扣非归母净利润、平均净资产、ROE 与派生指标；支持筛选、排序、分页 |
| `/recommend` | 推荐股票 | 按申万一级行业分组，逐行业展示五级漏斗、淘汰原因与推荐名单 |
| `/stocks/:code` | 股票详情 | 五年 ROE 逐年值、期初/期末/平均净资产、ROE 硬门判定、TEAM-W1 拆解、推荐理由 / 失败原因、MACD 信号 |
| `/methodology` | 口径说明 | ROE 公式、评分权重、行业分组与名额、漏斗定义、MACD 参数 |
| `/data-sources` | 数据来源与更新时间 | 计划数据源、更新频率、授权状态、批次与校验时间 |
| `/disclaimer` | 免责声明 | 仅声明，无反馈渠道 |

P1 的**板块估值**与**业绩预告 / 公告独立页**未实现：
导航中标记为“P1 规划中”，数据适配层与路由已预留，直接访问返回 404。

## 已实现的产品约束

- 全站与 API 不返回任何行情字段（价格 / 成交 / 市值 / 估值 / K 线）；服务端出口还有递归字段脱敏作为兜底。
- 新闻只保留标题、摘要、来源、发布时间、入库时间、外链，不做站内正文。
- 推荐页只在申万一级行业内排序，禁止跨行业全局排序；每个行业独立展示漏斗：
  全 A → ROE 硬门 → 行业名额 → 硬门复核 → MACD，并列出每级人数与淘汰原因。
- 详情页展示五年 ROE 逐年值与期初/期末/平均净资产，不画 K 线，不展示 DIF/DEA 数值。
- 免责页只有声明，不含任何反馈入口。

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

- 分组：申万一级行业（样例池按行业名称分组）
- 分母：行业全部 A 股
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
| `DATA_PROVIDER` | `seed` | 数据源适配器名称，目前仅 `seed` |
| `SEED_DIR` | `data/seed` | 样例数据目录，支持相对仓库根目录或绝对路径 |
| `REFRESH_INTERVAL_MINUTES` | `60` | 数据校验 / 重算周期（分钟），`0` 关闭 |
| `ADMIN_TOKEN` | 空 | 手动刷新接口令牌；为空时接口禁用 |

使用 `.env` 文件启动：

```bash
cp .env.example .env
node --env-file=.env server.js
```

## 数据层与样例数据

- 样例批次：`data/seed/meta.json`、`stocks.json`、`news.json`、`macd-series.json`
- 生成脚本：`scripts/build-seed.mjs`（固定随机种子，可重复生成）
- 代码段使用未分配的 `699xxx` 段，公司名统一带“样例”，新闻来源标注“（样例）”，避免与真实证券混淆
- 所有比率（ROE、净利率、毛利率、现金占比、周转率、负债率等）都在运行期由原始年报字段计算，不在数据文件里写死
- `macd-series.json` 仅用于服务端计算 MACD 信号，计算后立即丢弃，不进入页面、快照或接口
- 数据源接口位于 `server/data/providers/seed.js`，新数据源实现 `{ name, describe(), fetchSnapshot() }` 并在 `server/data/providers/index.js` 注册即可切换

样例批次为合成数据，**不代表真实上市公司或真实新闻**；数据来源页会明确标注“未接入”。

## API

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 健康检查（数据未就绪返回 503） |
| GET | `/api/meta` | 批次、行业、报告期、最近/下次校验时间、数据源 |
| GET | `/api/overview` | 首页聚合数据 |
| GET | `/api/news` | 新闻列表，支持 `q` / `source` / `range=all\|24h\|7d\|30d` / `limit` |
| GET | `/api/financials` | 财报列表，支持 `q` / `industry` / `year` / `sort` / `page` / `pageSize` |
| GET | `/api/recommendations` | 按行业分组的漏斗与推荐结果 |
| GET | `/api/stocks/:code` | 个股财务、评分、漏斗与失败原因 |
| GET | `/api/methodology` | 规则版本与评分权重 |
| GET | `/api/data-sources` | 计划数据源、更新任务与批次 |
| POST | `/api/admin/refresh` | 手动重算，需 `x-admin-token`（配置 `ADMIN_TOKEN` 后启用） |

错误响应统一为 `{ "error": { "code": "...", "message": "..." } }`。

## 刷新与部署

- 服务启动时加载数据源并生成快照；之后按 `REFRESH_INTERVAL_MINUTES` 定时重读、重算，`/api/meta` 与首页展示最近/下次校验时间
- 刷新失败时保留上次快照，`status` 变为 `stale` 并暴露 `lastError`；前台页面仍可访问，便于排查
- 命令行校验：`npm run refresh`，失败时退出码非 0，可接入监控
- 健康检查：`curl -f http://localhost:3000/api/health`
- Docker：`docker build -t gupiao-mvp . && docker run -p 3000:3000 gupiao-mvp`
- systemd / 反向代理：以 `node server.js` 作为常驻进程，`PORT` 按需调整；`NODE_ENV=production` 时静态资源缓存 1 小时

cron 示例（每日额外做一次数据校验）：

```cron
0 7 * * * cd /srv/gupiao && /usr/bin/npm run refresh >> /var/log/gupiao-refresh.log 2>&1
```

## 目录结构

```
server.js                    # 启动入口
server/app.js                # Express 应用装配
server/config/rules.js       # 已确认规则常量
server/config/sources.js     # 计划数据源与更新任务
server/data/providers/       # 数据源适配器（seed）
server/data/store.js         # 快照构建、定时刷新、状态管理
server/services/             # ROE、评分、名额漏斗、MACD、查询
server/routes/               # 页面路由与 API 路由
server/lib/sanitize.js       # 出口字段脱敏
views/                       # EJS 页面模板
public/css public/js         # 样式与筛选 / 加载态交互
data/seed/                   # 样例批次
scripts/build-seed.mjs       # 样例数据生成
scripts/refresh.mjs          # 命令行校验
tests/                       # 规则、漏斗、接口与脱敏测试
```

## 测试覆盖

`npm test` 覆盖：

- ROE 公式、负净资产无效、五项硬门条件
- TEAM-W1 权重合计与行业内百分位
- 行业名额取整、漏斗人数自洽、名额内筛选与失败原因
- MACD 参数、买点窗口、数据不足处理
- 所有核心接口 200、新闻字段白名单、无行情字段扫描
- 页面可访问、详情页字段、免责页无反馈渠道、P1 路径 404

## 已知边界

- 样例批次固定，定时任务只做“重读 + 重算 + 一致性校验”，不代表真实市场更新
- 未接入巨潮 / 交易所 / 新闻源 / 申万分类授权数据；接入前不展示估算结果
- 板块估值与业绩预告 / 公告为 P1，仅有导航占位与数据层扩展点
