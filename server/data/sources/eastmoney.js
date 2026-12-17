import { buildUrl, getJson, sleep } from './http.js';

const SECURITIES = 'https://datacenter.eastmoney.com/securities/api/data/v1/get';
const QUOTE_DATACENTER = 'https://datacenter-web.eastmoney.com/api/data/v1/get';
const ANNOUNCEMENT = 'https://np-anotice-stock.eastmoney.com/api/security/ann';

const SOURCE_NAME = '东方财富公开接口';

/**
 * 东方财富 F10 对通用/银行/保险/证券使用不同的报表名与字段，
 * 这里按行业选择报表，字段缺失保留 null，不用其他口径替代。
 */
const SECTOR_STATEMENTS = {
  general: {
    income: {
      report: 'RPT_F10_FINANCE_GINCOME',
      columns:
        'SECUCODE,REPORT_DATE,REPORT_TYPE,TOTAL_OPERATE_INCOME,OPERATE_COST,PARENT_NETPROFIT,DEDUCT_PARENT_NETPROFIT',
      revenue: ['TOTAL_OPERATE_INCOME'],
      cost: ['OPERATE_COST'],
    },
    balance: {
      report: 'RPT_F10_FINANCE_GBALANCE',
      columns: 'SECUCODE,REPORT_DATE,REPORT_TYPE,TOTAL_ASSETS,TOTAL_LIABILITIES,TOTAL_PARENT_EQUITY,MONETARYFUNDS',
      cash: ['MONETARYFUNDS'],
    },
    cashflow: {
      report: 'RPT_F10_FINANCE_GCASHFLOW',
      columns: 'SECUCODE,REPORT_DATE,REPORT_TYPE,NETCASH_OPERATE',
      ocf: ['NETCASH_OPERATE'],
    },
  },
  bank: {
    income: {
      report: 'RPT_F10_FINANCE_BINCOME',
      columns:
        'SECUCODE,REPORT_DATE,REPORT_TYPE,OPERATE_INCOME,PARENT_NETPROFIT,DEDUCT_PARENT_NETPROFIT',
      revenue: ['OPERATE_INCOME', 'TOTAL_OPERATE_INCOME'],
      cost: ['OPERATE_COST', 'TOTAL_OPERATE_COST'],
    },
    balance: {
      report: 'RPT_F10_FINANCE_BBALANCE',
      columns:
        'SECUCODE,REPORT_DATE,REPORT_TYPE,TOTAL_ASSETS,TOTAL_LIABILITIES,TOTAL_PARENT_EQUITY,CASH_DEPOSIT_PBC',
      cash: ['CASH_DEPOSIT_PBC'],
    },
    cashflow: {
      report: 'RPT_F10_FINANCE_BCASHFLOW',
      columns: 'SECUCODE,REPORT_DATE,REPORT_TYPE,NETCASH_OPERATE',
      ocf: ['NETCASH_OPERATE'],
    },
  },
  insurance: {
    income: {
      report: 'RPT_F10_FINANCE_IINCOME',
      columns:
        'SECUCODE,REPORT_DATE,REPORT_TYPE,OPERATE_INCOME,PARENT_NETPROFIT,DEDUCT_PARENT_NETPROFIT',
      revenue: ['OPERATE_INCOME', 'TOTAL_OPERATE_INCOME'],
      cost: ['OPERATE_COST', 'TOTAL_OPERATE_COST'],
    },
    balance: {
      report: 'RPT_F10_FINANCE_IBALANCE',
      columns: 'SECUCODE,REPORT_DATE,REPORT_TYPE,TOTAL_ASSETS,TOTAL_LIABILITIES,TOTAL_PARENT_EQUITY,MONETARYFUNDS',
      cash: ['MONETARYFUNDS'],
    },
    cashflow: {
      report: 'RPT_F10_FINANCE_ICASHFLOW',
      columns: 'SECUCODE,REPORT_DATE,REPORT_TYPE,NETCASH_OPERATE',
      ocf: ['NETCASH_OPERATE'],
    },
  },
  security: {
    income: {
      report: 'RPT_F10_FINANCE_SINCOME',
      columns:
        'SECUCODE,REPORT_DATE,REPORT_TYPE,OPERATE_INCOME,PARENT_NETPROFIT,DEDUCT_PARENT_NETPROFIT',
      revenue: ['OPERATE_INCOME', 'TOTAL_OPERATE_INCOME'],
      cost: ['OPERATE_COST', 'TOTAL_OPERATE_COST'],
    },
    balance: {
      report: 'RPT_F10_FINANCE_SBALANCE',
      columns: 'SECUCODE,REPORT_DATE,REPORT_TYPE,TOTAL_ASSETS,TOTAL_LIABILITIES,TOTAL_PARENT_EQUITY,MONETARYFUNDS',
      cash: ['MONETARYFUNDS'],
    },
    cashflow: {
      report: 'RPT_F10_FINANCE_SCASHFLOW',
      columns: 'SECUCODE,REPORT_DATE,REPORT_TYPE,NETCASH_OPERATE',
      ocf: ['NETCASH_OPERATE'],
    },
  },
};

