import fs from 'node:fs';
import path from 'node:path';
import { createApp } from '../server/app.js';
import { config, ROOT_DIR } from '../server/config/index.js';
import { stripForbiddenFields } from '../server/lib/sanitize.js';
import { newsReferenceTime } from '../server/services/news.js';
import { NAV_ITEMS, P1_ITEMS } from '../server/routes/pages.js';
import {
  MACD_RULE,
  QUOTA_RULE,
  ROE_RULE,
  RULES_VERSION,
  SCORE_WEIGHTS,
} from '../server/config/rules.js';

const distDir = path.join(ROOT_DIR, 'dist');
const basePath = (() => {
  const raw = String(process.env.SITE_BASE_PATH || '').trim();
  if (!raw || raw === '/') return '';
  return `/${raw.replace(/^\/+|\/+$/g, '')}`;
})();

const PAGES = [
  ['/', 'index.html'],
  ['/news', 'news/index.html'],
  ['/financials', 'financials/index.html'],
  ['/disclosures', 'disclosures/index.html'],
  ['/recommend', 'recommend/index.html'],
  ['/methodology', 'methodology/index.html'],
  ['/data-sources', 'data-sources/index.html'],
  ['/disclaimer', 'disclaimer/index.html'],
  ['/sectors', 'sectors/index.html'],
];

