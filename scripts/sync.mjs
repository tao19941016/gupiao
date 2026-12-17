import { config } from '../server/config/index.js';
import { openDatabase } from '../server/data/db.js';
import { STOCK_POOL } from '../server/config/pool.js';
import { syncAll, syncDisclosures, syncFinancials, syncIndustries, syncMacd, syncNews } from '../server/data/sync.js';

/**
 * 手动同步命令：
 *   npm run sync:all
 *   npm run sync:news
 *   npm run sync:financials
 *   npm run sync:disclosures
 *   npm run sync:industry
 *   npm run sync:macd
 * 退出码非 0 表示至少一个数据集完全失败，便于 cron / 监控告警。
 */
const kind = process.argv[2] || 'all';
const db = openDatabase(config.dbPath);
const ctx = { db, pool: STOCK_POOL, config, logger: console };
const handlers = {
  all: syncAll,
  news: syncNews,
  financials: syncFinancials,
  disclosures: syncDisclosures,
  industry: syncIndustries,
  macd: syncMacd,
};

const handler = handlers[kind];
if (!handler) {
  console.error(`未知同步类型：${kind}，可用：${Object.keys(handlers).join(', ')}`);
  process.exit(2);
}

const startedAt = Date.now();
console.log(`[sync] 开始 ${kind}，数据库：${config.dbPath}，股票池：${STOCK_POOL.length} 只`);
const results = kind === 'all' ? await handler(ctx) : { [kind]: await handler(ctx) };
console.log(`[sync] 完成 ${kind}，耗时 ${((Date.now() - startedAt) / 1000).toFixed(1)}s`);
console.log(JSON.stringify(results, null, 2));

const statuses = Object.values(results).map((item) => item.status);
process.exitCode = statuses.includes('failed') ? 1 : 0;
