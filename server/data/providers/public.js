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

function buildMeta({ db, pool, stocks, disclosures, disclosureTotals }) {
  const batches = latestBatchesByKind(db);
  const latestFinished = batches
    .map((batch) => batch.finishedAt)
    .filter(Boolean)
    .sort()
    .pop();
  const reports = getFinancialReports(db);
  const latestAnnualYear = reports.length ? Math.max(...reports.map((row) => row.year)) : new Date().getFullYear() - 1;
  const industries = sortIndustries([
    ...new Set(stocks.map((stock) => stock.industry).filter(Boolean)),
  ]);
  const announcements = disclosureTotals?.announcements ?? disclosures.filter((item) => item.kind === 'announcement').length;
  const forecasts = disclosureTotals?.forecasts ?? disclosures.filter((item) => item.kind === 'forecast').length;
  const totals = {
    pool: pool.length,
    stocks: stocks.length,
    annualReports: stocks.reduce((sum, stock) => sum + stock.years.length, 0),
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
    dataModeLabel: '真实公开数据（免费源）',
    asOfDate: latestReportDate ? latestReportDate.slice(0, 10) : new Date().toISOString().slice(0, 10),
    generatedAt: new Date().toISOString(),
    ingestedAt: latestFinished || new Date().toISOString(),
    latestAnnualYear,
    industries,
    counts: totals,
    note:
      '财报与行业分类来自东方财富公开 F10 接口，新闻来自新浪财经滚动新闻，公告/预告来自东方财富公开接口；每条记录保留来源与批次，缺失字段不估算。',
    sourceBatches: batches,
    syncState: getAllSyncState(db),
    gaps: gapSummary(db),
    coverage: coverage(db, pool),
  };
}

/**
 * 真实公开数据 provider：只读本地 SQLite，不在此处发起网络请求。
 * 数据由 npm run sync:* 或服务内定时任务写入；快照重建时重读数据库。
 */
export function createPublicProvider({ dbPath, pool = STOCK_POOL, logger = console }) {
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
        mode: '真实公开数据（免费源）',
        note:
          '免费公开源：东方财富 F10 财报/行业/公告/预告，新浪财经新闻与日线（日线仅内存计算 MACD）。不需要 token，不采购付费数据；所有记录带来源、批次、更新时间与缺失标记。',
      };
    },
    async fetchSnapshot() {
      const database = getDb();
      const stocksRows = new Map(getStocks(database).map((row) => [row.code, row]));
      const reportsByCode = new Map();
      for (const report of getFinancialReports(database)) {
        if (!reportsByCode.has(report.code)) reportsByCode.set(report.code, []);
        reportsByCode.get(report.code).push(report);
      }
      const macdByCode = new Map(getMacdSignals(database).map((row) => [row.code, row]));
      const news = getNews(database, 800);
      const poolCodes = new Set(pool.map((entry) => entry.code));
      const poolDisclosures = getDisclosures(database, 5000).filter((item) => poolCodes.has(item.code));
      const announcements = poolDisclosures.filter((item) => item.kind === 'announcement').slice(0, 500);
      const forecasts = poolDisclosures.filter((item) => item.kind === 'forecast').slice(0, 300);
      const disclosures = [...announcements, ...forecasts].sort((a, b) =>
        String(b.noticeDate || '').localeCompare(String(a.noticeDate || '')),
      );
      const disclosureTotals = {
        announcements: poolDisclosures.filter((item) => item.kind === 'announcement').length,
        forecasts: poolDisclosures.filter((item) => item.kind === 'forecast').length,
      };

      const stocks = [];
      for (const item of pool) {
        const reports = (reportsByCode.get(item.code) || []).sort((a, b) => a.year - b.year).slice(-5);
        if (!reports.length) continue;
        const reference = stocksRows.get(item.code);
        const macdRow = macdByCode.get(item.code);
        stocks.push({
          code: item.code,
          name: reference?.name || item.name,
          industry: reference?.swL1 || UNCLASSIFIED_INDUSTRY,
          listedBoard: reference?.listedBoard || (item.exchange === 'SH' ? '上交所主板' : '深交所主板'),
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

      const meta = buildMeta({ db: database, pool, stocks, disclosures, disclosureTotals });
      logger.log?.(
        `[data] public provider：${stocks.length}/${pool.length} 只股票、${meta.counts.annualReports} 份年报、${meta.counts.news} 条新闻、${meta.counts.disclosures} 条公告/预告`,
      );
      return {
        meta,
        stocks,
        news,
        disclosures,
        macdSeries: {},
      };
    },
  };
}
