/**
 * 生成确定性样例数据（seed）。
 * 运行：npm run seed
 *
 * 注意：
 * 1. 全部公司、新闻均为虚构样例，代码段 699xxx 为未分配段，避免与真实证券混淆；
 * 2. 所有指标基于原始财务字段在运行期计算，seed 只存原始字段；
 * 3. macd-series.json 仅为内部计算 MACD 信号的合成序列，服务端计算后即丢弃，
 *    不会以任何形式出现在页面或接口响应中。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { detectMacdSignal } from '../server/services/macd.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, 'data/seed');
const LATEST_YEAR = 2025;
const YEARS = [2021, 2022, 2023, 2024, 2025];

function mulberry32(seed) {
  let a = seed >>> 0;
  return function random() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rng = mulberry32(20261217);
const between = (min, max) => min + rng() * (max - min);
const pick = (list) => list[Math.floor(rng() * list.length)];
const round = (value, digits = 0) => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};
const yi = (value) => value * 1e8;

const INDUSTRIES = [
  { name: '电子', count: 46, roe: [9, 24], margin: [4, 16], gross: [22, 46], cashShare: [10, 24], debt: [28, 55], revToEquity: [0.8, 1.8] },
  { name: '医药生物', count: 38, roe: [8, 25], margin: [8, 26], gross: [48, 78], cashShare: [14, 30], debt: [18, 42], revToEquity: [0.6, 1.3] },
  { name: '食品饮料', count: 24, roe: [10, 30], margin: [6, 24], gross: [38, 66], cashShare: [16, 34], debt: [20, 45], revToEquity: [0.7, 1.5] },
  { name: '电力设备', count: 32, roe: [6, 22], margin: [3, 12], gross: [16, 32], cashShare: [8, 20], debt: [42, 68], revToEquity: [0.6, 1.4] },
  { name: '计算机', count: 28, roe: [2, 18], margin: [-4, 12], gross: [30, 58], cashShare: [14, 34], debt: [20, 48], revToEquity: [0.5, 1.1] },
  { name: '银行', count: 12, roe: [7, 16], margin: [26, 40], gross: [60, 80], cashShare: [18, 30], debt: [88, 93], revToEquity: [0.5, 0.75] },
];

/** 每个行业的“质量档位”配额，保证漏斗各阶段都有样本 */
function tierPlan(count, industryName) {
  const plan = [];
  const push = (tier, n) => {
    for (let i = 0; i < n; i += 1) plan.push(tier);
  };
  const high = Math.max(2, Math.round(count * 0.16));
  const edge = Math.max(1, Math.round(count * 0.08));
  const missing = Math.max(1, Math.round(count * 0.06));
  const negative = Math.max(1, Math.round(count * 0.05));
  const spread = Math.max(1, Math.round(count * 0.06));
  push('A', high);
  push('B', edge);
  push('C', missing);
  push('D', negative);
  push('E', spread);
  while (plan.length < count) plan.push('F');
  return plan.slice(0, count).sort(() => rng() - 0.5);
}

function roeSeries(tier) {
  switch (tier) {
    case 'A':
      return YEARS.map(() => between(21.5, 31));
    case 'B':
      return YEARS.map(() => between(19.8, 22.4));
    case 'C': // 数据缺失，只有前两年完整
      return YEARS.map(() => between(21, 27));
    case 'D': // 负净资产
      return [between(15, 20), -18, between(6, 9), between(18, 24), between(20, 26)];
    case 'E': // 极差超限
      return [between(31, 38), between(27, 33), between(4, 8), between(24, 30), between(26, 32)];
    default:
      return YEARS.map(() => between(2, 18));
  }
}

function makeStock(industry, index, tier, code) {
  const baseEquity = yi(between(18, 160)) * (industry.name === '银行' ? 4 : 1);
  const roeList = roeSeries(tier);
  const retention = 0.55;
  const records = [];
  let equityBegin = baseEquity;

  YEARS.forEach((year, i) => {
    if (tier === 'C' && year >= 2024) return; // 缺最新两期年报
    const target = roeList[i] / 100;
    let profit;
    let equityEnd;
    if (tier === 'D' && (year === 2022 || year === 2023)) {
      profit = yi(-between(2, 6));
      equityEnd = equityBegin + profit * retention - yi(between(2, 5));
    } else {
      const avg = equityBegin > 0 && target * retention < 1.5 ? equityBegin / (1 - (target * retention) / 2) : equityBegin;
      profit = avg * target;
      equityEnd = equityBegin + profit * retention;
    }

    const revenue = equityBegin * between(...industry.revToEquity) * (1 + (i - 2) * between(0.02, 0.1));
    const grossMargin = between(...industry.gross) / 100;
    const cashShare = between(...industry.cashShare) / 100;
    const debtRatio = between(...industry.debt) / 100;
    const assets = equityEnd / (1 - debtRatio);
    const liabilities = assets - equityEnd;
    const cash = assets * cashShare;
    const grossProfit = revenue * grossMargin;
    const ocf = profit * between(0.55, 1.5);

    records.push({
      year,
      reportType: '年报',
      revenue: Math.round(revenue),
      deductedNetProfit: Math.round(profit),
      equityBegin: Math.round(equityBegin),
      equityEnd: Math.round(equityEnd),
      totalAssets: Math.round(assets),
      totalLiabilities: Math.round(liabilities),
      cash: Math.round(cash),
      grossProfit: Math.round(grossProfit),
      operatingCashFlow: Math.round(ocf),
    });
    equityBegin = equityEnd;
  });

  return {
    code,
    name: `${industry.name}样例${String(index + 1).padStart(2, '0')}`,
    industry: industry.name,
    listedBoard: 'A 股（样例）',
    sampleTier: tier,
    years: records,
  };
}

