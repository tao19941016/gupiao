import express from 'express';
import {
  MACD_RULE,
  QUOTA_RULE,
  ROE_RULE,
  RULES_VERSION,
  SCORE_WEIGHTS,
} from '../config/rules.js';

export const NAV_ITEMS = [
  { key: 'home', label: '首页', href: '/' },
  { key: 'news', label: '财经新闻', href: '/news' },
  { key: 'financials', label: '财报中心', href: '/financials' },
  { key: 'disclosures', label: '业绩公告', href: '/disclosures' },
  { key: 'recommend', label: '推荐股票', href: '/recommend' },
  { key: 'sources', label: '数据来源', href: '/data-sources' },
  { key: 'methodology', label: '口径说明', href: '/methodology' },
];

export const P1_ITEMS = [{ key: 'sectors', label: '板块估值', href: '/sectors', note: 'P1 占位页' }];

export function createPagesRouter({ queries }) {
  const router = express.Router();

  const render = (res, view, locals = {}) => {
    res.render(view, {
      navItems: NAV_ITEMS,
      p1Items: P1_ITEMS,
      rulesVersion: RULES_VERSION,
      roeRule: ROE_RULE,
      weights: SCORE_WEIGHTS,
      quotaRule: QUOTA_RULE,
      macdRule: MACD_RULE,
      meta: queries.meta(),
      active: '',
      query: {},
      ...locals,
    });
  };

  router.get('/', (req, res) => {
    render(res, 'home', { active: 'home', data: queries.overview() });
  });

  router.get('/news', (req, res) => {
    const q = String(req.query.q || '');
    const source = String(req.query.source || '');
    const range = ['all', '24h', '7d', '30d'].includes(String(req.query.range)) ? String(req.query.range) : 'all';
    render(res, 'news', {
      active: 'news',
      query: { q, source, range },
      data: queries.news({ q, source, range }),
    });
  });

  router.get('/financials', (req, res) => {
    const q = String(req.query.q || '');
    const industry = String(req.query.industry || '');
    const year = /^\d{4}$/.test(String(req.query.year || '')) ? String(req.query.year) : '';
    const sort = ['roe', 'deductedNetProfit', 'netMargin', 'debtRatio', 'code'].includes(String(req.query.sort))
      ? String(req.query.sort)
      : 'roe';
    const page = Number(req.query.page) || 1;
    render(res, 'financials', {
      active: 'financials',
      query: { q, industry, year, sort, page },
      data: queries.financialRows({ q, industry, year, sort, page, pageSize: 20 }),
    });
  });

  router.get('/recommend', (req, res) => {
    render(res, 'recommend', { active: 'recommend', data: queries.recommendations() });
  });

  router.get('/disclosures', (req, res) => {
    const kind = ['announcement', 'forecast'].includes(String(req.query.kind)) ? String(req.query.kind) : '';
    const q = String(req.query.q || '');
    render(res, 'disclosures', {
      active: 'disclosures',
      query: { kind, q },
      data: queries.disclosures({ kind, q }),
    });
  });

  router.get('/stocks/:code', (req, res, next) => {
    const result = queries.stock(req.params.code);
    if (!result) return next();
    return render(res, 'stock', {
      active: 'recommend',
      stock: result.stock,
      group: result.group,
      data: queries.recommendations(),
    });
  });

  router.get('/data-sources', (req, res) => {
    render(res, 'data-sources', { active: 'sources', data: queries.dataSources() });
  });

  router.get('/methodology', (req, res) => {
    render(res, 'methodology', { active: 'methodology' });
  });

  router.get('/disclaimer', (req, res) => {
    render(res, 'disclaimer', { active: 'disclaimer' });
  });

  router.get('/sectors', (req, res) => {
    render(res, 'sectors', { active: 'sectors' });
  });

  router.use((req, res) => {
    res.status(404);
    render(res, 'not-found', { active: '', path: req.path });
  });

  return router;
}
