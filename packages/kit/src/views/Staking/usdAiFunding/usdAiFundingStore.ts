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
  let sourceCredit: string | undefined;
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
    sourceCredit = source.funding.receivedAmount;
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
    return {
      kind: 'recheck',
      record,
      row,
      step: step.kind,
      workingAmount:
        funding.intentAmount || sourceCredit || record.initialAmount,
    } as const;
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
 * (`SwapLifi`, `lifi`, `Li.fi`). Both routes require LI.FI for GenericSwapFacetV3
 * call verification and partner attribution.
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

export type IUSDaiRewardDisplayValue = {
  main: string;
  suffix?: string;
};

export function buildUSDaiRewardDisplayValues(
  rewards:
    | ReadonlyArray<{
        title?: { text?: string };
        description?: { text?: string };
      }>
    | undefined,
  withoutValues: boolean,
): IUSDaiRewardDisplayValue[] {
  if (withoutValues || !rewards?.length) return [];
  return rewards
    .map((reward) => {
      const main = reward.title?.text?.trim() ?? '';
      const rawDesc = reward.description?.text?.trim();
      const suffix = rawDesc
        ? rawDesc.replace(/^\((.*)\)$/, '$1').trim() || undefined
        : undefined;
      return { main, suffix };
    })
    .filter((item) => Boolean(item.main));
}

export type TUSDaiApprovalRequirement = 'unknown' | 'required' | 'satisfied';

export type IUSDaiApprovalPreview = {
  pyusd?: TUSDaiApprovalRequirement;
  usdAi?: TUSDaiApprovalRequirement;
};

export type TUSDaiApprovalStepDecision =
  | 'include'
  | 'exclude'
  | 'indeterminate';

export function resolveUSDaiApprovalStepDecision(
  step: IUSDaiFundingStep | undefined,
  requirement: TUSDaiApprovalRequirement | undefined,
): TUSDaiApprovalStepDecision {
  if (
    step?.status === 'signing' ||
    step?.status === 'pending' ||
    step?.status === 'failed'
  ) {
    return 'include';
  }
  if (step?.status === 'skipped') {
    return 'exclude';
  }
  if (step?.status === 'confirmed') {
    // Reconstructed resume records mark all prior steps confirmed without txId;
    // only keep an approval step in the completed chain when it actually ran.
    return step.txId ? 'include' : 'exclude';
  }
  if (requirement === 'required') {
    return 'include';
  }
  if (requirement === 'satisfied') {
    return 'exclude';
  }
  return 'indeterminate';
}

export function isUSDaiRouteCProjectionDeterminate({
  route,
  record,
  approvals,
}: {
  route: TUSDaiFundingRoute;
  record?: IUSDaiFundingRecord;
  approvals?: IUSDaiApprovalPreview;
}): boolean {
  if (route !== 'route_c_pyusd_mint') {
    return true;
  }
  const effectiveRecord = record?.route === route ? record : undefined;
  const approvePyusd = findStep(effectiveRecord, 'approve_pyusd');
  const approveUSDai = findStep(effectiveRecord, 'approve_usdai');
  return (
    resolveUSDaiApprovalStepDecision(approvePyusd, approvals?.pyusd) !==
      'indeterminate' &&
    resolveUSDaiApprovalStepDecision(approveUSDai, approvals?.usdAi) !==
      'indeterminate'
  );
}

function shouldShowUSDaiApprovalStep(
  step: IUSDaiFundingStep | undefined,
  requirement: TUSDaiApprovalRequirement | undefined,
): boolean {
  return resolveUSDaiApprovalStepDecision(step, requirement) === 'include';
}

/**
 * Maps a live, resumed or idle USD.AI funding state onto `<StakeTaskProgress>` stages:
 * - Route C: dynamically includes PYUSD / USDai approval steps (3, 4 or 5 steps)
 *   based on live step state and allowance requirements.
 * - Route A: single combined operation (`1. Swap` or `1. Approve and Swap`).
 */
