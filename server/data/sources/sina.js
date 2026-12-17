import { buildUrl, getJson, sleep } from './http.js';

const ROLL_API = 'https://feed.mix.sina.com.cn/api/roll/get';
const KLINE_API = 'https://quotes.sina.cn/cn/api/json_v2.php/CN_MarketDataService.getKLineData';

export const SINA_NEWS_SOURCE = '新浪财经';

function cleanText(value) {
  return String(value || '')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * 抓取新浪财经滚动新闻。只保留标题、摘要、来源、发布时间与外链。
 * 按 oid/docid 生成稳定 id，供数据库去重实现小时级增量。
 */
export async function fetchSinaNews(
  { request = getJson, config = {}, pages = 2, pageSize = 50, now = new Date() } = {},
) {
  const items = [];
  const seen = new Set();
  for (let page = 1; page <= pages; page += 1) {
    const url = buildUrl(ROLL_API, { pageid: 153, lid: 2516, num: pageSize, page });
    const payload = await request(url, { label: `新浪新闻第 ${page} 页` });
    const rows = payload?.result?.data;
    if (!Array.isArray(rows) || rows.length === 0) break;
    for (const row of rows) {
      const title = cleanText(row.title || row.stitle);
      const link = row.url || row.wapurl;
      const published = Number(row.ctime);
      if (!title || !link || !/^https?:\/\//.test(link) || !Number.isFinite(published)) continue;
      const id = `sina-${row.oid || row.docid || published}`;
      if (seen.has(id)) continue;
      seen.add(id);
      items.push({
        id,
        title,
        summary: cleanText(row.intro || row.wapsummary || row.summary || row.stitle || title),
        source: cleanText(row.media_name) || SINA_NEWS_SOURCE,
        publishedAt: new Date(published * 1000).toISOString(),
        ingestedAt: now.toISOString(),
        url: link,
        category: '财经',
      });
    }
    await sleep(config.fetchDelayMs ?? 0);
  }
  return items;
}

/**
 * 抓取日线收盘价，仅在内存中用于计算 MACD 信号。
 * 返回的数组不得落库、不得返回给前端。
 */
export async function fetchDailyCloses(
  { code, exchange },
  { request = getJson, config = {} } = {},
) {
  const prefix = exchange === 'SH' ? 'sh' : exchange === 'BJ' ? 'bj' : 'sz';
  const symbol = `${prefix}${code}`;
  const url = buildUrl(KLINE_API, { symbol, scale: 240, ma: 'no', datalen: 320 });
  const payload = await request(url, {
    label: `${code} 日线`,
    headers: { Referer: 'https://finance.sina.com.cn' },
  });
  if (!Array.isArray(payload)) {
    throw new Error(`${code} 日线返回结构异常`);
  }
  return payload
    .map((row) => ({ date: String(row.day || '').slice(0, 10), close: Number(row.close) }))
    .filter((row) => row.date && Number.isFinite(row.close))
    .sort((a, b) => a.date.localeCompare(b.date));
}
