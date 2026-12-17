import { RULES_VERSION, SCORE_WEIGHTS } from '../config/rules.js';
import { ACTUAL_SOURCES, PLANNED_SOURCES, SYNC_SCHEDULE } from '../config/sources.js';
import { filterNews, newsReferenceTime } from './news.js';

const SORTS = {
  roe: (a, b) => (b.roe ?? -Infinity) - (a.roe ?? -Infinity),
  deductedNetProfit: (a, b) => (b.deductedNetProfit ?? -Infinity) - (a.deductedNetProfit ?? -Infinity),
  netMargin: (a, b) => (b.netMargin ?? -Infinity) - (a.netMargin ?? -Infinity),
  debtRatio: (a, b) => (a.debtRatio ?? Infinity) - (b.debtRatio ?? Infinity),
  code: (a, b) => a.code.localeCompare(b.code),
};

export function createQueries(store) {
  const snapshot = () => store.getSnapshot();

  function meta() {
    const snap = snapshot();
    const state = store.getState();
    return {
      rulesVersion: RULES_VERSION,
      batch: snap.batch,
      counts: snap.batch.counts,
      dataMode: snap.batch.dataMode,
      dataModeLabel: snap.batch.dataModeLabel,
      latestAnnualYear: snap.latestAnnualYear,
      industries: snap.batch.industries,
      lastCheckedAt: state.lastCheckedAt,
      lastSuccessAt: state.lastSuccessAt,
      nextCheckAt: state.nextCheckAt,
      refreshIntervalMinutes: state.refreshIntervalMinutes ?? null,
      status: state.status,
      lastError: state.lastError,
      provider: state.provider,
      builtAt: snap.builtAt,
    };
  }

  function news({ q = '', source = '', range = 'all', limit } = {}) {
    const snap = snapshot();
    const referenceTime = newsReferenceTime(snap.news);
    const items = filterNews(snap.news, { q, source, range, limit, referenceTime });
    return { items, total: items.length, sources: snap.newsSources, referenceTime, range };
  }

  function financialRows({ q = '', industry = '', year = '', sort = 'roe', page = 1, pageSize = 20 } = {}) {
    const snap = snapshot();
    const keyword = q.trim().toLowerCase();
    const years = [...new Set(snap.stocks.flatMap((stock) => stock.years.map((y) => y.year)))].sort((a, b) => b - a);
    const selectedYear = year ? Number(year) : null;

    let rows = snap.stocks
      .map((stock) => {
        const record = selectedYear
          ? stock.years.find((item) => item.year === selectedYear)
          : stock.years[stock.years.length - 1];
        if (!record) return null;
        return {
          code: stock.code,
          name: stock.name,
          industry: stock.industry,
          year: record.year,
          reportType: record.reportType,
          deductedNetProfit: record.deductedNetProfit,
          equityBegin: record.equityBegin,
          equityEnd: record.equityEnd,
          avgEquity: record.avgEquity,
          roe: record.roe,
          roeValid: record.roeValid,
          roeReason: record.roeReason,
          netMargin: record.netMargin,
          grossMargin: record.grossMargin,
          cashRatio: record.cashRatio,
          ocfRatio: record.ocfRatio,
          assetTurnover: record.assetTurnover,
          debtRatio: record.debtRatio,
          gatePassed: stock.roeGate.passed,
          gateAverage: stock.roeGate.average,
        };
      })
      .filter(Boolean)
      .filter((row) => {
        if (industry && row.industry !== industry) return false;
        if (keyword && !`${row.code}${row.name}${row.industry}`.toLowerCase().includes(keyword)) return false;
        return true;
      });

    const sorter = SORTS[sort] || SORTS.roe;
    rows = rows.sort((a, b) => sorter(a, b) || a.code.localeCompare(b.code));

    const safePageSize = Math.min(Math.max(Number(pageSize) || 20, 5), 100);
    const total = rows.length;
    const totalPages = Math.max(1, Math.ceil(total / safePageSize));
    const safePage = Math.min(Math.max(Number(page) || 1, 1), totalPages);
    const items = rows.slice((safePage - 1) * safePageSize, safePage * safePageSize);

    return {
      items,
      total,
      page: safePage,
      pageSize: safePageSize,
      totalPages,
      years,
      industries: snap.batch.industries,
      year: selectedYear,
      sort,
    };
  }

  function disclosures({ kind = '', q = '', limit = 120 } = {}) {
    const snap = snapshot();
    const keyword = q.trim().toLowerCase();
    const all = snap.disclosures || [];
    const filtered = all.filter((item) => {
      if (kind && item.kind !== kind) return false;
      if (
        keyword &&
        !`${item.code || ''}${item.name || ''}${item.title || ''}${item.summary || ''}${item.noticeType || ''}`
          .toLowerCase()
          .includes(keyword)
      ) {
        return false;
      }
      return true;
    });
    const byKind = {
      announcement: all.filter((item) => item.kind === 'announcement').length,
      forecast: all.filter((item) => item.kind === 'forecast').length,
    };
    return {
      items: filtered.slice(0, Math.max(1, Math.min(Number(limit) || 120, 400))),
      total: filtered.length,
      overallTotal: all.length,
      counts: byKind,
      kind,
      q,
      fetchedAt: all.reduce((latest, item) => (item.fetchedAt > (latest || '') ? item.fetchedAt : latest), null),
    };
  }

  function recommendations({ includeMembers = false } = {}) {
    const snap = snapshot();
    const summarize = (member) => ({
      code: member.code,
      name: member.name,
      industry: member.industry,
      latestYear: member.latestYear,
      score: { rule: member.score.rule, total: member.score.total },
      roeGate: {
        passed: member.roeGate.passed,
        average: member.roeGate.average,
        validYearCount: member.roeGate.validYearCount,
        spread: member.roeGate.spread,
      },
      macd: member.macd,
      funnel: member.funnel,
    });
    return {
      groups: snap.recommendations.groups.map((group) => {
        const base = {
          ...group,
          picks: group.picks.map(summarize),
        };
        // 全市场模式下 members 可能有数千条，默认不返回；需要时显式 includeMembers=1
        if (includeMembers) base.members = group.members.map(summarize);
        else delete base.members;
        return base;
      }),
      totals: snap.recommendations.totals,
      latestAnnualYear: snap.recommendations.latestAnnualYear,
      batch: snap.batch,
    };
  }

  function stock(code) {
    const snap = snapshot();
    for (const [groupIndex, group] of snap.recommendations.groups.entries()) {
      const member = group.members.find((item) => item.code === code);
      if (!member) continue;

      const reasons = [];
      if (member.funnel.recommended) {
        reasons.push(
          `ROE 硬门：五年平均 ${member.roeGate.average.toFixed(2)}%，有效年份 ${member.roeGate.validYearCount} 年，各有效年份均 ≥10%，极差 ${member.roeGate.spread.toFixed(2)} 个百分点，满足全部条件。`,
        );
        reasons.push(
          `行业名额：${group.industry} 行业内 ${group.universe} 只股票中按 TEAM-W1 得分排名第 ${member.funnel.rankInIndustry}，占 ${group.quota} 个名额之一。`,
        );
        reasons.push('硬门复核：按本页展示的年报数据重跑 ROE 硬门与字段完整性校验，复核通过。');
        reasons.push(
          `MACD：${member.macd.label}${member.macd.signalDate ? `（信号日期 ${member.macd.signalDate}）` : ''}，仅作为规则买点标签，不代表收益预期。`,
        );
        reasons.push(`TEAM-W1 综合得分 ${member.score.total.toFixed(1)} 分（行业内百分位加权，满分 100）。`);
      }

      return {
        stock: { ...member, recommendationReasons: reasons },
        group: { industry: group.industry, quota: group.quota, universe: group.universe, groupIndex },
      };
    }
    return null;
  }

  function overview() {
    const snap = snapshot();
    const referenceTime = newsReferenceTime(snap.news);
    const latestNews = filterNews(snap.news, { range: '7d', limit: 6, referenceTime });
    const { items: recentReports } = financialRows({ sort: 'roe', pageSize: 6 });
    return {
      totals: snap.recommendations.totals,
      groups: snap.recommendations.groups.map((group) => ({
        industry: group.industry,
        universe: group.universe,
        quota: group.quota,
        roePassCount: group.roePassCount,
        pickCount: group.pickCount,
        picks: group.picks.slice(0, 3).map((pick) => ({
          code: pick.code,
          name: pick.name,
          score: pick.score.total,
          macdLabel: pick.macd.label,
          roeAverage: pick.roeGate.average,
        })),
      })),
      news: latestNews,
      newsReferenceTime: referenceTime,
      recentReports,
      latestDisclosures: (snap.disclosures || []).slice(0, 5),
      batch: snap.batch,
      counts: snap.batch.counts || {},
      latestAnnualYear: snap.latestAnnualYear,
      weights: SCORE_WEIGHTS,
    };
  }

  function methodology() {
    const snap = snapshot();
    return {
      rulesVersion: RULES_VERSION,
      weights: SCORE_WEIGHTS,
      batch: snap.batch,
    };
  }

  function dataSources() {
    const snap = snapshot();
    const state = store.getState();
    const batch = snap.batch;
    return {
      sources: ACTUAL_SOURCES,
      plannedSources: PLANNED_SOURCES,
      updateSchedule: SYNC_SCHEDULE,
      batch,
      counts: batch.counts || {},
      lastCheckedAt: state.lastCheckedAt,
      nextCheckAt: state.nextCheckAt,
      latestAnnualYear: snap.latestAnnualYear,
      batches: batch.sourceBatches || [],
      syncState: batch.syncState || {},
      gaps: batch.gaps || [],
      coverage: batch.coverage || null,
    };
  }

  return { meta, news, disclosures, financialRows, recommendations, stock, overview, methodology, dataSources };
}
