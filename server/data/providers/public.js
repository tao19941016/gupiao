import { openDatabase } from '../db.js';
import {
  countNews,
  coverage,
  gapSummary,
  getAllSyncState,
  getDisclosures,
  getFinancialReports,
  getMacdSignals,
  getNews,
  getStocks,
  latestBatchesByKind,
} from '../repository.js';
import { MACD_RULE } from '../../config/rules.js';
import { sortIndustries, STOCK_POOL, UNCLASSIFIED_INDUSTRY } from '../../config/pool.js';

function compact(dateText) {
  if (!dateText) return 'unknown';
  return String(dateText).replace(/[-:]/g, '').replace(/\.\d{3}Z?$/, 'Z');
}

function buildMeta({ db, universe, stocks, disclosures, disclosureTotals, industryUniverse, universeMode }) {
  const batches = latestBatchesByKind(db);
  const latestFinished = batches
    .map((batch) => batch.finishedAt)
    .filter(Boolean)
    .sort()
    .pop();
  const reports = getFinancialReports(db);
  const latestAnnualYear = reports.length ? Math.max(...reports.map((row) => row.year)) : new Date().getFullYear() - 1;
  const industries = sortIndustries(Object.keys(industryUniverse));
  const announcements = disclosureTotals?.announcements ?? disclosures.filter((item) => item.kind === 'announcement').length;
  const forecasts = disclosureTotals?.forecasts ?? disclosures.filter((item) => item.kind === 'forecast').length;
  const totals = {
    pool: universe.length,
    stocks: stocks.length,
    annualReports: reports.length,
    displayAnnualReports: stocks.reduce((sum, stock) => sum + stock.years.length, 0),
    news: countNews(db),
    disclosures: announcements + forecasts,
    announcements,
    forecasts,
    industries: industries.length,
  };
  const latestReportDate = reports
    .map((row) => row.reportDate)
    .filter(Boolean)
    .sort()
    .pop();

  return {
    batchId: `live-${compact(latestFinished)}`,
    dataMode: 'public',
    dataModeLabel: universeMode === 'sample' ? '真实公开数据（50 只样本）' : '真实公开数据（全市场）',
    universeMode,
    asOfDate: latestReportDate ? latestReportDate.slice(0, 10) : new Date().toISOString().slice(0, 10),
    generatedAt: new Date().toISOString(),
    ingestedAt: latestFinished || new Date().toISOString(),
    latestAnnualYear,
    industries,
    industryUniverse,
    counts: totals,
    note:
      '财报与行业分类来自东方财富公开 F10 接口，新闻来自新浪财经滚动新闻，公告/预告来自东方财富公开接口；每条记录保留来源与批次，缺失字段不估算。',
    sourceBatches: batches,
    syncState: getAllSyncState(db),
    gaps: gapSummary(db),
    coverage: coverage(db, universe, {
      incompleteOnly: universeMode !== 'sample',
      perStockLimit: universeMode === 'sample' ? 1000 : 50,
    }),
  };
}

/**
 * 真实公开数据 provider：只读本地 SQLite，不在此处发起网络请求。
 * full 模式使用数据库中的全部 A 股；sample 模式仍可切回固定 50 只样本。
 */
