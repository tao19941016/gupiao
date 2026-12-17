import { sleep } from './sources/http.js';

/**
 * 有并发上限的任务执行器，保持输入顺序返回结果。
 * 用于全市场批量抓取：控制并发、避免触发公开接口限流。
 */
export async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const size = Math.max(1, Math.min(limit || 1, items.length || 1));

  async function run() {
    while (true) {
      const index = cursor;
      cursor += 1;
      if (index >= items.length) return;
      results[index] = await worker(items[index], index);
    }
  }

  await Promise.all(Array.from({ length: size }, run));
  return results;
}

export function chunk(items, size) {
  const output = [];
  for (let index = 0; index < items.length; index += size) {
    output.push(items.slice(index, index + size));
  }
  return output;
}

export async function throttle(ms) {
  if (ms > 0) await sleep(ms);
}
