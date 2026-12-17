import { nowIso } from './db.js';

function toNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const num = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(num) ? num : null;
}

function toInt(value, fallback = 0) {
  const num = toNumber(value);
  return num === null ? fallback : Math.trunc(num);
}

function json(value) {
  return value === null || value === undefined ? null : JSON.stringify(value);
}

export function upsertStock(db, stock) {
  db.prepare(
    `INSERT INTO stocks (code, name, exchange, listed_board, sw_l1, sw_l2, sw_l3, industry_source, industry_verified_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(code) DO UPDATE SET
       name = excluded.name,
       exchange = excluded.exchange,
       listed_board = excluded.listed_board,
       sw_l1 = excluded.sw_l1,
       sw_l2 = excluded.sw_l2,
       sw_l3 = excluded.sw_l3,
       industry_source = excluded.industry_source,
       industry_verified_at = excluded.industry_verified_at,
       updated_at = excluded.updated_at`,
  ).run(
    stock.code,
    stock.name ?? null,
    stock.exchange ?? null,
    stock.listedBoard ?? null,
    stock.swL1 ?? null,
    stock.swL2 ?? null,
    stock.swL3 ?? null,
    stock.industrySource ?? null,
    stock.industryVerifiedAt ?? null,
    stock.updatedAt ?? nowIso(),
  );
}

/** 全市场列表同步：只更新名称/交易所/板块，不覆盖已抓取的行业分类。 */
export function upsertUniverseStock(db, stock) {
  db.prepare(
    `INSERT INTO stocks (code, name, exchange, listed_board, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(code) DO UPDATE SET
       name = excluded.name,
       exchange = excluded.exchange,
       listed_board = excluded.listed_board,
       updated_at = excluded.updated_at`,
  ).run(stock.code, stock.name ?? null, stock.exchange ?? null, stock.listedBoard ?? null, stock.updatedAt ?? nowIso());
}

export function getStocks(db) {
  return db
    .prepare('SELECT * FROM stocks ORDER BY code')
    .all()
    .map((row) => ({
      code: row.code,
      name: row.name,
      exchange: row.exchange,
      listedBoard: row.listed_board,
      swL1: row.sw_l1,
      swL2: row.sw_l2,
      swL3: row.sw_l3,
      industrySource: row.industry_source,
      industryVerifiedAt: row.industry_verified_at,
      updatedAt: row.updated_at,
    }));
}

