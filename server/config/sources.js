/**
 * 已接入的免费公开数据源与更新节奏。
 * 所有来源均为公开网页/接口，不需要 token、不采购付费数据；
 * 接口字段与 URL 在此集中声明，便于在数据来源页原样展示、复核。
 */
export const ACTUAL_SOURCES = [
  {
    key: 'financials',
    category: '年报三大表与 ROE 字段',
    name: '东方财富公开财报接口（F10）',
    endpoints: [
      'https://datacenter.eastmoney.com/securities/api/data/v1/get（RPT_F10_FINANCE_GINCOME / GBALANCE / GCASHFLOW）',
    ],
    fields:
      '利润表：TOTAL_OPERATE_INCOME（营业收入）、OPERATE_COST（营业成本）、DEDUCT_PARENT_NETPROFIT（扣非归母净利润）；资产负债表：TOTAL_PARENT_EQUITY（归母净资产期末）、TOTAL_ASSETS、TOTAL_LIABILITIES、MONETARYFUNDS；现金流量表：NETCASH_OPERATE（经营活动现金流净额）',
    frequency: '每日增量，年报季逐日更新',
    status: '已接入',
    license: '公开披露信息的公开查询接口，免费；抓取频率已限速，单次同步约 30–60 秒',
    note:
      '只取年报（REPORT_DATE 为 12-31）。期初归母净资产 = 同源上一年度期末归母净资产；扣非归母净利润取利润表 DEDUCT_PARENT_NETPROFIT，不用合并净利润或归母净利润替代，字段缺失即记为缺失。',
  },
  {
    key: 'industry',
    category: '申万一级行业分类与成分',
    name: '东方财富 F10 行业层级（BOARD_NAME_LEVEL）+ 同花顺申万行业交叉校验',
    endpoints: [
      'https://datacenter.eastmoney.com/securities/api/data/v1/get（RPT_F10_BASIC_ORGINFO，BOARD_NAME_LEVEL）',
      'https://basic.10jqka.com.cn/{code}/company.html（“所属申万行业”）',
    ],
    fields: 'BOARD_NAME_LEVEL 形如“食品饮料-白酒Ⅱ-白酒Ⅲ”，首段为申万一级；抽样股票用同花顺“所属申万行业”人工交叉校验',
    frequency: '每季度复核，同步任务每日重取',
    status: '已接入',
    license: '公开网页字段，免费；仅用于分类，不复制行业指数行情',
    note:
      '样本池 32 只股票逐只抓取，并记录 industry_source 与 industry_verified_at。分类缺失时归入“未分类（申万分类缺失）”，不推断。',
  },
  {
    key: 'news',
    category: '财经新闻',
    name: '新浪财经滚动新闻公开接口',
    endpoints: ['https://feed.mix.sina.com.cn/api/roll/get?pageid=153&lid=2516'],
    fields: 'title（标题）、intro（摘要）、media_name（来源）、ctime（发布时间）、url（外链）',
    frequency: '每小时增量',
    status: '已接入',
    license: '公开栏目接口，免费；只存标题、摘要、来源、发布时间与外链，不转载正文',
    note: '按 url/oid 去重，只做增量插入；入库时间与批次单独记录。新闻不参与任何财务计算。',
  },
  {
    key: 'disclosures',
    category: '业绩预告 / 业绩公告',
    name: '东方财富公告接口 + 业绩预告数据中心',
    endpoints: [
      'https://np-anotice-stock.eastmoney.com/api/security/ann（公告列表）',
      'https://datacenter-web.eastmoney.com/api/data/v1/get（RPT_PUBLIC_OP_NEWPREDICT，业绩预告）',
    ],
    fields:
      '公告：title、notice_date、art_code（外链）；预告：REPORT_DATE、PREDICT_FINANCE、PREDICT_TYPE、PREDICT_AMT_LOWER/UPPER、ADD_AMP_LOWER/UPPER、PREDICT_CONTENT、NOTICE_DATE',
    frequency: '每日增量',
    status: '已接入',
    license: '公开披露信息，免费',
    note:
      '公告与预告只做列表与关键字段展示，不进入 ROE 硬门或 TEAM-W1 评分；未审计数据不作为财务结论。',
  },
  {
    key: 'macd',
    category: 'MACD 规则信号',
    name: '新浪财经日线公开接口（仅服务端内存计算）',
    endpoints: ['https://quotes.sina.cn/cn/api/json_v2.php/CN_MarketDataService.getKLineData'],
    fields: '日线收盘价序列，仅在内存中计算 MACD(12,26,9)；落库只保存信号标签、信号日期与计算时间',
    frequency: '每个交易日一次（随每日任务）',
    status: '已接入',
    license: '公开行情接口，免费；不存储、不返回、不展示任何价格数值',
    note: '收盘价序列计算完立即丢弃，数据库无价格字段，接口出口再做一次字段脱敏。',
  },
  {
    key: 'valuation',
    category: '板块估值区间',
    name: '待定',
    endpoints: [],
    fields: '—',
    frequency: '—',
    status: '规划中（P1，暂不开放）',
    license: '需先确认估值口径与数据授权，不接受付费数据采购',
    note: 'P1 页面尚未开放，不展示任何估算结果。',
  },
];

export const SYNC_SCHEDULE = [
  {
    task: '新闻抓取入库',
    frequency: '每小时（服务内定时 + npm run sync:news）',
    source: '新浪财经滚动新闻',
    status: '已启用',
  },
  {
    task: '年报三大表同步',
    frequency: '每日（服务内定时 + npm run sync:financials）',
    source: '东方财富 F10 财报接口',
    status: '已启用',
  },
  {
    task: '业绩预告 / 公告同步',
    frequency: '每日（服务内定时 + npm run sync:disclosures）',
    source: '东方财富公告与业绩预告接口',
    status: '已启用',
  },
  {
    task: '申万一级行业分类同步',
    frequency: '每日随财报任务执行',
    source: '东方财富 F10 行业层级',
    status: '已启用',
  },
  {
    task: 'MACD 信号重算',
    frequency: '每个交易日一次（随每日任务）',
    source: '新浪日线（仅内存）',
    status: '已启用',
  },
  {
    task: '快照重算与脱敏',
    frequency: '每次同步完成后 + 服务内每 60 分钟重读数据库',
    source: '本地 SQLite',
    status: '已启用',
  },
];

/** 兼容旧页面引用；第一阶段“计划中的数据源”仅保留 P1 估值一项。 */
export const PLANNED_SOURCES = ACTUAL_SOURCES.filter((source) => source.status.includes('规划'));

export const UPDATE_SCHEDULE = SYNC_SCHEDULE;