function secucodeOf(code, exchange) {
  const suffix = exchange === 'SH' ? 'SH' : exchange === 'BJ' ? 'BJ' : 'SZ';
  return `${code}.${suffix}`;
}

function num(value) {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function pick(row, fields) {
  for (const field of fields) {
    const value = num(row[field]);
    if (value !== null) return value;
  }
  return null;
}

function annualDate(dateText) {
  return typeof dateText === 'string' && dateText.slice(5, 10) === '12-31';
}

async function queryReport({ report, columns, filter, request, label }) {
  const url = buildUrl(SECURITIES, {
    reportName: report,
    columns,
    filter,
    pageNumber: 1,
    pageSize: 60,
    sortColumns: 'REPORT_DATE',
    sortTypes: '-1',
  });
  const payload = await request(url, { label });
  const rows = payload?.result?.data;
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error(`${label} 返回数据为空（${payload?.message || report}）`);
  }
  return rows;
}

/** 行业 → 报表类型；非银金融按二级行业区分保险与证券。 */
export function sectorOf(stock = {}) {
  if (stock.swL1 === '银行') return 'bank';
  if (stock.swL1 === '非银金融') {
    if (String(stock.swL2 || '').includes('保险')) return 'insurance';
    if (String(stock.swL2 || '').includes('证券')) return 'security';
  }
  return 'general';
}

/**
 * 抓取单只股票最近若干个年报年度（含期初所需的上一年度）。
 * 三个报表分别抓取，按 REPORT_DATE 对齐；优先使用行业专属报表，失败时回退通用报表。
 */
export async function fetchAnnualStatements(
  { code, exchange, sector = 'general' },
  { request = getJson, config = {}, years = 6 } = {},
) {
  const secucode = secucodeOf(code, exchange);
  const filter = `(SECUCODE="${secucode}")`;
  const preferred = SECTOR_STATEMENTS[sector] || SECTOR_STATEMENTS.general;
  const fallback = SECTOR_STATEMENTS.general;
  const results = {};

  for (const key of ['income', 'balance', 'cashflow']) {
    const candidates = [preferred[key], fallback[key]].filter(
      (item, index, list) => item && list.findIndex((other) => other.report === item.report) === index,
    );
    let rows = null;
    let lastError = null;
    for (const candidate of candidates) {
      try {
        rows = await queryReport({
          report: candidate.report,
          columns: candidate.columns,
          filter,
          request,
          label: `${code} ${key === 'income' ? '利润表' : key === 'balance' ? '资产负债表' : '现金流量表'}`,
        });
        break;
      } catch (error) {
        lastError = error;
        await sleep(config.fetchDelayMs ?? 0);
      }
    }
    if (!rows) throw lastError || new Error(`${code} ${key} 未返回数据`);
    results[key] = rows;
    await sleep(config.fetchDelayMs ?? 0);
  }

  const incomeRows = results.income.filter(
    (row) => annualDate(row.REPORT_DATE) && (!row.REPORT_TYPE || row.REPORT_TYPE.includes('年报')),
  );
  const balanceRows = results.balance.filter(
    (row) => annualDate(row.REPORT_DATE) && (!row.REPORT_TYPE || row.REPORT_TYPE.includes('年报')),
  );
  const cashRows = results.cashflow.filter(
    (row) => annualDate(row.REPORT_DATE) && (!row.REPORT_TYPE || row.REPORT_TYPE.includes('年报')),
  );

  const byDate = new Map();
  const ensure = (date) => {
    if (!byDate.has(date)) byDate.set(date, { reportDate: date, year: Number(date.slice(0, 4)), reportType: '年报' });
    return byDate.get(date);
  };
  for (const row of incomeRows) {
    const item = ensure(row.REPORT_DATE);
    item.revenue = pick(row, preferred.income.revenue);
    item.operateCost = pick(row, preferred.income.cost);
    item.parentNetProfit = num(row.PARENT_NETPROFIT);
    item.deductedNetProfit = num(row.DEDUCT_PARENT_NETPROFIT);
    item.grossProfit =
      item.revenue !== null && item.operateCost !== null ? item.revenue - item.operateCost : null;
  }
  for (const row of balanceRows) {
    const item = ensure(row.REPORT_DATE);
    item.totalAssets = num(row.TOTAL_ASSETS);
    item.totalLiabilities = num(row.TOTAL_LIABILITIES);
    item.equityEnd = num(row.TOTAL_PARENT_EQUITY);
    item.monetaryFunds = pick(row, preferred.balance.cash);
  }
  for (const row of cashRows) {
    const item = ensure(row.REPORT_DATE);
    item.operatingCashFlow = pick(row, preferred.cashflow.ocf);
  }

  return [...byDate.values()]
    .sort((a, b) => a.reportDate.localeCompare(b.reportDate))
    .slice(-Math.max(2, years));
}

