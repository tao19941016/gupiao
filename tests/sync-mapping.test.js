import test from 'node:test';
import assert from 'node:assert/strict';
import {
  fetchAnnouncements,
  fetchAnnualStatements,
  fetchForecasts,
  sectorOf,
} from '../server/data/sources/eastmoney.js';
import { fetchSinaNews } from '../server/data/sources/sina.js';
import { findForbiddenFields } from '../server/lib/sanitize.js';

function paramsOf(url) {
  return new URL(url).searchParams;
}

test('银行财报使用专属报表，扣非净利润与归母净资产按字段映射', async () => {
  const request = async (url) => {
    const report = paramsOf(url).get('reportName');
    if (report === 'RPT_F10_FINANCE_BINCOME') {
      return {
        result: {
          data: [
            {
              REPORT_DATE: '2024-12-31 00:00:00',
              REPORT_TYPE: '年报',
              OPERATE_INCOME: 337488000000,
              PARENT_NETPROFIT: 148391000000,
              DEDUCT_PARENT_NETPROFIT: 148011000000,
            },
            {
              REPORT_DATE: '2024-09-30 00:00:00',
              REPORT_TYPE: '三季报',
              OPERATE_INCOME: 250000000000,
              DEDUCT_PARENT_NETPROFIT: 110000000000,
            },
            {
              REPORT_DATE: '2023-12-31 00:00:00',
              REPORT_TYPE: '年报',
              OPERATE_INCOME: 339000000000,
              PARENT_NETPROFIT: 146600000000,
              DEDUCT_PARENT_NETPROFIT: 146000000000,
            },
          ],
        },
      };
    }
    if (report === 'RPT_F10_FINANCE_BBALANCE') {
      return {
        result: {
          data: [
            {
              REPORT_DATE: '2024-12-31 00:00:00',
              REPORT_TYPE: '年报',
              TOTAL_ASSETS: 12152036000000,
              TOTAL_LIABILITIES: 11026022000000,
              TOTAL_PARENT_EQUITY: 1226014000000,
              CASH_DEPOSIT_PBC: 574065000000,
            },
            {
              REPORT_DATE: '2023-12-31 00:00:00',
              REPORT_TYPE: '年报',
              TOTAL_ASSETS: 11028000000000,
              TOTAL_LIABILITIES: 10000000000000,
              TOTAL_PARENT_EQUITY: 1076000000000,
              CASH_DEPOSIT_PBC: 540000000000,
            },
          ],
        },
      };
    }
    if (report === 'RPT_F10_FINANCE_BCASHFLOW') {
      return {
        result: {
          data: [
            { REPORT_DATE: '2024-12-31 00:00:00', REPORT_TYPE: '年报', NETCASH_OPERATE: 447023000000 },
            { REPORT_DATE: '2023-12-31 00:00:00', REPORT_TYPE: '年报', NETCASH_OPERATE: 400000000000 },
          ],
        },
      };
    }
    throw new Error(`未预期的报表：${report}`);
  };

  const rows = await fetchAnnualStatements(
    { code: '600036', exchange: 'SH', sector: 'bank' },
    { request, config: { fetchDelayMs: 0 }, years: 6 },
  );
  assert.equal(rows.length, 2);
  assert.equal(rows[0].year, 2023);
  assert.equal(rows[0].revenue, 339000000000);
  assert.equal(rows[0].deductedNetProfit, 146000000000);
  assert.equal(rows[0].equityEnd, 1076000000000);
  assert.equal(rows[0].monetaryFunds, 540000000000);
  assert.equal(rows[0].operatingCashFlow, 400000000000);
  // 银行报表不提供营业成本，毛利记 null，不用其他口径替代
  assert.equal(rows[0].grossProfit, null);
  assert.equal(rows[1].revenue, 337488000000);
});

test('行业到报表类型的映射', () => {
  assert.equal(sectorOf({ swL1: '银行' }), 'bank');
  assert.equal(sectorOf({ swL1: '非银金融', swL2: '保险Ⅱ' }), 'insurance');
  assert.equal(sectorOf({ swL1: '非银金融', swL2: '证券Ⅱ' }), 'security');
  assert.equal(sectorOf({ swL1: '食品饮料' }), 'general');
});

