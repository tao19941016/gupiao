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

export const config = {
  env: process.env.NODE_ENV || 'development',
  host: process.env.HOST || '0.0.0.0',
  port: intEnv('PORT', 3000),
  dataProvider: process.env.DATA_PROVIDER || 'seed',
  seedDir: process.env.SEED_DIR
    ? path.resolve(ROOT_DIR, process.env.SEED_DIR)
    : path.join(ROOT_DIR, 'data/seed'),
  /** 小时级刷新周期（分钟）；设为 0 关闭定时校验 */
  refreshIntervalMinutes: intEnv('REFRESH_INTERVAL_MINUTES', 60),
  adminToken: process.env.ADMIN_TOKEN || '',
  demoMode: true,
};