export function buildUSDaiProgressSteps({
  route,
  record,
  isRunning,
  needsSwapApproval = false,
  approvals,
  labels,
}: {
  route: TUSDaiFundingRoute;
  record?: IUSDaiFundingRecord;
  isRunning: boolean;
  needsSwapApproval?: boolean;
  approvals?: IUSDaiApprovalPreview;
  labels: {
    approve: string;
    approveSwap?: string;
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

    const rawSteps: Array<{
      id: TUSDaiFundingStepKind;
      baseLabel: string;
      step: IUSDaiFundingStep | undefined;
    }> = [
      {
        id: 'swap',
        baseLabel:
          needsSwapApproval && labels.approveSwap
            ? labels.approveSwap
            : labels.swap,
        step: swapStep,
      },
    ];
    if (shouldShowUSDaiApprovalStep(approvePyusd, approvals?.pyusd)) {
      rawSteps.push({
        id: 'approve_pyusd',
        baseLabel: labels.approve,
        step: approvePyusd,
      });
    }
    rawSteps.push({
      id: 'mint_usdai',
      baseLabel: labels.mint,
      step: mintStep,
    });
    if (shouldShowUSDaiApprovalStep(approveUSDai, approvals?.usdAi)) {
      rawSteps.push({
        id: 'approve_usdai',
        baseLabel: labels.approve,
        step: approveUSDai,
      });
    }
    rawSteps.push({
      id: 'stake',
      baseLabel: labels.deposit,
      step: stakeStep,
    });

    let foundCurrent = false;
    return rawSteps.map((entry, index) => {
      const done = isStepDone(entry.step);
      let status: IStakeTaskProgressStep['status'] = 'waiting';
      let stepRunning = false;
      if (done) {
        status = 'completed';
      } else if (!foundCurrent) {
        foundCurrent = true;
        status = 'current';
        stepRunning =
          isRunning &&
          (isStepActive(entry.step) ||
            index === 0 ||
            rawSteps.slice(0, index).every((prev) => isStepDone(prev.step)));
      }
      return {
        id: entry.id,
        label: `${index + 1}. ${entry.baseLabel}`,
        status,
        isRunning: stepRunning,
      };
    });
  }

  const swapStep = findStep(effectiveRecord, 'swap');
  const swapDone = isStepDone(swapStep);
  const swapRunning = isRunning && !swapDone;

  return [
    {
      id: 'swap',
      label: `1. ${
        needsSwapApproval && labels.approveSwap
          ? labels.approveSwap
          : labels.swap
      }`,
      status: swapDone ? 'completed' : 'current',
      isRunning: swapRunning,
    },
  ];
}

export type IUSDaiFeeStageSummary = {
  needsContinuationApproval: boolean;
  resumeFrom?: 'PYUSD' | 'USDai' | 'stake';
};

/**
 * Derives remaining fee stage metadata from the exact same funding record and
 * allowance requirements used by `buildUSDaiProgressSteps`, so `<USDaiNetworkFees>`
 * and `<StakeTaskProgress>` stay 100% synchronized across `new`, `resume`, and `recheck`.
 */
export function deriveUSDaiFeeSummary({
  route,
  record,
  approvals,
}: {
  route: TUSDaiFundingRoute;
  record?: IUSDaiFundingRecord;
  approvals?: IUSDaiApprovalPreview;
}): IUSDaiFeeStageSummary {
  const effectiveRecord = record?.route === route ? record : undefined;
  const swapStep = findStep(effectiveRecord, 'swap');
  const swapStartedOrDone = isStepDone(swapStep) || isStepActive(swapStep);

  if (route !== 'route_c_pyusd_mint') {
    return {
      needsContinuationApproval: false,
      resumeFrom: swapStartedOrDone ? 'stake' : undefined,
    };
  }

  const approvePyusd = findStep(effectiveRecord, 'approve_pyusd');
  const mintStep = findStep(effectiveRecord, 'mint_usdai');
  const approveUSDai = findStep(effectiveRecord, 'approve_usdai');
  const stakeStep = findStep(effectiveRecord, 'stake');

  const pyusdRemaining =
    !isStepDone(approvePyusd) &&
    shouldShowUSDaiApprovalStep(approvePyusd, approvals?.pyusd);
  const usdAiRemaining =
    !isStepDone(approveUSDai) &&
    shouldShowUSDaiApprovalStep(approveUSDai, approvals?.usdAi);

  let resumeFrom: IUSDaiFeeStageSummary['resumeFrom'];
  if (isStepDone(stakeStep)) {
    resumeFrom = 'stake';
  } else if (isStepDone(mintStep)) {
    resumeFrom = 'USDai';
  } else if (swapStartedOrDone) {
    resumeFrom = 'PYUSD';
  }

  return {
    needsContinuationApproval: pyusdRemaining || usdAiRemaining,
    resumeFrom,
  };
}
