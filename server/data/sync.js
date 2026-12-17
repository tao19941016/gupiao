import { nowIso } from './db.js';
import {
  addGaps,
  createBatch,
  finishBatch,
  getFinancialReports,
  getStocks,
  insertNews,
  setSyncState,
  upsertDisclosures,
  upsertFinancialReports,
  upsertMacdSignals,
  upsertStock,
  upsertUniverseStock,
} from './repository.js';
import {
  fetchAnnualStatements,
  fetchAnnualStatementsBatch,
  fetchAnnouncements,
  fetchForecasts,
  fetchIndustry,
  fetchIndustryBatch,
  sectorOf,
} from './sources/eastmoney.js';
import { fetchDailyCloses, fetchSinaNews } from './sources/sina.js';
import { fetchAStockList } from './sources/universe.js';
import { chunk, mapLimit } from './concurrency.js';
import { listedBoardOf, STOCK_POOL } from '../config/pool.js';
import { detectMacdSignal } from '../services/macd.js';
import { deriveYears } from '../services/metrics.js';
import { evaluateRoeGate } from '../services/roe.js';
import { MACD_RULE } from '../config/rules.js';

const FINANCIAL_KEY_FIELDS = [
  'revenue',
  'deductedNetProfit',
  'equityBegin',
  'equityEnd',
  'totalAssets',
  'totalLiabilities',
  'monetaryFunds',
  'operatingCashFlow',
];

