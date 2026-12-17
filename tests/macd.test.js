import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { computeMacd, detectMacdSignal } from '../server/services/macd.js';
import { MACD_RULE } from '../server/config/rules.js';

const seedDir = path.resolve('data/seed');
const seriesMap = JSON.parse(fs.readFileSync(path.join(seedDir, 'macd-series.json'), 'utf8'));
const stocks = JSON.parse(fs.readFileSync(path.join(seedDir, 'stocks.json'), 'utf8'));

test('MACD 计算输出与序列等长', () => {
  const series = seriesMap[stocks[0].code];
  const { dif, dea, hist } = computeMacd(series);
  assert.equal(dif.length, series.length);
  assert.equal(dea.length, series.length);
  assert.equal(hist.length, series.length);
});

test('MACD 参数为 12/26/9', () => {
  assert.equal(MACD_RULE.fast, 12);
  assert.equal(MACD_RULE.slow, 26);
  assert.equal(MACD_RULE.signal, 9);
  assert.equal(MACD_RULE.windows, 10);
});

test('买点必须是最近 10 个交易日内的零轴上方金叉', () => {
  const buyCode = Object.keys(seriesMap).find((code) => detectMacdSignal(seriesMap[code]).signal === 'buy');
  assert.ok(buyCode, '样例数据中应当存在买点样本');
  const result = detectMacdSignal(seriesMap[buyCode]);
  assert.equal(result.signal, 'buy');
  assert.ok(result.crossTradingDaysAgo >= 0 && result.crossTradingDaysAgo <= 9);
  assert.ok(result.signalDate);
  assert.equal(result.dif, undefined);
  assert.equal(result.dea, undefined);
});

test('数据不足时返回 unknown，不抛异常', () => {
  const result = detectMacdSignal([]);
  assert.equal(result.signal, 'unknown');
  assert.equal(result.signalDate, null);
});
