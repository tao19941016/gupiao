import { config } from '../server/config/index.js';
import { openDatabase } from '../server/data/db.js';
import { resolvePool } from '../server/data/sync.js';
import { coverage } from '../server/data/repository.js';

const db = openDatabase(config.dbPath);
const pool = resolvePool(db, config);
const report = coverage(db, pool);

/**
 * 输出全市场覆盖率：行业、年报年度数、完整年度、新闻与公告条数、MACD 状态。
 * 用法：npm run coverage
 */

const percent = (part, total) => `${((part / Math.max(1, total)) * 100).toFixed(1)}%`;

console.log('=== 数据覆盖率 ===');
console.log(
  `股票池 ${report.poolSize} 只｜有申万一级行业 ${report.stocksWithIndustry} 只（${percent(report.stocksWithIndustry, report.poolSize)}）｜有年报 ${report.stocksWithReports} 只（${percent(report.stocksWithReports, report.poolSize)}）｜5 个完整可计算年度 ${report.stocksWithFiveCompleteYears} 只（${percent(report.stocksWithFiveCompleteYears, report.poolSize)}）`,
);
console.log(
  `年报 ${report.reports} 份｜新闻 ${report.news.count} 条（${report.news.firstPublishedAt || '—'} ~ ${report.news.lastPublishedAt || '—'}）｜公告 ${report.disclosures.announcement || 0} 条｜业绩预告 ${report.disclosures.forecast || 0} 条`,
);
console.log(`MACD：${JSON.stringify(report.macd)}`);
console.log('行业分布：');
for (const item of report.industries) console.log(`  ${item.industry}: ${item.count}`);
console.log('逐只覆盖：');
console.log('代码\t名称\t行业\t年报数\t年度范围\t完整年度\t缺失字段');
for (const row of report.perStock) {
  console.log(
    `${row.code}\t${row.name}\t${row.industry || '未分类'}\t${row.years}\t${row.yearRange}\t${row.completeYears}/5\t${row.missingFields?.length ? row.missingFields.join(',') : '无'}`,
  );
}

console.log('\n=== JSON ===');
console.log(JSON.stringify(report, null, 2));
