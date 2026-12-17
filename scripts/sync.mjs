import { config } from '../server/config/index.js';
import { openDatabase } from '../server/data/db.js';
import { resolvePool, syncAll, syncDisclosures, syncFinancials, syncIndustries, syncMacd, syncNews, syncUniverse } from '../server/data/sync.js';

/**
 * 手动同步命令：
 *   npm run sync:all                 # 自动判断全量/增量
 *   npm run sync:all -- --mode=full  # 强制全量（首次全市场建议）
 *   npm run sync:financials -- --mode=incremental
 *   npm run sync:news / sync:disclosures / sync:industry / sync:macd / sync:universe
 * 退出码非 0 表示至少一个数据集完全失败，便于 cron / 监控告警。
 */
const args = process.argv.slice(2);
const kind = args.find((item) => !item.startsWith('-')) || 'all';
const modeArg = args.find((item) => item.startsWith('--mode='))?.split('=')[1];
const mode = ['full', 'incremental', 'auto'].includes(modeArg) ? modeArg : 'auto';
const force = args.includes('--force');

const db = openDatabase(config.dbPath);
const pool = resolvePool(db, config);
const ctx = { db, pool, config, logger: console, mode, force };

const handlers = {
  all: syncAll,
  universe: syncUniverse,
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
console.log(
  `[sync] 开始 ${kind}（mode=${mode}${force ? ', force' : ''}），数据库：${config.dbPath}，股票池：${pool.length} 只`,
);
const results = kind === 'all' ? await handler(ctx) : { [kind]: await handler(ctx) };
console.log(`[sync] 完成 ${kind}，总耗时 ${((Date.now() - startedAt) / 1000).toFixed(1)}s`);
for (const [key, value] of Object.entries(results)) {
  console.log(
    `  ${key}: ${value.status}｜total ${value.total}｜success ${value.success}｜failed ${value.failed}｜inserted ${value.inserted}｜updated ${value.updated}｜${(value.durationMs / 1000).toFixed(1)}s`,
  );
}

const statuses = Object.values(results).map((item) => item.status);
process.exitCode = statuses.includes('failed') ? 1 : 0;
