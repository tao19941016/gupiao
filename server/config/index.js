import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '../..');

function intEnv(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) ? value : fallback;
}

function boolEnv(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  return !['0', 'false', 'no', 'off'].includes(String(raw).toLowerCase());
}

export const config = {
  env: process.env.NODE_ENV || 'development',
  host: process.env.HOST || '0.0.0.0',
  port: intEnv('PORT', 3000),
  /** full = 全市场 A 股；sample = 仅使用 config/pool.js 的 50 只样本 */
  universeMode: process.env.UNIVERSE_MODE || 'full',
  /** public = 真实公开数据（SQLite 落库）；seed = 第一阶段样例数据 */
  dataProvider: process.env.DATA_PROVIDER || 'public',
  seedDir: process.env.SEED_DIR
    ? path.resolve(ROOT_DIR, process.env.SEED_DIR)
    : path.join(ROOT_DIR, 'data/seed'),
  dbPath: process.env.DB_PATH ? path.resolve(ROOT_DIR, process.env.DB_PATH) : path.join(ROOT_DIR, 'data/app.db'),
  /** 快照重读周期（分钟）；设为 0 关闭定时重读 */
  refreshIntervalMinutes: intEnv('REFRESH_INTERVAL_MINUTES', 60),
  /** 服务内是否启用新闻/财报定时同步任务 */
  syncJobsEnabled: boolEnv('SYNC_JOBS_ENABLED', true),
  /** 新闻定时任务间隔（分钟） */
  newsIntervalMinutes: intEnv('NEWS_INTERVAL_MINUTES', 60),
  /** 财报/公告定时任务间隔（分钟） */
  dailyIntervalMinutes: intEnv('DAILY_INTERVAL_MINUTES', 24 * 60),
  /** 采集限速：每次请求之间的等待毫秒数 */
  fetchDelayMs: intEnv('FETCH_DELAY_MS', 120),
  fetchTimeoutMs: intEnv('FETCH_TIMEOUT_MS', 20000),
  fetchRetries: intEnv('FETCH_RETRIES', 3),
  /** 批量抓取并发数与批量大小 */
  fetchConcurrency: intEnv('FETCH_CONCURRENCY', 5),
  financialBatchSize: intEnv('FINANCIAL_BATCH_SIZE', 40),
  industryBatchSize: intEnv('INDUSTRY_BATCH_SIZE', 50),
  /** 抓取最近多少个年报年度（含期初所需的上一期） */
  historyYears: intEnv('HISTORY_YEARS', 6),
  /** 首次同步公告/预告的回看天数 */
  announcementDays: intEnv('ANNOUNCEMENT_DAYS', 14),
  forecastDays: intEnv('FORECAST_DAYS', 30),
  adminToken: process.env.ADMIN_TOKEN || '',
};
