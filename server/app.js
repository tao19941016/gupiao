import express from 'express';
import path from 'node:path';
import { config, ROOT_DIR } from './config/index.js';
import { createProvider } from './data/providers/index.js';
import { DataStore } from './data/store.js';
import { createQueries } from './services/queries.js';
import { helpers } from './lib/format.js';
import { createApiRouter } from './routes/api.js';
import { createPagesRouter } from './routes/pages.js';

export async function createApp(options = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('view engine', 'ejs');
  app.set('views', path.join(ROOT_DIR, 'views'));
  app.locals.helpers = helpers;
  app.locals.h = helpers;
  app.locals.site = {
    name: 'A 股资讯与分析',
    tagline: '样例数据 MVP',
    disclaimerHref: '/disclaimer',
  };

  const provider = options.provider || createProvider(config.dataProvider, config);
  const store = new DataStore({
    provider,
    refreshIntervalMinutes:
      options.refreshIntervalMinutes === undefined
        ? config.refreshIntervalMinutes
        : options.refreshIntervalMinutes,
    logger: options.logger || console,
  });
  await store.init();

  const queries = createQueries(store);
  app.locals.store = store;

  app.use((req, res, next) => {
    res.locals.meta = queries.meta();
    res.locals.helpers = helpers;
    res.locals.h = helpers;
    res.locals.currentPath = req.path;
    next();
  });

  app.use(express.static(path.join(ROOT_DIR, 'public'), { maxAge: config.env === 'production' ? '1h' : 0 }));
  app.use('/api', createApiRouter({ queries, store }));
  app.use('/', createPagesRouter({ queries }));

  app.use((req, res) => {
    if (req.path.startsWith('/api/')) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: `接口不存在：${req.path}` } });
      return;
    }
    res.status(404).render('not-found', {
      navItems: [],
      p1Items: [],
      meta: queries.meta(),
      active: '',
      path: req.path,
      rulesVersion: '',
    });
  });

  // eslint-disable-next-line no-unused-vars
  app.use((error, req, res, next) => {
    console.error('[app] 请求处理失败：', error);
    if (req.path.startsWith('/api/')) {
      const status = error.code === 'DATA_NOT_READY' ? 503 : 500;
      res.status(status).json({ error: { code: error.code || 'INTERNAL_ERROR', message: error.message } });
      return;
    }
    res.status(500).render('error', {
      navItems: [],
      p1Items: [],
      meta: { batch: { dataModeLabel: '样例数据' }, status: 'error' },
      active: '',
      message: error.message,
      rulesVersion: '',
    });
  });

  return { app, store, queries };
}
