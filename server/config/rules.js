/**
 * 已确认规则常量（TEAM-W1 v1.0.0）。
 * 页面展示、API 响应与计算统一从这里取值，避免口径漂移。
 */
export const RULES_VERSION = 'TEAM-W1/v1.0.0';

/** ROE 硬门（年报口径） */
export const ROE_RULE = {
  formulaLabel: 'ROE = 扣非归母净利润 ÷ 期初与期末平均净资产',
  formula: '(equityBegin + equityEnd) / 2',
  basis: '年报（单一年度报告期）',
  minAverage: 20,
  minEachValidYear: 10,
  maxSpread: 20,
  minValidYears: 3,
  historyYears: 5,
  negativeEquityHandling: '期初或期末净资产 ≤ 0 的年份记为无效年份，不参与均值与极差计算，且不得计入有效年数',
  invalidYearHandling: '数据缺失或净资产非正的年份不参与计算，但会降低有效年数；有效年数 < 3 直接不通过',
};

/** 金字塔评分 TEAM-W1 权重（合计 100%） */
export const SCORE_WEIGHTS = [
  { key: 'roe', label: 'ROE', weight: 35, direction: 'higher', unit: '%', describe: '近 5 个有效年度平均 ROE' },
  { key: 'netMargin', label: '净利率', weight: 21, direction: 'higher', unit: '%', describe: '扣非归母净利润 ÷ 营业收入（最新年报）' },
  { key: 'grossMargin', label: '毛利率', weight: 16, direction: 'higher', unit: '%', describe: '毛利 ÷ 营业收入（最新年报）' },
  { key: 'cashRatio', label: '现金占比', weight: 14, direction: 'higher', unit: '%', describe: '货币资金 ÷ 总资产（最新年报）' },
  { key: 'ocfRatio', label: '经营现金流', weight: 9, direction: 'higher', unit: '%', describe: '经营活动现金流净额 ÷ 营业收入（最新年报）' },
  { key: 'assetTurnover', label: '周转率', weight: 3, direction: 'higher', unit: '次', describe: '营业收入 ÷ 期初期末平均总资产（最新年报）' },
  { key: 'debtRatio', label: '负债率', weight: 2, direction: 'lower', unit: '%', describe: '总负债 ÷ 总资产（最新年报）' },
];

/** 申万一级行业名额规则 */
export const QUOTA_RULE = {
  industryStandard: '申万一级行业（真实公开分类；第一版为样本池内行业分组）',
  denominator: '该行业全部 A 股（第一版为样本池内该行业股票数，扩全市场后为全部 A 股）',
  topRatio: 0.1,
  rounding: 'floor（向下取整，最少 0 个）',
  refill: false,
  refillNote: '名额不递补：复核或 MACD 阶段被淘汰后，空缺名额保留，不顺延给下一名',
  ranking: '仅在该行业通过 ROE 硬门的股票内，按 TEAM-W1 综合得分降序排名；禁止跨行业全局排序',
};

/** MACD 参数与买入时机规则 */
export const MACD_RULE = {
  fast: 12,
  slow: 26,
  signal: 9,
  barUnit: '交易日',
  buySignal: '最近 10 个交易日内出现 DIF 上穿 DEA（金叉），且金叉当日 DIF > 0（零轴上方金叉）',
  displayPolicy: '仅展示规则信号标签与信号日期，不展示收盘价、DIF/DEA 数值或 K 线',
  windows: 10,
};

/** 禁止对外返回的行情类字段（接口响应与页面均不得出现） */
export const FORBIDDEN_FIELD_PATTERNS = [
  /^(price|close|open|high|low|last|prevClose|adjClose)$/i,
  /^(volume|vol|amount|turnover|turnoverRate|amplitude)$/i,
  /^(marketCap|marketValue|totalMarketCap|floatMarketCap|pe|peTtm|pb|ps|pcf)$/i,
  /^(bid|ask|bidAsk|orderBook|quote|quotes|kline|candles?)$/i,
];

/** 新闻只保留的字段（不做站内正文） */
export const NEWS_FIELDS = ['id', 'title', 'summary', 'source', 'publishedAt', 'ingestedAt', 'url'];
