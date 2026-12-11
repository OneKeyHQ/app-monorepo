import { useSyncExternalStore } from 'react';

import type { IStakeTransactionConfirmation } from '@onekeyhq/shared/types/staking';

import { USD_AI_ARBITRUM_ADDRESSES } from './planner';

import type {
  IUSDaiFundingRecord,
  IUSDaiFundingStep,
  TUSDaiFundingRoute,
  TUSDaiFundingStepKind,
} from './types';
import type { IStakeTaskProgressStep } from '../components/StakeProgress';

export type IUSDaiRouteNode = NonNullable<
  NonNullable<
    NonNullable<IStakeTransactionConfirmation['transactionDetails']>['data']
  >['swapRoute']
>[number];

export type IUSDaiRouteLogos = {
  usdc: string;
  pyusd: string;
  usdAi: string;
  sUSDai: string;
};

export const DEFAULT_USD_AI_ROUTE_LOGOS: IUSDaiRouteLogos = {
  usdc: 'https://uni.onekey-asset.com/static/token/usdc.png',
  pyusd: 'https://uni.onekey-asset.com/static/token/pyusd.png',
  usdAi: 'https://uni.onekey-asset.com/static/token/usdai.png',
  sUSDai: 'https://uni.onekey-asset.com/static/token/susdai.png',
};

const STORAGE_KEY_PREFIX = 'onekey-earn-usdai-funding-v1:';
const recordMap = new Map<string, IUSDaiFundingRecord>();
const listeners = new Set<() => void>();

function notifyListeners() {
  listeners.forEach((listener) => listener());
}

function buildScopeKey({
  accountId,
  networkId,
  vault,
}: {
  accountId: string;
  networkId: string;
  vault: string;
}): string {
  return `${accountId}|${networkId}|${vault.toLowerCase()}`;
}

function readWebStorage(scopeKey: string): IUSDaiFundingRecord | undefined {
  try {
    if (typeof globalThis.localStorage === 'undefined') return undefined;
    const raw = globalThis.localStorage.getItem(
      `${STORAGE_KEY_PREFIX}${scopeKey}`,
    );
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as IUSDaiFundingRecord;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      !Array.isArray(parsed.steps) ||
      typeof parsed.route !== 'string'
    ) {
      return undefined;
    }
    return parsed;
  } catch {
    return undefined;
  }
}

function writeWebStorage(
  scopeKey: string,
  record: IUSDaiFundingRecord | undefined,
): void {
  try {
    if (typeof globalThis.localStorage === 'undefined') return;
    const storageKey = `${STORAGE_KEY_PREFIX}${scopeKey}`;
    if (record) {
      globalThis.localStorage.setItem(storageKey, JSON.stringify(record));
    } else {
      globalThis.localStorage.removeItem(storageKey);
    }
  } catch {
    // Best-effort persistence on web; in-memory state remains authoritative in session.
  }
}

export function getUSDaiFundingRecord(params: {
  accountId: string;
  networkId: string;
  vault: string;
}): IUSDaiFundingRecord | undefined {
  if (!params.accountId || !params.networkId || !params.vault) return undefined;
  const scopeKey = buildScopeKey(params);
  if (recordMap.has(scopeKey)) {
    return recordMap.get(scopeKey);
  }
  const restored = readWebStorage(scopeKey);
  if (restored) {
    recordMap.set(scopeKey, restored);
  }
  return restored;
}

export function saveUSDaiFundingRecord(record: IUSDaiFundingRecord): void {
  const scopeKey = buildScopeKey({
    accountId: record.accountId,
    networkId: record.networkId,
    vault: record.vault,
  });
  recordMap.set(scopeKey, record);
  writeWebStorage(scopeKey, record);
  notifyListeners();
}

export function clearUSDaiFundingRecord(params: {
  accountId: string;
  networkId: string;
  vault: string;
}): void {
  if (!params.accountId || !params.networkId || !params.vault) return;
  const scopeKey = buildScopeKey(params);
  recordMap.delete(scopeKey);
  writeWebStorage(scopeKey, undefined);
  notifyListeners();
}

