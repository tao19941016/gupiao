import test from 'node:test';
import assert from 'node:assert/strict';
import { computeRoe, deriveYears } from '../server/services/metrics.js';
import { evaluateRoeGate } from '../server/services/roe.js';

function year(year, roe, profit, equityBegin = 1e10, equityEnd = 1e10) {
  return { year, roe, roeValid: true, deductedNetProfit: profit, equityBegin, equityEnd };
}

test('ROE = 扣非归母净利润 ÷ 期初期末平均净资产', () => {
  const result = computeRoe({ deductedNetProfit: 2.4e8, equityBegin: 8e8, equityEnd: 10e8 });
  assert.equal(result.valid, true);
  assert.equal(result.avgEquity, 9e8);
  assert.ok(Math.abs(result.roe - 26.6667) < 0.001);
});

test('负净资产年份无效', () => {
  const result = computeRoe({ deductedNetProfit: 1e8, equityBegin: -1e8, equityEnd: 2e8 });
  assert.equal(result.valid, false);
  assert.equal(result.roe, null);
  assert.match(result.reason, /净资产为负/);
});

test('ROE 硬门：五年均值、单年下限、极差与有效年份全部满足时通过', () => {
  const years = [
    year(2021, 22, 1e8),
    year(2022, 25, 1e8),
    year(2023, 27, 1e8),
    year(2024, 24, 1e8),
    year(2025, 26, 1e8),
  ];
  const gate = evaluateRoeGate(years);
  assert.equal(gate.passed, true);
  assert.ok(Math.abs(gate.average - 24.8) < 1e-9);
  assert.ok(Math.abs(gate.spread - 5) < 1e-9);
  assert.equal(gate.validYearCount, 5);
});

test('ROE 硬门：均值不足 20% 不通过', () => {
  const years = [18, 19, 17, 18, 19].map((roe, index) => year(2021 + index, roe, 1e8));
  const gate = evaluateRoeGate(years);
  assert.equal(gate.passed, false);
  assert.ok(gate.reasons.some((reason) => reason.includes('五年平均')));
});

test('ROE 硬门：单年低于 10% 不通过', () => {
  const years = [25, 26, 9, 24, 27].map((roe, index) => year(2021 + index, roe, 1e8));
  const gate = evaluateRoeGate(years);
  assert.equal(gate.passed, false);
  assert.ok(gate.reasons.some((reason) => reason.includes('低于 10%')));
});

test('ROE 硬门：极差超过 20 个百分点不通过', () => {
  const years = [30, 31, 8, 28, 29].map((roe, index) => year(2021 + index, roe, 1e8));
  const gate = evaluateRoeGate(years);
  assert.equal(gate.passed, false);
  assert.ok(gate.reasons.some((reason) => reason.includes('最高最低差')));
});

test('ROE 硬门：有效年份刚好 3 年可通过，无效年份单独记录', () => {
  const years = [
    year(2023, 25, 1e8),
    year(2024, 26, 1e8),
    year(2025, 27, 1e8),
    { year: 2021, roe: null, roeValid: false, roeReason: '净资产为负或为零，该年份无效' },
    { year: 2022, roe: null, roeValid: false, roeReason: '年报字段缺失（扣非归母净利润或期初/期末净资产）' },
  ];
  const gate = evaluateRoeGate(years);
  assert.equal(gate.passed, true);
  assert.equal(gate.validYearCount, 3);
  assert.equal(gate.invalidYears.length, 2);
});

test('ROE 硬门：有效年份不足 3 年不通过', () => {
  const years = [
    year(2024, 26, 1e8),
    year(2025, 27, 1e8),
    { year: 2021, roe: null, roeValid: false, roeReason: '净资产为负或为零，该年份无效' },
    { year: 2022, roe: null, roeValid: false, roeReason: '年报字段缺失' },
    { year: 2023, roe: null, roeValid: false, roeReason: '年报字段缺失' },
  ];
  const gate = evaluateRoeGate(years);
  assert.equal(gate.passed, false);
  assert.ok(gate.reasons.some((reason) => reason.includes('有效年份')));
});

test('派生指标：负净资产年份不参与 ROE，且其他比率可计算', () => {
  const records = [
    {
      year: 2024,
      revenue: 10e8,
      deductedNetProfit: 1e8,
      equityBegin: 5e8,
      equityEnd: 6e8,
      totalAssets: 12e8,
      totalLiabilities: 6e8,
      cash: 2e8,
      grossProfit: 3e8,
      operatingCashFlow: 1.2e8,
    },
    {
      year: 2025,
      revenue: 11e8,
      deductedNetProfit: 1.2e8,
      equityBegin: -1e8,
      equityEnd: 7e8,
      totalAssets: 13e8,
      totalLiabilities: 6e8,
      cash: 2.2e8,
      grossProfit: 3.3e8,
      operatingCashFlow: 1.4e8,
    },
  ];
  const [first, second] = deriveYears(records);
  assert.equal(first.roeValid, true);
  assert.equal(second.roeValid, false);
  assert.ok(Math.abs(first.netMargin - 10) < 1e-9);
  assert.ok(Math.abs(second.debtRatio - (6 / 13) * 100) < 1e-9);
});