/** 批量抓取申万行业分类，单次建议 50 只以内。 */
export async function fetchIndustryBatch(stocks, { request = getJson, config = {} } = {}) {
  const output = new Map();
  if (!stocks.length) return output;
  const secucodes = stocks.map((item) => secucodeOf(item.code, item.exchange));
  const filter = `(SECUCODE in (${secucodes.map((code) => `"${code}"`).join(',')}))`;
  for (let page = 1; page <= 5; page += 1) {
    const url = buildUrl(SECURITIES, {
      reportName: 'RPT_F10_BASIC_ORGINFO',
      columns: 'SECUCODE,SECURITY_NAME_ABBR,BOARD_NAME_LEVEL,INDUSTRYCSRC1',
      filter,
      pageNumber: page,
      pageSize: Math.max(100, stocks.length + 10),
    });
    const payload = await request(url, { label: `行业分类第 ${page} 页` });
    const rows = payload?.result?.data || [];
    for (const row of rows) {
      const code = String(row.SECUCODE || '').split('.')[0];
      const levels = String(row.BOARD_NAME_LEVEL || '')
        .split('-')
        .map((item) => item.trim())
        .filter(Boolean);
      output.set(code, {
        name: row.SECURITY_NAME_ABBR || null,
        swL1: levels[0] || null,
        swL2: levels[1] || null,
        swL3: levels[2] || null,
        raw: row.BOARD_NAME_LEVEL || null,
      });
    }
    await sleep(config.fetchDelayMs ?? 0);
    if (page >= Number(payload?.result?.pages || 1) || rows.length === 0) break;
  }
  return output;
}

/**
 * 批量抓取多只股票、多个年报年度的三大表。
 * 返回值：Map(code → 年度记录数组)，字段口径与单只抓取完全一致。
 */
