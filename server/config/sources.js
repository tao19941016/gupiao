/** 计划接入的数据源（第一阶段全部未接入，仅做展示与规划） */
export const PLANNED_SOURCES = [
  {
    category: '上市公司年报与财务数据',
    sources: '巨潮资讯网（cninfo）、上交所 / 深交所公告',
    status: '未接入（P0 使用样例数据）',
    frequency: '每日增量校验，年报季逐日更新',
    license: '公开披露信息，免费；抓取频率需遵守各站点规则',
  },
  {
    category: '财经新闻',
    sources: '证券时报、上海证券报、中国证券报、财联社等公开栏目',
    status: '未接入（P0 使用样例新闻）',
    frequency: '每小时',
    license: '转载与二次分发需逐一确认授权，未确认前只做标题+摘要+外链',
  },
  {
    category: '申万一级行业分类',
    sources: '申万宏源研究行业分类（SW2021）',
    status: '未接入（样例池按行业名称分组）',
    frequency: '季度复核',
    license: '分类数据需确认授权',
  },
  {
    category: '业绩预告 / 业绩公告',
    sources: '交易所公告、巨潮资讯网',
    status: '规划中（P1 页面）',
    frequency: '每日',
    license: '公开披露信息，免费',
  },
  {
    category: '板块估值区间',
    sources: '待定，需先确认估值口径与数据授权',
    status: '规划中（P1 页面）',
    frequency: '每日',
    license: '待确认，不接受付费数据采购',
  },
];

export const UPDATE_SCHEDULE = [
  { task: '新闻抓取入库', frequency: '每小时一次', owner: '数据适配器（seed 阶段为批次校验）', status: '已预留定时任务' },
  { task: '年报/财务数据同步', frequency: '每日一次，年报季加密', owner: '数据适配器', status: '待接入真实数据源' },
  { task: 'ROE 硬门与行业名额重算', frequency: '每次数据批次更新后', owner: '推荐引擎', status: '已实现' },
  { task: 'MACD 信号计算', frequency: '每个交易日收盘后（样例为批次内序列）', owner: '信号计算', status: '已实现（仅输出信号，不输出行情）' },
];
