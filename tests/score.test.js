import test from 'node:test';
import assert from 'node:assert/strict';
import { percentileRank, scoreIndustry } from '../server/services/score.js';
import { SCORE_WEIGHTS } from '../server/config/rules.js';

test('TEAM-W1 权重合计 100%', () => {
  const total = SCORE_WEIGHTS.reduce((sum, item) => sum + item.weight, 0);
  assert.equal(total, 100);
  const roe = SCORE_WEIGHTS.find((item) => item.key === 'roe');
  assert.equal(roe.weight, 35);
});

test('行业内百分位计算与方向', () => {
  const values = [10, 20, 30];
  assert.equal(percentileRank(20, values, 'higher'), 50);
  assert.equal(percentileRank(30, values, 'higher'), (2 + 0.5) / 3 * 100);
  assert.equal(percentileRank(20, values, 'lower'), 50);
  assert.equal(percentileRank(null, values, 'higher'), null);
});

test('评分按行业内百分位加权，缺失指标按 0 分', () => {
  const makeStock = (code, roe, netMargin) => ({
    code,
    name: code,
    roeGate: { average: roe },
    latestMetrics: { netMargin, grossMargin: 30, cashRatio: 20, ocfRatio: 10, assetTurnover: 1, debtRatio: 40 },
  });
  const result = scoreIndustry([makeStock('001', 20, 10), makeStock('002', 30, 20)]);
  const first = result.find((stock) => stock.code === '001');
  assert.equal(first.score.components.length, SCORE_WEIGHTS.length);
  assert.ok(first.score.total > 0 && first.score.total < 100);
  const roeComponent = first.score.components.find((item) => item.key === 'roe');
  assert.equal(roeComponent.percentile, 25);
  assert.equal(roeComponent.points, 35 * 0.25);
});
