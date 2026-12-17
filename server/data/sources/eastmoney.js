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
  return `${code}.${exchange === 'SH' ? 'SH' : 'SZ'}`;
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
 * 抓取公告列表。按股票清单请求，按通知日期倒序翻页，遇到早于截止日即停止。
 */
export async function fetchAnnouncements(
  codes,
  { request = getJson, config = {}, sinceDays = 120, maxPages = 4 } = {},
) {
  const cutoff = new Date(Date.now() - sinceDays * 24 * 3600 * 1000);
  const codeSet = new Set(codes);
  const items = [];
  for (let page = 1; page <= maxPages; page += 1) {
    const url = buildUrl(ANNOUNCEMENT, {
      sr: -1,
      page_size: 100,
      page_index: page,
      ann_type: 'A',
      client_source: 'web',
      stock_list: codes.join(','),
    });
    const payload = await request(url, { label: `公告第 ${page} 页` });
    const list = payload?.data?.list;
    if (!Array.isArray(list) || list.length === 0) break;
    let oldest = null;
    for (const row of list) {
      const noticeDate = String(row.notice_date || '').slice(0, 10);
      if (!noticeDate) continue;
      if (!oldest || noticeDate < oldest) oldest = noticeDate;
      if (new Date(`${noticeDate}T00:00:00+08:00`) < cutoff) continue;
      const stock = (row.codes || []).find((item) => codeSet.has(item.stock_code));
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
 * 抓取业绩预告。只保留最新标记为 T 的记录，字段缺失保留 null。
 */
export async function fetchForecasts(
  codes,
  { request = getJson, config = {}, sinceDate } = {},
) {
  if (!codes.length) return [];
  const since = sinceDate || `${new Date().getFullYear() - 1}-01-01`;
  const codeList = codes.map((code) => `"${code}"`).join(',');
  const items = [];
  for (let page = 1; page <= 6; page += 1) {
    const url = buildUrl(QUOTE_DATACENTER, {
      reportName: 'RPT_PUBLIC_OP_NEWPREDICT',
      columns:
        'SECURITY_CODE,SECURITY_NAME_ABBR,REPORT_DATE,PREDICT_FINANCE,PREDICT_TYPE,PREDICT_AMT_LOWER,PREDICT_AMT_UPPER,ADD_AMP_LOWER,ADD_AMP_UPPER,PREDICT_CONTENT,NOTICE_DATE,IS_LATEST',
      filter: `(SECURITY_CODE in (${codeList}))(REPORT_DATE>='${since}')`,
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
      items.push({
        id: `forecast-${row.SECURITY_CODE}-${reportDate}-${metric}-${noticeDate}`,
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
  return items;
}

export { SOURCE_NAME as EASTMONEY_SOURCE };
