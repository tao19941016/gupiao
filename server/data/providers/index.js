import { createSeedProvider } from './seed.js';

/**
 * Provider 注册表。新增真实数据源时：
 * 1. 在 providers/ 下实现 { name, describe, fetchSnapshot }；
 * 2. 在此处注册，并通过环境变量 DATA_PROVIDER 切换；
 * 3. 确保 provider 不返回价格/成交/市值等行情字段。
 */
const REGISTRY = {
  seed: createSeedProvider,
};

export function createProvider(name, config) {
  const factory = REGISTRY[name];
  if (!factory) {
    throw new Error(`未知的 DATA_PROVIDER=${name}，可用值：${Object.keys(REGISTRY).join(', ')}`);
  }
  return factory({ ...config, name });
}

export const providerNames = Object.keys(REGISTRY);
