import { NEWS_FIELDS } from '../config/rules.js';

/** 新闻字段白名单：只输出标题/摘要/来源/发布与入库时间/外链，不含正文 */
export function pickNewsFields(item) {
  const output = {};
  for (const field of NEWS_FIELDS) output[field] = item[field] ?? null;
  return output;
}

export function filterNews(news, { q = '', source = '', range = 'all', limit, referenceTime } = {}) {
  const keyword = q.trim().toLowerCase();
  const reference = referenceTime ? new Date(referenceTime) : null;
  const windows = { '24h': 24, '7d': 24 * 7, '30d': 24 * 30 };

  let items = news.filter((item) => {
    if (keyword && !`${item.title}${item.summary}${item.source}`.toLowerCase().includes(keyword)) return false;
    if (source && item.source !== source) return false;
    if (range !== 'all' && windows[range] && reference) {
      const hours = (reference.getTime() - new Date(item.publishedAt).getTime()) / 3600000;
      if (hours > windows[range]) return false;
    }
    return true;
  });
  items = items
    .slice()
    .sort((a, b) => new Date(b.publishedAt) - new Date(a.publishedAt))
    .map(pickNewsFields);
  if (limit && Number.isFinite(limit)) items = items.slice(0, limit);
  return items;
}

export function newsReferenceTime(news) {
  const times = news.map((item) => new Date(item.ingestedAt).getTime()).filter(Number.isFinite);
  return times.length ? new Date(Math.max(...times)).toISOString() : new Date().toISOString();
}
