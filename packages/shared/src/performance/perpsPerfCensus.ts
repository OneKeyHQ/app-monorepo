import { defaultLogger } from '../logger/logger';
import {
  LogLevel,
  NativeLogger,
} from '../modules3rdParty/react-native-file-logger';
import platformEnv from '../platformEnv';

/**
 * Perps data-path census: per-runtime counters for the Hyperliquid realtime
 * pipeline (bg WS frames → appEventBus → SharedRPC → main parse/dispatch →
 * React renders) plus a JS thread lag sampler.
 *
 * Diagnostic-only. Flip PERPS_PERF_CENSUS_ENABLED locally (never commit it
 * as true) and reload both runtimes; every call is a constant-false early
 * return otherwise. Each runtime (main / bg on iOS & Android) keeps its own counters
 * and writes one `[PerpsPerfCensus]` line per window to the native file log.
 */

const PERPS_PERF_CENSUS_ENABLED = false;

const CENSUS_PREFIX = '[PerpsPerfCensus]';
const CENSUS_WINDOW_MS = 10_000;
const LAG_SAMPLE_INTERVAL_MS = 50;
// React Native fires JS timers on frame boundaries, so a 50ms interval often
// lands one 16.7ms frame late without any blocking. Only a drift beyond two
// frames means the JS thread was actually busy.
const LAG_BLOCK_THRESHOLD_MS = 34;
const LAG_LONG_BLOCK_THRESHOLD_MS = 100;

type ICensusMetric = {
  count: number;
  sum: number;
  max: number;
};

const metrics = new Map<string, ICensusMetric>();
let flushTimer: ReturnType<typeof setInterval> | null = null;
let lagTimer: ReturnType<typeof setInterval> | null = null;
let windowStartedAt = 0;

function now(): number {
  if (
    typeof performance !== 'undefined' &&
    typeof performance.now === 'function'
  ) {
    return performance.now();
  }
  return Date.now();
}

function getRuntimeLabel(): string {
  if (platformEnv.isNativeBackgroundThread) return 'bg';
  if (platformEnv.isNativeMainThread) return 'main';
  return 'single';
}

export function isPerpsPerfCensusEnabled(): boolean {
  return PERPS_PERF_CENSUS_ENABLED && process.env.NODE_ENV !== 'production';
}

function addMetric(name: string, value: number) {
  const metric = metrics.get(name);
  if (metric) {
    metric.count += 1;
    metric.sum += value;
    if (value > metric.max) metric.max = value;
    return;
  }
  metrics.set(name, { count: 1, sum: value, max: value });
}

function flushCensus() {
  const elapsed = now() - windowStartedAt;
  windowStartedAt = now();
  if (metrics.size === 0) return;
  const entries: Record<string, [number, number, number]> = {};
  for (const [name, metric] of [...metrics].toSorted(([a], [b]) =>
    a.localeCompare(b),
  )) {
    entries[name] = [
      metric.count,
      Math.round(metric.sum * 10) / 10,
      Math.round(metric.max * 10) / 10,
    ];
  }
  metrics.clear();
  const line = `${CENSUS_PREFIX} ${JSON.stringify({
    runtime: getRuntimeLabel(),
    windowMs: Math.round(elapsed),
    // name: [count, sum, max]
    metrics: entries,
  })}`;
  if (platformEnv.isNative) {
    try {
      NativeLogger.write(LogLevel.Info, line);
    } catch {
      // Diagnostic-only; never let logging affect the data path.
    }
    return;
  }
  defaultLogger.perp.common.perpPerfCensus({ line });
}

function startLagSampler() {
  let last = now();
  lagTimer = setInterval(() => {
    const current = now();
    const drift = current - last - LAG_SAMPLE_INTERVAL_MS;
    last = current;
    if (drift > LAG_BLOCK_THRESHOLD_MS) {
      addMetric('lag.block', drift);
      if (drift > LAG_LONG_BLOCK_THRESHOLD_MS) {
        addMetric('lag.longBlock', drift);
      }
    }
  }, LAG_SAMPLE_INTERVAL_MS);
}

function ensureStarted() {
  if (flushTimer) return;
  windowStartedAt = now();
  flushTimer = setInterval(flushCensus, CENSUS_WINDOW_MS);
  startLagSampler();
}

/** Count one occurrence; `value` accumulates into the metric's sum/max. */
export function recordPerpsCensus(name: string, value = 1) {
  if (!isPerpsPerfCensusEnabled()) return;
  ensureStarted();
  addMetric(name, value);
}

/** Start a timer; call the returned function to record elapsed ms. */
export function startPerpsCensusTimer(name: string): () => void {
  if (!isPerpsPerfCensusEnabled()) return noop;
  const startedAt = now();
  return () => recordPerpsCensus(name, now() - startedAt);
}

function noop() {}

export function stopPerpsPerfCensusForTest() {
  if (flushTimer) clearInterval(flushTimer);
  if (lagTimer) clearInterval(lagTimer);
  flushTimer = null;
  lagTimer = null;
  metrics.clear();
}