export function createPublicProvider({ dbPath, pool = STOCK_POOL, logger = console, universeMode = 'full' }) {
  let db = null;
  const getDb = () => {
    if (!db) db = openDatabase(dbPath);
    return db;
  };

  return {
    name: 'public',
    describe() {
      return {
        name: 'public',
        mode: universeMode === 'sample' ? '真实公开数据（50 只样本）' : '真实公开数据（全市场）',
        note:
          '免费公开源：东方财富 F10 财报/行业/公告/预告，新浪财经新闻与日线（日线仅内存计算 MACD）。不需要 token，不采购付费数据；所有记录带来源、批次、更新时间与缺失标记。',
      };
    },
    async fetchSnapshot() {
      const database = getDb();
      const universe = getStocks(database);
      const sourceList = universeMode === 'sample'
        ? (pool.length ? pool : STOCK_POOL).map((item) => {
            const reference = universe.find((row) => row.code === item.code);
            return reference || item;
          })
        : universe;

      const reportsByCode = new Map();
      for (const report of getFinancialReports(database)) {
        if (!reportsByCode.has(report.code)) reportsByCode.set(report.code, []);
        reportsByCode.get(report.code).push(report);
      }
      const macdByCode = new Map(getMacdSignals(database).map((row) => [row.code, row]));
      const news = getNews(database, 800);
      const sourceCodes = new Set(sourceList.map((entry) => entry.code));
      const universeCodes = new Set(universe.map((entry) => entry.code));
      const allDisclosures = getDisclosures(database, 20000).filter(
        (item) =>
          universeCodes.has(item.code) && (universeMode === 'sample' ? sourceCodes.has(item.code) : true),
      );
      const announcements = allDisclosures.filter((item) => item.kind === 'announcement').slice(0, 500);
      const forecasts = allDisclosures.filter((item) => item.kind === 'forecast').slice(0, 300);
      const disclosures = [...announcements, ...forecasts].sort((a, b) =>
        String(b.noticeDate || '').localeCompare(String(a.noticeDate || '')),
      );
      const disclosureTotals = {
        announcements: allDisclosures.filter((item) => item.kind === 'announcement').length,
        forecasts: allDisclosures.filter((item) => item.kind === 'forecast').length,
      };

      const industryUniverse = {};
      for (const row of universe) {
        const industry = row.swL1 || UNCLASSIFIED_INDUSTRY;
        industryUniverse[industry] = (industryUniverse[industry] || 0) + 1;
      }

      const stocks = [];
      for (const item of sourceList) {
        const reports = (reportsByCode.get(item.code) || []).sort((a, b) => a.year - b.year).slice(-5);
        if (!reports.length) continue;
        const reference = item;
        const macdRow = macdByCode.get(item.code);
        stocks.push({
          code: item.code,
          name: reference.name || item.name,
          industry: reference.swL1 || UNCLASSIFIED_INDUSTRY,
          listedBoard: reference.listedBoard || (item.exchange === 'SH' ? '上交所主板' : '深交所主板'),
          years: reports.map((row) => ({
            year: row.year,
            reportType: row.reportType || '年报',
            revenue: row.revenue,
            grossProfit: row.grossProfit,
            deductedNetProfit: row.deductedNetProfit,
            equityBegin: row.equityBegin,
            equityEnd: row.equityEnd,
            totalAssets: row.totalAssets,
            totalLiabilities: row.totalLiabilities,
            cash: row.monetaryFunds,
            operatingCashFlow: row.operatingCashFlow,
            source: row.source,
            batchId: row.batchId,
          })),
          macd: macdRow
            ? {
                signal: macdRow.signal,
                label: macdRow.label,
                signalDate: macdRow.signalDate,
                crossTradingDaysAgo: macdRow.crossTradingDaysAgo ?? undefined,
                params: macdRow.params || {
                  fast: MACD_RULE.fast,
                  slow: MACD_RULE.slow,
                  signal: MACD_RULE.signal,
                  windows: MACD_RULE.windows,
                },
                rule: macdRow.rule || MACD_RULE.buySignal,
                computedAt: macdRow.computedAt,
              }
            : {
                signal: 'unknown',
                label: '数据不足，无法判定',
                signalDate: null,
                params: {
                  fast: MACD_RULE.fast,
                  slow: MACD_RULE.slow,
                  signal: MACD_RULE.signal,
                  windows: MACD_RULE.windows,
                },
                rule: MACD_RULE.buySignal,
              },
        });
      }

      const meta = buildMeta({
        db: database,
        universe: sourceList,
        stocks,
        disclosures,
        disclosureTotals,
        industryUniverse,
        universeMode,
      });
      logger.log?.(
        `[data] public provider（${universeMode}）：${stocks.length}/${sourceList.length} 只有年报、${meta.counts.annualReports} 份年报、${meta.counts.news} 条新闻、${meta.counts.disclosures} 条公告/预告`,
      );
      return { meta, stocks, news, disclosures, macdSeries: {} };
    },
  };
}
