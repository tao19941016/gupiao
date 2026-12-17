import { MACD_RULE } from '../config/rules.js';

function ema(values, period) {
  const k = 2 / (period + 1);
  const out = [];
  let prev = values[0];
  values.forEach((value, index) => {
    prev = index === 0 ? value : value * k + prev * (1 - k);
    out.push(prev);
  });
  return out;
}

/**
 * 标准 MACD(12,26,9)：DIF = EMA12 - EMA26，DEA = EMA9(DIF)，柱 = 2 × (DIF - DEA)。
 * 该函数只在服务端内部使用，返回值不进入任何接口。
 */
export function computeMacd(series, params = MACD_RULE) {
  const closes = series.map((point) => point.close);
  const emaFast = ema(closes, params.fast);
  const emaSlow = ema(closes, params.slow);
  const dif = closes.map((_, i) => emaFast[i] - emaSlow[i]);
  const dea = ema(dif, params.signal);
  const hist = dif.map((value, i) => 2 * (value - dea[i]));
  return { dif, dea, hist };
}

/**
 * 只输出规则信号，不输出任何行情数值。
 * @param {Array<{date:string, close:number}>} series 仅服务端持有
 */
export function detectMacdSignal(series, params = MACD_RULE) {
  const meta = {
    params: { fast: params.fast, slow: params.slow, signal: params.signal, windows: params.windows },
    rule: params.buySignal,
  };
  if (!Array.isArray(series) || series.length < params.slow + params.signal) {
    return { signal: 'unknown', label: '数据不足，无法判定', signalDate: null, ...meta };
  }

  const { dif, dea } = computeMacd(series, params);
  const lastIndex = series.length - 1;
  const lastDif = dif[lastIndex];
  const lastDea = dea[lastIndex];

  let crossIndex = null;
  for (let i = lastIndex; i > 0 && i >= lastIndex - params.windows; i -= 1) {
    if (dif[i - 1] <= dea[i - 1] && dif[i] > dea[i]) {
      crossIndex = i;
      break;
    }
  }

  if (crossIndex !== null && dif[crossIndex] > 0) {
    return {
      signal: 'buy',
      label: '零轴上方金叉（规则买点）',
      signalDate: series[crossIndex].date,
      crossTradingDaysAgo: lastIndex - crossIndex,
      ...meta,
    };
  }
  if (lastDif > lastDea) {
    return {
      signal: 'hold',
      label: crossIndex !== null ? '多头（金叉在零轴下方，不构成买点）' : '多头，但近期无金叉',
      signalDate: null,
      ...meta,
    };
  }
  return { signal: 'wait', label: '无买入信号（DIF 未上穿 DEA）', signalDate: null, ...meta };
}
