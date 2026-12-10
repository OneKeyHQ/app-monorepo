import platformEnv from '@onekeyhq/shared/src/platformEnv';

type IMarketPerfEntry = {
  name: string;
  time: number;
  detail?: Record<string, unknown>;
};

type IMarketPerfGlobal = typeof globalThis & {
  __onekeyMarketPerf?: IMarketPerfEntry[];
};

export function markMarketPerf(name: string, detail?: Record<string, unknown>) {
  if (!platformEnv.isWeb || typeof performance === 'undefined') {
    return;
  }

  const entries = ((globalThis as IMarketPerfGlobal).__onekeyMarketPerf ??= []);
  entries.push({
    name,
    time: performance.now(),
    detail,
  });
}