test('业绩预告字段映射与去重标识', async () => {
  const request = async () => ({
    result: {
      pages: 1,
      data: [
        {
          SECURITY_CODE: '600519',
          SECURITY_NAME_ABBR: '贵州茅台',
          REPORT_DATE: '2026-12-31 00:00:00',
          PREDICT_FINANCE: '净利润',
          PREDICT_TYPE: '略增',
          PREDICT_AMT_LOWER: 131117100,
          PREDICT_AMT_UPPER: 140000000,
          ADD_AMP_LOWER: 10.1,
          ADD_AMP_UPPER: 18.2,
          PREDICT_CONTENT: '预计净利润增长',
          NOTICE_DATE: '2026-12-16 00:00:00',
          IS_LATEST: 'T',
        },
      ],
    },
  });
  const items = await fetchForecasts(['600519'], { request, config: { fetchDelayMs: 0 } });
  assert.equal(items.length, 1);
  const item = items[0];
  assert.equal(item.kind, 'forecast');
  assert.equal(item.code, '600519');
  assert.equal(item.reportDate, '2026-12-31');
  assert.equal(item.noticeDate, '2026-12-16');
  assert.equal(item.amountLower, 131117100);
  assert.equal(item.changeUpper, 18.2);
  assert.equal(item.isLatest, true);
  assert.ok(item.title.includes('业绩预告'));
  assert.deepEqual(findForbiddenFields(item), []);
});

test('公告按截止日过滤并生成东方财富外链', async () => {
  const recent = new Date(Date.now() - 5 * 86400000).toISOString().slice(0, 10);
  const old = new Date(Date.now() - 400 * 86400000).toISOString().slice(0, 10);
  const request = async () => ({
    data: {
      list: [
        {
          art_code: 'AN1',
          title_ch: '贵州茅台:年报公告',
          notice_date: `${recent} 00:00:00`,
          codes: [{ stock_code: '600519', short_name: '贵州茅台' }],
          columns: [{ column_name: '年度报告' }],
        },
        {
          art_code: 'AN2',
          title_ch: '贵州茅台:旧公告',
          notice_date: `${old} 00:00:00`,
          codes: [{ stock_code: '600519', short_name: '贵州茅台' }],
          columns: [{ column_name: '其他' }],
        },
      ],
    },
  });
  const items = await fetchAnnouncements(['600519'], { request, config: { fetchDelayMs: 0 }, sinceDays: 120 });
  assert.equal(items.length, 1);
  assert.equal(items[0].id, 'ann-AN1');
  assert.equal(items[0].noticeDate, recent);
  assert.equal(items[0].url, 'https://data.eastmoney.com/notices/detail/600519/AN1.html');
});

test('新浪新闻只保留白名单字段并按 id 去重', async () => {
  const request = async (url) => {
    const page = paramsOf(url).get('page');
    const row = {
      oid: '1001',
      title: '测试财经新闻',
      intro: '摘要内容',
      media_name: '测试媒体',
      ctime: '1797498877',
      url: 'https://finance.sina.com.cn/test.shtml',
    };
    return page === '1'
      ? { result: { data: [row, { ...row, oid: '1002', title: '第二条' }] } }
      : { result: { data: [row] } };
  };
  const items = await fetchSinaNews({ request, config: { fetchDelayMs: 0 }, pages: 2, now: new Date('2026-12-17T00:00:00Z') });
  assert.equal(items.length, 2);
  assert.deepEqual(Object.keys(items[0]).sort(), ['category', 'id', 'ingestedAt', 'publishedAt', 'source', 'summary', 'title', 'url'].sort());
  assert.equal(items[0].source, '测试媒体');
  assert.equal(items[0].url, 'https://finance.sina.com.cn/test.shtml');
  assert.equal(items[0].ingestedAt, '2026-12-17T00:00:00.000Z');
});