export async function fetchAnnualStatementsBatch(
  { stocks, sector = 'general', dates },
  { request = getJson, config = {} } = {},
) {
  const output = new Map();
  if (!stocks.length || !dates.length) return output;
  const preferred = SECTOR_STATEMENTS[sector] || SECTOR_STATEMENTS.general;
  const fallback = SECTOR_STATEMENTS.general;
  const secucodes = stocks.map((item) => secucodeOf(item.code, item.exchange));
  const filter = `(SECUCODE in (${secucodes.map((code) => `"${code}"`).join(',')}))(REPORT_DATE in (${dates
    .map((date) => `'${date}'`)
    .join(',')}))`;

  const rowMaps = {};
  for (const key of ['income', 'balance', 'cashflow']) {
    const candidates = [preferred[key], fallback[key]].filter(
      (item, index, list) => item && list.findIndex((other) => other.report === item.report) === index,
    );
    let rows = null;
    let lastError = null;
    for (const candidate of candidates) {
      try {
        rows = [];
        const pageSize = Math.max(500, stocks.length * dates.length * 2);
        for (let page = 1; page <= 20; page += 1) {
          const url = buildUrl(SECURITIES, {
            reportName: candidate.report,
            columns: candidate.columns,
            filter,
            pageNumber: page,
            pageSize,
          });
          const payload = await request(url, {
            label: `${sector} ${key} 批量第 ${page} 页`,
          });
          const data = payload?.result?.data;
          if (!Array.isArray(data)) throw new Error(payload?.message || '返回结构异常');
          rows.push(...data);
          await sleep(config.fetchDelayMs ?? 0);
          if (page >= Number(payload?.result?.pages || 1) || data.length === 0) break;
        }
        if (!rows.length) throw new Error('批量返回为空');
        break;
      } catch (error) {
        lastError = error;
        rows = null;
      }
    }
    if (!rows) throw lastError || new Error(`${sector} ${key} 批量抓取失败`);
    const map = new Map();
    for (const row of rows) {
      if (!annualDate(row.REPORT_DATE)) continue;
      const code = String(row.SECUCODE || '').split('.')[0];
      map.set(`${code}|${String(row.REPORT_DATE).slice(0, 10)}`, row);
    }
    rowMaps[key] = map;
  }

  for (const item of stocks) {
    const rows = [];
    for (const date of [...dates].sort()) {
      const income = rowMaps.income.get(`${item.code}|${date}`);
      const balance = rowMaps.balance.get(`${item.code}|${date}`);
      const cash = rowMaps.cashflow.get(`${item.code}|${date}`);
      if (!income && !balance && !cash) continue;
      const record = { reportDate: date, year: Number(date.slice(0, 4)), reportType: '年报' };
      if (income) {
        record.revenue = pick(income, preferred.income.revenue);
        record.operateCost = pick(income, preferred.income.cost);
        record.parentNetProfit = num(income.PARENT_NETPROFIT);
        record.deductedNetProfit = num(income.DEDUCT_PARENT_NETPROFIT);
        record.grossProfit =
          record.revenue !== null && record.operateCost !== null ? record.revenue - record.operateCost : null;
      } else {
        record.revenue = null;
        record.operateCost = null;
        record.parentNetProfit = null;
        record.deductedNetProfit = null;
        record.grossProfit = null;
      }
      if (balance) {
        record.totalAssets = num(balance.TOTAL_ASSETS);
        record.totalLiabilities = num(balance.TOTAL_LIABILITIES);
        record.equityEnd = num(balance.TOTAL_PARENT_EQUITY);
        record.monetaryFunds = pick(balance, preferred.balance.cash);
      } else {
        record.totalAssets = null;
        record.totalLiabilities = null;
        record.equityEnd = null;
        record.monetaryFunds = null;
      }
      record.operatingCashFlow = cash ? pick(cash, preferred.cashflow.ocf) : null;
      rows.push(record);
    }
    if (rows.length) output.set(item.code, rows);
  }
  return output;
}

/** 抓取申万行业三级分类（东方财富 F10 行业层级，首段为申万一级）。 */
export async function fetchIndustry({ code, exchange }, { request = getJson, config = {} } = {}) {
  const url = buildUrl(SECURITIES, {
    reportName: 'RPT_F10_BASIC_ORGINFO',
    columns: 'SECUCODE,SECURITY_NAME_ABBR,BOARD_NAME_LEVEL,INDUSTRYCSRC1',
    filter: `(SECUCODE="${secucodeOf(code, exchange)}")`,
    pageNumber: 1,
    pageSize: 1,
  });
  const payload = await request(url, { label: `${code} 行业分类` });
  const row = payload?.result?.data?.[0];
  if (!row) return { name: null, swL1: null, swL2: null, swL3: null, raw: null };
  const levels = String(row.BOARD_NAME_LEVEL || '')
    .split('-')
    .map((item) => item.trim())
    .filter(Boolean);
  return {
    name: row.SECURITY_NAME_ABBR || null,
    swL1: levels[0] || null,
    swL2: levels[1] || null,
    swL3: levels[2] || null,
    raw: row.BOARD_NAME_LEVEL || null,
  };
}

/**
 * 抓取公告列表。codes 为空时抓取全市场；按通知日期倒序翻页，遇到早于截止日即停止。
 */
