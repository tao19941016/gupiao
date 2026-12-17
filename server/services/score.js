import { SCORE_WEIGHTS } from '../config/rules.js';

/**
 * 行业内百分位（0~100）。分母为该行业全部 A 股（样例池内该行业所有股票），
 * 使用 (小于该值数量 + 0.5 × 等于该值数量) / 样本数，避免并列时偏置。
 */
export function percentileRank(value, values, direction = 'higher') {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const valid = values.filter((v) => typeof v === 'number' && Number.isFinite(v));
  if (!valid.length) return null;
  const less = valid.filter((v) => v < value).length;
  const equal = valid.filter((v) => v === value).length;
  const pct = ((less + equal / 2) / valid.length) * 100;
  return direction === 'lower' ? 100 - pct : pct;
}

export function metricValueOf(stock, key) {
  if (key === 'roe') return stock.roeGate?.average ?? null;
  return stock.latestMetrics?.[key] ?? null;
}

/**
 * 计算某行业全部股票的 TEAM-W1 得分。
 * @param {Array} stocks 该行业全部股票（已派生指标与 ROE 硬门结果）
 */
export function scoreIndustry(stocks) {
  const pools = {};
  for (const weight of SCORE_WEIGHTS) {
    pools[weight.key] = stocks
      .map((stock) => metricValueOf(stock, weight.key))
      .filter((v) => typeof v === 'number' && Number.isFinite(v));
  }

  return stocks.map((stock) => {
    const components = SCORE_WEIGHTS.map((weight) => {
      const value = metricValueOf(stock, weight.key);
      const pct = percentileRank(value, pools[weight.key], weight.direction);
      return {
        key: weight.key,
        label: weight.label,
        weight: weight.weight,
        unit: weight.unit,
        describe: weight.describe,
        value,
        percentile: pct,
        points: pct === null ? 0 : (pct * weight.weight) / 100,
        missing: pct === null,
      };
    });
    const total = components.reduce((sum, item) => sum + item.points, 0);
    return {
      ...stock,
      score: {
        rule: 'TEAM-W1',
        total,
        components,
        missingMetrics: components.filter((c) => c.missing).map((c) => c.label),
        note: '各项指标按所属申万一级行业内百分位折算 0~100 分后加权；缺失指标该项按 0 分计入，权重不重新分配。',
      },
    };
  });
}

export function scoreMaxTotal() {
  return SCORE_WEIGHTS.reduce((sum, item) => sum + item.weight, 0);
}
