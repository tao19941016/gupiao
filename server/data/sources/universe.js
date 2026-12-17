import { buildUrl, getJson, sleep } from './http.js';
import { listedBoardOf } from '../../config/pool.js';

const HS_A_API =
  'https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/Market_Center.getHQNodeData';

/**
 * 全市场 A 股列表（沪深北）。
 * 新浪行情接口会返回价格字段，这里只映射代码/名称/交易所，价格字段在解析时即丢弃，
 * 不写日志、不落库、不进入快照。
 */
export async function fetchAStockList({ request = getJson, config = {}, maxPages = 90 } = {}) {
  const stocks = [];
  const seen = new Set();
  for (let page = 1; page <= maxPages; page += 1) {
    const url = buildUrl(HS_A_API, { page, num: 100, sort: 'symbol', asc: 1, node: 'hs_a' });
    const rows = await request(url, {
      label: `A 股列表第 ${page} 页`,
      headers: { Referer: 'https://finance.sina.com.cn' },
    });
    if (!Array.isArray(rows) || rows.length === 0) break;
    for (const row of rows) {
      const code = String(row.code || '').trim();
      const symbol = String(row.symbol || '').trim();
      const name = String(row.name || '').trim();
      if (!/^\d{6}$/.test(code) || !name || seen.has(code)) continue;
      const exchange = symbol.startsWith('bj') ? 'BJ' : symbol.startsWith('sz') ? 'SZ' : 'SH';
      seen.add(code);
      stocks.push({ code, name, exchange, listedBoard: listedBoardOf(code, exchange) });
    }
    if (rows.length < 100) break;
    await sleep(config.fetchDelayMs ?? 0);
  }
  return stocks;
}
