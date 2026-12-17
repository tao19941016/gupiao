(function () {
  'use strict';

  if (!window.STATIC_MODE) return;
  var base = window.SITE_BASE || '';
  var root = document.getElementById('static-stock');
  if (!root) return;

  var code = new URLSearchParams(window.location.search).get('code');
  var el = function (tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  };
  var pct = function (value, digits) {
    if (typeof value !== 'number' || !isFinite(value)) return '—';
    return value.toFixed(digits === undefined ? 1 : digits) + '%';
  };
  var yi = function (value) {
    if (typeof value !== 'number' || !isFinite(value)) return '—';
    return (value / 1e8).toFixed(2) + ' 亿';
  };
  var num = function (value, digits) {
    if (typeof value !== 'number' || !isFinite(value)) return '—';
    return value.toFixed(digits === undefined ? 1 : digits);
  };
  var dateTime = function (iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    var p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  };
  var link = function (href, text, className) {
    var a = el('a', className || '', text);
    a.href = href;
    return a;
  };
  var sectionHead = function (title, note, badge) {
    var head = el('div', 'section-head compact');
    var box = el('div');
    box.appendChild(el('h2', '', title));
    if (note) box.appendChild(el('p', 'muted', note));
    head.appendChild(box);
    if (badge) head.appendChild(badge);
    return head;
  };

  function renderMissing(message) {
    root.textContent = '';
    var box = el('div', 'empty-state');
    box.appendChild(el('strong', '', '未找到该股票'));
    box.appendChild(el('p', '', message || '请检查代码是否为 6 位 A 股代码，或该股票没有可用年报。'));
    root.appendChild(box);
  }

  function metricCard(label, value, note) {
    var card = el('div', 'metric-card');
    card.appendChild(el('span', '', label));
    card.appendChild(el('strong', '', value));
    card.appendChild(el('small', '', note));
    return card;
  }

  function render(detail) {
    var stock = detail.stock;
    var group = detail.group;
    var meta = detail.meta;
    root.textContent = '';

    var crumb = el('nav', 'breadcrumb');
    crumb.appendChild(link(base + '/recommend/', '推荐股票'));
    crumb.appendChild(el('span', '', '/'));
    crumb.appendChild(link(base + '/recommend/#industry-' + group.groupIndex, group.industry));
    crumb.appendChild(el('span', '', '/'));
    crumb.appendChild(el('span', '', stock.name));
    root.appendChild(crumb);

    var head = el('section', 'section-head page-head');
    var headMain = el('div');
    headMain.appendChild(el('span', 'eyebrow', 'STOCK DETAIL · NO QUOTE DATA'));
    var h1 = el('h1', '', stock.name + ' ');
    h1.appendChild(el('span', 'code-inline', stock.code));
    headMain.appendChild(h1);
    headMain.appendChild(el('p', 'muted',
      stock.industry + ' · ' + stock.listedBoard + ' · 最近报告期 ' + stock.latestYear + ' 年年报。' +
      '本页只展示财务口径与规则结果，不展示股价、涨跌幅、成交、市值，也不绘制 K 线。'));
    head.appendChild(headMain);
    var headMeta = el('div', 'head-meta');
    headMeta.appendChild(el('span', 'badge ' + (stock.funnel.recommended ? 'badge-green' : 'badge-gray'),
      stock.funnel.recommended ? '通过全部关卡' : '未进入推荐名单'));
    headMeta.appendChild(el('span', 'muted', group.industry + ' 行业内排名 第 ' + stock.funnel.rankInIndustry + ' / ' + group.universe + ' · 名额 ' + group.quota));
    head.appendChild(headMeta);
    root.appendChild(head);

    var metrics = el('section', 'metric-grid');
    metrics.appendChild(metricCard('五年平均 ROE', pct(stock.roeGate.average, 2), '有效年份 ' + stock.roeGate.validYearCount + ' 年'));
    metrics.appendChild(metricCard('最新扣非归母净利润', yi(stock.latestMetrics.deductedNetProfit), stock.latestYear + ' 年年报'));
    metrics.appendChild(metricCard('最新平均净资产', yi(stock.latestMetrics.avgEquity), '期初与期末均值'));
    metrics.appendChild(metricCard('TEAM-W1 综合得分', num(stock.score.total, 1), '行业内百分位加权 / 100'));
    var signalText = stock.macd.signal === 'buy' ? '买点' : stock.macd.signal === 'hold' ? '多头' : stock.macd.signal === 'wait' ? '无买点' : '待定';
    metrics.appendChild(metricCard('MACD 信号', signalText, stock.macd.label));
    root.appendChild(metrics);

    var grid = el('div', 'grid-2');
    var roeCard = el('section', 'section card');
    roeCard.appendChild(sectionHead('五年 ROE 逐年值', 'ROE = 扣非归母净利润 ÷ 期初期末平均净资产（年报口径）。',
      el('span', 'badge badge-blue', '近 5 个年度')));
    var roeWrap = el('div', 'table-wrap');
    var roeTable = el('table', 'data-table');
    var thead = el('thead');
    var headRow = el('tr');
    ['年度', '扣非归母净利润', '期初净资产', '期末净资产', '平均净资产', 'ROE', '有效性'].forEach(function (label, index) {
      headRow.appendChild(el('th', index >= 1 && index <= 5 ? 'num' : '', label));
    });
    thead.appendChild(headRow);
    roeTable.appendChild(thead);
    var tbody = el('tbody');
    stock.years.forEach(function (year) {
      var tr = el('tr', year.roeValid ? '' : 'row-invalid');
      tr.appendChild(el('td', '', year.year + ' 年'));
      tr.appendChild(el('td', 'num', yi(year.deductedNetProfit)));
      tr.appendChild(el('td', 'num', yi(year.equityBegin)));
      tr.appendChild(el('td', 'num', yi(year.equityEnd)));
      tr.appendChild(el('td', 'num', yi(year.avgEquity)));
      tr.appendChild(el('td', 'num strong', pct(year.roe, 2)));
      var valid = el('td');
      if (year.roeValid) valid.appendChild(el('span', 'badge badge-green', '有效'));
      else {
        var badge = el('span', 'badge badge-gray', '无效');
        badge.title = year.roeReason || '';
        valid.appendChild(badge);
      }
      tr.appendChild(valid);
      tbody.appendChild(tr);
    });
    roeTable.appendChild(tbody);
    roeWrap.appendChild(roeTable);
    roeCard.appendChild(roeWrap);
    if (stock.roeGate.invalidYears.length) {
      var warn = el('div', 'callout callout-warn');
      warn.textContent = '无效年份：' + stock.roeGate.invalidYears.map(function (year) {
        return year.year + ' 年（' + year.reason + '）';
      }).join('；') + '。无效年份不参与均值与极差计算，也不计入有效年数。';
      roeCard.appendChild(warn);
    }
    grid.appendChild(roeCard);

    var gateCard = el('section', 'section card');
    gateCard.appendChild(sectionHead('ROE 硬门判定', '五年平均 ≥20%、单年 ≥10%、极差 ≤20 个百分点、至少 3 年有效。',
      el('span', 'badge ' + (stock.roeGate.passed ? 'badge-green' : 'badge-red'), stock.roeGate.passed ? '通过' : '未通过')));
    var checks = el('ul', 'check-list');
    stock.roeGate.checks.forEach(function (check) {
      var li = el('li', check.passed ? 'is-pass' : 'is-fail');
      li.appendChild(el('span', 'check-icon', check.passed ? '✓' : '✕'));
      var box = el('div');
      box.appendChild(el('strong', '', check.label));
      box.appendChild(el('small', '', check.detail));
      li.appendChild(box);
      checks.appendChild(li);
    });
    gateCard.appendChild(checks);
    var summary = el('dl', 'summary-list');
    [['五年平均', pct(stock.roeGate.average, 2)],
      ['最高 / 最低', pct(stock.roeGate.highest, 2) + ' / ' + pct(stock.roeGate.lowest, 2)],
      ['极差', stock.roeGate.spread === null ? '—' : stock.roeGate.spread.toFixed(2) + ' 个百分点'],
      ['有效年份', stock.roeGate.validYearCount + ' 年']].forEach(function (pair) {
      var row = el('div');
      row.appendChild(el('dt', '', pair[0]));
      row.appendChild(el('dd', '', pair[1]));
      summary.appendChild(row);
    });
    gateCard.appendChild(summary);
    grid.appendChild(gateCard);
    root.appendChild(grid);

    var scoreCard = el('section', 'section card');
    scoreCard.appendChild(sectionHead('TEAM-W1 评分拆解',
      '各项指标按' + stock.industry + '行业内全部股票百分位折算 0~100 分后加权；缺失指标按 0 分计，权重不重分配。',
      el('span', 'badge badge-blue', '总分 ' + num(stock.score.total, 1) + ' / 100')));
    var scoreWrap = el('div', 'table-wrap');
    var scoreTable = el('table', 'data-table');
    var scoreHead = el('thead');
    var scoreHeadRow = el('tr');
    ['指标', '原始值', '行业百分位', '权重', '加权得分', '口径'].forEach(function (label, index) {
      scoreHeadRow.appendChild(el('th', index >= 1 && index <= 4 ? 'num' : '', label));
    });
    scoreHead.appendChild(scoreHeadRow);
    scoreTable.appendChild(scoreHead);
    var scoreBody = el('tbody');
    stock.score.components.forEach(function (item) {
      var tr = el('tr');
      tr.appendChild(el('td', '', item.label));
      tr.appendChild(el('td', 'num', item.unit === '%' ? pct(item.value, 2) : (item.unit === '次' ? num(item.value, 3) + ' 次' : num(item.value, 2))));
      tr.appendChild(el('td', 'num', item.percentile === null ? '缺失' : num(item.percentile, 1)));
      tr.appendChild(el('td', 'num', item.weight + '%'));
      tr.appendChild(el('td', 'num strong', num(item.points, 1)));
      tr.appendChild(el('td', 'cell-desc', item.describe));
      scoreBody.appendChild(tr);
    });
    scoreTable.appendChild(scoreBody);
    scoreWrap.appendChild(scoreTable);
    scoreCard.appendChild(scoreWrap);
    root.appendChild(scoreCard);

    var bottom = el('div', 'grid-2');
    var reasonCard = el('section', 'section card');
    reasonCard.appendChild(sectionHead('推荐理由 / 失败原因', '按漏斗逐级记录，结论可复核。'));
    if (stock.funnel.recommended) {
      var good = el('ul', 'reason-list is-good');
      (stock.recommendationReasons || []).forEach(function (reason) { good.appendChild(el('li', '', reason)); });
      reasonCard.appendChild(good);
    } else {
      reasonCard.appendChild(el('div', 'callout callout-warn', '该股票未通过全部关卡，未进入推荐名单。失败原因如下：'));
      var bad = el('ul', 'reason-list is-bad');
      (stock.funnel.failureReasons.length ? stock.funnel.failureReasons : ['未通过规则筛选']).forEach(function (reason) {
        bad.appendChild(el('li', '', reason));
      });
      reasonCard.appendChild(bad);
      var mini = el('div', 'mini-funnel');
      [['ROE 硬门', stock.funnel.inRoePassers], ['行业名额', stock.funnel.inQuota], ['硬门复核', stock.funnel.recheckPassed], ['MACD', stock.funnel.macdPassed]].forEach(function (pair) {
        mini.appendChild(el('span', pair[1] ? 'is-pass' : 'is-fail', pair[0]));
      });
      reasonCard.appendChild(mini);
    }
    bottom.appendChild(reasonCard);

    var macdCard = el('section', 'section card');
    macdCard.appendChild(sectionHead('MACD 规则信号', '参数 12 / 26 / 9，仅输出信号标签与日期。'));
    var macdBox = el('div', 'macd-card signal-' + stock.macd.signal);
    macdBox.appendChild(el('strong', '', stock.macd.label));
    var signalLine = '信号日期：' + (stock.macd.signalDate || '—');
    if (stock.macd.crossTradingDaysAgo !== undefined && stock.macd.crossTradingDaysAgo !== null) {
      signalLine += '（距最新交易日 ' + stock.macd.crossTradingDaysAgo + ' 个交易日）';
    }
    macdBox.appendChild(el('p', '', signalLine));
    macdBox.appendChild(el('p', 'muted', '最近 10 个交易日内 DIF 上穿 DEA（金叉），且金叉当日 DIF > 0。'));
    macdCard.appendChild(macdBox);
    macdCard.appendChild(el('p', 'footnote', '为遵守“不展示行情”的产品约束，本页不展示收盘价、DIF/DEA 数值、成交量或 K 线；信号由服务端用公开日线在内存中计算后只保留标签，计算完成即丢弃价格序列。'));
    macdCard.appendChild(el('div', 'callout callout-info', '数据批次 ' + meta.batchId + '｜数据基准日 ' + meta.asOfDate + '｜报告期 ' + stock.latestYear + ' 年'));
    bottom.appendChild(macdCard);
    root.appendChild(bottom);

    var actions = el('div', 'page-actions');
    actions.appendChild(link(base + '/recommend/#industry-' + group.groupIndex, '返回推荐列表', 'btn btn-ghost'));
    actions.appendChild(link(base + '/methodology/', '查看计算口径', 'btn btn-ghost'));
    actions.appendChild(link(base + '/data-sources/', '查看数据来源', 'btn btn-ghost'));
    root.appendChild(actions);
  }

  if (!code) {
    renderMissing('请在地址后添加 ?code=股票代码，例如 stock.html?code=600519。');
    return;
  }
  root.textContent = '';
  root.appendChild(el('div', 'static-loading', '正在加载 ' + code + ' 的静态快照…'));
  fetch(base + '/data/stocks/' + encodeURIComponent(code) + '.json', { headers: { Accept: 'application/json' } })
    .then(function (response) {
      if (response.status === 404) throw new Error('该代码没有可用年报或代码不存在。');
      if (!response.ok) throw new Error('静态数据加载失败（HTTP ' + response.status + '）');
      return response.json();
    })
    .then(render)
    .catch(function (error) {
      renderMissing(error.message);
    });
})();
