import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase, closeDatabase } from '../server/data/db.js';
import {
  insertNews,
  upsertDisclosures,
  upsertFinancialReports,
  upsertMacdSignals,
  upsertStock,
  coverage,
} from '../server/data/repository.js';
import { createPublicProvider } from '../server/data/providers/public.js';
import { buildSnapshot } from '../server/data/store.js';
import { findForbiddenFields } from '../server/lib/sanitize.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gupiao-public-'));
const dbPath = path.join(dir, 'test.db');
const db = openDatabase(dbPath);

const pool = Array.from({ length: 12 }, (_, index) => ({
  code: `6000${String(index + 1).padStart(2, '0')}`,
  name: `样本${index + 1}`,
  exchange: 'SH',
}));
const extraUniverse = Array.from({ length: 8 }, (_, index) => ({
  code: `6001${String(index + 1).padStart(2, '0')}`,
  name: `无年报${index + 1}`,
  exchange: 'SH',
}));
const target = pool[0];

for (const item of [...pool, ...extraUniverse]) {
  upsertStock(db, {
    code: item.code,
    name: item.name,
    exchange: item.exchange,
    listedBoard: '上交所主板',
    swL1: '食品饮料',
    swL2: '白酒Ⅱ',
    swL3: '白酒Ⅲ',
    industrySource: 'test',
    industryVerifiedAt: new Date().toISOString(),
  });
}

const isTarget = (code) => code === target.code;
const reports = [];
for (const item of pool) {
  for (let year = 2021; year <= 2025; year += 1) {
    reports.push({
      code: item.code,
      year,
      reportDate: `${year}-12-31`,
      reportType: '年报',
      revenue: 100e8,
      operateCost: isTarget(item.code) ? 40e8 : 70e8,
      grossProfit: isTarget(item.code) ? 60e8 : 30e8,
      parentNetProfit: isTarget(item.code) ? 25e8 : 15e8,
      deductedNetProfit: isTarget(item.code) ? 25e8 : 15e8,
      equityBegin: 100e8,
      equityEnd: 100e8,
      totalAssets: 200e8,
      totalLiabilities: isTarget(item.code) ? 40e8 : 120e8,
      monetaryFunds: isTarget(item.code) ? 60e8 : 20e8,
      operatingCashFlow: isTarget(item.code) ? 25e8 : 10e8,
      source: 'test',
      batchId: 'test-batch',
      fetchedAt: new Date().toISOString(),
      missingFields: [],
    });
  }
}
upsertFinancialReports(db, reports);

insertNews(db, [
  {
    id: 'news-1',
    title: '测试新闻标题一',
    summary: '摘要一',
    source: '测试来源',
    publishedAt: '2026-12-17T01:00:00.000Z',
    ingestedAt: '2026-12-17T01:05:00.000Z',
    url: 'https://example.com/news-1',
    category: '财经',
    batchId: 'test-batch',
  },
  {
    id: 'news-2',
    title: '测试新闻标题二',
    summary: '摘要二',
    source: '测试来源',
    publishedAt: '2026-12-17T02:00:00.000Z',
    ingestedAt: '2026-12-17T02:05:00.000Z',
    url: 'https://example.com/news-2',
    category: '财经',
    batchId: 'test-batch',
  },
]);

upsertDisclosures(db, [
  {
    id: 'ann-1',
    code: target.code,
    name: target.name,
    kind: 'announcement',
    noticeType: '业绩公告',
    title: '样本1 年报公告',
    noticeDate: '2026-12-10',
    url: 'https://example.com/ann-1',
    source: 'test',
    isLatest: true,
  },
  {
    id: 'forecast-1',
    code: target.code,
    name: target.name,
    kind: 'forecast',
    noticeType: '预增',
    title: '样本1 业绩预告：预增',
    summary: '预计净利润增长',
    noticeDate: '2026-12-11',
    reportDate: '2026-12-31',
    source: 'test',
    metric: '净利润',
    amountLower: 1e8,
    amountUpper: 2e8,
    isLatest: true,
  },
  {
    id: 'ann-other',
    code: '999999',
    name: '池外股票',
    kind: 'announcement',
    noticeType: '公告',
    title: '池外股票公告',
    noticeDate: '2026-12-12',
    url: 'https://example.com/ann-other',
    source: 'test',
    isLatest: true,
  },
]);

