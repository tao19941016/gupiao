import { QUOTA_RULE, SCORE_WEIGHTS } from '../config/rules.js';
import { evaluateRoeGate } from './roe.js';
import { scoreIndustry } from './score.js';

const ROE_REASON_LABELS = {
  validYears: '有效年份不足 3 年',
  average: '五年平均 ROE 低于 20%',
  eachYear: '存在有效年份 ROE 低于 10%',
  spread: '最高最低差超过 20 个百分点',
  equity: '存在负净资产/零净资产年份',
  missing: '年报字段缺失导致年份无效',
};

function roeFailureCategories(stock) {
  const gate = stock.roeGate;
  const keys = [];
  if (!gate.checks.find((c) => c.key === 'validYears')?.passed) keys.push('validYears');
  if (!gate.checks.find((c) => c.key === 'average')?.passed) keys.push('average');
  if (!gate.checks.find((c) => c.key === 'eachYear')?.passed) keys.push('eachYear');
  if (!gate.checks.find((c) => c.key === 'spread')?.passed) keys.push('spread');
  if (gate.invalidYears.some((y) => y.reason?.includes('净资产为负'))) keys.push('equity');
  if (gate.invalidYears.some((y) => !y.reason?.includes('净资产为负'))) keys.push('missing');
  return keys.length ? keys : ['average'];
}

function aggregate(counter) {
  return [...counter.entries()].map(([key, item]) => ({
    key,
    label: item.label,
    count: item.count,
    // 全市场下淘汰原因可能覆盖数千只股票，页面/接口只带前 20 个代码，避免响应膨胀
    codes: item.codes.slice(0, 20),
    codeCount: item.codes.length,
  }));
}

function reasonCounter() {
  return {
    map: new Map(),
    add(key, label, code) {
      const item = this.map.get(key) || { label, count: 0, codes: [] };
      item.count += 1;
      item.codes.push(code);
      this.map.set(key, item);
    },
    list() {
      return aggregate(this.map).sort((a, b) => b.count - a.count);
    },
  };
}

function fail(code, name, reason) {
  return { code, name, reason };
}

/**
 * 硬门复核：复核对象是“即将展示的数据本身”，而不是前面的缓存结果。
 * 复核项：最新年报是否存在、财务字段是否完整、按展示数据重跑 ROE 硬门。
 */
export function recheckStock(stock, latestAnnualYear) {
  const reasons = [];
  const latest = stock.years[stock.years.length - 1];
  const category = [];

  if (!latest) {
    reasons.push('无任何年报数据');
    category.push(['missingReport', '缺少年报数据']);
    return { passed: false, reasons, categories: category };
  }
  if (latest.year < latestAnnualYear) {
    reasons.push(`缺少 ${latestAnnualYear} 年年报（最新仅到 ${latest.year} 年）`);
    category.push(['staleReport', `缺少 ${latestAnnualYear} 年年报`]);
  }
  const missingFields = ['deductedNetProfit', 'equityBegin', 'equityEnd'].filter((key) => latest[key] === null);
  if (missingFields.length) {
    reasons.push(`最新年报关键字段缺失：${missingFields.join('、')}`);
    category.push(['missingField', '最新年报关键字段缺失']);
  }
  if (latest.roeValid === false && !missingFields.includes('equityBegin')) {
    reasons.push(`最新年度 ROE 无效：${latest.roeReason}`);
    category.push(['invalidLatest', '最新年度 ROE 无效']);
  }
  const regate = evaluateRoeGate(stock.years);
  if (!regate.passed) {
    reasons.push(`按展示数据重跑 ROE 硬门未通过：${regate.reasons.join('；')}`);
    category.push(['regate', '展示数据重跑硬门未通过']);
  }
  return { passed: reasons.length === 0, reasons, categories: category };
}

/**
 * 生成推荐结果与漏斗。按申万一级行业分组，行业内排序，不做跨行业全局排序。
 * @param {Array} stocks 全部股票（已含派生指标、ROE 硬门、MACD 信号）
 * @param {Array<string>} industries 行业固定展示顺序
 * @param {number} latestAnnualYear
 */