function subscribeFundingRecords(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useUSDaiFundingRecord(params: {
  accountId: string;
  networkId: string;
  vault: string;
}): IUSDaiFundingRecord | undefined {
  return useSyncExternalStore(subscribeFundingRecords, () =>
    getUSDaiFundingRecord(params),
  );
}

type IUSDaiSwapQuoteLike = {
  info?: {
    provider?: string;
    providerName?: string;
  };
};

/**
 * Matches LI.FI swap quotes across OneKey Swap provider identifier variants
 * (`SwapLifi`, `lifi`, `Li.fi`). Route A strictly requires LI.FI so onchain
 * attribution via `LiFiGenericSwapCompleted(integrator="onekey")` holds.
 */
export function isLifiSwapQuote(
  quote: IUSDaiSwapQuoteLike | undefined,
): boolean {
  const provider = quote?.info?.provider?.toLowerCase() ?? '';
  const providerName = quote?.info?.providerName?.toLowerCase() ?? '';
  return (
    provider.includes('lifi') ||
    provider.includes('li.fi') ||
    providerName.includes('lifi') ||
    providerName.includes('li.fi')
  );
}

export function formatUSDaiSwapProviderLabel(
  quote: IUSDaiSwapQuoteLike | undefined,
): string {
  if (!quote) return 'LI.FI';
  if (isLifiSwapQuote(quote)) return 'LI.FI';
  return quote.info?.providerName?.trim() || quote.info?.provider || 'Swap';
}

/**
 * Builds visual route nodes for `<EarnSwapRoute>` matching Figma C1/C2:
 * - Route A (1-step default): USDC --[LI.FI]--> sUSDai
 * - Route C (3-step fallback/switch): USDC --[LI.FI]--> PYUSD --[Mint]--> USDai --[Deposit]--> sUSDai
 */
export function buildUSDaiSwapRouteNodes({
  route,
  swapProviderLabel = 'LI.FI',
  logos,
}: {
  route: TUSDaiFundingRoute;
  swapProviderLabel?: string;
  logos?: Partial<IUSDaiRouteLogos>;
}): IUSDaiRouteNode[] {
  const resolved: IUSDaiRouteLogos = {
    usdc: logos?.usdc || DEFAULT_USD_AI_ROUTE_LOGOS.usdc,
    pyusd: logos?.pyusd || DEFAULT_USD_AI_ROUTE_LOGOS.pyusd,
    usdAi: logos?.usdAi || DEFAULT_USD_AI_ROUTE_LOGOS.usdAi,
    sUSDai: logos?.sUSDai || DEFAULT_USD_AI_ROUTE_LOGOS.sUSDai,
  };

  if (route === 'route_c_pyusd_mint') {
    return [
      {
        token: {
          symbol: 'USDC',
          address: USD_AI_ARBITRUM_ADDRESSES.usdc,
          decimals: 6,
          logoURI: resolved.usdc,
        },
        connector: { text: { text: swapProviderLabel } },
      },
      {
        token: {
          symbol: 'PYUSD',
          address: USD_AI_ARBITRUM_ADDRESSES.pyusd,
          decimals: 6,
          logoURI: resolved.pyusd,
        },
        connector: { text: { text: 'Mint' } },
      },
      {
        token: {
          symbol: 'USDai',
          address: USD_AI_ARBITRUM_ADDRESSES.usdAi,
          decimals: 18,
          logoURI: resolved.usdAi,
        },
        connector: { text: { text: 'Deposit' } },
      },
      {
        token: {
          symbol: 'sUSDai',
          address: USD_AI_ARBITRUM_ADDRESSES.sUSDai,
          decimals: 18,
          logoURI: resolved.sUSDai,
        },
      },
    ];
  }

  return [
    {
      token: {
        symbol: 'USDC',
        address: USD_AI_ARBITRUM_ADDRESSES.usdc,
        decimals: 6,
        logoURI: resolved.usdc,
      },
      connector: { text: { text: swapProviderLabel } },
    },
    {
      token: {
        symbol: 'sUSDai',
        address: USD_AI_ARBITRUM_ADDRESSES.sUSDai,
        decimals: 18,
        logoURI: resolved.sUSDai,
      },
    },
  ];
}

function isStepDone(step: IUSDaiFundingStep | undefined): boolean {
  return step?.status === 'confirmed' || step?.status === 'skipped';
}

function isStepActive(step: IUSDaiFundingStep | undefined): boolean {
  return step?.status === 'signing' || step?.status === 'pending';
}

function findStep(
  record: IUSDaiFundingRecord | undefined,
  kind: TUSDaiFundingStepKind,
): IUSDaiFundingStep | undefined {
  return record?.steps.find((item) => item.kind === kind);
}

/**
 * Maps a live or idle USD.AI funding state onto `<StakeTaskProgress>` stages:
 * - Route C: `1. Swap -> 2. Mint -> 3. Deposit` (approval sub-steps fold into their stage)
 * - Route A: `1. Approve -> 2. Swap` when approval is required, or `1. Swap` otherwise.
 */
export function buildUSDaiProgressSteps({
  route,
  record,
  isRunning,
  needsSwapApproval = false,
  labels,
}: {
  route: TUSDaiFundingRoute;
  record?: IUSDaiFundingRecord;
  isRunning: boolean;
  needsSwapApproval?: boolean;
  labels: {
    approve: string;
    swap: string;
    mint: string;
    deposit: string;
  };
}): IStakeTaskProgressStep[] {
  const effectiveRecord = record?.route === route ? record : undefined;

  if (route === 'route_c_pyusd_mint') {
    const swapStep = findStep(effectiveRecord, 'swap');
    const approvePyusd = findStep(effectiveRecord, 'approve_pyusd');
    const mintStep = findStep(effectiveRecord, 'mint_usdai');
    const approveUSDai = findStep(effectiveRecord, 'approve_usdai');
    const stakeStep = findStep(effectiveRecord, 'stake');

    const swapDone = isStepDone(swapStep);
    const mintDone = isStepDone(mintStep);
    const depositDone = isStepDone(stakeStep);

    const swapRunning = isRunning && isStepActive(swapStep);
    const mintRunning =
      isRunning && (isStepActive(approvePyusd) || isStepActive(mintStep));
    const depositRunning =
      isRunning && (isStepActive(approveUSDai) || isStepActive(stakeStep));

    const getStageStatus = (
      done: boolean,
      prevDone: boolean,
      running: boolean,
    ): IStakeTaskProgressStep['status'] => {
      if (done) return 'completed';
      if (running || prevDone) return 'current';
      return 'waiting';
    };

    return [
      {
        id: 'swap',
        label: `1. ${labels.swap}`,
        status: getStageStatus(swapDone, true, swapRunning),
        isRunning: swapRunning || (isRunning && !swapDone),
      },
      {
        id: 'mint',
        label: `2. ${labels.mint}`,
        status: getStageStatus(mintDone, swapDone, mintRunning),
        isRunning: mintRunning,
      },
      {
        id: 'deposit',
        label: `3. ${labels.deposit}`,
        status: getStageStatus(depositDone, mintDone, depositRunning),
        isRunning: depositRunning,
      },
    ];
  }

  const swapStep = findStep(effectiveRecord, 'swap');
  const swapDone = isStepDone(swapStep);
  const swapRunning = isRunning && !swapDone;

  if (needsSwapApproval) {
    return [
      {
        id: 'approve',
        label: `1. ${labels.approve}`,
        status: swapDone ? 'completed' : 'current',
        isRunning: swapRunning,
      },
      {
        id: 'swap',
        label: `2. ${labels.deposit}`,
        status: swapDone ? 'completed' : 'waiting',
        isRunning: false,
      },
    ];
  }

  return [
    {
      id: 'swap',
      label: `1. ${labels.swap}`,
      status: swapDone ? 'completed' : 'current',
      isRunning: swapRunning,
    },
  ];
}