function tradingDates(count, endDate) {
  const dates = [];
  const cursor = new Date(`${endDate}T00:00:00+08:00`);
  while (dates.length < count) {
    const day = cursor.getDay();
    if (day !== 0 && day !== 6) {
      dates.unshift(cursor.toISOString().slice(0, 10));
    }
    cursor.setDate(cursor.getDate() - 1);
  }
  return dates;
}

/** 合成日序列，仅用于服务端计算 MACD；不写入任何接口响应 */
function makeSeries(dates, trendShape) {
  const tail = 20;
  const baseLength = dates.length - tail;
  let value = 100;
  const base = [];
  for (let i = 0; i < baseLength; i += 1) {
    const drift = trendShape === 'wait' ? 0.002 : 0.0042;
    const noise = (rng() - 0.5) * 0.01;
    value *= 1 + drift + noise;
    base.push({ date: dates[i], close: round(value, 3) });
  }

  if (trendShape === 'hold') {
    let fallback = null;
    for (const drift of [0.0035, 0.003, 0.004, 0.0025, 0.0045]) {
      const series = [...base];
      let next = base[base.length - 1].close;
      for (let i = baseLength; i < dates.length; i += 1) {
        next *= 1 + drift + (rng() - 0.5) * 0.008;
        series.push({ date: dates[i], close: round(next, 3) });
      }
      if (!fallback) fallback = series;
      if (detectMacdSignal(series).signal === 'hold') return series;
    }
    return fallback;
  }

  if (trendShape === 'wait') {
    const series = [...base];
    for (let i = baseLength; i < dates.length; i += 1) {
      const noise = (rng() - 0.5) * 0.012;
      value *= 1 - 0.007 + noise;
      series.push({ date: dates[i], close: round(value, 3) });
    }
    return series;
  }

  // 买点样例：先小幅回调让 DIF 下穿 DEA，再拉升形成零轴上方金叉，
  // 并用真实的 MACD 实现校验“金叉发生在最近 10 个交易日内”。
  let fallback = null;
  const dipLengths = [5, 6, 4, 7, 3, 8];
  const dipSlopes = [-0.006, -0.008, -0.01, -0.004, -0.012];
  const rallySlopes = [0.012, 0.014, 0.016, 0.01, 0.018, 0.02, 0.008];
  for (const dipLength of dipLengths) {
    for (const dipSlope of dipSlopes) {
      for (const rallySlope of rallySlopes) {
        const series = [...base];
        let next = base[base.length - 1].close;
        for (let i = 0; i < dipLength; i += 1) {
          next *= 1 + dipSlope + (rng() - 0.5) * 0.006;
          series.push({ date: dates[baseLength + i], close: round(next, 3) });
        }
        for (let i = dipLength; i < tail; i += 1) {
          next *= 1 + rallySlope + (rng() - 0.5) * 0.006;
          series.push({ date: dates[baseLength + i], close: round(next, 3) });
        }
        const signal = detectMacdSignal(series);
        if (!fallback) fallback = series;
        if (signal.signal === 'buy' && signal.crossTradingDaysAgo >= 2 && signal.crossTradingDaysAgo <= 9) {
          return series;
        }
      }
    }
  }
  return fallback;
}