function compactStamp(date = new Date()) {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

export function makeBatchId(kind, date = new Date()) {
  return `b-${kind}-${compactStamp(date)}`;
}

function statusOf({ success, total, failed = 0 }) {
  if (failed > 0 && success === 0) return 'failed';
  if (total === 0) return 'success';
  return failed === 0 ? 'success' : 'partial';
}

function finish(db, kind, batchId, startedAt, stats, errors, detail = {}) {
  const status = statusOf({ ...stats, failed: stats.failed + 0 });
  const finishedAt = nowIso();
  finishBatch(db, batchId, {
    status,
    finishedAt,
    total: stats.total,
    success: stats.success,
    failed: stats.failed,
    inserted: stats.inserted,
    updated: stats.updated,
    error: errors.length ? errors.slice(0, 8).join(' | ') : null,
    detail: { ...detail, startedAt, durationMs: new Date(finishedAt) - new Date(startedAt), errors: errors.slice(0, 20) },
  });
  setSyncState(db, `${kind}:lastRun`, finishedAt);
  if (status !== 'failed') setSyncState(db, `${kind}:lastSuccess`, finishedAt);
  setSyncState(db, `${kind}:status`, status);
  return { batchId, status, ...stats, errors, durationMs: new Date(finishedAt) - new Date(startedAt) };
}

/** 全市场模式取数据库中的全部股票；样本模式取固定 50 只。 */
export function resolvePool(db, config = {}) {
  if (config.universeMode === 'sample') return STOCK_POOL;
  const stocks = getStocks(db);
  return stocks.length ? stocks : STOCK_POOL;
}

export function targetAnnualYear(db) {
  const reports = getFinancialReports(db);
  const latestInDb = reports.length ? Math.max(...reports.map((row) => row.year)) : 0;
  return Math.max(latestInDb, new Date().getFullYear() - 1);
}

/** 全市场股票列表与交易所信息；只写代码/名称/板块，不含任何行情字段。 */
export async function syncUniverse({ db, config = {}, request, logger = console }) {
  const startedAt = nowIso();
  const batchId = makeBatchId('universe');
  createBatch(db, { id: batchId, kind: 'universe', source: 'sina:hs_a', startedAt });
  const stats = { total: 0, success: 0, failed: 0, inserted: 0, updated: 0 };
  const errors = [];
  try {
    const stocks = await fetchAStockList({ request, config });
    stats.total = stocks.length;
    const existing = new Set(getStocks(db).map((row) => row.code));
    for (const stock of stocks) {
      upsertUniverseStock(db, { ...stock, updatedAt: nowIso() });
      if (existing.has(stock.code)) stats.updated += 1;
      else stats.inserted += 1;
      stats.success += 1;
    }
    logger.log?.(`[sync] 全市场股票列表：${stocks.length} 只`);
  } catch (error) {
    stats.failed = 1;
    errors.push(`股票列表：${error.message}`);
    logger.error?.(`[sync] 股票列表失败：${error.message}`);
  }
  return finish(db, 'universe', batchId, startedAt, stats, errors);
}

/**
 * 申万行业分类：优先批量接口（每次 50 只），失败股票回退单只抓取。
 * full 模式重取全部；incremental 模式只补齐 sw_l1 为空的股票（新上市/上次失败）。
 */
export async function syncIndustries({ db, config = {}, request, logger = console, mode = 'incremental' }) {
  const startedAt = nowIso();
  const batchId = makeBatchId('industry');
  createBatch(db, { id: batchId, kind: 'industry', source: 'eastmoney:F10 ORGINFO（批量）', startedAt });
  db.prepare("DELETE FROM gaps WHERE dataset = 'industry'").run();
  const pool = resolvePool(db, config);
  const targets = mode === 'full' ? pool : pool.filter((item) => !item.swL1);
  const stats = { total: targets.length, success: 0, failed: 0, inserted: 0, updated: 0 };
  const errors = [];
  const gaps = [];
  const batchSize = config.industryBatchSize ?? 50;
  const batches = chunk(targets, batchSize);

  await mapLimit(batches, config.fetchConcurrency ?? 5, async (batch, index) => {
    try {
      const map = await fetchIndustryBatch(batch, { request, config });
      for (const item of batch) {
        let industry = map.get(item.code);
        if (!industry) {
          try {
            industry = await fetchIndustry(item, { request, config });
          } catch (error) {
            industry = null;
          }
        }
        if (!industry) {
          stats.failed += 1;
          gaps.push({
            code: item.code,
            dataset: 'industry',
            field: 'swL1',
            reason: '行业分类接口未返回',
            batchId,
          });
          continue;
        }
        upsertStock(db, {
          code: item.code,
          name: item.name || industry.name || item.code,
          exchange: item.exchange,
          listedBoard: item.listedBoard || listedBoardOf(item.code, item.exchange),
          swL1: industry.swL1,
          swL2: industry.swL2,
          swL3: industry.swL3,
          industrySource: industry.raw ? 'eastmoney:RPT_F10_BASIC_ORGINFO.BOARD_NAME_LEVEL' : null,
          industryVerifiedAt: nowIso(),
        });
        stats.success += 1;
        stats.updated += 1;
        if (!industry.swL1) {
          stats.failed += 1;
          gaps.push({
            code: item.code,
            dataset: 'industry',
            field: 'swL1',
            reason: 'BOARD_NAME_LEVEL 为空',
            batchId,
          });
        }
      }
    } catch (error) {
      stats.failed += batch.length;
      errors.push(`行业批次 ${index + 1}：${error.message}`);
      logger.warn?.(`[sync] 行业批次 ${index + 1} 失败：${error.message}`);
    }
  });

  addGaps(db, gaps);
  return finish(db, 'industry', batchId, startedAt, stats, errors, { mode, batches: batches.length });
}

function existingReportState(db) {
  const rows = db.prepare('SELECT code, year, equity_begin FROM financial_reports').all();
  const yearsByCode = new Map();
  const begins = new Map();
  for (const row of rows) {
    if (!yearsByCode.has(row.code)) yearsByCode.set(row.code, new Set());
    yearsByCode.get(row.code).add(Number(row.year));
    begins.set(`${row.code}|${Number(row.year)}`, row.equity_begin);
  }
  return { yearsByCode, begins };
}

/** 从已落库的全部年报重建缺失字段清单，保证增量同步后缺失统计仍覆盖全市场。 */
function rebuildFinancialGaps(db, batchId) {
  const rows = db.prepare('SELECT code, year, missing_fields FROM financial_reports').all();
  const minYear = new Map();
  for (const row of rows) {
    const year = Number(row.year);
    if (!minYear.has(row.code) || year < minYear.get(row.code)) minYear.set(row.code, year);
  }
  const gaps = [];
  for (const row of rows) {
    const fields = row.missing_fields ? JSON.parse(row.missing_fields) : [];
    for (const field of fields) {
      // 最早一期仅作为下一期期初净资产的基期，不进入展示窗口
      if (field === 'equityBegin' && Number(row.year) === minYear.get(row.code)) continue;
      gaps.push({
        code: row.code,
        dataset: 'financials',
        field,
        reason: `${row.year} 年年报字段缺失（来源未提供）`,
        batchId,
      });
    }
  }
  db.prepare("DELETE FROM gaps WHERE dataset = 'financials'").run();
  addGaps(db, gaps);
  return gaps.length;
}

/**
 * 年报同步：
 * - full：抓取最近 6 个年报年度；已完整的股票自动跳过，支持断点续跑；
 * - incremental（默认自动判断）：只抓最近 3 个年度，补齐缺失最新年度的股票；
 * - 批量接口按行业报表类型分组，单批 40 只，并发 4–5，失败股票回退单只抓取。
 */
export async function syncFinancials({ db, config = {}, request, logger = console, mode = 'auto', force = false }) {
  const startedAt = nowIso();
  const batchId = makeBatchId('financials');
  createBatch(db, { id: batchId, kind: 'financials', source: 'eastmoney:F10 三大表（批量）', startedAt });
  db.prepare("DELETE FROM gaps WHERE dataset = 'financials'").run();

  const pool = resolvePool(db, config);
  const { yearsByCode, begins } = existingReportState(db);
  const targetYear = targetAnnualYear(db);
  const historyYears = config.historyYears ?? 6;
  const fullDates = Array.from({ length: historyYears }, (_, index) => `${targetYear - historyYears + 1 + index}-12-31`);
  const incrementalDates = [targetYear - 2, targetYear - 1, targetYear].map((year) => `${year}-12-31`);
  const completeCount = pool.filter((item) => (yearsByCode.get(item.code)?.size || 0) >= historyYears).length;
  const resolvedMode = mode === 'auto' ? (completeCount / Math.max(1, pool.length) < 0.5 ? 'full' : 'incremental') : mode;

  const jobs = [];
  let skipped = 0;
  for (const item of pool) {
    const existingYears = yearsByCode.get(item.code)?.size || 0;
    const hasTarget = yearsByCode.get(item.code)?.has(targetYear);
    if (resolvedMode === 'full') {
      const complete =
        !force && fullDates.every((date) => yearsByCode.get(item.code)?.has(Number(date.slice(0, 4))));
      if (complete) {
        skipped += 1;
        continue;
      }
      jobs.push({ item, dates: fullDates });
    } else {
      if (hasTarget && existingYears >= historyYears) {
        skipped += 1;
        continue;
      }
      jobs.push({ item, dates: existingYears < 5 ? fullDates : incrementalDates });
    }
  }

  const grouped = new Map();
  for (const job of jobs) {
    const sector = sectorOf(job.item);
    const key = `${sector}|${job.dates.join(',')}`;
    if (!grouped.has(key)) grouped.set(key, { sector, dates: job.dates, stocks: [] });
    grouped.get(key).stocks.push(job.item);
  }
  const work = [];
  for (const group of grouped.values()) {
    for (const batch of chunk(group.stocks, config.financialBatchSize ?? 40)) {
      work.push({ ...group, stocks: batch });
    }
  }

  const stats = {
    total: jobs.length,
    success: 0,
    failed: 0,
    inserted: 0,
    updated: 0,
  };
  const errors = [];
  const gaps = [];

  await mapLimit(work, config.fetchConcurrency ?? 5, async (job, index) => {
    let rowsByCode = new Map();
    try {
      rowsByCode = await fetchAnnualStatementsBatch(
        { stocks: job.stocks, sector: job.sector, dates: job.dates },
        { request, config },
      );
    } catch (error) {
      errors.push(`财报批次 ${index + 1}：${error.message}`);
      logger.warn?.(`[sync] 财报批次 ${index + 1} 失败：${error.message}`);
    }

    const missing = job.stocks.filter((item) => !rowsByCode.has(item.code)).slice(0, 8);
    for (const item of missing) {
      try {
        const rows = await fetchAnnualStatements(
          { ...item, sector: job.sector },
          { request, config, years: job.dates.length },
        );
        if (rows.length) rowsByCode.set(item.code, rows);
      } catch (error) {
        errors.push(`${item.code} 回退单只失败：${error.message}`);
      }
    }

    const prepared = [];
    for (const item of job.stocks) {
      const rows = rowsByCode.get(item.code);
      if (!rows || !rows.length) {
        stats.failed += 1;
        gaps.push({
          code: item.code,
          dataset: 'financials',
          field: 'annualReport',
          reason: '批量接口未返回年报',
          batchId,
        });
        continue;
      }
      rows.sort((a, b) => a.reportDate.localeCompare(b.reportDate));
      rows.forEach((row, rowIndex) => {
        if (rowIndex === 0 && !row.equityBegin) {
          row.equityBegin = begins.get(`${item.code}|${row.year}`) ?? null;
        } else if (rowIndex > 0) {
          row.equityBegin = rows[rowIndex - 1].equityEnd;
        }
        const missingFields = FINANCIAL_KEY_FIELDS.filter(
          (field) => row[field] === null || row[field] === undefined,
        );
        if (row.grossProfit === null || row.grossProfit === undefined) missingFields.push('grossProfit');
        prepared.push({
          ...row,
          code: item.code,
          source: 'eastmoney:F10',
          batchId,
          fetchedAt: nowIso(),
          missingFields,
          isBaseYear: rowIndex === 0,
        });
      });
      stats.success += 1;
    }

    upsertFinancialReports(db, prepared);
    for (const row of prepared) {
      if (yearsByCode.get(row.code)?.has(row.year)) stats.updated += 1;
      else {
        stats.inserted += 1;
        if (!yearsByCode.has(row.code)) yearsByCode.set(row.code, new Set());
        yearsByCode.get(row.code).add(row.year);
      }
      for (const field of row.missingFields) {
        if (row.isBaseYear && field === 'equityBegin') continue;
        gaps.push({
          code: row.code,
          dataset: 'financials',
          field,
          reason: `${row.year} 年年报字段缺失（来源未提供）`,
          batchId,
        });
      }
    }
  });

  addGaps(db, gaps);
  rebuildFinancialGaps(db, batchId);
  setSyncState(db, 'financials:lastMode', resolvedMode);
  setSyncState(db, 'financials:targetYear', String(targetYear));
  logger.log?.(
    `[sync] 年报 ${resolvedMode}：目标 ${jobs.length} 只，跳过已完成 ${skipped} 只，批次 ${work.length} 个`,
  );
  return finish(db, 'financials', batchId, startedAt, stats, errors, {
    mode: resolvedMode,
    targetYear,
    dates: resolvedMode === 'full' ? fullDates : incrementalDates,
    skipped,
    batches: work.length,
  });
}

/** 新闻：小时级增量，按 id INSERT OR IGNORE 去重。 */
export async function syncNews({ db, config = {}, request, logger = console, pages = 3 } = {}) {
  const startedAt = nowIso();
  const batchId = makeBatchId('news');
  createBatch(db, { id: batchId, kind: 'news', source: 'sina:roll', startedAt });
  const stats = { total: 0, success: 0, failed: 0, inserted: 0, updated: 0 };
  const errors = [];
  try {
    const items = await fetchSinaNews({ request, config, pages });
    stats.total = items.length;
    stats.inserted = insertNews(db, items.map((item) => ({ ...item, batchId })));
    stats.success = items.length;
  } catch (error) {
    errors.push(`新闻：${error.message}`);
    logger.error?.(`[sync] 新闻同步失败：${error.message}`);
  }
  return finish(db, 'news', batchId, startedAt, stats, errors);
}

/** 业绩预告与公告：全市场日级增量，首次回看 14/30 天。 */
export async function syncDisclosures(
  { db, pool, config = {}, request, logger = console, mode = 'incremental' } = {},
) {
  const startedAt = nowIso();
  const batchId = makeBatchId('disclosures');
  createBatch(db, {
    id: batchId,
    kind: 'disclosures',
    source: 'eastmoney:np-anotice + RPT_PUBLIC_OP_NEWPREDICT',
    startedAt,
  });
  const stats = { total: 0, success: 0, failed: 0, inserted: 0, updated: 0 };
  const errors = [];
  const fullMarket = config.universeMode !== 'sample';
  const codes = fullMarket ? [] : (pool || resolvePool(db, config)).map((item) => item.code);
  const lastSuccess = db.prepare("SELECT value FROM sync_state WHERE key = 'disclosures:lastSuccess'").get();
  const since =
    mode === 'full' || !lastSuccess
      ? null
      : new Date(new Date(lastSuccess.value).getTime() - 2 * 24 * 3600 * 1000).toISOString().slice(0, 10);
  let announcements = [];
  let forecasts = [];
  try {
    announcements = await fetchAnnouncements(codes, {
      request,
      config,
      sinceDays: mode === 'full' || !since ? config.announcementDays ?? 14 : undefined,
      since,
    });
  } catch (error) {
    stats.failed += 1;
    errors.push(`公告：${error.message}`);
    logger.warn?.(`[sync] 公告同步失败：${error.message}`);
  }
  try {
    forecasts = await fetchForecasts(codes, {
      request,
      config,
      sinceDate: since || new Date(Date.now() - (config.forecastDays ?? 30) * 24 * 3600 * 1000).toISOString().slice(0, 10),
    });
  } catch (error) {
    stats.failed += 1;
    errors.push(`业绩预告：${error.message}`);
    logger.warn?.(`[sync] 业绩预告同步失败：${error.message}`);
  }
  const items = [...announcements, ...forecasts].map((item) => ({ ...item, batchId, fetchedAt: nowIso() }));
  const existing = new Set(
    items.length
      ? db
          .prepare(`SELECT id FROM disclosures WHERE id IN (${items.map(() => '?').join(',')})`)
          .all(...items.map((item) => item.id))
          .map((row) => row.id)
      : [],
  );
  upsertDisclosures(db, items);
  stats.total = items.length + stats.failed;
  stats.success = items.length;
  stats.inserted = items.filter((item) => !existing.has(item.id)).length;
  stats.updated = items.filter((item) => existing.has(item.id)).length;
  return finish(db, 'disclosures', batchId, startedAt, stats, errors, {
    mode,
    announcements: announcements.length,
    forecasts: forecasts.length,
  });
}

function roePassCodes(db) {
  const reports = getFinancialReports(db);
  const byCode = new Map();
  for (const row of reports) {
    if (!byCode.has(row.code)) byCode.set(row.code, []);
    byCode.get(row.code).push({
      year: row.year,
      reportType: row.reportType,
      revenue: row.revenue,
      grossProfit: row.grossProfit,
      deductedNetProfit: row.deductedNetProfit,
      equityBegin: row.equityBegin,
      equityEnd: row.equityEnd,
      totalAssets: row.totalAssets,
      totalLiabilities: row.totalLiabilities,
      cash: row.monetaryFunds,
      operatingCashFlow: row.operatingCashFlow,
    });
  }
  const codes = [];
  for (const [code, rows] of byCode.entries()) {
    if (evaluateRoeGate(deriveYears(rows)).passed) codes.push(code);
  }
  return codes;
}

/**
 * MACD 信号：只对通过 ROE 硬门的股票计算（未过硬门者不会进入后续买点判断）。
 * 收盘价序列仅内存使用，落库只保存信号标签与日期。
 */
export async function syncMacd({ db, pool, config = {}, request, logger = console } = {}) {
  const startedAt = nowIso();
  const batchId = makeBatchId('macd');
  createBatch(db, { id: batchId, kind: 'macd', source: 'sina:kline（仅内存计算）', startedAt });
  const stocks = getStocks(db);
  const infoByCode = new Map(stocks.map((row) => [row.code, row]));
  const candidates =
    config.universeMode === 'sample'
      ? pool || resolvePool(db, config)
      : roePassCodes(db).map((code) => infoByCode.get(code)).filter(Boolean);
  const stats = { total: candidates.length, success: 0, failed: 0, inserted: 0, updated: 0 };
  const errors = [];
  const items = [];
  if (config.universeMode !== 'sample') {
    // 全市场只保留当前 ROE 硬门通过者的信号，避免样本期遗留信号干扰统计
    db.prepare('DELETE FROM macd_signals').run();
  }

  await mapLimit(candidates, Math.max(3, (config.fetchConcurrency ?? 5) + 1), async (item) => {
    try {
      const closes = await fetchDailyCloses(item, { request, config });
      const signal = detectMacdSignal(closes, MACD_RULE);
      items.push({
        code: item.code,
        signal: signal.signal,
        label: signal.label,
        signalDate: signal.signalDate,
        crossTradingDaysAgo: signal.crossTradingDaysAgo ?? null,
        params: signal.params,
        rule: signal.rule,
        computedAt: nowIso(),
        status: 'ok',
      });
      stats.success += 1;
    } catch (error) {
      items.push({
        code: item.code,
        signal: 'unknown',
        label: '数据不足，无法判定',
        computedAt: nowIso(),
        status: 'error',
        error: error.message,
      });
      stats.failed += 1;
      errors.push(`${item.code} MACD：${error.message}`);
    }
  });
  upsertMacdSignals(db, items);
  stats.updated = items.length;
  return finish(db, 'macd', batchId, startedAt, stats, errors, { candidates: candidates.length });
}

export async function syncAll({ db, config = {}, request, logger = console, mode = 'auto' } = {}) {
  const results = {};
  results.universe = await syncUniverse({ db, config, request, logger });
  results.industry = await syncIndustries({
    db,
    config,
    request,
    logger,
    mode: mode === 'full' ? 'full' : 'incremental',
  });
  results.financials = await syncFinancials({ db, config, request, logger, mode });
  results.news = await syncNews({ db, config, request, logger });
  results.disclosures = await syncDisclosures({
    db,
    config,
    request,
    logger,
    mode: mode === 'full' ? 'full' : 'incremental',
  });
  results.macd = await syncMacd({ db, config, request, logger });
  return results;
}
