import { FORBIDDEN_FIELD_PATTERNS } from '../config/rules.js';

const EXTRA_FORBIDDEN = /^(dif|dea|hist|series|prices?|quotes?|kline|candles?|macdSeries)$/i;

export function isForbiddenField(key) {
  return EXTRA_FORBIDDEN.test(key) || FORBIDDEN_FIELD_PATTERNS.some((pattern) => pattern.test(key));
}

/**
 * 出口脱敏：递归移除行情/价格类字段，作为最后一道防线。
 * 正常情况下数据层就不产生这些字段，这里防止后续接入时误带出。
 */
export function stripForbiddenFields(value) {
  if (Array.isArray(value)) return value.map(stripForbiddenFields);
  if (value && typeof value === 'object') {
    const output = {};
    for (const [key, item] of Object.entries(value)) {
      if (isForbiddenField(key)) continue;
      output[key] = stripForbiddenFields(item);
    }
    return output;
  }
  return value;
}

export function findForbiddenFields(value, path = '$', hits = []) {
  if (Array.isArray(value)) {
    value.forEach((item, index) => findForbiddenFields(item, `${path}[${index}]`, hits));
    return hits;
  }
  if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      if (isForbiddenField(key)) hits.push(`${path}.${key}`);
      findForbiddenFields(item, `${path}.${key}`, hits);
    }
  }
  return hits;
}