const NEWS_TEMPLATES = [
  { title: '年报披露进入密集期，市场关注扣非净利润与净资产变化', summary: '多家上市公司披露年度报告，扣非归母净利润与净资产变动成为观察盈利质量的主要切口。', tags: '财报' },
  { title: '业绩说明会密集召开，现金流质量受关注', summary: '投资者在业绩说明会上重点关注经营活动现金流与净利润的匹配程度。', tags: '财报' },
  { title: '上市公司回购与分红方案陆续披露', summary: '多家公司公布年度利润分配预案，分红比例与可持续性成为讨论焦点。', tags: '公告' },
  { title: '交易所完善信息披露指引，强调口径一致性', summary: '指引要求财务指标披露保持口径一致，并对变更原因作出说明。', tags: '监管' },
  { title: '行业景气度分化，制造业盈利能力修复', summary: '部分制造行业毛利率环比改善，但需求端恢复节奏仍存在差异。', tags: '行业' },
  { title: '机构调研聚焦负债结构与现金储备', summary: '近期机构调研记录显示，负债率与货币资金占比是被频繁问及的两项指标。', tags: '机构' },
  { title: '多家公司发布年度业绩快报', summary: '业绩快报显示营业收入与扣非净利润表现分化，后续以正式年报为准。', tags: '财报' },
  { title: '北向资金持仓结构出现调整', summary: '公开数据显示持仓结构有所变化，本文不涉及任何行情或价格信息。', tags: '资金' },
  { title: '行业研究：关注高 ROE 公司的持续性', summary: '研究观点认为，ROE 的稳定性与净资产质量需要结合多年数据共同观察。', tags: '研究' },
  { title: '上市公司治理专项自查启动', summary: '自查范围覆盖关联交易、资金占用与信息披露合规性。', tags: '监管' },
  { title: '年报审计意见类型受到关注', summary: '非标审计意见公司的财务数据口径与可比性需要额外说明。', tags: '财报' },
  { title: '宏观数据发布，市场关注需求端变化', summary: '最新宏观指标公布，机构对后续需求恢复节奏存在不同判断。', tags: '宏观' },
];

const SOURCES = ['证券时报（样例）', '上海证券报（样例）', '中国证券报（样例）', '财联社（样例）', '第一财经（样例）', '交易所公告（样例）'];

function buildNews() {
  const items = [];
  const now = new Date('2026-12-17T09:00:00+08:00');
  const total = 54;
  for (let i = 0; i < total; i += 1) {
    const template = NEWS_TEMPLATES[i % NEWS_TEMPLATES.length];
    const published = new Date(now.getTime() - i * 95 * 60 * 1000 - Math.floor(rng() * 25) * 60 * 1000);
    const ingested = new Date(published.getTime() + (4 + Math.floor(rng() * 18)) * 60 * 1000);
    items.push({
      id: `news-${String(total - i).padStart(3, '0')}`,
      title: template.title,
      summary: template.summary,
      source: pick(SOURCES),
      publishedAt: published.toISOString(),
      ingestedAt: ingested.toISOString(),
      url: `https://example.com/gupiao-sample-news/${total - i}`,
      category: template.tags,
      sample: true,
    });
  }
  return items.sort((a, b) => new Date(b.publishedAt) - new Date(a.publishedAt));
}

function buildStocks() {
  const stocks = [];
  const macdSeries = {};
  let codeSeq = 1;
  for (const industry of INDUSTRIES) {
    const plan = tierPlan(industry.count, industry.name);
    for (let i = 0; i < industry.count; i += 1) {
      const code = String(699000 + codeSeq).padStart(6, '0');
      codeSeq += 1;
      const stock = makeStock(industry, i, plan[i], code);
      stocks.push(stock);
      const shape = plan[i] === 'A'
        ? (rng() < 0.75 ? 'buy' : rng() < 0.5 ? 'hold' : 'wait')
        : plan[i] === 'B'
          ? (rng() < 0.55 ? 'buy' : 'hold')
          : pick(['hold', 'wait', 'wait']);
      macdSeries[code] = makeSeries(tradingDates(260, '2026-12-16'), shape);
    }
  }
  return { stocks, macdSeries };
}

const { stocks, macdSeries } = buildStocks();
const news = buildNews();
const industries = INDUSTRIES.map((item) => item.name);

const meta = {
  batchId: 'SEED-2026-12-17-A',
  provider: 'seed',
  dataMode: 'sample',
  generatedAt: '2026-12-17T01:00:00.000Z',
  ingestedAt: '2026-12-17T01:10:00.000Z',
  asOfDate: '2026-12-16',
  latestAnnualYear: LATEST_YEAR,
  industries,
  counts: {
    stocks: stocks.length,
    news: news.length,
    annualReports: stocks.reduce((sum, stock) => sum + stock.years.length, 0),
  },
  note: '样例（合成）数据，非真实上市公司数据；用于验证页面、口径与漏斗逻辑。',
};

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(path.join(OUT_DIR, 'meta.json'), `${JSON.stringify(meta, null, 2)}\n`);
fs.writeFileSync(path.join(OUT_DIR, 'stocks.json'), `${JSON.stringify(stocks, null, 2)}\n`);
fs.writeFileSync(path.join(OUT_DIR, 'news.json'), `${JSON.stringify(news, null, 2)}\n`);
fs.writeFileSync(path.join(OUT_DIR, 'macd-series.json'), `${JSON.stringify(macdSeries)}\n`);

console.log(`seed 已生成：${stocks.length} 只股票 / ${news.length} 条新闻 / ${meta.counts.annualReports} 份年报`);
console.log(`输出目录：${OUT_DIR}`);
