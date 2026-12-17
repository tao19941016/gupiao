import { nowIso } from './db.js';
import {
  addGaps,
  createBatch,
  finishBatch,
  getStocks,
  insertNews,
  setSyncState,
  upsertDisclosures,
  upsertFinancialReports,
  upsertMacdSignals,
  upsertStock,
} from './repository.js';
import { fetchAnnualStatements, fetchAnnouncements, fetchForecasts, fetchIndustry, sectorOf } from './sources/eastmoney.js';
import { fetchDailyCloses, fetchSinaNews } from './sources/sina.js';
import { listedBoardOf } from '../config/pool.js';
import { detectMacdSignal } from '../services/macd.js';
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

function statusOf({ success, total }) {
  if (total === 0) return 'failed';
  if (success === total) return 'success';
  return success > 0 ? 'partial' : 'failed';
}

function finish(db, kind, batchId, startedAt, stats, errors) {
  const status = statusOf(stats);
  finishBatch(db, batchId, {
    status,
    finishedAt: nowIso(),
    total: stats.total,
    success: stats.success,
    failed: stats.failed,
    inserted: stats.inserted,
    updated: stats.updated,
    error: errors.length ? errors.slice(0, 8).join(' | ') : null,
    detail: { startedAt, errors: errors.slice(0, 20) },
  });
  setSyncState(db, `${kind}:lastRun`, nowIso());
  if (status !== 'failed') setSyncState(db, `${kind}:lastSuccess`, nowIso());
  setSyncState(db, `${kind}:status`, status);
  return { batchId, status, ...stats, errors };
}

/**
 * 申万行业分类：逐只抓取东方财富 F10 行业层级首段。
 * 分类缺失写入 gaps，不推断行业。
 */
export async function syncIndustries({ db, pool, config = {}, request, logger = console }) {
  const startedAt = nowIso();
  const batchId = makeBatchId('industry');
  createBatch(db, { id: batchId, kind: 'industry', source: 'eastmoney:F10 ORGINFO', startedAt });
  db.prepare("DELETE FROM gaps WHERE dataset = 'industry'").run();
  const stats = { total: pool.length, success: 0, failed: 0, inserted: 0, updated: 0 };
  const errors = [];
  const gaps = [];

  for (const item of pool) {
    try {
      const industry = await fetchIndustry(item, { request, config });
      const name = item.name || industry.name || item.code;
      upsertStock(db, {
        code: item.code,
        name,
        exchange: item.exchange,
        listedBoard: listedBoardOf(item.code, item.exchange),
        swL1: industry.swL1,
        swL2: industry.swL2,
        swL3: industry.swL3,
        industrySource: industry.raw ? 'eastmoney:RPT_F10_BASIC_ORGINFO.BOARD_NAME_LEVEL' : null,
        industryVerifiedAt: nowIso(),
      });
      stats.success += 1;
      stats.updated += 1;
      if (!industry.swL1) {
        gaps.push({
          code: item.code,
          dataset: 'industry',
          field: 'swL1',
          reason: 'BOARD_NAME_LEVEL 为空，无法取得申万一级行业',
          batchId,
        });
      }
    } catch (error) {
      stats.failed += 1;
      errors.push(`${item.code} 行业分类：${error.message}`);
      logger.warn?.(`[sync] ${item.code} 行业分类失败：${error.message}`);
      gaps.push({ code: item.code, dataset: 'industry', field: 'swL1', reason: error.message, batchId });
    }
  }
  addGaps(db, gaps);
  return finish(db, 'industry', batchId, startedAt, stats, errors);
}

/**
 * 年报三大表：利润表、资产负债表、现金流量表。
 * 期初归母净资产 = 同源上一年度期末归母净资产；字段缺失记为 null 并写入 gaps。
 */
