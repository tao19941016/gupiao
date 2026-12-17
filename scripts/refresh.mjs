import { config } from '../server/config/index.js';
import { createProvider } from '../server/data/providers/index.js';
import { buildSnapshot } from '../server/data/store.js';

/**
 * 供 cron / 定时任务调用：读取当前数据源、重算快照，并输出校验结果。
 * 用法：npm run refresh
 * 退出码非 0 表示数据源读取或校验失败，便于监控告警。
 */
const provider = createProvider(config.dataProvider, config);
const raw = await provider.fetchSnapshot();
const snapshot = buildSnapshot(raw, provider.describe());

console.log(
  JSON.stringify(
    {
      batchId: snapshot.batch.batchId,
      provider: snapshot.batch.provider,
      dataMode: snapshot.batch.dataModeLabel,
      counts: snapshot.batch.counts,
      latestAnnualYear: snapshot.latestAnnualYear,
      funnel: snapshot.recommendations.totals,
      builtAt: snapshot.builtAt,
      buildMs: snapshot.buildMs,
    },
    null,
    2,
  ),
);
