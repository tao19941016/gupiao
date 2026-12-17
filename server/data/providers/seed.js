import fs from 'node:fs/promises';
import path from 'node:path';

const REQUIRED_FILES = ['meta.json', 'stocks.json', 'news.json', 'macd-series.json'];
const REQUIRED_STOCK_FIELDS = ['code', 'name', 'industry', 'years'];
const REQUIRED_YEAR_FIELDS = [
  'year',
  'revenue',
  'deductedNetProfit',
  'equityBegin',
  'equityEnd',
  'totalAssets',
  'totalLiabilities',
  'cash',
  'grossProfit',
  'operatingCashFlow',
];

async function readJson(file) {
  return JSON.parse(await fs.readFile(file, 'utf8'));
}

function validate(meta, stocks, news) {
  if (!meta?.batchId) throw new Error('seed meta.json 缺少 batchId');
  if (!Array.isArray(stocks) || stocks.length === 0) throw new Error('seed stocks.json 为空');
  if (!Array.isArray(meta.industries) || meta.industries.length === 0) throw new Error('seed meta.json 缺少 industries');
  const seen = new Set();
  for (const stock of stocks) {
    for (const field of REQUIRED_STOCK_FIELDS) {
      if (stock[field] === undefined) throw new Error(`股票 ${stock.code || '?'} 缺少字段 ${field}`);
    }
    if (seen.has(stock.code)) throw new Error(`股票代码重复：${stock.code}`);
    seen.add(stock.code);
    if (!meta.industries.includes(stock.industry)) {
      throw new Error(`股票 ${stock.code} 的行业 ${stock.industry} 不在 meta.industries 中`);
    }
    for (const record of stock.years) {
      for (const field of REQUIRED_YEAR_FIELDS) {
        if (record[field] === undefined) throw new Error(`股票 ${stock.code} ${record.year} 年缺少字段 ${field}`);
      }
    }
  }
  if (!Array.isArray(news)) throw new Error('seed news.json 不是数组');
  for (const item of news) {
    for (const field of ['id', 'title', 'summary', 'source', 'publishedAt', 'ingestedAt', 'url']) {
      if (!item[field]) throw new Error(`新闻 ${item.id || '?'} 缺少字段 ${field}`);
    }
  }
}

/**
 * 数据源适配接口（接入真实数据时照此实现）：
 *   {
 *     name: string,
 *     describe(): { name, mode, note },
 *     fetchSnapshot(): Promise<{ meta, stocks, news, macdSeries }>
 *   }
 * 约束：stocks 只能提供财务字段；价格/成交/市值等行情字段不允许进入数据层。
 */
export function createSeedProvider({ seedDir }) {
  return {
    name: 'seed',
    describe() {
      return {
        name: 'seed',
        mode: '样例（合成）数据',
        note: '第一阶段不接实时数据源；由 data/seed 下的样例批次驱动，可替换为真实适配器。',
      };
    },
    async fetchSnapshot() {
      const files = {};
      for (const file of REQUIRED_FILES) {
        try {
          files[file] = await readJson(path.join(seedDir, file));
        } catch (error) {
          throw new Error(`读取样例数据失败（${file}）：${error.message}`);
        }
      }
      const { 'meta.json': meta, 'stocks.json': stocks, 'news.json': news, 'macd-series.json': macdSeries } = files;
      validate(meta, stocks, news);
      return { meta, stocks, news, macdSeries };
    },
  };
}
