import { ProxyAgent } from 'undici';

const DEFAULT_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Safari/537.36',
  Accept: 'application/json,text/plain,*/*',
  'Accept-Language': 'zh-CN,zh;q=0.9',
};

const proxies = new Map();

function resolveProxy(targetUrl) {
  const target = new URL(targetUrl);
  const noProxy = String(process.env.NO_PROXY || process.env.no_proxy || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  if (noProxy.some((item) => item === '*' || target.hostname === item || target.hostname.endsWith(`.${item}`))) {
    return null;
  }
  return (
    process.env.HTTPS_PROXY ||
    process.env.https_proxy ||
    process.env.HTTP_PROXY ||
    process.env.http_proxy ||
    null
  );
}

function dispatcherFor(url) {
  const proxy = resolveProxy(url);
  if (!proxy) return undefined;
  if (!proxies.has(proxy)) proxies.set(proxy, new ProxyAgent(proxy));
  return proxies.get(proxy);
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class HttpError extends Error {
  constructor(message, { status = 0, url = '', body = '' } = {}) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.url = url;
    this.body = body;
  }
}

/**
 * 带超时、代理与重试的 JSON GET。
 * 代理取自 HTTPS_PROXY/HTTP_PROXY 环境变量，未配置时直连，便于本地与服务器部署。
 */
export async function getJson(
  url,
  { timeoutMs = 20000, retries = 3, headers = {}, label = '' } = {},
) {
  let lastError = null;
  for (let attempt = 1; attempt <= Math.max(1, retries); attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, {
        method: 'GET',
        headers: { ...DEFAULT_HEADERS, ...headers },
        dispatcher: dispatcherFor(url),
        signal: controller.signal,
      });
      const text = await response.text();
      if (!response.ok) {
        throw new HttpError(`HTTP ${response.status}${label ? `（${label}）` : ''}`, {
          status: response.status,
          url,
          body: text.slice(0, 300),
        });
      }
      const cleaned = text.replace(/^\uFEFF/, '').trim();
      try {
        return JSON.parse(cleaned);
      } catch (error) {
        throw new HttpError(`响应不是合法 JSON${label ? `（${label}）` : ''}：${cleaned.slice(0, 120)}`, {
          status: response.status,
          url,
          body: cleaned.slice(0, 300),
        });
      }
    } catch (error) {
      lastError = error.name === 'AbortError' ? new HttpError(`请求超时（${timeoutMs}ms）`, { url }) : error;
      if (attempt < retries) await sleep(Math.min(4000, 500 * attempt));
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError;
}

export function buildUrl(base, params) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue;
    search.set(key, String(value));
  }
  return `${base}?${search.toString()}`;
}
