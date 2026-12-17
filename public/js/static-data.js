(function () {
  'use strict';

  // 仅静态站启用：拦截现有 /api/* 请求，改为读取构建时导出的脱敏 JSON 快照。
  if (!window.STATIC_MODE) return;

  var originalFetch = window.fetch.bind(window);
  var cache = {};
  var dataUrl = function (name) {
    return (window.SITE_BASE || '') + '/data/' + name;
  };
  var load = function (name) {
    if (!cache[name]) {
      cache[name] = originalFetch(dataUrl(name), { headers: { Accept: 'application/json' } }).then(function (response) {
        if (!response.ok) throw new Error('静态数据加载失败：' + name + '（HTTP ' + response.status + '）');
        return response.json();
      });
    }
    return cache[name];
  };
  var reply = function (data) {
    return Promise.resolve(
      new Response(JSON.stringify(data), {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      }),
    );
  };

  function filterNews(data, params) {
    var q = (params.get('q') || '').trim().toLowerCase();
    var source = params.get('source') || '';
    var range = params.get('range') || 'all';
    var windows = { '24h': 24, '7d': 168, '30d': 720 };
    var items = data.items.filter(function (item) {
      if (q && !((item.title || '') + (item.summary || '') + (item.source || '')).toLowerCase().includes(q)) return false;
      if (source && item.source !== source) return false;
      if (range !== 'all' && windows[range] && data.referenceTime) {
        var hours = (new Date(data.referenceTime) - new Date(item.publishedAt)) / 3600000;
        if (hours > windows[range]) return false;
      }
      return true;
    });
    items.sort(function (a, b) { return new Date(b.publishedAt) - new Date(a.publishedAt); });
    return {
      items: items,
      total: items.length,
      sources: data.sources,
      referenceTime: data.referenceTime,
      range: range,
    };
  }

  function filterFinancials(data, params) {
    var q = (params.get('q') || '').trim().toLowerCase();
    var industry = params.get('industry') || '';
    var year = params.get('year') || '';
    var sort = params.get('sort') || 'roe';
    var page = Number(params.get('page')) || Number(window.__STATIC_PAGE__) || 1;
    window.__STATIC_PAGE__ = null;
    var latestByCode = {};
    if (!year) {
      data.items.forEach(function (row) {
        if (!latestByCode[row.code] || row.year > latestByCode[row.code]) latestByCode[row.code] = row.year;
      });
    }
    var rows = data.items.filter(function (row) {
      if (industry && row.industry !== industry) return false;
      if (year && String(row.year) !== year) return false;
      if (!year && row.year !== latestByCode[row.code]) return false;
      if (q && !((row.code || '') + (row.name || '') + (row.industry || '')).toLowerCase().includes(q)) return false;
      return true;
    });
    var sorters = {
      roe: function (a, b) { return (b.roe === null ? -Infinity : b.roe) - (a.roe === null ? -Infinity : a.roe); },
      deductedNetProfit: function (a, b) {
        return (b.deductedNetProfit === null ? -Infinity : b.deductedNetProfit) - (a.deductedNetProfit === null ? -Infinity : a.deductedNetProfit);
      },
      netMargin: function (a, b) { return (b.netMargin === null ? -Infinity : b.netMargin) - (a.netMargin === null ? -Infinity : a.netMargin); },
      debtRatio: function (a, b) {
        return (a.debtRatio === null ? Infinity : a.debtRatio) - (b.debtRatio === null ? Infinity : b.debtRatio);
      },
      code: function (a, b) { return a.code.localeCompare(b.code); },
    };
    rows.sort(function (a, b) {
      var result = (sorters[sort] || sorters.roe)(a, b);
      return result || a.code.localeCompare(b.code);
    });
    var safePageSize = 20;
    var total = rows.length;
    var totalPages = Math.max(1, Math.ceil(total / safePageSize));
    var safePage = Math.min(Math.max(page, 1), totalPages);
    return {
      items: rows.slice((safePage - 1) * safePageSize, safePage * safePageSize),
      total: total,
      page: safePage,
      pageSize: safePageSize,
      totalPages: totalPages,
      years: data.years,
      industries: data.industries,
      year: year,
      sort: sort,
    };
  }

  function filterDisclosures(data, params) {
    var kind = params.get('kind') || '';
    var q = (params.get('q') || '').trim().toLowerCase();
    var items = data.items.filter(function (item) {
      if (kind && item.kind !== kind) return false;
      if (q && !((item.code || '') + (item.name || '') + (item.title || '') + (item.summary || '') + (item.noticeType || '')).toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
    return {
      items: items.slice(0, 120),
      total: items.length,
      overallTotal: data.overallTotal,
      counts: data.counts,
      kind: kind,
      q: q,
      fetchedAt: data.fetchedAt,
    };
  }

  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : input && input.url;
    try {
      var parsed = new URL(url, window.location.href);
      var params = parsed.searchParams;
      if (parsed.pathname === '/api/news') {
        return load('news.json').then(function (data) { return reply(filterNews(data, params)); });
      }
      if (parsed.pathname === '/api/financials') {
        return load('financials.json').then(function (data) { return reply(filterFinancials(data, params)); });
      }
      if (parsed.pathname === '/api/disclosures') {
        return load('disclosures.json').then(function (data) { return reply(filterDisclosures(data, params)); });
      }
    } catch (error) {
      // 解析失败时回退到原始 fetch
    }
    return originalFetch(input, init);
  };

  document.addEventListener('DOMContentLoaded', function () {
    var form = document.querySelector('form[data-api]');
    if (!form) return;
    var params = new URLSearchParams(window.location.search);
    window.__STATIC_PAGE__ = params.get('page');
    params.forEach(function (value, key) {
      var field = form.elements[key];
      if (field) field.value = value;
    });
    if (Array.from(params.keys()).some(function (key) { return key !== 'page'; }) || params.get('page')) {
      setTimeout(function () {
        form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      }, 0);
    }
  });
})();
