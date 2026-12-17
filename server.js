import { config } from './server/config/index.js';
import { createApp } from './server/app.js';

const { app, store } = await createApp();

const server = app.listen(config.port, config.host, () => {
  console.log(`[app] A 股资讯与分析 MVP 已启动：http://localhost:${config.port}`);
  console.log(`[app] 数据源：${config.dataProvider}｜刷新间隔：${config.refreshIntervalMinutes} 分钟｜环境：${config.env}`);
  const state = store.getState();
  console.log(`[app] 批次：${store.getSnapshot().batch.batchId}｜最近校验：${state.lastCheckedAt}`);
});

function shutdown(signal) {
  console.log(`[app] 收到 ${signal}，正在关闭...`);
  store.stopScheduler();
  server.close(() => process.exit(0));
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