export async function syncFinancials({ db, pool, config = {}, request, logger = console }) {
  const startedAt = nowIso();
  const batchId = makeBatchId('financials');
  createBatch(db, { id: batchId, kind: 'financials', source: 'eastmoney:F10 GINCOME/GBALANCE/GCASHFLOW', startedAt });
  db.prepare("DELETE FROM gaps WHERE dataset = 'financials'").run();
  const stats = { total: pool.length, success: 0, failed: 0, inserted: 0, updated: 0 };
  const errors = [];
  const gaps = [];
  const years = config.historyYears ?? 6;
  const existing = new Set(
    db.prepare('SELECT code, year FROM financial_reports').all().map((row) => `${row.code}-${row.year}`),
  );
  const stockInfo = new Map(getStocks(db).map((row) => [row.code, row]));

  for (const item of pool) {
    try {
      const sector = sectorOf(stockInfo.get(item.code) || {});
      const rows = await fetchAnnualStatements({ ...item, sector }, { request, config, years });
      if (!rows.length) throw new Error('未返回任何年报记录');
      for (let index = 0; index < rows.length; index += 1) {
        rows[index].equityBegin = index > 0 ? rows[index - 1].equityEnd : null;
      }
      const prepared = rows.map((row, index) => {
        const missingFields = FINANCIAL_KEY_FIELDS.filter((field) => row[field] === null || row[field] === undefined);
        if (row.grossProfit === null || row.grossProfit === undefined) missingFields.push('grossProfit');
        return {
          ...row,
          code: item.code,
          source: 'eastmoney:F10',
          batchId,
          fetchedAt: nowIso(),
          missingFields,
          // 最早一期只作为下一期“期初净资产”的基期，不进入展示窗口，不计缺失
          isBaseYear: index === 0,
        };
      });
      upsertFinancialReports(db, prepared);
      for (const row of prepared) {
        if (existing.has(`${item.code}-${row.year}`)) stats.updated += 1;
        else stats.inserted += 1;
        for (const field of row.missingFields) {
          if (row.isBaseYear && field === 'equityBegin') continue;
          gaps.push({
            code: item.code,
            dataset: 'financials',
            field,
            reason: `${row.year} 年年报字段缺失（来源未提供）`,
            batchId,
          });
        }
      }
      stats.success += 1;
    } catch (error) {
      stats.failed += 1;
      errors.push(`${item.code} 年报：${error.message}`);
      logger.warn?.(`[sync] ${item.code} 年报同步失败：${error.message}`);
      gaps.push({ code: item.code, dataset: 'financials', field: 'annualReport', reason: error.message, batchId });
    }
  }
  addGaps(db, gaps);
  return finish(db, 'financials', batchId, startedAt, stats, errors);
}

/** 新闻：小时级增量，按 id INSERT OR IGNORE 去重。 */
export async function syncNews({ db, config = {}, request, logger = console, pages = 2 } = {}) {
  const startedAt = nowIso();
  const batchId = makeBatchId('news');
  createBatch(db, { id: batchId, kind: 'news', source: 'sina:roll', startedAt });
  const stats = { total: 0, success: 0, failed: 0, inserted: 0, updated: 0 };
  const errors = [];
  try {
    const items = await fetchSinaNews({ request, config, pages });
    stats.total = items.length;
    const withBatch = items.map((item) => ({ ...item, batchId }));
    stats.inserted = insertNews(db, withBatch);
    stats.success = items.length;
  } catch (error) {
    errors.push(`新闻：${error.message}`);
    logger.error?.(`[sync] 新闻同步失败：${error.message}`);
  }
  return finish(db, 'news', batchId, startedAt, stats, errors);
}

/** 业绩预告与公告：日级增量。 */
export async function syncDisclosures({ db, pool, config = {}, request, logger = console } = {}) {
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
  const codes = pool.map((item) => item.code);
  let announcements = [];
  let forecasts = [];
  try {
    announcements = await fetchAnnouncements(codes, { request, config });
  } catch (error) {
    stats.failed += 1;
    errors.push(`公告：${error.message}`);
    logger.warn?.(`[sync] 公告同步失败：${error.message}`);
  }
  try {
    forecasts = await fetchForecasts(codes, { request, config });
  } catch (error) {
    stats.failed += 1;
    errors.push(`业绩预告：${error.message}`);
    logger.warn?.(`[sync] 业绩预告同步失败：${error.message}`);
  }
  const items = [...announcements, ...forecasts].map((item) => ({
    ...item,
    batchId,
    fetchedAt: nowIso(),
  }));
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
  stats.success = announcements.length + forecasts.length;
  stats.inserted = items.filter((item) => !existing.has(item.id)).length;
  stats.updated = items.filter((item) => existing.has(item.id)).length;
  return finish(db, 'disclosures', batchId, startedAt, stats, errors);
}

/**
 * MACD 信号：日线收盘价只在内存中使用，落库仅保存信号标签与日期。
 */
export async function syncMacd({ db, pool, config = {}, request, logger = console } = {}) {
  const startedAt = nowIso();
  const batchId = makeBatchId('macd');
  createBatch(db, { id: batchId, kind: 'macd', source: 'sina:kline（仅内存计算）', startedAt });
  const stats = { total: pool.length, success: 0, failed: 0, inserted: 0, updated: 0 };
  const errors = [];
  const items = [];

  for (const item of pool) {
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
      logger.warn?.(`[sync] ${item.code} MACD 失败：${error.message}`);
    }
  }
  upsertMacdSignals(db, items);
  stats.updated = items.length;
  return finish(db, 'macd', batchId, startedAt, stats, errors);
}

export async function syncAll({ db, pool, config = {}, request, logger = console } = {}) {
  const results = {};
  results.industry = await syncIndustries({ db, pool, config, request, logger });
  results.financials = await syncFinancials({ db, pool, config, request, logger });
  results.news = await syncNews({ db, config, request, logger });
  results.disclosures = await syncDisclosures({ db, pool, config, request, logger });
  results.macd = await syncMacd({ db, pool, config, request, logger });
  return results;
}