function writeFile(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

function writeJson(file, value) {
  writeFile(file, JSON.stringify(stripForbiddenFields(value)));
}

function rewriteLinks(html, meta) {
  let output = html;
  output = output.replace(/href="\/stocks\/(\d{6})"/g, `href="${basePath}/stock.html?code=$1"`);
  for (const [route] of PAGES) {
    if (route === '/') continue;
    const escaped = route.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    output = output.replace(new RegExp(`href="${escaped}(?=["?#])`, 'g'), `href="${basePath}${route}/`);
    output = output.replace(new RegExp(`href="${escaped}"`, 'g'), `href="${basePath}${route}/"`);
    output = output.replace(new RegExp(`action="${escaped}(?=["?#])`, 'g'), `action="${basePath}${route}/`);
    output = output.replace(new RegExp(`action="${escaped}"`, 'g'), `action="${basePath}${route}/"`);
  }
  output = output.replace(/href="\/"/g, `href="${basePath}/"`);
  output = output.replace(/src="\/js\//g, `src="${basePath}/js/`);
  output = output.replace(/href="\/css\//g, `href="${basePath}/css/`);
  output = output.replace(/src="\/css\//g, `src="${basePath}/css/`);

  const staticFlag = `<script>window.STATIC_MODE=true;window.SITE_BASE=${JSON.stringify(basePath)};</script>`;
  const staticData = `<script defer src="${basePath}/js/static-data.js"></script>`;
  output = output.replace(
    `<script defer src="${basePath}/js/app.js"></script>`,
    `${staticFlag}\n  ${staticData}\n  <script defer src="${basePath}/js/app.js"></script>`,
  );
  if (!output.includes('static-data.js')) {
    output = output.replace('</head>', `${staticFlag}\n  ${staticData}\n</head>`);
  }

  const banner =
    `<div class="static-baseline">静态快照 · 数据基准日 ${meta.asOfDate} · 数据更新时间 ${meta.ingestedAt || meta.generatedAt}` +
    ` · 构建时间 ${meta.generatedAt} · 批次 ${meta.batchId}</div>`;
  if (output.includes('<main class="wrap page">')) {
    output = output.replace('<main class="wrap page">', `<main class="wrap page">\n${banner}`);
  } else {
    output = output.replace(/<body([^>]*)>/, `<body$1>\n${banner}`);
  }
  return output;
}

function recommendationReasons(member, group) {
  if (!member.funnel.recommended) return [];
  return [
    `ROE 硬门：五年平均 ${member.roeGate.average.toFixed(2)}%，有效年份 ${member.roeGate.validYearCount} 年，各有效年份均 ≥10%，极差 ${member.roeGate.spread.toFixed(2)} 个百分点，满足全部条件。`,
    `行业名额：${group.industry} 行业内 ${group.universe} 只股票中按 TEAM-W1 得分排名第 ${member.funnel.rankInIndustry}，占 ${group.quota} 个名额之一。`,
    '硬门复核：按本页展示的年报数据重跑 ROE 硬门与字段完整性校验，复核通过。',
    `MACD：${member.macd.label}${member.macd.signalDate ? `（信号日期 ${member.macd.signalDate}）` : ''}，仅作为规则买点标签，不代表收益预期。`,
    `TEAM-W1 综合得分 ${member.score.total.toFixed(1)} 分（行业内百分位加权，满分 100）。`,
  ];
}

function collectFinancialRows(snapshot) {
  const rows = [];
  for (const stock of snapshot.stocks) {
    for (const year of stock.years) {
      rows.push({
        code: stock.code,
        name: stock.name,
        industry: stock.industry,
        year: year.year,
        reportType: year.reportType,
        deductedNetProfit: year.deductedNetProfit,
        equityBegin: year.equityBegin,
        equityEnd: year.equityEnd,
        avgEquity: year.avgEquity,
        roe: year.roe,
        netMargin: year.netMargin,
        debtRatio: year.debtRatio,
        gatePassed: stock.roeGate.passed,
        gateAverage: stock.roeGate.average,
      });
    }
  }
  return rows;
}

/** 股票详情 JSON 只保留页面实际使用的字段，控制静态产物体积。 */
function compactStock(member, group) {
  return {
    code: member.code,
    name: member.name,
    industry: member.industry,
    listedBoard: member.listedBoard,
    latestYear: member.latestYear,
    latestMetrics: {
      deductedNetProfit: member.latestMetrics?.deductedNetProfit ?? null,
      avgEquity: member.latestMetrics?.avgEquity ?? null,
    },
    years: member.years.map((year) => ({
      year: year.year,
      deductedNetProfit: year.deductedNetProfit,
      equityBegin: year.equityBegin,
      equityEnd: year.equityEnd,
      avgEquity: year.avgEquity,
      roe: year.roe,
      roeValid: year.roeValid,
      roeReason: year.roeReason,
    })),
    roeGate: {
      passed: member.roeGate.passed,
      average: member.roeGate.average,
      highest: member.roeGate.highest,
      lowest: member.roeGate.lowest,
      spread: member.roeGate.spread,
      validYearCount: member.roeGate.validYearCount,
      checks: member.roeGate.checks,
      invalidYears: member.roeGate.invalidYears,
    },
    score: { total: member.score.total, components: member.score.components },
    macd: {
      signal: member.macd.signal,
      label: member.macd.label,
      signalDate: member.macd.signalDate,
      crossTradingDaysAgo: member.macd.crossTradingDaysAgo,
    },
    funnel: {
      recommended: member.funnel.recommended,
      rankInIndustry: member.funnel.rankInIndustry,
      inRoePassers: member.funnel.inRoePassers,
      inQuota: member.funnel.inQuota,
      recheckPassed: member.funnel.recheckPassed,
      macdPassed: member.funnel.macdPassed,
      failureReasons: member.funnel.failureReasons,
      quota: group.quota,
    },
    recommendationReasons: recommendationReasons(member, group),
  };
}

function renderView(app, view, locals) {
  return new Promise((resolve, reject) => {
    app.render(view, locals, (error, html) => {
      if (error) reject(error);
      else resolve(html);
    });
  });
}

function directorySize(dir) {
  let bytes = 0;
  let files = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const target = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const sub = directorySize(target);
      bytes += sub.bytes;
      files += sub.files;
    } else {
      bytes += fs.statSync(target).size;
      files += 1;
    }
  }
  return { bytes, files };
}

const startedAt = Date.now();
fs.rmSync(distDir, { recursive: true, force: true });
fs.mkdirSync(distDir, { recursive: true });
fs.cpSync(path.join(ROOT_DIR, 'public'), distDir, { recursive: true });

const { app, store, queries } = await createApp({ refreshIntervalMinutes: 0, logger: { log() {}, warn() {}, error() {} } });
const snapshot = store.getSnapshot();
const meta = snapshot.batch;
const server = app.listen(0, '127.0.0.1');
await new Promise((resolve) => server.once('listening', resolve));
const port = server.address().port;
let stockFiles = 0;

try {
  for (const [route, outFile] of PAGES) {
    const response = await fetch(`http://127.0.0.1:${port}${route}`);
    const html = await response.text();
    writeFile(path.join(distDir, outFile), rewriteLinks(html, meta));
  }
  const notFound = await fetch(`http://127.0.0.1:${port}/__static_not_found__`);
  writeFile(path.join(distDir, '404.html'), rewriteLinks(await notFound.text(), meta));

  const stockShell = await renderView(app, 'static-stock', {
    navItems: NAV_ITEMS,
    p1Items: P1_ITEMS,
    rulesVersion: RULES_VERSION,
    roeRule: ROE_RULE,
    weights: SCORE_WEIGHTS,
    quotaRule: QUOTA_RULE,
    macdRule: MACD_RULE,
    meta: queries.meta(),
    active: 'recommend',
    query: {},
  });
  writeFile(path.join(distDir, 'stock.html'), rewriteLinks(stockShell, meta));

  writeJson(path.join(distDir, 'data/meta.json'), {
    batch: meta,
    generatedAt: new Date().toISOString(),
    universeMode: meta.universeMode,
  });
  writeJson(path.join(distDir, 'data/news.json'), {
    items: snapshot.news,
    sources: snapshot.newsSources,
    referenceTime: newsReferenceTime(snapshot.news),
  });
  const financialRows = collectFinancialRows(snapshot);
  writeJson(path.join(distDir, 'data/financials.json'), {
    items: financialRows,
    years: [...new Set(financialRows.map((row) => row.year))].sort((a, b) => b - a),
    industries: meta.industries,
  });
  const disclosureItems = snapshot.disclosures || [];
  writeJson(path.join(distDir, 'data/disclosures.json'), {
    items: disclosureItems,
    overallTotal: meta.counts?.disclosures || disclosureItems.length,
    counts: {
      announcement: meta.counts?.announcements || 0,
      forecast: meta.counts?.forecasts || 0,
    },
    fetchedAt: disclosureItems.reduce((latest, item) => (item.fetchedAt > (latest || '') ? item.fetchedAt : latest), null),
  });

  const stocksDir = path.join(distDir, 'data/stocks');
  fs.mkdirSync(stocksDir, { recursive: true });
  for (const [groupIndex, group] of snapshot.recommendations.groups.entries()) {
    for (const member of group.members) {
      const detail = {
        meta: {
          batchId: meta.batchId,
          asOfDate: meta.asOfDate,
          generatedAt: meta.generatedAt,
          ingestedAt: meta.ingestedAt,
          latestAnnualYear: snapshot.latestAnnualYear,
        },
        group: { industry: group.industry, quota: group.quota, universe: group.universe, groupIndex },
        stock: compactStock(member, group),
      };
      writeJson(path.join(stocksDir, `${member.code}.json`), detail);
      stockFiles += 1;
    }
  }

  writeFile(path.join(distDir, '.nojekyll'), '');
} finally {
  await new Promise((resolve) => server.close(resolve));
}

const size = directorySize(distDir);
const buildMs = Date.now() - startedAt;
const summary = {
  buildMs,
  pages: PAGES.length + 2,
  stockFiles,
  files: size.files,
  bytes: size.bytes,
  megabytes: Number((size.bytes / 1024 / 1024).toFixed(2)),
  basePath: basePath || '/',
  asOfDate: meta.asOfDate,
  generatedAt: new Date().toISOString(),
};
writeJson(path.join(distDir, 'data/build-summary.json'), summary);
console.log(
  `[build:static] ${(buildMs / 1000).toFixed(1)}s｜页面 ${summary.pages}｜股票详情 ${stockFiles}｜文件 ${size.files}｜体积 ${summary.megabytes} MB｜base=${summary.basePath}`,
);
