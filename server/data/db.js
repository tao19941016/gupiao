import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS stocks (
  code TEXT PRIMARY KEY,
  name TEXT,
  exchange TEXT,
  listed_board TEXT,
  sw_l1 TEXT,
  sw_l2 TEXT,
  sw_l3 TEXT,
  industry_source TEXT,
  industry_verified_at TEXT,
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS financial_reports (
  code TEXT NOT NULL,
  year INTEGER NOT NULL,
  report_date TEXT NOT NULL,
  report_type TEXT,
  revenue REAL,
  operate_cost REAL,
  gross_profit REAL,
  parent_net_profit REAL,
  deducted_net_profit REAL,
  equity_begin REAL,
  equity_end REAL,
  total_assets REAL,
  total_liabilities REAL,
  monetary_funds REAL,
  operating_cash_flow REAL,
  source TEXT NOT NULL,
  batch_id TEXT,
  fetched_at TEXT,
  missing_fields TEXT,
  PRIMARY KEY (code, year)
);

CREATE TABLE IF NOT EXISTS news (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  summary TEXT,
  source TEXT,
  published_at TEXT,
  ingested_at TEXT,
  url TEXT,
  category TEXT,
  batch_id TEXT
);
CREATE INDEX IF NOT EXISTS idx_news_published ON news (published_at DESC);

CREATE TABLE IF NOT EXISTS disclosures (
  id TEXT PRIMARY KEY,
  code TEXT,
  name TEXT,
  kind TEXT NOT NULL,
  notice_type TEXT,
  title TEXT NOT NULL,
  summary TEXT,
  notice_date TEXT,
  report_date TEXT,
  url TEXT,
  source TEXT,
  metric TEXT,
  amount_lower REAL,
  amount_upper REAL,
  change_lower REAL,
  change_upper REAL,
  is_latest INTEGER,
  batch_id TEXT,
  fetched_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_disclosures_notice ON disclosures (notice_date DESC);

CREATE TABLE IF NOT EXISTS batches (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  source TEXT,
  status TEXT NOT NULL,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  total INTEGER DEFAULT 0,
  success INTEGER DEFAULT 0,
  failed INTEGER DEFAULT 0,
  inserted INTEGER DEFAULT 0,
  updated INTEGER DEFAULT 0,
  error TEXT,
  detail TEXT
);

CREATE TABLE IF NOT EXISTS gaps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT,
  dataset TEXT NOT NULL,
  field TEXT,
  reason TEXT,
  batch_id TEXT,
  created_at TEXT
);

CREATE TABLE IF NOT EXISTS sync_state (
  key TEXT PRIMARY KEY,
  value TEXT,
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS macd_signals (
  code TEXT PRIMARY KEY,
  signal TEXT NOT NULL,
  label TEXT,
  signal_date TEXT,
  cross_trading_days_ago INTEGER,
  params TEXT,
  rule TEXT,
  computed_at TEXT,
  status TEXT,
  error TEXT
);
`;

const cache = new Map();

/**
 * 打开（并初始化）SQLite 数据库。
 * Node 22 的 node:sqlite 无需额外依赖，适合单机部署与手工同步脚本。
 */
export function openDatabase(filePath) {
  if (filePath !== ':memory:' && cache.has(filePath)) return cache.get(filePath);
  if (filePath !== ':memory:') fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const db = new DatabaseSync(filePath);
  db.exec(SCHEMA);
  if (filePath !== ':memory:') cache.set(filePath, db);
  return db;
}

export function closeDatabase(db) {
  if (!db) return;
  for (const [key, value] of cache.entries()) {
    if (value === db) cache.delete(key);
  }
  db.close();
}

export function nowIso() {
  return new Date().toISOString();
}
