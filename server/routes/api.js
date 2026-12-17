import express from 'express';
import { stripForbiddenFields } from '../lib/sanitize.js';

function sendJson(res, payload, status = 200) {
  res.status(status).set('Cache-Control', 'no-store').json(stripForbiddenFields(payload));
}

function sendError(res, status, code, message) {
  sendJson(res, { error: { code, message } }, status);
}

export function createApiRouter({ queries, store }) {
  const router = express.Router();

  router.get('/health', (req, res) => {
    const state = store.getState();
    const ready = state.status === 'ready' || state.status === 'stale';
    sendJson(res, { ok: ready, status: state.status, lastCheckedAt: state.lastCheckedAt, lastError: state.lastError }, ready ? 200 : 503);
  });

  router.get('/meta', (req, res) => sendJson(res, queries.meta()));

  router.get('/overview', (req, res) => sendJson(res, queries.overview()));

  router.get('/news', (req, res) => {
    const { q = '', source = '', range = 'all', limit } = req.query;
    const parsedLimit = limit ? Number(limit) : undefined;
    if (parsedLimit !== undefined && (!Number.isFinite(parsedLimit) || parsedLimit <= 0)) {
      return sendError(res, 400, 'INVALID_LIMIT', 'limit 必须是大于 0 的数字');
    }
    if (range !== 'all' && !['24h', '7d', '30d'].includes(range)) {
      return sendError(res, 400, 'INVALID_RANGE', 'range 仅支持 all / 24h / 7d / 30d');
    }
    return sendJson(res, queries.news({ q: String(q), source: String(source), range: String(range), limit: parsedLimit }));
  });

  router.get('/financials', (req, res) => {
    const { q = '', industry = '', year = '', sort = 'roe', page = '1', pageSize = '20' } = req.query;
    if (year && !/^\d{4}$/.test(String(year))) {
      return sendError(res, 400, 'INVALID_YEAR', 'year 必须是四位年份');
    }
    return sendJson(
      res,
      queries.financialRows({
        q: String(q),
        industry: String(industry),
        year: String(year),
        sort: String(sort),
        page: Number(page),
        pageSize: Number(pageSize),
      }),
    );
  });

  router.get('/recommendations', (req, res) =>
    sendJson(res, queries.recommendations({ includeMembers: String(req.query.includeMembers || '') === '1' })),
  );

  router.get('/disclosures', (req, res) => {
    const { kind = '', q = '', limit = '120' } = req.query;
    if (kind && !['announcement', 'forecast'].includes(String(kind))) {
      return sendError(res, 400, 'INVALID_KIND', 'kind 仅支持 announcement / forecast');
    }
    const parsedLimit = Number(limit);
    if (!Number.isFinite(parsedLimit) || parsedLimit <= 0) {
      return sendError(res, 400, 'INVALID_LIMIT', 'limit 必须是大于 0 的数字');
    }
    return sendJson(res, queries.disclosures({ kind: String(kind), q: String(q), limit: parsedLimit }));
  });

  router.get('/stocks/:code', (req, res) => {
    const result = typeof queries.stock === 'function' ? queries.stock(req.params.code) : null;
    if (!result) return sendError(res, 404, 'STOCK_NOT_FOUND', `未找到股票 ${req.params.code}`);
    return sendJson(res, result);
  });

  router.get('/methodology', (req, res) => sendJson(res, queries.methodology()));

  router.get('/data-sources', (req, res) => sendJson(res, queries.dataSources()));

  router.post('/admin/refresh', async (req, res) => {
    const token = req.get('x-admin-token') || '';
    const expected = process.env.ADMIN_TOKEN || '';
    if (!expected) return sendError(res, 403, 'REFRESH_DISABLED', '未设置 ADMIN_TOKEN，手动刷新接口未启用');
    if (token !== expected) return sendError(res, 401, 'UNAUTHORIZED', '管理员令牌无效');
    try {
      const snapshot = await store.refresh('admin');
      return sendJson(res, {
        ok: true,
        batchId: snapshot.batch.batchId,
        counts: snapshot.batch.counts,
        lastCheckedAt: store.getState().lastCheckedAt,
      });
    } catch (error) {
      return sendError(res, 502, 'REFRESH_FAILED', error.message);
    }
  });

  return router;
}
