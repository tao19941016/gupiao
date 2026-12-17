import { createSeedProvider } from './seed.js';
import { createPublicProvider } from './public.js';

/**
 * Provider 注册表：
 * - public：真实公开数据（SQLite 落库），默认；
 * - seed：第一阶段样例数据，保留用于离线演示与测试。
 * 新增数据源时实现 { name, describe, fetchSnapshot } 并在此注册。
 */
const REGISTRY = {
  seed: createSeedProvider,
  public: createPublicProvider,
};

export function createProvider(name, config) {
  const factory = REGISTRY[name];
  if (!factory) {
    throw new Error(`未知的 DATA_PROVIDER=${name}，可用值：${Object.keys(REGISTRY).join(', ')}`);
  }
  return factory({ ...config, name });
}

export const providerNames = Object.keys(REGISTRY);