export async function fetchAnnouncements(
  codes = [],
  { request = getJson, config = {}, sinceDays = 14, maxPages = 150, since } = {},
) {
  const cutoff = since
    ? new Date(`${String(since).slice(0, 10)}T00:00:00+08:00`)
    : new Date(Date.now() - sinceDays * 24 * 3600 * 1000);
  const codeSet = new Set(codes);
  const items = [];
  for (let page = 1; page <= maxPages; page += 1) {
    const params = {
      sr: -1,
      page_size: 100,
      page_index: page,
      ann_type: 'A',
      client_source: 'web',
    };
    if (codes.length) params.stock_list = codes.join(',');
    const url = buildUrl(ANNOUNCEMENT, params);
    const payload = await request(url, { label: `公告第 ${page} 页` });
    const list = payload?.data?.list;
    if (!Array.isArray(list) || list.length === 0) break;
    let oldest = null;
    for (const row of list) {
      const noticeDate = String(row.notice_date || '').slice(0, 10);
      if (!noticeDate) continue;
      if (!oldest || noticeDate < oldest) oldest = noticeDate;
      if (new Date(`${noticeDate}T00:00:00+08:00`) < cutoff) continue;
      const stock = (row.codes || []).find((item) => (codeSet.size ? codeSet.has(item.stock_code) : true));
      if (!stock) continue;
      const column = row.columns?.[0]?.column_name || '公告';
      items.push({
        id: `ann-${row.art_code}`,
        code: stock.stock_code,
        name: stock.short_name || null,
        kind: 'announcement',
        noticeType: column,
        title: row.title_ch || row.title,
        summary: null,
        noticeDate,
        reportDate: null,
        url: `https://data.eastmoney.com/notices/detail/${stock.stock_code}/${row.art_code}.html`,
        source: SOURCE_NAME,
        isLatest: true,
      });
    }
    await sleep(config.fetchDelayMs ?? 0);
    if (oldest && new Date(`${oldest}T00:00:00+08:00`) < cutoff) break;
  }
  return items;
}

/**
 * 抓取业绩预告。codes 为空时抓取全市场；只保留最新标记为 T 的记录。
 */
export async function fetchForecasts(
  codes = [],
  { request = getJson, config = {}, sinceDate, maxPages = 40 } = {},
) {
  const since = sinceDate || new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString().slice(0, 10);
  const codeFilter = codes.length
    ? `(SECURITY_CODE in (${codes.map((code) => `"${code}"`).join(',')}))`
    : '';
  const filter = `${codeFilter}(NOTICE_DATE>='${since}')(IS_LATEST="T")`;
  const items = new Map();
  for (let page = 1; page <= maxPages; page += 1) {
    const url = buildUrl(QUOTE_DATACENTER, {
      reportName: 'RPT_PUBLIC_OP_NEWPREDICT',
      columns:
        'SECURITY_CODE,SECURITY_NAME_ABBR,REPORT_DATE,PREDICT_FINANCE,PREDICT_TYPE,PREDICT_AMT_LOWER,PREDICT_AMT_UPPER,ADD_AMP_LOWER,ADD_AMP_UPPER,PREDICT_CONTENT,NOTICE_DATE,IS_LATEST',
      filter,
      pageNumber: page,
      pageSize: 500,
      sortColumns: 'NOTICE_DATE',
      sortTypes: '-1',
    });
    const payload = await request(url, { label: `业绩预告第 ${page} 页` });
    const rows = payload?.result?.data || [];
    for (const row of rows) {
      const reportDate = String(row.REPORT_DATE || '').slice(0, 10);
      const noticeDate = String(row.NOTICE_DATE || '').slice(0, 10);
      const metric = row.PREDICT_FINANCE || '业绩预告';
      const id = `forecast-${row.SECURITY_CODE}-${reportDate}-${metric}-${noticeDate}`;
      if (items.has(id)) continue;
      items.set(id, {
        id,
        code: row.SECURITY_CODE,
        name: row.SECURITY_NAME_ABBR || null,
        kind: 'forecast',
        noticeType: row.PREDICT_TYPE || '业绩预告',
        title: `${row.SECURITY_NAME_ABBR || row.SECURITY_CODE} ${reportDate.slice(0, 4)} 年${reportDate.slice(5, 7) === '12' ? '年度' : ` ${reportDate}`}业绩预告：${row.PREDICT_TYPE || '—'}（${metric}）`,
        summary: row.PREDICT_CONTENT || null,
        noticeDate,
        reportDate,
        url: null,
        source: SOURCE_NAME,
        metric,
        amountLower: num(row.PREDICT_AMT_LOWER),
        amountUpper: num(row.PREDICT_AMT_UPPER),
        changeLower: num(row.ADD_AMP_LOWER),
        changeUpper: num(row.ADD_AMP_UPPER),
        isLatest: row.IS_LATEST === 'T',
      });
    }
    await sleep(config.fetchDelayMs ?? 0);
    const totalPages = Number(payload?.result?.pages || 1);
    if (page >= totalPages || rows.length === 0) break;
  }
  return [...items.values()];
}

export { SOURCE_NAME as EASTMONEY_SOURCE };
