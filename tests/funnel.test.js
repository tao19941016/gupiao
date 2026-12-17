import test from 'node:test';
import assert from 'node:assert/strict';
import { createProvider } from '../server/data/providers/index.js';
import { buildSnapshot } from '../server/data/store.js';
import { config } from '../server/config/index.js';
import { findForbiddenFields } from '../server/lib/sanitize.js';
import { QUOTA_RULE } from '../server/config/rules.js';

const provider = createProvider('seed', config);
const snapshot = buildSnapshot(await provider.fetchSnapshot(), provider.describe());

test('股票池按申万一级行业完整分组，行业顺序固定', () => {
  const groups = snapshot.recommendations.groups;
  assert.deepEqual(groups.map((group) => group.industry), snapshot.batch.industries);
  const total = groups.reduce((sum, group) => sum + group.universe, 0);
  assert.equal(total, snapshot.stocks.length);
});

test('行业名额 = 行业内全部 A 股 × 10% 向下取整', () => {
  for (const group of snapshot.recommendations.groups) {
    assert.equal(group.quota, Math.floor(group.universe * QUOTA_RULE.topRatio));
    assert.ok(group.picks.length <= group.quota);
  }
});

test('漏斗各级人数单调不增，且淘汰数与人数差一致', () => {
  for (const group of snapshot.recommendations.groups) {
    let previous = group.universe;
    for (const stage of group.stages) {
      assert.ok(stage.count <= previous, `${group.industry} ${stage.label} 人数不应增加`);
      assert.equal(stage.removed, previous - stage.count);
      previous = stage.count;
    }
    assert.equal(group.stages[0].count, group.universe);
    assert.equal(group.stages[group.stages.length - 1].count, group.picks.length);
  }
});

test('每个推荐标的都满足 ROE / 名额 / 复核 / MACD 全部条件', () => {
  for (const group of snapshot.recommendations.groups) {
    for (const pick of group.picks) {
      assert.equal(pick.roeGate.passed, true);
      assert.equal(pick.funnel.inQuota, true);
      assert.equal(pick.recheck.passed, true);
      assert.equal(pick.macd.signal, 'buy');
      assert.equal(pick.funnel.recommended, true);
      assert.equal(pick.funnel.failureReasons.length, 0);
    }
  }
});

test('推荐只在本行业内排序，不跨行业全局排序', () => {
  for (const group of snapshot.recommendations.groups) {
    const totals = group.picks.map((pick) => pick.score.total);
    const sorted = [...totals].sort((a, b) => b - a);
    assert.deepEqual(totals, sorted);
    for (const pick of group.picks) {
      assert.equal(pick.industry, group.industry);
    }
  }
});

test('未通过硬门的股票带有可追溯失败原因', () => {
  const failed = snapshot.recommendations.groups
    .flatMap((group) => group.members)
    .filter((stock) => !stock.roeGate.passed);
  assert.ok(failed.length > 0);
  for (const stock of failed.slice(0, 10)) {
    assert.ok(stock.roeGate.reasons.length > 0);
    assert.ok(stock.funnel.failureReasons.length > 0);
  }
});

test('快照与推荐结果不包含任何行情字段', () => {
  assert.deepEqual(findForbiddenFields(snapshot), []);
});

test('MACD 只保留信号标签，不含数值序列', () => {
  const macd = snapshot.stocks[0].macd;
  assert.ok(['buy', 'hold', 'wait', 'unknown'].includes(macd.signal));
  assert.equal(macd.dif, undefined);
  assert.equal(macd.dea, undefined);
  assert.equal(macd.series, undefined);
  assert.deepEqual(findForbiddenFields(macd), []);
});
