/**
 * 财务派生指标计算：所有比率均由原始年报字段现算，不在样例数据里直接写死。
 */

function num(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function ratio(numerator, denominator) {
  if (numerator === null || denominator === null || denominator === 0) return null;
  return (numerator / denominator) * 100;
}

/** 计算 ROE（扣非归母净利润 ÷ 期初期末平均净资产），负净资产年份无效 */
export function computeRoe(record) {
  const profit = num(record?.deductedNetProfit);
  const equityBegin = num(record?.equityBegin);
  const equityEnd = num(record?.equityEnd);

  if (profit === null || equityBegin === null || equityEnd === null) {
    return { valid: false, roe: null, avgEquity: null, reason: '年报字段缺失（扣非归母净利润或期初/期末净资产）' };
  }
  if (equityBegin <= 0 || equityEnd <= 0) {
    return { valid: false, roe: null, avgEquity: null, reason: '净资产为负或为零，该年份无效' };
  }
  const avgEquity = (equityBegin + equityEnd) / 2;
  if (avgEquity <= 0) {
    return { valid: false, roe: null, avgEquity: null, reason: '平均净资产非正，该年份无效' };
  }
  return { valid: true, roe: (profit / avgEquity) * 100, avgEquity, reason: null };
}

/**
 * 将一条原始年报记录转换为展示/计算用指标。
 * @param {object} record 原始年报记录
 * @param {object|null} prevRecord 上一年度原始记录（用于平均总资产）
 */
export function deriveYearMetrics(record, prevRecord) {
  const revenue = num(record?.revenue);
  const profit = num(record?.deductedNetProfit);
  const totalAssets = num(record?.totalAssets);
  const totalLiabilities = num(record?.totalLiabilities);
  const cash = num(record?.cash);
  const grossProfit = num(record?.grossProfit);
  const operatingCashFlow = num(record?.operatingCashFlow);
  const equityBegin = num(record?.equityBegin);
  const equityEnd = num(record?.equityEnd);
  const prevAssets = num(prevRecord?.totalAssets);

  const roe = computeRoe(record);
  const avgAssets = totalAssets !== null && prevAssets !== null ? (totalAssets + prevAssets) / 2 : totalAssets;

  return {
    year: record?.year ?? null,
    reportType: record?.reportType || '年报',
    deductedNetProfit: profit,
    equityBegin,
    equityEnd,
    avgEquity: roe.avgEquity,
    roe: roe.roe,
    roeValid: roe.valid,
    roeReason: roe.reason,
    revenue,
    grossProfit,
    cash,
    totalAssets,
    totalLiabilities,
    operatingCashFlow,
    avgAssets,
    netMargin: ratio(profit, revenue),
    grossMargin: ratio(grossProfit, revenue),
    cashRatio: ratio(cash, totalAssets),
    ocfRatio: ratio(operatingCashFlow, revenue),
    assetTurnover: avgAssets && revenue !== null ? revenue / avgAssets : null,
    debtRatio: ratio(totalLiabilities, totalAssets),
  };
}

/** 按年份升序派生全部年度指标 */
export function deriveYears(rawYears = []) {
  const sorted = [...rawYears].sort((a, b) => a.year - b.year);
  return sorted.map((record, index) => deriveYearMetrics(record, index > 0 ? sorted[index - 1] : null));
}
