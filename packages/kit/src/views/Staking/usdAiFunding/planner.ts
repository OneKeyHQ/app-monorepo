import BigNumber from 'bignumber.js';

import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import {
  ArbitrumPYUSD,
  ArbitrumSUSDai,
  ArbitrumUSDC,
  ArbitrumUSDai,
} from '@onekeyhq/shared/src/consts/addresses';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ESwapSource } from '@onekeyhq/shared/types/swap/types';

import type {
  IUSDaiFundingRecord,
  IUSDaiFundingRecoveryDecision,
  IUSDaiFundingStep,
  IUSDaiSwapLiquidityRisk,
  TUSDaiFundingRoute,
  TUSDaiFundingStepKind,
} from './types';

export const USD_AI_FUNDING_SWAP_SOURCE = ESwapSource.EARN;

/**
 * Primary approved USDC entry route on Arbitrum One: single-step swap to sUSDai
 * via LI.FI (`integrator="onekey"`), attributed onchain via LiFiGenericSwapCompleted.
 */
export const USD_AI_DEFAULT_USDC_FUNDING_ROUTE: TUSDaiFundingRoute =
  'route_a_direct_susdai';

export const USD_AI_ARBITRUM_ADDRESSES = {
  usdc: ArbitrumUSDC.toLowerCase(),
  pyusd: ArbitrumPYUSD.toLowerCase(),
  usdAi: ArbitrumUSDai.toLowerCase(),
  sUSDai: ArbitrumSUSDai.toLowerCase(),
} as const;

export const USD_AI_ROUTE_A_LIQUIDITY_THRESHOLDS = {
  safeSingleUsdc: '250000',
  highSlippageUsdc: '500000',
} as const;

export const USD_AI_SWAP_LIQUIDITY_THRESHOLDS = {
  safeSingleUsdc: '25000',
  highSlippageUsdc: '50000',
  poolCliffUsdc: '100000',
} as const;

function assertPositiveDecimal(amount: string, label: string): BigNumber {
  const parsed = new BigNumber(amount);
  if (!parsed.isFinite() || parsed.lte(0)) {
    throw new OneKeyLocalError(`Invalid ${label}: ${amount}`);
  }
  return parsed;
}

function normalizeEvmAddress(address: string): string {
  return address.trim().toLowerCase();
}

export function getUSDaiFundingStepKinds(
  route: TUSDaiFundingRoute,
): TUSDaiFundingStepKind[] {
  switch (route) {
    case 'route_a_direct_susdai':
      return ['swap'];
    case 'route_c_pyusd_mint':
      return ['swap', 'approve_pyusd', 'mint_usdai', 'approve_usdai', 'stake'];
    case 'route_b_direct_usdai':
      return ['swap', 'approve_usdai', 'stake'];
    case 'direct_usdai':
      return ['approve_usdai', 'stake'];
  }
}

export function getUSDaiSwapTargetTokenAddress(
  route: TUSDaiFundingRoute,
): string | undefined {
  if (route === 'route_a_direct_susdai') {
    return USD_AI_ARBITRUM_ADDRESSES.sUSDai;
  }
  if (route === 'route_c_pyusd_mint') {
    return USD_AI_ARBITRUM_ADDRESSES.pyusd;
  }
  if (route === 'route_b_direct_usdai') {
    return USD_AI_ARBITRUM_ADDRESSES.usdAi;
  }
  return undefined;
}

