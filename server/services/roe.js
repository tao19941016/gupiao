import { ROE_RULE } from '../config/rules.js';

export function formatPct(value) {
  return typeof value === 'number' && Number.isFinite(value) ? `${value.toFixed(1)}%` : '—';
}

/**
 * ROE 硬门评估。
 * @param {Array} years 派生后的年度指标（升序）
 * @param {object} options
 */
export function evaluateRoeGate(years, options = {}) {
  const rule = { ...ROE_RULE, ...options };
  const window = years.slice(-rule.historyYears);
  const valid = window.filter((y) => y.roeValid && typeof y.roe === 'number');
  const invalid = window.filter((y) => !y.roeValid);

  const values = valid.map((y) => y.roe);
  const average = values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : null;
  const highest = values.length ? Math.max(...values) : null;
  const lowest = values.length ? Math.min(...values) : null;
  const spread = highest !== null && lowest !== null ? highest - lowest : null;

  const lowYears = valid.filter((y) => y.roe < rule.minEachValidYear);
  const checks = [
    {
      key: 'validYears',
      label: `有效年份 ≥ ${rule.minValidYears} 年`,
      passed: valid.length >= rule.minValidYears,
      detail: `有效 ${valid.length} 年 / 考察 ${window.length} 年`,
    },
    {
      key: 'average',
      label: `五年平均 ROE ≥ ${rule.minAverage}%`,
      passed: average !== null && average >= rule.minAverage,
      detail: average === null ? '无可计算年份' : `实际 ${average.toFixed(2)}%`,
    },
    {
      key: 'eachYear',
      label: `每个有效年份 ROE ≥ ${rule.minEachValidYear}%`,
      passed: valid.length > 0 && lowYears.length === 0,
      detail: lowYears.length
        ? `${lowYears.map((y) => `${y.year} 年 ${y.roe.toFixed(1)}%`).join('、')} 低于下限`
        : '全部有效年份达标',
    },
    {
      key: 'spread',
      label: `最高与最低差 ≤ ${rule.maxSpread} 个百分点`,
      passed: valid.length >= 2 && spread !== null && spread <= rule.maxSpread,
      detail: valid.length < 2 ? '有效年份不足 2 年，无法计算极差' : `实际极差 ${spread.toFixed(2)} 个百分点`,
    },
  ];

  const reasons = [];
  if (checks[0].passed === false) reasons.push(`有效年份仅 ${valid.length} 年，少于 ${rule.minValidYears} 年`);
  if (checks[1].passed === false) {
    reasons.push(average === null ? '无有效年份，无法计算五年平均 ROE' : `五年平均 ROE ${average.toFixed(2)}%，低于 ${rule.minAverage}%`);
  }
  if (checks[2].passed === false && lowYears.length) {
    reasons.push(`${lowYears.map((y) => y.year).join('、')} 年 ROE 低于 ${rule.minEachValidYear}%`);
  }
  if (checks[3].passed === false && spread !== null) {
    reasons.push(`最高最低差 ${spread.toFixed(2)} 个百分点，超过 ${rule.maxSpread} 个百分点`);
  }
  return {
    passed: reasons.length === 0,
    average,
    highest,
    lowest,
    spread,
    validYearCount: valid.length,
    invalidYears: invalid.map((y) => ({ year: y.year, reason: y.roeReason })),
    checks,
    reasons,
    note: invalid.length ? '无效年份不参与均值、极差与有效年数统计；有效年数达到下限时，无效年份本身不直接导致不通过。' : '',
    windowYears: window.map((y) => y.year),
  };
}
