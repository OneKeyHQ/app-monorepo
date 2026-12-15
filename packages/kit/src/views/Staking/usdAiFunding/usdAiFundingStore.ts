import BigNumber from 'bignumber.js';

import type { IStakeTransactionConfirmation } from '@onekeyhq/shared/types/staking';

import { USD_AI_ARBITRUM_ADDRESSES, createUSDaiFundingPlan } from './planner';

import type {
  IUSDaiFundingRecord,
  IUSDaiFundingStep,
  TUSDaiFundingRoute,
  TUSDaiFundingStepKind,
} from './types';
import type { IEarnFundingGroupRecord } from '../../Earn/pages/EarnRouter/earnFundingRegistry';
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

export type IUSDaiIdentity = Pick<
  IUSDaiFundingRecord,
  'accountId' | 'networkId' | 'accountAddress' | 'vault'
>;

export function usdAiGroup({
  accountId,
  networkId,
  accountAddress,
  vault,
}: IUSDaiIdentity) {
  return [
    'usdai-v1',
    networkId,
    encodeURIComponent(accountId),
    accountAddress.toLowerCase(),
    vault.toLowerCase(),
  ].join('|');
}

export function usdAiScope(
  record: IUSDaiFundingRecord,
  kind: TUSDaiFundingStepKind,
) {
  return [usdAiGroup(record), record.route, record.initialAmount, kind].join(
    '|',
  );
}

// The persisted receipt is authoritative. The progress component gets a projection,
// never a second mutable copy of the funding state.
export function getUSDaiProgress(
  identity: IUSDaiIdentity,
  rows: IEarnFundingGroupRecord[],
) {
  if (!rows.length) return { kind: 'new' } as const;
  const group = usdAiGroup(identity);
  const row = rows.find((item) => item.funding.source) ?? rows[0];
  const [route, amount, kind] = row.scope.slice(group.length + 1).split('|');
  if (
    (route !== 'route_a_direct_susdai' && route !== 'route_c_pyusd_mint') ||
    !/^[0-9]+(?:[.][0-9]{1,6})?$/.test(amount) ||
    !new BigNumber(amount).gt(0)
  )
    return { kind: 'blocked' } as const;
  const record = createUSDaiFundingPlan({
    ...identity,
    id: row.scope,
    route,
    amount,
  });
  const index = record.steps.findIndex(
    (step) => step.kind === kind && usdAiScope(record, step.kind) === row.scope,
  );
  if (index < 0 || rows.length !== (row.funding.source ? 2 : 1))
    return { kind: 'blocked' } as const;
  const step = record.steps[index];
  const { funding } = row;
  if (funding.source) {
    const sourceKind =
      step.kind === 'approve_pyusd' || step.kind === 'mint_usdai'
        ? 'swap'
        : 'mint_usdai';
    const source = rows.find(
      (item) => item.scope === usdAiScope(record, sourceKind),
    );
    if (
      !source ||
      source.scope !== funding.source.scope ||
      source.funding.status !== 'funded' ||
      source.funding.txId !== funding.source.txId
    )
      return { kind: 'blocked' } as const;
  }
  for (const prior of record.steps.slice(0, index)) prior.status = 'confirmed';
  step.inputAmount = funding.intentAmount;
  if (funding.status !== 'unknown') step.txId = funding.txId;
  if (
    funding.status !== 'funded' ||
    funding.source ||
    route === 'route_a_direct_susdai'
  ) {
    step.status = 'pending';
    return { kind: 'recheck', record, row, step: step.kind } as const;
  }
  if (step.kind !== 'swap' && step.kind !== 'mint_usdai')
    return { kind: 'blocked' } as const;
  const amountBN = new BigNumber(funding.receivedAmount);
  if (!amountBN.isFinite() || amountBN.lte(0))
    return { kind: 'blocked' } as const;
  step.status = 'confirmed';
  step.receivedAmount = funding.receivedAmount;
  return {
    kind: 'resume',
    record,
    row,
    txId: funding.txId,
    amount: funding.receivedAmount,
    symbol: step.kind === 'mint_usdai' ? 'USDai' : 'PYUSD',
  } as const;
}

type IUSDaiSwapQuoteLike = {
  info?: {
    provider?: string;
    providerName?: string;
  };
};

/**
 * Matches LI.FI swap quotes across OneKey Swap provider identifier variants
 * (`SwapLifi`, `lifi`, `Li.fi`). Both routes require LI.FI for call verification and onchain
 * attribution via `LiFiGenericSwapCompleted(integrator="onekey")`.
 */
export function isLifiSwapQuote(
  quote: IUSDaiSwapQuoteLike | undefined,
): boolean {
  const id = quote?.info?.provider?.trim() || quote?.info?.providerName?.trim();
  return Boolean(id && /^(?:swap)?li[.]?fi$/i.test(id));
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
  mintLabel = 'Mint',
  depositLabel = 'Deposit',
  logos,
}: {
  route: TUSDaiFundingRoute;
  swapProviderLabel?: string;
  mintLabel?: string;
  depositLabel?: string;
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
        connector: { text: { text: mintLabel } },
      },
      {
        token: {
          symbol: 'USDai',
          address: USD_AI_ARBITRUM_ADDRESSES.usdAi,
          decimals: 18,
          logoURI: resolved.usdAi,
        },
        connector: { text: { text: depositLabel } },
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