export function transaction(db, fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function upsertFinancialReports(db, rows) {
  const statement = db.prepare(
    `INSERT INTO financial_reports
      (code, year, report_date, report_type, revenue, operate_cost, gross_profit, parent_net_profit,
       deducted_net_profit, equity_begin, equity_end, total_assets, total_liabilities, monetary_funds,
       operating_cash_flow, source, batch_id, fetched_at, missing_fields)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(code, year) DO UPDATE SET
       report_date = excluded.report_date,
       report_type = excluded.report_type,
       revenue = excluded.revenue,
       operate_cost = excluded.operate_cost,
       gross_profit = excluded.gross_profit,
       parent_net_profit = excluded.parent_net_profit,
       deducted_net_profit = excluded.deducted_net_profit,
       equity_begin = COALESCE(excluded.equity_begin, financial_reports.equity_begin),
       equity_end = excluded.equity_end,
       total_assets = excluded.total_assets,
       total_liabilities = excluded.total_liabilities,
       monetary_funds = excluded.monetary_funds,
       operating_cash_flow = excluded.operating_cash_flow,
       source = excluded.source,
       batch_id = excluded.batch_id,
       fetched_at = excluded.fetched_at,
       missing_fields = excluded.missing_fields`,
  );
  transaction(db, () => {
    for (const row of rows) {
      statement.run(
        row.code,
        toInt(row.year),
        row.reportDate,
        row.reportType ?? '年报',
        toNumber(row.revenue),
        toNumber(row.operateCost),
        toNumber(row.grossProfit),
        toNumber(row.parentNetProfit),
        toNumber(row.deductedNetProfit),
        toNumber(row.equityBegin),
        toNumber(row.equityEnd),
        toNumber(row.totalAssets),
        toNumber(row.totalLiabilities),
        toNumber(row.monetaryFunds),
        toNumber(row.operatingCashFlow),
        row.source,
        row.batchId ?? null,
        row.fetchedAt ?? nowIso(),
        json(row.missingFields ?? []),
      );
    }
  });
}

export function getFinancialReports(db) {
  return db
    .prepare('SELECT * FROM financial_reports ORDER BY code ASC, year ASC')
    .all()
    .map((row) => ({
      code: row.code,
      year: Number(row.year),
      reportDate: row.report_date,
      reportType: row.report_type,
      revenue: row.revenue,
      operateCost: row.operate_cost,
      grossProfit: row.gross_profit,
      parentNetProfit: row.parent_net_profit,
      deductedNetProfit: row.deducted_net_profit,
      equityBegin: row.equity_begin,
      equityEnd: row.equity_end,
      totalAssets: row.total_assets,
      totalLiabilities: row.total_liabilities,
      monetaryFunds: row.monetary_funds,
      operatingCashFlow: row.operating_cash_flow,
      source: row.source,
      batchId: row.batch_id,
      fetchedAt: row.fetched_at,
      missingFields: row.missing_fields ? JSON.parse(row.missing_fields) : [],
    }));
}

export function insertNews(db, items) {
  const statement = db.prepare(
    `INSERT OR IGNORE INTO news (id, title, summary, source, published_at, ingested_at, url, category, batch_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  let inserted = 0;
  transaction(db, () => {
    for (const item of items) {
      const result = statement.run(
        item.id,
        item.title,
        item.summary ?? '',
        item.source ?? '未知来源',
        item.publishedAt,
        item.ingestedAt,
        item.url,
        item.category ?? '资讯',
        item.batchId ?? null,
      );
      inserted += Number(result.changes || 0);
    }
  });
  return inserted;
}

export function getNews(db, limit = 800) {
  return db
    .prepare('SELECT * FROM news ORDER BY published_at DESC LIMIT ?')
    .all(limit)
    .map((row) => ({
      id: row.id,
      title: row.title,
      summary: row.summary,
      source: row.source,
      publishedAt: row.published_at,
      ingestedAt: row.ingested_at,
      url: row.url,
      category: row.category,
    }));
}

export function countNews(db) {
  return Number(db.prepare('SELECT COUNT(*) AS count FROM news').get().count || 0);
}

export function upsertDisclosures(db, items) {
  const statement = db.prepare(
    `INSERT INTO disclosures
      (id, code, name, kind, notice_type, title, summary, notice_date, report_date, url, source,
       metric, amount_lower, amount_upper, change_lower, change_upper, is_latest, batch_id, fetched_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name,
       notice_type = excluded.notice_type,
       title = excluded.title,
       summary = excluded.summary,
       notice_date = excluded.notice_date,
       report_date = excluded.report_date,
       url = excluded.url,
       metric = excluded.metric,
       amount_lower = excluded.amount_lower,
       amount_upper = excluded.amount_upper,
       change_lower = excluded.change_lower,
       change_upper = excluded.change_upper,
       is_latest = excluded.is_latest,
       batch_id = excluded.batch_id,
       fetched_at = excluded.fetched_at`,
  );
  let changed = 0;
  transaction(db, () => {
    for (const item of items) {
      const result = statement.run(
        item.id,
        item.code ?? null,
        item.name ?? null,
        item.kind,
        item.noticeType ?? null,
        item.title,
        item.summary ?? null,
        item.noticeDate ?? null,
        item.reportDate ?? null,
        item.url ?? null,
        item.source ?? null,
        item.metric ?? null,
        toNumber(item.amountLower),
        toNumber(item.amountUpper),
        toNumber(item.changeLower),
        toNumber(item.changeUpper),
        item.isLatest === true ? 1 : item.isLatest === false ? 0 : null,
        item.batchId ?? null,
        item.fetchedAt ?? nowIso(),
      );
      changed += Number(result.changes || 0);
    }
  });
  return changed;
}

export function getDisclosures(db, limit = 400) {
  return db
    .prepare('SELECT * FROM disclosures ORDER BY notice_date DESC LIMIT ?')
    .all(limit)
    .map((row) => ({
      id: row.id,
      code: row.code,
      name: row.name,
      kind: row.kind,
      noticeType: row.notice_type,
      title: row.title,
      summary: row.summary,
      noticeDate: row.notice_date,
      reportDate: row.report_date,
      url: row.url,
      source: row.source,
      metric: row.metric,
      amountLower: row.amount_lower,
      amountUpper: row.amount_upper,
      changeLower: row.change_lower,
      changeUpper: row.change_upper,
      isLatest: row.is_latest === 1,
      fetchedAt: row.fetched_at,
    }));
}

export function countDisclosures(db) {
  const rows = db.prepare('SELECT kind, COUNT(*) AS count FROM disclosures GROUP BY kind').all();
  return Object.fromEntries(rows.map((row) => [row.kind, Number(row.count)]));
}

export function createBatch(db, { id, kind, source, startedAt }) {
  db.prepare(
    `INSERT INTO batches (id, kind, source, status, started_at) VALUES (?, ?, ?, 'running', ?)`,
  ).run(id, kind, source ?? null, startedAt ?? nowIso());
  return id;
}

export function finishBatch(db, id, result) {
  db.prepare(
    `UPDATE batches SET status = ?, finished_at = ?, total = ?, success = ?, failed = ?,
       inserted = ?, updated = ?, error = ?, detail = ? WHERE id = ?`,
  ).run(
    result.status,
    result.finishedAt ?? nowIso(),
    toInt(result.total),
    toInt(result.success),
    toInt(result.failed),
    toInt(result.inserted),
    toInt(result.updated),
    result.error ?? null,
    json(result.detail ?? null),
    id,
  );
}

export function listBatches(db, limit = 12) {
  return db
    .prepare('SELECT * FROM batches ORDER BY started_at DESC LIMIT ?')
    .all(limit)
    .map((row) => ({
      id: row.id,
      kind: row.kind,
      source: row.source,
      status: row.status,
      startedAt: row.started_at,
      finishedAt: row.finished_at,
      total: Number(row.total || 0),
      success: Number(row.success || 0),
      failed: Number(row.failed || 0),
      inserted: Number(row.inserted || 0),
      updated: Number(row.updated || 0),
      error: row.error,
      detail: row.detail ? JSON.parse(row.detail) : null,
    }));
}

export function latestBatchesByKind(db) {
  const rows = db
    .prepare(
      `SELECT b.* FROM batches b
       JOIN (SELECT kind, MAX(started_at) AS latest FROM batches GROUP BY kind) t
         ON t.kind = b.kind AND t.latest = b.started_at
       ORDER BY b.kind`,
    )
    .all();
  return rows.map((row) => ({
    id: row.id,
    kind: row.kind,
    source: row.source,
    status: row.status,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    total: Number(row.total || 0),
    success: Number(row.success || 0),
    failed: Number(row.failed || 0),
    inserted: Number(row.inserted || 0),
    updated: Number(row.updated || 0),
    error: row.error,
  }));
}

export function addGaps(db, gaps) {
  if (!gaps.length) return;
  const statement = db.prepare(
    'INSERT INTO gaps (code, dataset, field, reason, batch_id, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  );
  transaction(db, () => {
    for (const gap of gaps) {
      statement.run(
        gap.code ?? null,
        gap.dataset,
        gap.field ?? null,
        gap.reason ?? null,
        gap.batchId ?? null,
        gap.createdAt ?? nowIso(),
      );
    }
  });
}

export function gapSummary(db) {
  const rows = db
    .prepare(
      `SELECT dataset, field, COUNT(*) AS count, MAX(created_at) AS last_at
       FROM gaps GROUP BY dataset, field ORDER BY count DESC`,
    )
    .all();
  return rows.map((row) => ({
    dataset: row.dataset,
    field: row.field,
    count: Number(row.count),
    lastAt: row.last_at,
  }));
}

export function setSyncState(db, key, value) {
  db.prepare(
    `INSERT INTO sync_state (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
  ).run(key, String(value), nowIso());
}

export function getSyncState(db, key) {
  const row = db.prepare('SELECT value, updated_at FROM sync_state WHERE key = ?').get(key);
  return row ? { value: row.value, updatedAt: row.updated_at } : null;
}

export function getAllSyncState(db) {
  return Object.fromEntries(
    db
      .prepare('SELECT key, value, updated_at FROM sync_state')
      .all()
      .map((row) => [row.key, { value: row.value, updatedAt: row.updated_at }]),
  );
}

export function upsertMacdSignals(db, items) {
  const statement = db.prepare(
    `INSERT INTO macd_signals
      (code, signal, label, signal_date, cross_trading_days_ago, params, rule, computed_at, status, error)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(code) DO UPDATE SET
       signal = excluded.signal,
       label = excluded.label,
       signal_date = excluded.signal_date,
       cross_trading_days_ago = excluded.cross_trading_days_ago,
       params = excluded.params,
       rule = excluded.rule,
       computed_at = excluded.computed_at,
       status = excluded.status,
       error = excluded.error`,
  );
  transaction(db, () => {
    for (const item of items) {
      statement.run(
        item.code,
        item.signal,
        item.label ?? null,
        item.signalDate ?? null,
        item.crossTradingDaysAgo === undefined || item.crossTradingDaysAgo === null
          ? null
          : toInt(item.crossTradingDaysAgo),
        json(item.params ?? null),
        item.rule ?? null,
        item.computedAt ?? nowIso(),
        item.status ?? 'ok',
        item.error ?? null,
      );
    }
  });
}

export function getMacdSignals(db) {
  return db
    .prepare('SELECT * FROM macd_signals')
    .all()
    .map((row) => ({
      code: row.code,
      signal: row.signal,
      label: row.label,
      signalDate: row.signal_date,
      crossTradingDaysAgo: row.cross_trading_days_ago === null ? null : Number(row.cross_trading_days_ago),
      params: row.params ? JSON.parse(row.params) : null,
      rule: row.rule,
      computedAt: row.computed_at,
      status: row.status,
      error: row.error,
    }));
}

/** 覆盖率统计：按数据集给出条数、年度覆盖与关键字段缺失情况。 */
export function coverage(db, pool, { incompleteOnly = false, perStockLimit = 50 } = {}) {
  const poolSet = new Set(pool.map((item) => item.code));
  const reports = getFinancialReports(db).filter((row) => poolSet.has(row.code));
  const stockRows = getStocks(db).filter((row) => poolSet.has(row.code));
  const byCode = new Map();
  for (const report of reports) {
    if (!byCode.has(report.code)) byCode.set(report.code, []);
    byCode.get(report.code).push(report);
  }
  const keyFields = ['revenue', 'deductedNetProfit', 'equityBegin', 'equityEnd', 'totalAssets', 'totalLiabilities'];
  const perStock = pool.map((item) => {
    const years = (byCode.get(item.code) || []).sort((a, b) => a.year - b.year);
    const latest = years[years.length - 1] || null;
    const window = years.slice(-5);
    const completeYears = window.filter((row) =>
      ['deductedNetProfit', 'equityBegin', 'equityEnd'].every((field) => row[field] !== null),
    ).length;
    return {
      code: item.code,
      name: item.name,
      industry: stockRows.find((row) => row.code === item.code)?.swL1 ?? null,
      years: years.length,
      yearRange: years.length ? `${years[0].year}-${latest.year}` : '—',
      latestYear: latest?.year ?? null,
      completeYears,
      missingFields: latest?.missingFields ?? keyFields,
    };
  });

  const withReports = perStock.filter((row) => row.years > 0).length;
  const withFiveYears = perStock.filter((row) => row.completeYears >= 5).length;
  const incomplete = perStock.filter((row) => row.years === 0 || row.completeYears < 5);
  const news = db
    .prepare('SELECT COUNT(*) AS count, MIN(published_at) AS first, MAX(published_at) AS last FROM news')
    .get();
  const poolCodes = new Set(pool.map((item) => item.code));
  const poolDisclosures = getDisclosures(db, 100000).filter((item) => poolCodes.has(item.code));
  const disclosures = {
    announcement: poolDisclosures.filter((item) => item.kind === 'announcement').length,
    forecast: poolDisclosures.filter((item) => item.kind === 'forecast').length,
  };
  const macdCounts = new Map();
  for (const row of getMacdSignals(db).filter((item) => poolSet.has(item.code))) {
    macdCounts.set(row.status, (macdCounts.get(row.status) || 0) + 1);
  }
  const macd = [...macdCounts.entries()];
  const industryCounts = new Map();
  for (const row of stockRows) {
    if (!row.swL1) continue;
    industryCounts.set(row.swL1, (industryCounts.get(row.swL1) || 0) + 1);
  }
  const industries = [...industryCounts.entries()]
    .map(([industry, count]) => ({ industry, count }))
    .sort((a, b) => b.count - a.count);

  return {
    generatedAt: nowIso(),
    poolSize: pool.length,
    stocksWithIndustry: stockRows.filter((row) => row.swL1).length,
    stocksWithReports: withReports,
    stocksWithFiveCompleteYears: withFiveYears,
    incompleteCount: incomplete.length,
    completeCount: withFiveYears,
    reports: reports.length,
    perStock: incompleteOnly ? incomplete.slice(0, perStockLimit) : perStock,
    news: {
      count: Number(news.count || 0),
      firstPublishedAt: news.first,
      lastPublishedAt: news.last,
    },
    disclosures,
    macd: Object.fromEntries(macd),
    industries,
  };
}