upsertMacdSignals(
  db,
  pool.map((item) => ({
    code: item.code,
    signal: isTarget(item.code) ? 'buy' : 'wait',
    label: isTarget(item.code) ? '零轴上方金叉（规则买点）' : '无买入信号',
    signalDate: isTarget(item.code) ? '2026-12-15' : null,
    crossTradingDaysAgo: isTarget(item.code) ? 2 : null,
    params: { fast: 12, slow: 26, signal: 9, windows: 10 },
    rule: 'test',
    status: 'ok',
  })),
);

const provider = createPublicProvider({ dbPath, pool, logger: { log() {} }, universeMode: 'full' });
const snapshot = buildSnapshot(await provider.fetchSnapshot(), provider.describe());

test.after(() => {
  closeDatabase(db);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('public provider 只输出有年报股票，但名额分母包含无年报股票', () => {
  assert.equal(snapshot.stocks.length, pool.length);
  assert.equal(snapshot.batch.counts.pool, pool.length + extraUniverse.length);
  assert.equal(snapshot.batch.counts.stocks, pool.length);
  assert.equal(snapshot.batch.counts.annualReports, pool.length * 5);
  assert.equal(snapshot.batch.counts.news, 2);
  assert.equal(snapshot.batch.counts.announcements, 1);
  assert.equal(snapshot.batch.counts.forecasts, 1);
  assert.equal(snapshot.disclosures.length, 2);
  assert.ok(snapshot.disclosures.every((item) => item.code === target.code));
  assert.equal(snapshot.batch.dataModeLabel, '真实公开数据（全市场）');
});

test('真实数据口径：ROE = 扣非归母净利润 ÷ 期初期末平均净资产', () => {
  const stock = snapshot.stocks.find((item) => item.code === target.code);
  assert.equal(stock.years.length, 5);
  assert.equal(stock.years[0].roe, 25);
  assert.equal(stock.years[0].avgEquity, 100e8);
  assert.equal(stock.roeGate.passed, true);
  assert.equal(stock.roeGate.validYearCount, 5);
  assert.equal(stock.macd.signal, 'buy');
  const failed = snapshot.stocks.find((item) => item.code !== target.code);
  assert.equal(failed.roeGate.passed, false);
});

test('行业名额按全行业 A 股计算，含无年报股票', () => {
  const group = snapshot.recommendations.groups.find((item) => item.industry === '食品饮料');
  assert.equal(group.universe, pool.length + extraUniverse.length);
  assert.equal(group.coverage, pool.length);
  assert.equal(group.quota, 2);
  assert.equal(group.roePassCount, 1);
  assert.equal(group.pickCount, 1);
  assert.equal(group.picks[0].code, target.code);
  assert.equal(group.stages[0].count, pool.length + extraUniverse.length);
  assert.equal(group.stages[1].count, 1);
  assert.equal(group.stages[group.stages.length - 1].count, 1);
});

test('快照、公告与新闻均不含行情字段', () => {
  assert.deepEqual(findForbiddenFields(snapshot), []);
  for (const item of snapshot.news) {
    assert.equal(item.close, undefined);
    assert.equal(item.volume, undefined);
  }
});

test('覆盖率统计能反映年报与完整年度', () => {
  const report = coverage(db, [...pool, ...extraUniverse]);
  assert.equal(report.poolSize, pool.length + extraUniverse.length);
  assert.equal(report.reports, pool.length * 5);
  assert.equal(report.stocksWithReports, pool.length);
  assert.equal(report.stocksWithFiveCompleteYears, pool.length);
  assert.equal(report.incompleteCount, extraUniverse.length);
  assert.equal(report.disclosures.announcement, 1);
  assert.equal(report.disclosures.forecast, 1);
});
