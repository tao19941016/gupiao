(function () {
  'use strict';

  var fmtPct = function (value, digits) {
    if (typeof value !== 'number' || !isFinite(value)) return '—';
    return value.toFixed(digits === undefined ? 1 : digits) + '%';
  };
  var fmtYi = function (value) {
    if (typeof value !== 'number' || !isFinite(value)) return '—';
    return (value / 1e8).toFixed(2) + ' 亿';
  };
  var fmtDateTime = function (iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    var p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  };

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function stateBox(title, message, retry) {
    var box = el('div', 'empty-state');
    box.appendChild(el('strong', '', title));
    if (message) box.appendChild(el('p', '', message));
    if (retry) {
      var actions = el('div', 'hero-actions');
      var button = el('button', 'btn btn-primary', '重试');
      button.type = 'button';
      button.addEventListener('click', retry);
      actions.appendChild(button);
      box.appendChild(actions);
    }
    return box;
  }

  function setStatus(node, text, isError) {
    if (!node) return;
    node.textContent = text;
    node.classList.toggle('is-error', !!isError);
  }

  function fetchJson(url) {
    return fetch(url, { headers: { Accept: 'application/json' } }).then(function (response) {
      return response.json().then(function (data) {
        if (!response.ok) {
          var message = data && data.error && data.error.message ? data.error.message : '请求失败（HTTP ' + response.status + '）';
          throw new Error(message);
        }
        return data;
      });
    });
  }

  function debounce(fn, wait) {
    var timer = null;
    return function () {
      var args = arguments;
      var self = this;
      clearTimeout(timer);
      timer = setTimeout(function () { fn.apply(self, args); }, wait);
    };
  }

  /* ---------------- 财经新闻 ---------------- */
  function setupNews() {
    var form = document.getElementById('news-filter');
    var list = document.getElementById('news-list');
    var status = document.getElementById('news-status');
    if (!form || !list || !status) return;

    var renderItem = function (item) {
      var article = el('article', 'news-item');
      var meta = el('div', 'news-meta');
      meta.appendChild(el('span', 'tag', item.source));
      var time = el('time', '', fmtDateTime(item.publishedAt));
      time.setAttribute('datetime', item.publishedAt);
      meta.appendChild(time);
      meta.appendChild(el('span', 'muted', '入库 ' + fmtDateTime(item.ingestedAt)));
      article.appendChild(meta);

      var title = el('h2');
      var link = el('a', '', item.title);
      link.href = item.url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer nofollow';
      title.appendChild(link);
      article.appendChild(title);
      article.appendChild(el('p', '', item.summary));
      article.appendChild(el('span', 'ext-link', '查看外链原文 ↗'));
      return article;
    };

    var load = function () {
      var params = new URLSearchParams(new FormData(form));
      list.classList.add('is-loading');
      list.textContent = '';
      for (var i = 0; i < 3; i += 1) list.appendChild(el('div', 'skeleton-card'));
      setStatus(status, '正在加载新闻…');

      var request = fetchJson('/api/news?' + params.toString());
      request.then(function (data) {
        list.classList.remove('is-loading');
        list.textContent = '';
        if (!data.items.length) {
          list.appendChild(stateBox('没有匹配的新闻', '尝试更换关键词、来源或时间范围。', load));
          setStatus(status, '共 0 条');
        } else {
          data.items.forEach(function (item) { list.appendChild(renderItem(item)); });
          setStatus(status, '共 ' + data.items.length + ' 条，按发布时间倒序');
        }
        var url = new URL(window.location.href);
        url.search = params.toString();
        window.history.replaceState({}, '', url.toString());
      }).catch(function (error) {
        list.classList.remove('is-loading');
        list.textContent = '';
        list.appendChild(stateBox('新闻加载失败', error.message, load));
        setStatus(status, '加载失败：' + error.message, true);
      });
    };

    form.addEventListener('submit', function (event) {
      event.preventDefault();
      load();
    });
    form.querySelectorAll('select').forEach(function (select) {
      select.addEventListener('change', load);
    });
    var search = form.querySelector('input[name="q"]');
    if (search) search.addEventListener('input', debounce(load, 350));
    document.querySelectorAll('a[href="/news"]').forEach(function (link) {
      link.addEventListener('click', function () { /* 保持默认整页跳转，重置筛选 */ });
    });
  }

  /* ---------------- 财报中心 ---------------- */
  function setupFinancials() {
    var form = document.getElementById('financial-filter');
    var body = document.getElementById('financial-body');
    var status = document.getElementById('financial-status');
    var pagination = document.getElementById('financial-pagination');
    if (!form || !body || !status) return;

    var renderRow = function (row) {
      var tr = el('tr');

      var stockCell = el('td');
      var stockLink = el('a', 'stock-link', row.name);
      stockLink.href = window.STATIC_MODE
        ? (window.SITE_BASE || '') + '/stock.html?code=' + row.code
        : '/stocks/' + row.code;
      stockCell.appendChild(stockLink);
      stockCell.appendChild(el('span', 'code', row.code));
      tr.appendChild(stockCell);

      tr.appendChild(el('td', '', row.industry));

      var yearCell = el('td', '', row.year + ' 年');
      yearCell.appendChild(el('small', 'cell-note', row.reportType || '年报'));
      tr.appendChild(yearCell);

      tr.appendChild(el('td', 'num', fmtYi(row.deductedNetProfit)));
      tr.appendChild(el('td', 'num', fmtYi(row.equityBegin)));
      tr.appendChild(el('td', 'num', fmtYi(row.equityEnd)));
      tr.appendChild(el('td', 'num', fmtYi(row.avgEquity)));
      tr.appendChild(el('td', 'num strong', fmtPct(row.roe, 2)));
      tr.appendChild(el('td', 'num', fmtPct(row.netMargin)));
      tr.appendChild(el('td', 'num', fmtPct(row.debtRatio)));

      var gateCell = el('td');
      var badge = el('span', 'badge ' + (row.gatePassed ? 'badge-green' : 'badge-gray'),
        row.gatePassed ? '通过（均值 ' + fmtPct(row.gateAverage) + '）' : '未通过');
      gateCell.appendChild(badge);
      tr.appendChild(gateCell);

      return tr;
    };

    var renderPagination = function (data, params) {
      if (!pagination) return;
      pagination.textContent = '';
      var pageBase = window.STATIC_MODE ? form.getAttribute('action') || '/financials' : '/financials';
      var build = function (page, label, disabled) {
        var link = el('a', 'page-link' + (disabled ? ' is-disabled' : ''), label);
        var next = new URLSearchParams(params.toString());
        next.set('page', String(page));
        link.href = pageBase + '?' + next.toString();
        return link;
      };
      pagination.appendChild(build(Math.max(1, data.page - 1), '上一页', data.page <= 1));
      pagination.appendChild(el('span', 'page-info', '第 ' + data.page + ' / ' + data.totalPages + ' 页'));
      pagination.appendChild(build(Math.min(data.totalPages, data.page + 1), '下一页', data.page >= data.totalPages));
    };

    var load = function () {
      var params = new URLSearchParams(new FormData(form));
      params.delete('page');
      body.textContent = '';
      for (var i = 0; i < 4; i += 1) {
        var tr = el('tr');
        var td = el('td');
        td.colSpan = 11;
        td.appendChild(el('div', 'skeleton-row'));
        tr.appendChild(td);
        body.appendChild(tr);
      }
      setStatus(status, '正在加载财报数据…');

      fetchJson('/api/financials?' + params.toString()).then(function (data) {
        body.textContent = '';
        if (!data.items.length) {
          var tr = el('tr');
          var td = el('td');
          td.colSpan = 11;
          td.appendChild(stateBox('没有匹配的财报数据', '尝试更换行业、报告期或搜索词。', load));
          tr.appendChild(td);
          body.appendChild(tr);
        } else {
          data.items.forEach(function (row) { body.appendChild(renderRow(row)); });
        }
        setStatus(status, '共 ' + data.total + ' 条，第 ' + data.page + ' / ' + data.totalPages + ' 页');
        renderPagination(data, params);
        var url = new URL(window.location.href);
        url.search = params.toString();
        window.history.replaceState({}, '', url.toString());
      }).catch(function (error) {
        body.textContent = '';
        var tr = el('tr');
        var td = el('td');
        td.colSpan = 11;
        td.appendChild(stateBox('财报数据加载失败', error.message, load));
        tr.appendChild(td);
        body.appendChild(tr);
        setStatus(status, '加载失败：' + error.message, true);
      });
    };

    form.addEventListener('submit', function (event) {
      event.preventDefault();
      load();
    });
    form.querySelectorAll('select').forEach(function (select) {
      select.addEventListener('change', load);
    });
    var search = form.querySelector('input[name="q"]');
    if (search) search.addEventListener('input', debounce(load, 350));
  }

  /* ---------------- 业绩预告 / 公告 ---------------- */
  function setupDisclosures() {
    var form = document.getElementById('disclosure-filter');
    var body = document.getElementById('disclosure-body');
    var status = document.getElementById('disclosure-status');
    if (!form || !body || !status) return;

    var renderRow = function (item) {
      var tr = el('tr');
      var typeCell = el('td');
      typeCell.appendChild(el('span', 'badge ' + (item.kind === 'forecast' ? 'badge-amber' : 'badge-blue'),
        item.kind === 'forecast' ? '业绩预告' : '公告'));
      typeCell.appendChild(el('small', 'cell-note', item.noticeType || '—'));
      tr.appendChild(typeCell);

      var stockCell = el('td');
      var stockLink = el('a', 'stock-link', item.name || item.code);
      stockLink.href = window.STATIC_MODE
        ? (window.SITE_BASE || '') + '/stock.html?code=' + item.code
        : '/stocks/' + item.code;
      stockCell.appendChild(stockLink);
      stockCell.appendChild(el('span', 'code', item.code));
      tr.appendChild(stockCell);

      var titleCell = el('td', 'cell-desc');
      if (item.url) {
        var link = el('a', '', item.title);
        link.href = item.url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer nofollow';
        titleCell.appendChild(link);
      } else {
        titleCell.appendChild(el('span', '', item.title));
      }
      if (item.summary) titleCell.appendChild(el('small', 'cell-note', item.summary));
      tr.appendChild(titleCell);

      tr.appendChild(el('td', 'nowrap', item.reportDate || '—'));
      tr.appendChild(el('td', 'nowrap', item.noticeDate || '—'));

      var keyCell = el('td', 'num cell-desc');
      if (item.kind === 'forecast') {
        keyCell.appendChild(el('span', '', item.metric || '—'));
        if (item.amountLower !== null || item.amountUpper !== null) {
          var amount = '预计 ' + fmtYi(item.amountLower);
          if (item.amountUpper !== null && item.amountUpper !== item.amountLower) amount += ' – ' + fmtYi(item.amountUpper);
          keyCell.appendChild(el('small', 'cell-note', amount));
        }
        if (item.changeLower !== null || item.changeUpper !== null) {
          var change = '同比 ' + fmtPct(item.changeLower);
          if (item.changeUpper !== null && item.changeUpper !== item.changeLower) change += ' – ' + fmtPct(item.changeUpper);
          keyCell.appendChild(el('small', 'cell-note', change));
        }
      } else {
        keyCell.appendChild(el('span', 'muted', '公告分类：' + (item.noticeType || '—')));
      }
      tr.appendChild(keyCell);
      tr.appendChild(el('td', 'cell-desc', item.source || '—'));
      return tr;
    };

    var load = function () {
      var params = new URLSearchParams(new FormData(form));
      body.textContent = '';
      var loading = el('tr');
      var loadingCell = el('td');
      loadingCell.colSpan = 7;
      loadingCell.appendChild(el('div', 'skeleton-row'));
      loading.appendChild(loadingCell);
      body.appendChild(loading);
      setStatus(status, '正在加载业绩公告…');

      fetchJson('/api/disclosures?' + params.toString()).then(function (data) {
        body.textContent = '';
        if (!data.items.length) {
          var empty = el('tr');
          var cell = el('td');
          cell.colSpan = 7;
          cell.appendChild(stateBox('暂无匹配的业绩预告或公告', '尝试更换类型或关键词。', load));
          empty.appendChild(cell);
          body.appendChild(empty);
        } else {
          data.items.forEach(function (item) { body.appendChild(renderRow(item)); });
        }
        setStatus(status, '共 ' + data.total + ' 条，按公告日期倒序');
        var url = new URL(window.location.href);
        url.search = params.toString();
        window.history.replaceState({}, '', url.toString());
      }).catch(function (error) {
        body.textContent = '';
        var row = el('tr');
        var cell = el('td');
        cell.colSpan = 7;
        cell.appendChild(stateBox('公告加载失败', error.message, load));
        row.appendChild(cell);
        body.appendChild(row);
        setStatus(status, '加载失败：' + error.message, true);
      });
    };

    form.addEventListener('submit', function (event) {
      event.preventDefault();
      load();
    });
    form.querySelectorAll('select').forEach(function (select) {
      select.addEventListener('change', load);
    });
    var search = form.querySelector('input[name="q"]');
    if (search) search.addEventListener('input', debounce(load, 350));
  }

  document.addEventListener('DOMContentLoaded', function () {
    setupNews();
    setupFinancials();
    setupDisclosures();
  });
})();