export function createUSDaiFundingPlan({
  id,
  route,
  accountId,
  accountAddress,
  networkId,
  vault = USD_AI_ARBITRUM_ADDRESSES.sUSDai,
  amount,
  now = Date.now(),
}: {
  id: string;
  route: TUSDaiFundingRoute;
  accountId: string;
  accountAddress: string;
  networkId: string;
  vault?: string;
  amount: string;
  now?: number;
}): IUSDaiFundingRecord {
  const arbitrumNetworkId = getNetworkIdsMap().arbitrum;
  if (networkId !== arbitrumNetworkId) {
    throw new OneKeyLocalError(
      `USD.AI funding is only supported on Arbitrum (${arbitrumNetworkId})`,
    );
  }
  if (!accountId.trim() || !accountAddress.trim()) {
    throw new OneKeyLocalError('USD.AI funding requires a valid account');
  }
  const normalizedAmount = assertPositiveDecimal(amount, 'funding amount');
  const steps: IUSDaiFundingStep[] = getUSDaiFundingStepKinds(route).map(
    (kind) => ({
      kind,
      status: 'idle',
    }),
  );

  return {
    id,
    route,
    accountId,
    accountAddress: normalizeEvmAddress(accountAddress),
    networkId,
    vault: normalizeEvmAddress(vault),
    initialAmount: normalizedAmount.toFixed(),
    steps,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Computes exact onchain received delta between pre- and post-step balances.
 * Never falls back to quoted estimates when delta is non-positive.
 */
export function resolveOnchainReceivedDelta({
  balanceBefore,
  balanceAfter,
  stepLabel,
}: {
  balanceBefore: string;
  balanceAfter: string;
  stepLabel: string;
}): string {
  const before = new BigNumber(balanceBefore);
  const after = new BigNumber(balanceAfter);
  if (!before.isFinite() || before.lt(0) || !after.isFinite() || after.lt(0)) {
    throw new OneKeyLocalError(
      `Invalid onchain balance snapshot around ${stepLabel}`,
    );
  }
  const delta = after.minus(before);
  if (delta.lte(0)) {
    throw new OneKeyLocalError(
      `No positive onchain receipt detected after ${stepLabel}`,
    );
  }
  return delta.toFixed();
}

/**
 * Evaluates live Arbitrum pool depth risk observed on LI.FI.
 * Route A (USDC -> sUSDai) remains deep up to $250k (~6 bps), while Route B/C
 * hit thin PYUSD/USDai liquidity above $25k.
 */
export function evaluateUSDaiSwapLiquidityRisk({
  route,
  amountUsdc,
}: {
  route: TUSDaiFundingRoute;
  amountUsdc: string;
}): IUSDaiSwapLiquidityRisk {
  const amount = new BigNumber(amountUsdc);
  if (route === 'route_a_direct_susdai') {
    const safeMax = USD_AI_ROUTE_A_LIQUIDITY_THRESHOLDS.safeSingleUsdc;
    if (!amount.isFinite() || amount.lte(0)) {
      return { level: 'ok', recommendedMaxSingleUsdc: safeMax };
    }
    if (amount.gte(USD_AI_ROUTE_A_LIQUIDITY_THRESHOLDS.highSlippageUsdc)) {
      return { level: 'high_slippage', recommendedMaxSingleUsdc: safeMax };
    }
    if (amount.gt(safeMax)) {
      return { level: 'caution', recommendedMaxSingleUsdc: safeMax };
    }
    return { level: 'ok', recommendedMaxSingleUsdc: safeMax };
  }
  const safeMax = USD_AI_SWAP_LIQUIDITY_THRESHOLDS.safeSingleUsdc;
  if (route === 'direct_usdai') {
    return { level: 'ok', recommendedMaxSingleUsdc: safeMax };
  }
  if (!amount.isFinite() || amount.lte(0)) {
    return { level: 'ok', recommendedMaxSingleUsdc: safeMax };
  }
  if (amount.gte(USD_AI_SWAP_LIQUIDITY_THRESHOLDS.poolCliffUsdc)) {
    return { level: 'exceeds_pool_depth', recommendedMaxSingleUsdc: safeMax };
  }
  if (amount.gte(USD_AI_SWAP_LIQUIDITY_THRESHOLDS.highSlippageUsdc)) {
    return { level: 'high_slippage', recommendedMaxSingleUsdc: safeMax };
  }
  if (amount.gt(safeMax)) {
    return { level: 'caution', recommendedMaxSingleUsdc: safeMax };
  }
  return { level: 'ok', recommendedMaxSingleUsdc: safeMax };
}

function isStepDone(step: IUSDaiFundingStep | undefined): boolean {
  return step?.status === 'confirmed' || step?.status === 'skipped';
}

function clampToAvailableBalance(
  preferredAmount: string | undefined,
  walletBalance: string,
): string | undefined {
  const wallet = new BigNumber(walletBalance);
  if (!wallet.isFinite() || wallet.lte(0)) {
    return undefined;
  }
  if (!preferredAmount) {
    return wallet.toFixed();
  }
  const preferred = new BigNumber(preferredAmount);
  if (!preferred.isFinite() || preferred.lte(0)) {
    return wallet.toFixed();
  }
  return BigNumber.min(preferred, wallet).toFixed();
}

/**
 * Resolves how an interrupted USD.AI funding session should resume after page
 * exit or app restart without repeating already-confirmed steps.
 */
export function reconcileUSDaiFundingRecovery({
  persisted,
  currentAccountId,
  currentAccountAddress,
  currentNetworkId,
  currentPyusdBalance,
  currentUSDaiBalance,
}: {
  persisted: IUSDaiFundingRecord | undefined;
  currentAccountId: string;
  currentAccountAddress: string;
  currentNetworkId: string;
  currentPyusdBalance: string;
  currentUSDaiBalance: string;
}): IUSDaiFundingRecoveryDecision {
  if (!persisted) {
    return { kind: 'none' };
  }
  if (
    persisted.accountId !== currentAccountId ||
    persisted.networkId !== currentNetworkId ||
    normalizeEvmAddress(persisted.accountAddress) !==
      normalizeEvmAddress(currentAccountAddress)
  ) {
    return { kind: 'none' };
  }

  const pendingStep = persisted.steps.find(
    (step) => step.status === 'pending' && Boolean(step.txId),
  );
  if (pendingStep?.txId) {
    return {
      kind: 'awaiting_confirmation',
      record: persisted,
      stepKind: pendingStep.kind,
      txId: pendingStep.txId,
    };
  }

  const stakeStep = persisted.steps.find((step) => step.kind === 'stake');
  if (stakeStep?.status === 'confirmed') {
    return { kind: 'completed', record: persisted };
  }

  const mintStep = persisted.steps.find((step) => step.kind === 'mint_usdai');
  const swapStep = persisted.steps.find((step) => step.kind === 'swap');

  if (
    persisted.route === 'route_a_direct_susdai' &&
    swapStep?.status === 'confirmed'
  ) {
    return { kind: 'completed', record: persisted };
  }

  // If mint already landed (Route C) or direct USDai swap landed (Route B),
  // resume from USDai approval/stake using the actual available USDai balance.
  if (
    (persisted.route === 'route_c_pyusd_mint' && isStepDone(mintStep)) ||
    (persisted.route === 'route_b_direct_usdai' && isStepDone(swapStep))
  ) {
    const preferred =
      persisted.route === 'route_c_pyusd_mint'
        ? mintStep?.receivedAmount
        : swapStep?.receivedAmount;
    const resumeAmount = clampToAvailableBalance(
      preferred,
      currentUSDaiBalance,
    );
    if (!resumeAmount) {
      return { kind: 'none' };
    }
    const approveStep = persisted.steps.find(
      (step) => step.kind === 'approve_usdai',
    );
    return {
      kind: 'resume',
      record: persisted,
      nextStepKind: isStepDone(approveStep) ? 'stake' : 'approve_usdai',
      resumeAmount,
    };
  }

  // If Route C swap already landed PYUSD, resume at PYUSD approval or mint.
  if (persisted.route === 'route_c_pyusd_mint' && isStepDone(swapStep)) {
    const resumeAmount = clampToAvailableBalance(
      swapStep?.receivedAmount,
      currentPyusdBalance,
    );
    if (!resumeAmount) {
      return { kind: 'none' };
    }
    const approvePyusdStep = persisted.steps.find(
      (step) => step.kind === 'approve_pyusd',
    );
    return {
      kind: 'resume',
      record: persisted,
      nextStepKind: isStepDone(approvePyusdStep)
        ? 'mint_usdai'
        : 'approve_pyusd',
      resumeAmount,
    };
  }

  const firstUnfinished = persisted.steps.find((step) => !isStepDone(step));
  if (!firstUnfinished) {
    return { kind: 'completed', record: persisted };
  }
  return {
    kind: 'resume',
    record: persisted,
    nextStepKind: firstUnfinished.kind,
    resumeAmount: persisted.initialAmount,
  };
}
