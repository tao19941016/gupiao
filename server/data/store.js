import { MACD_RULE } from '../config/rules.js';
import { deriveYears } from '../services/metrics.js';
import { evaluateRoeGate } from '../services/roe.js';
import { detectMacdSignal } from '../services/macd.js';
import { buildRecommendations, recheckStock } from '../services/funnel.js';

/**
 * 把原始股票记录加工成带派生指标、ROE 硬门、硬门复核与 MACD 信号的对象。
 * MACD 的合成序列只在此处使用，计算完立即丢弃，不进入快照。
 */
export function enrichStock(rawStock, series = [], latestAnnualYear) {
  const years = deriveYears(rawStock.years);
  const roeGate = evaluateRoeGate(years);
  const latest = years[years.length - 1] || null;
  const macd = detectMacdSignal(series, MACD_RULE);
  const stock = {
    code: rawStock.code,
    name: rawStock.name,
    industry: rawStock.industry,
    listedBoard: rawStock.listedBoard || 'A 股（样例）',
    years,
    latestYear: latest?.year ?? null,
    latestMetrics: latest
      ? {
          netMargin: latest.netMargin,
          grossMargin: latest.grossMargin,
          cashRatio: latest.cashRatio,
          ocfRatio: latest.ocfRatio,
          assetTurnover: latest.assetTurnover,
          debtRatio: latest.debtRatio,
          deductedNetProfit: latest.deductedNetProfit,
          avgEquity: latest.avgEquity,
          roe: latest.roe,
        }
      : {},
    roeGate,
    macd,
  };
  stock.recheck = recheckStock(stock, latestAnnualYear);
  return stock;
}

export function buildSnapshot(raw, providerInfo) {
  const startedAt = Date.now();
  const meta = raw.meta;
  const latestAnnualYear = meta.latestAnnualYear;

  const stocks = raw.stocks.map((stock) => enrichStock(stock, raw.macdSeries?.[stock.code] || [], latestAnnualYear));
  const recommendations = buildRecommendations(stocks, meta.industries, latestAnnualYear);
  const news = [...raw.news]
    .map((item) => ({
      id: item.id,
      title: item.title,
      summary: item.summary,
      source: item.source,
      publishedAt: item.publishedAt,
      ingestedAt: item.ingestedAt,
      url: item.url,
      category: item.category || '资讯',
    }))
    .sort((a, b) => new Date(b.publishedAt) - new Date(a.publishedAt));

  return {
    batch: {
      ...meta,
      provider: providerInfo?.name || meta.provider,
      providerNote: providerInfo?.note || '',
      dataModeLabel: providerInfo?.mode || '样例（合成）数据',
    },
    stocks,
    news,
    newsSources: [...new Set(news.map((item) => item.source))].sort(),
    recommendations,
    latestAnnualYear,
    builtAt: new Date().toISOString(),
    buildMs: Date.now() - startedAt,
  };
}

export class DataStore {
  constructor({ provider, refreshIntervalMinutes = 60, logger = console }) {
    this.provider = provider;
    this.refreshIntervalMinutes = refreshIntervalMinutes;
    this.logger = logger;
    this.snapshot = null;
    this.timer = null;
    this.state = {
      status: 'loading',
      lastCheckedAt: null,
      lastSuccessAt: null,
      nextCheckAt: null,
      lastError: null,
      lastTrigger: null,
      refreshCount: 0,
    };
  }

  async init() {
    await this.refresh('startup');
    this.startScheduler();
    return this.snapshot;
  }

  startScheduler() {
    if (!this.refreshIntervalMinutes || this.refreshIntervalMinutes <= 0) return;
    const intervalMs = this.refreshIntervalMinutes * 60 * 1000;
    this.state.nextCheckAt = new Date(Date.now() + intervalMs).toISOString();
    this.timer = setInterval(() => {
      this.refresh('scheduled').catch((error) => {
        this.logger.error(`[data] 定时刷新失败：${error.message}`);
      });
    }, intervalMs);
    this.timer.unref?.();
  }

  stopScheduler() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async refresh(trigger = 'manual') {
    this.state.lastTrigger = trigger;
    try {
      const raw = await this.provider.fetchSnapshot();
      const snapshot = buildSnapshot(raw, this.provider.describe());
      this.snapshot = snapshot;
      const now = new Date().toISOString();
      this.state = {
        ...this.state,
        status: 'ready',
        lastCheckedAt: now,
        lastSuccessAt: now,
        lastError: null,
        refreshCount: this.state.refreshCount + 1,
      };
      if (this.refreshIntervalMinutes > 0) {
        this.state.nextCheckAt = new Date(Date.now() + this.refreshIntervalMinutes * 60 * 1000).toISOString();
      }
    } catch (error) {
      this.state = {
        ...this.state,
        status: this.snapshot ? 'stale' : 'error',
        lastCheckedAt: new Date().toISOString(),
        lastError: error.message,
      };
      throw error;
    }
    return this.snapshot;
  }

  getSnapshot() {
    if (!this.snapshot) {
      const error = new Error(this.state.lastError || '数据尚未加载完成');
      error.code = 'DATA_NOT_READY';
      throw error;
    }
    return this.snapshot;
  }

  getState() {
    return {
      ...this.state,
      refreshIntervalMinutes: this.refreshIntervalMinutes,
      provider: this.provider.describe(),
    };
  }
}
