import { openDatabase } from '../data/db.js';
import { getSyncState } from '../data/repository.js';
import { resolvePool, syncDisclosures, syncFinancials, syncIndustries, syncMacd, syncNews } from '../data/sync.js';

const DAILY_KINDS = [
  ['industry', syncIndustries],
  ['financials', syncFinancials],
  ['disclosures', syncDisclosures],
  ['macd', syncMacd],
];

function isDue(db, kind, intervalMs) {
  const state = getSyncState(db, `${kind}:lastSuccess`);
  if (!state) return true;
  const last = new Date(state.value).getTime();
  return !Number.isFinite(last) || Date.now() - last >= intervalMs;
}

/**
 * 服务内定时同步：新闻每小时，财报/行业/公告/MACD 每日。
 * 全部为增量模式：行业只补未分类股票，财报只补缺失最新年度的股票，公告只抓最近变更。
 * 失败只记录批次与日志，沿用上次成功快照。
 */
export function startSyncScheduler({ store, config, logger = console, db }) {
  if (!config.syncJobsEnabled) return { stop() {}, runNow: async () => {} };
  const database = db || openDatabase(config.dbPath);
  let running = false;

  const run = async (trigger = 'scheduled') => {
    if (running) return;
    running = true;
    let changed = false;
    const pool = resolvePool(database, config);
    try {
      const newsInterval = Math.max(1, config.newsIntervalMinutes) * 60 * 1000;
      const dailyInterval = Math.max(1, config.dailyIntervalMinutes) * 60 * 1000;

      if (isDue(database, 'news', newsInterval)) {
        logger.log?.(`[scheduler] ${trigger} 新闻同步开始`);
        try {
          await syncNews({ db: database, config, logger });
          changed = true;
          logger.log?.('[scheduler] 新闻同步完成');
        } catch (error) {
          logger.error?.(`[scheduler] 新闻同步失败：${error.message}`);
        }
      }

      const dailyDue = DAILY_KINDS.some(([kind]) => isDue(database, kind, dailyInterval));
      if (dailyDue) {
        for (const [kind, handler] of DAILY_KINDS) {
          if (!isDue(database, kind, dailyInterval)) continue;
          logger.log?.(`[scheduler] ${trigger} ${kind} 同步开始`);
          try {
            await handler({
              db: database,
              pool,
              config,
              logger,
              mode: kind === 'financials' ? 'auto' : 'incremental',
            });
            changed = true;
            logger.log?.(`[scheduler] ${kind} 同步完成`);
          } catch (error) {
            logger.error?.(`[scheduler] ${kind} 同步失败：${error.message}`);
          }
        }
      }

      if (changed) {
        await store.refresh(`${trigger}-sync`);
        logger.log?.('[scheduler] 快照已重建');
      }
    } catch (error) {
      logger.error?.(`[scheduler] 定时任务异常：${error.message}`);
    } finally {
      running = false;
    }
  };

  const first = setTimeout(() => run('startup'), 3000);
  first.unref?.();
  const timer = setInterval(() => run('scheduled'), 5 * 60 * 1000);
  timer.unref?.();

  return {
    stop() {
      clearTimeout(first);
      clearInterval(timer);
    },
    runNow: run,
  };
}
