import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';
import { findForbiddenFields } from '../server/lib/sanitize.js';
import { NEWS_FIELDS } from '../server/config/rules.js';

const { app, store } = await createApp({
  refreshIntervalMinutes: 0,
  logger: { error() {}, log() {}, warn() {} },
});
const server = app.listen(0);
await new Promise((resolve) => server.once('listening', resolve));
const base = `http://127.0.0.1:${server.address().port}`;

test.after(() => {
  store.stopScheduler();
  server.close();
});

async function getJson(pathname) {
  const response = await fetch(base + pathname);
  const body = await response.json();
  return { response, body };
}

test('核心接口返回 200 且不含行情字段', async () => {
  const endpoints = [
    '/api/meta',
    '/api/overview',
    '/api/news',
    '/api/financials',
    '/api/recommendations',
    '/api/stocks/699026',
    '/api/methodology',
    '/api/data-sources',
  ];
  for (const endpoint of endpoints) {
    const { response, body } = await getJson(endpoint);
    assert.equal(response.status, 200, endpoint);
    assert.deepEqual(findForbiddenFields(body), [], `${endpoint} 不应包含行情字段`);
  }
});

test('新闻接口只返回白名单字段，不含正文', async () => {
  const { body } = await getJson('/api/news?range=all');
  assert.ok(body.items.length > 0);
  for (const item of body.items) {
    assert.deepEqual(Object.keys(item).sort(), [...NEWS_FIELDS].sort());
    assert.equal(item.content, undefined);
    assert.equal(item.body, undefined);
  }
});

test('推荐接口按行业分组且漏斗人数自洽', async () => {
  const { body } = await getJson('/api/recommendations');
  assert.ok(body.groups.length >= 1);
  const pickTotal = body.groups.reduce((sum, group) => sum + group.picks.length, 0);
  assert.equal(pickTotal, body.totals.picks);
  for (const group of body.groups) {
    const last = group.stages[group.stages.length - 1];
    assert.equal(last.count, group.picks.length);
    for (const pick of group.picks) {
      assert.equal(pick.industry, group.industry);
    }
  }
});

test('未知股票返回 404，P1 页面暂不开放', async () => {
  assert.equal((await getJson('/api/stocks/000000')).response.status, 404);
  for (const pathname of ['/sectors', '/disclosures']) {
    const response = await fetch(base + pathname);
    assert.equal(response.status, 404, pathname);
  }
});

test('页面可访问，详情页包含五年 ROE 与净资产字段', async () => {
  const { body } = await getJson('/api/recommendations');
  const code = body.groups.flatMap((group) => group.picks)[0].code;
  const pages = ['/', '/news', '/financials', '/recommend', '/methodology', '/data-sources', '/disclaimer', `/stocks/${code}`];
  for (const pathname of pages) {
    const response = await fetch(base + pathname);
    assert.equal(response.status, 200, pathname);
  }
  const detail = await (await fetch(`${base}/stocks/${code}`)).text();
  for (const keyword of ['五年 ROE 逐年值', '扣非归母净利润', '期初净资产', '期末净资产', '平均净资产', 'TEAM-W1 评分拆解']) {
    assert.ok(detail.includes(keyword), `详情页应包含 ${keyword}`);
  }
});

test('免责声明只保留声明，不含反馈渠道', async () => {
  const html = await (await fetch(`${base}/disclaimer`)).text();
  for (const keyword of ['反馈', '联系我们', '邮箱', '表单', '提交意见']) {
    assert.ok(!html.includes(keyword), `免责页不应包含“${keyword}”`);
  }
});

test('未配置 ADMIN_TOKEN 时手动刷新接口被禁用', async () => {
  const response = await fetch(`${base}/api/admin/refresh`, { method: 'POST' });
  assert.equal(response.status, 403);
});
