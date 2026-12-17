import { config } from './server/config/index.js';
import { createApp } from './server/app.js';
import { startSyncScheduler } from './server/jobs/sync-scheduler.js';

const { app, store } = await createApp();
const scheduler = startSyncScheduler({ store, config, logger: console });

const server = app.listen(config.port, config.host, () => {
  console.log(`[app] A 股资讯与分析网站已启动：http://localhost:${config.port}`);
  console.log(
    `[app] 数据源：${config.dataProvider}｜快照重读：${config.refreshIntervalMinutes} 分钟｜定时同步：${config.syncJobsEnabled ? '开' : '关'}｜环境：${config.env}`,
  );
  const state = store.getState();
  console.log(`[app] 批次：${store.getSnapshot().batch.batchId}｜最近校验：${state.lastCheckedAt}`);
});

function shutdown(signal) {
  console.log(`[app] 收到 ${signal}，正在关闭...`);
  scheduler.stop();
  store.stopScheduler();
  server.close(() => process.exit(0));
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