export function buildRecommendations(stocks, industries, latestAnnualYear, industryUniverse = {}) {
  const groups = industries.map((industry) => {
    const members = stocks.filter((stock) => stock.industry === industry);
    // 名额分母 = 该行业全部 A 股（含 ST、次新、未过硬门、无年报），不是可计算样本数
    const denominator = Math.max(members.length, Number(industryUniverse[industry]) || 0);
    const scored = scoreIndustry(members);
    const ranked = [...scored].sort((a, b) => {
      if (b.score.total !== a.score.total) return b.score.total - a.score.total;
      return a.code.localeCompare(b.code);
    });
    const quota = Math.max(0, Math.floor(denominator * QUOTA_RULE.topRatio));
    const roePassers = ranked.filter((stock) => stock.roeGate.passed);
    const selected = roePassers.slice(0, quota);
    const rechecked = selected.filter((stock) => stock.recheck.passed);
    const picks = rechecked.filter((stock) => stock.macd.signal === 'buy');
    const selectedCodes = new Set(selected.map((stock) => stock.code));
    const recheckedCodes = new Set(rechecked.map((stock) => stock.code));
    const pickCodes = new Set(picks.map((stock) => stock.code));

    const roeCounter = reasonCounter();
    const quotaCounter = reasonCounter();
    const recheckCounter = reasonCounter();
    const macdCounter = reasonCounter();

    for (const stock of members) {
      if (!stock.roeGate.passed) {
        for (const key of roeFailureCategories(stock)) {
          roeCounter.add(key, ROE_REASON_LABELS[key], stock.code);
        }
      }
    }
    const noReportCount = Math.max(0, denominator - members.length);
    if (noReportCount > 0) {
      roeCounter.map.set('noReport', {
        label: '无年报 / 未覆盖（计入名额分母，不参与 ROE 硬门）',
        count: noReportCount,
        codes: [],
      });
    }
    roePassers.forEach((stock, index) => {
      if (!selected.includes(stock)) {
        quotaCounter.add(
          'quota',
          `行业名额 ${quota} 个，综合评分第 ${index + 1} 名未进入名额`,
          stock.code,
        );
      }
    });
    for (const stock of selected) {
      if (!stock.recheck.passed) {
        for (const [key, label] of stock.recheck.categories) {
          recheckCounter.add(key, label, stock.code);
        }
      }
    }
    for (const stock of rechecked) {
      if (stock.macd.signal !== 'buy') {
        macdCounter.add(
          stock.macd.signal === 'unknown' ? 'macdMissing' : 'macdNoSignal',
          stock.macd.signal === 'unknown' ? 'MACD 数据不足，无法判定' : '未出现零轴上方金叉（无规则买点）',
          stock.code,
        );
      }
    }

    const assignFunnel = (stock) => {
      const rank = ranked.findIndex((item) => item.code === stock.code) + 1;
      const inQuota = selectedCodes.has(stock.code);
      const inRecheck = recheckedCodes.has(stock.code);
      const failureReasons = [];
      if (!stock.roeGate.passed) failureReasons.push(...stock.roeGate.reasons.map((r) => `ROE 硬门：${r}`));
      if (stock.roeGate.passed && !inQuota) {
        failureReasons.push(`行业名额：综合评分第 ${rank} 名，未进入前 ${quota} 个名额`);
      }
      if (inQuota && !stock.recheck.passed) {
        failureReasons.push(...stock.recheck.reasons.map((r) => `硬门复核：${r}`));
      }
      if (inRecheck && stock.macd.signal !== 'buy') {
        failureReasons.push(`MACD：${stock.macd.label}，不构成规则买点`);
      }
      return {
        ...stock,
        funnel: {
          rankInIndustry: rank,
          quota,
          inRoePassers: stock.roeGate.passed,
          inQuota,
          recheckPassed: stock.recheck.passed,
          macdPassed: stock.macd.signal === 'buy',
          recommended: pickCodes.has(stock.code),
          failureReasons,
        },
      };
    };

    const membersWithFunnel = members.map((stock) => {
      const enriched = ranked.find((item) => item.code === stock.code);
      const evaluated = {
        ...enriched,
        roeGate: stock.roeGate,
        recheck: stock.recheck,
        macd: stock.macd,
      };
      return assignFunnel(evaluated);
    });

    const pickList = picks
      .map((stock) => membersWithFunnel.find((item) => item.code === stock.code))
      .filter(Boolean);

    const eliminatedOf = (predicate, reasonOf) =>
      membersWithFunnel
        .filter(predicate)
        .map((stock) => fail(stock.code, stock.name, reasonOf(stock)));

    const limitedEliminated = (list) => list.slice(0, 10);

    const stages = [
      {
        id: 'universe',
        label: '全 A 样本',
        hint: '行业内全部 A 股（含 ST、次新、未过硬门与无年报者），作为名额分母',
        count: denominator,
        removed: 0,
        reasons: [],
        eliminated: [],
        eliminatedTotal: 0,
      },
      {
        id: 'roeGate',
        label: 'ROE 硬门',
        hint: '五年平均 ≥20%、每年 ≥10%、极差 ≤20pp、至少 3 年有效',
        count: roePassers.length,
        removed: denominator - roePassers.length,
        reasons: roeCounter.list(),
        eliminated: limitedEliminated(
          eliminatedOf((stock) => !stock.roeGate.passed, (stock) => stock.roeGate.reasons.join('；')),
        ),
        eliminatedTotal: members.length - roePassers.length,
      },
      {
        id: 'quota',
        label: '行业名额',
        hint: `行业内全部 A 股 ${denominator} 只 × 10%，向下取整，共 ${quota} 个；按 TEAM-W1 得分取前 ${quota} 名`,
        count: selected.length,
        removed: roePassers.length - selected.length,
        quota,
        reasons: quotaCounter.list(),
        eliminated: limitedEliminated(
          eliminatedOf(
            (stock) => stock.roeGate.passed && !selected.includes(stock),
            (stock) => `综合评分第 ${stock.funnel.rankInIndustry} 名，名额 ${quota} 个，未进入`,
          ),
        ),
        eliminatedTotal: roePassers.length - selected.length,
      },
      {
        id: 'recheck',
        label: '硬门复核',
        hint: '对即将展示的年报数据重跑硬门与完整性校验；名额不递补',
        count: rechecked.length,
        removed: selected.length - rechecked.length,
        reasons: recheckCounter.list(),
        eliminated: limitedEliminated(
          eliminatedOf(
            (stock) => selected.includes(stock) && !stock.recheck.passed,
            (stock) => stock.recheck.reasons.join('；'),
          ),
        ),
        eliminatedTotal: selected.length - rechecked.length,
      },
      {
        id: 'macd',
        label: 'MACD 买入信号',
        hint: '最近 10 个交易日零轴上方金叉；仅判定规则信号，不展示行情数值',
        count: picks.length,
        removed: rechecked.length - picks.length,
        reasons: macdCounter.list(),
        eliminated: limitedEliminated(
          eliminatedOf(
            (stock) => stock.recheck.passed && selected.includes(stock) && stock.macd.signal !== 'buy',
            (stock) => stock.macd.label,
          ),
        ),
        eliminatedTotal: rechecked.length - picks.length,
      },
    ];

    return {
      industry,
      universe: denominator,
      coverage: members.length,
      quota,
      roePassCount: roePassers.length,
      selectedCount: selected.length,
      recheckCount: rechecked.length,
      pickCount: pickList.length,
      stages,
      picks: pickList,
      members: membersWithFunnel,
      weightTotal: SCORE_WEIGHTS.reduce((sum, item) => sum + item.weight, 0),
    };
  });

  const totals = {
    universe: groups.reduce((sum, g) => sum + g.universe, 0),
    roePass: groups.reduce((sum, g) => sum + g.roePassCount, 0),
    quota: groups.reduce((sum, g) => sum + g.selectedCount, 0),
    recheck: groups.reduce((sum, g) => sum + g.recheckCount, 0),
    picks: groups.reduce((sum, g) => sum + g.pickCount, 0),
    industries: groups.length,
    macdBuy: groups.reduce((sum, g) => sum + g.pickCount, 0),
  };

  return { groups, totals, latestAnnualYear };
}
