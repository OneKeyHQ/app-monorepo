import BigNumber from 'bignumber.js';

import type { IEncodedTxBtc } from '@onekeyhq/core/src/chains/btc/types';
import type { IEncodedTxSui } from '@onekeyhq/core/src/chains/sui/types';
import type { IEncodedTx } from '@onekeyhq/core/src/types';
import { presetNetworksMap } from '@onekeyhq/shared/src/config/presetNetworks';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { calculateFeeForSend } from '@onekeyhq/shared/src/utils/feeUtils';
import type {
  IEstimateFeeParams,
  IFeeInfoUnit,
} from '@onekeyhq/shared/types/fee';
import {
  EKeylessMigrationItemStatus,
  type IKeylessMigrationAssetItem,
  type IKeylessMigrationChainPlan,
  type IKeylessMigrationNetworkIssue,
  type IKeylessMigrationPlan,
  type IKeylessMigrationProgress,
  type IKeylessMigrationReview,
  type IKeylessMigrationTargetRecipient,
  type IKeylessNonDirectHoldingsSummary,
} from '@onekeyhq/shared/types/keylessMigration';
import type { IDecodedTx } from '@onekeyhq/shared/types/tx';

export {
  computeRequiredEmergencyNativeGasAmount,
  EMERGENCY_NATIVE_GAS_SAFETY_MULTIPLIER,
} from '@onekeyhq/shared/src/utils/keylessMigrationFunding';
export const UTXO_MIN_DUST_BASE_UNITS = 546;
const UTXO_NETWORK_PREFIXES = ['btc--', 'tbtc--', 'bch--', 'ltc--', 'neurai--'];
const DOGE_NETWORK_PREFIX = 'doge--';
const DOGE_MIN_DUST_NATIVE = new BigNumber('0.01');

export function isUtxoMigrationNetwork(networkId?: string, hasFeeUtxo = false) {
  if (hasFeeUtxo) return true;
  if (!networkId) return false;
  return (
    networkId.startsWith(DOGE_NETWORK_PREFIX) ||
    UTXO_NETWORK_PREFIXES.some((prefix) => networkId.startsWith(prefix))
  );
}

// BTC selects inputs again when attaching the fee. Count change in the
// output sum for the miner fee, and only the payment for the recipient.
export function readBtcSweepAmounts(
  item: IKeylessMigrationAssetItem,
  encodedTx: IEncodedTx,
) {
  const { inputs, outputs } = encodedTx as IEncodedTxBtc;
  const payments = Array.isArray(outputs)
    ? outputs.filter((output) => output.payload?.isChange !== true)
    : [];
  if (
    !Array.isArray(inputs) ||
    !inputs.length ||
    payments.length !== 1 ||
    payments[0].address !== item.targetAddress ||
    ![...inputs, ...outputs].every(
      ({ value }) => typeof value === 'string' && /^\d+$/.test(value),
    )
  ) {
    throw new OneKeyLocalError({
      message: 'Review the available balance and network fee again.',
      data: { failureReason: 'amountChanged' },
    });
  }
  const sum = (rows: { value: string }[]) =>
    rows.reduce((total, row) => total.plus(row.value), new BigNumber(0));
  const fee = sum(inputs).minus(sum(outputs));
  if (!fee.isFinite() || !fee.gt(0))
    throw new OneKeyLocalError('Invalid migration fee amount');
  return {
    maxSendAmount: new BigNumber(payments[0].value)
      .shiftedBy(-item.decimals)
      .toFixed(),
    feeNative: fee.shiftedBy(-item.decimals).toFixed(),
  };
}

// Read only the original preview for this plan. A newer scan of the same
// wallet must not change a finished batch, even when retrying failed items.
export function buildMigrationReview({
  plan,
  preview,
  networkIssues = [],
}: {
  plan: IKeylessMigrationPlan;
  preview?: IKeylessMigrationPlan;
  networkIssues?: IKeylessMigrationNetworkIssue[];
}): IKeylessMigrationReview | undefined {
  const holdings = plan.nonDirectHoldings.hasAny
    ? plan.nonDirectHoldings
    : undefined;
  const excluded = new Set(preview?.excludedItemIds);
  const inPlan = new Set(plan.items.map((item) => item.id));
  const assets: IKeylessMigrationReview['assets'] = [];
  for (const item of preview?.items ?? []) {
    if (
      !inPlan.has(item.id) &&
      (item.status === EKeylessMigrationItemStatus.UnsupportedTarget ||
        excluded.has(item.id))
    ) {
      assets.push({
        id: item.id,
        networkId: item.networkId,
        networkName: item.networkName,
        networkLogoURI: item.networkLogoURI,
        sourceAccountName: item.sourceAccountName,
        sourceAddress: item.sourceAddress,
        sourceDeriveLabel: item.sourceDeriveLabel,
        symbol: item.symbol,
        balanceParsed: item.balanceParsed,
        fiatValue: item.fiatValue,
        status: item.status,
        unsupportedTargetReason: item.unsupportedTargetReason,
      });
    }
  }
  if (!assets.length && !networkIssues.length && !holdings) return undefined;
  return { networks: networkIssues, assets, holdings };
}

export function buildKeylessMigrationGroupKey(params: {
  networkId: string;
  sourceAccountId: string;
  sourceAddress: string;
}): string {
  return `${params.networkId}::${params.sourceAccountId}::${params.sourceAddress}`;
}

/**
 * Anti-deadlock ordering within each source address on a network:
 * 1. All non-native tokens come first (sorted deterministically by fiat value desc, then symbol asc).
 * 2. The native gas token is ALWAYS placed last and flagged `isNativeMaxSweep: true`.
 */
export function sortChainMigrationItems(
  items: IKeylessMigrationAssetItem[],
): IKeylessMigrationAssetItem[] {
  return items
    .toSorted((a, b) => {
      if (a.isNative !== b.isNative) {
        return a.isNative ? 1 : -1;
      }
      const fiatDiff = new BigNumber(b.fiatValue || '0').comparedTo(
        new BigNumber(a.fiatValue || '0'),
      );
      if (fiatDiff && fiatDiff !== 0) {
        return fiatDiff;
      }
      return a.symbol.localeCompare(b.symbol);
    })
    .map((item) => ({
      ...item,
      isNativeMaxSweep: item.isNative,
    }));
}

// Preserve the original group order and native-last execution order in both
// the preview and the executable plan. Only the quote queue is reordered.
export function prepareMigrationChains({
  sourceAssets,
  targetWalletId,
  recipients,
  selectedItemIds,
}: {
  sourceAssets: IKeylessMigrationAssetItem[];
  targetWalletId: string;
  recipients: Record<string, IKeylessMigrationTargetRecipient>;
  selectedItemIds?: Set<string>;
}) {
  const groups = new Map<string, IKeylessMigrationAssetItem[]>();
  for (const asset of sourceAssets) {
    const key = buildKeylessMigrationGroupKey(asset);
    const group = groups.get(key) ?? [];
    group.push(asset);
    groups.set(key, group);
  }
  const chains: IKeylessMigrationChainPlan[] = [];
  const nativeDecimals = new Map<string, number>();
  for (const [groupKey, group] of groups) {
    const selected = selectedItemIds
      ? group.filter((item) => selectedItemIds.has(item.id))
      : group;
    if (!selected.length) {
      // eslint-disable-next-line no-continue
      continue;
    }
    const sortedItems = sortChainMigrationItems(selected);
    const first = sortedItems[0];
    // Unchecked native currency still funds token transfers.
    const native = group.find((item) => item.isNative);
    if (native) nativeDecimals.set(groupKey, native.decimals);
    const recipient = recipients[first.networkId];
    const unsupportedTarget =
      !recipient || recipient.unsupported || !recipient.address;
    const targetAccountId = unsupportedTarget ? undefined : recipient.accountId;
    const targetAddress = unsupportedTarget ? undefined : recipient.address;
    const items = sortedItems.map((item) => ({
      ...item,
      targetWalletId,
      targetAccountId,
      targetAddress,
      status: unsupportedTarget
        ? EKeylessMigrationItemStatus.UnsupportedTarget
        : EKeylessMigrationItemStatus.Ready,
      unsupportedTargetReason: unsupportedTarget
        ? recipient?.unsupportedTargetReason
        : undefined,
      payer: 'user' as const,
      estimatedFeeNative: undefined,
      estimatedFeeSymbol: undefined,
      estimatedFeeFiat: undefined,
      fixedFeeNative: undefined,
      approvedMaxFeeNative: undefined,
      approvedMaxFeeFiat: undefined,
      approvedGrossBalance: undefined,
      feeEstimatedAt: undefined,
      sponsoredFee: undefined,
      requiredEmergencyNativeGasAmount: undefined,
      gasAccountQuote: undefined,
      usesTronEnergySubsidy: undefined,
    }));
    chains.push({
      groupKey,
      networkId: first.networkId,
      networkName: first.networkName,
      networkLogoURI: first.networkLogoURI,
      sourceAccountId: first.sourceAccountId,
      sourceAccountName: first.sourceAccountName,
      sourceAddress: first.sourceAddress,
      targetAccountId,
      targetAddress,
      nativeSymbol: native?.symbol ?? '',
      nativeBalance: native?.balanceParsed ?? '0',
      estimatedTotalGasNative: '0',
      usesSubsidy: false,
      insufficientGas: false,
      unsupportedTarget,
      items,
    });
  }
  return { chains, nativeDecimals };
}

/**
 * Extracts a single fee preset unit from a `serviceGas.estimateFee` result:
 * - User-paid transfers (default): prefers the highest-priority (Fast) preset so
 *   exit transfers confirm promptly, normalizing 5-tier EIP-1559 arrays via
 *   `[r[0], r[2], r[4]]` and capping >3 non-5 arrays to index 2.
 * - Sponsored Gas Account transfers (`options.sponsored === true`): picks the
 *   standard sponsored tier (`arr[1] ?? arr[0]`, or `arr[2]` for 5-tier EIP-1559)
 *   so fees stay within `gasAccountQuote.maxFee`.
 * - Tron (`feeTron`): always uses `feeTron[0]` (standard/high order params pin index 0).
 */
export function extractDefaultFeeInfoUnit(
  feeResult:
    | {
        common: IFeeInfoUnit['common'];
        gas?: IFeeInfoUnit['gas'][];
        gasEIP1559?: IFeeInfoUnit['gasEIP1559'][];
        feeUTXO?: IFeeInfoUnit['feeUTXO'][];
        feeTron?: IFeeInfoUnit['feeTron'][];
        tronResourceRental?: unknown;
        feeSol?: IFeeInfoUnit['feeSol'][];
        feeCkb?: IFeeInfoUnit['feeCkb'][];
        feeAlgo?: IFeeInfoUnit['feeAlgo'][];
        feeDot?: IFeeInfoUnit['feeDot'][];
        feeBudget?: IFeeInfoUnit['feeBudget'][];
        feeNeoN3?: IFeeInfoUnit['feeNeoN3'][];
        feeStarknet?: IFeeInfoUnit['feeStarknet'][];
      }
    | undefined,
  options?: { sponsored?: boolean },
): IFeeInfoUnit | undefined {
  if (!feeResult?.common) {
    return undefined;
  }
  const sponsored = Boolean(options?.sponsored);
  const feeTron = feeResult.feeTron?.[0];
  let { common } = feeResult;
  // Migration never places a rental order. Compare the full burn cost in SUN
  // with the quoted base fee in the same unit before review or signing.
  if (
    !sponsored &&
    (feeResult.tronResourceRental || feeTron?.createOrderParams)
  ) {
    const burn = new BigNumber(feeTron?.originalFee ?? '');
    const baseFee = common.baseFee ?? '0';
    if (!burn.isInteger() || !burn.gt(0) || !validFeeAmount(baseFee))
      throw new OneKeyLocalError('Missing or invalid migration fee quote');
    common = {
      ...common,
      baseFee: BigNumber.max(
        baseFee,
        burn.shiftedBy(-common.feeDecimals),
      ).toFixed(),
    };
  }
  const pick = <T>(arr?: T[]): T | undefined => {
    if (!arr?.length) return undefined;
    if (sponsored) {
      return arr[1] ?? arr[0];
    }
    return arr[arr.length - 1];
  };
  const pickEip1559 = <T>(arr?: T[]): T | undefined => {
    if (!arr?.length) return undefined;
    if (sponsored) {
      if (arr.length === 5) return arr[2];
      return arr[1] ?? arr[0];
    }
    if (arr.length === 5) return arr[4];
    return arr[Math.min(arr.length, 3) - 1];
  };
  return {
    common,
    gas: pick(feeResult.gas),
    gasEIP1559: pickEip1559(feeResult.gasEIP1559),
    feeUTXO: pick(feeResult.feeUTXO),
    feeTron,
    feeSol: pick(feeResult.feeSol),
    feeCkb: pick(feeResult.feeCkb),
    feeAlgo: pick(feeResult.feeAlgo),
    feeDot: pick(feeResult.feeDot),
    feeBudget: pick(feeResult.feeBudget),
    feeNeoN3: pick(feeResult.feeNeoN3),
    feeStarknet: pick(feeResult.feeStarknet),
  };
}

function validFeeAmount(value: string | number | undefined) {
  const amount = new BigNumber(value ?? '');
  return amount.isFinite() && amount.gte(0);
}

// The shared display calculator normalizes NaN and missing presets to zero.
// Validate its inputs first so a malformed response cannot authorize a sweep.
function hasMigrationFeeQuote(
  fee: IFeeInfoUnit,
  txSize?: number,
  estimateFeeParams?: IEstimateFeeParams,
) {
  const { common, gas, gasEIP1559, feeUTXO, feeStarknet } = fee;
  if (
    !Number.isInteger(common.feeDecimals) ||
    common.feeDecimals < 0 ||
    !Number.isInteger(common.nativeDecimals) ||
    common.nativeDecimals < 0 ||
    (common.baseFee !== undefined && !validFeeAmount(common.baseFee))
  )
    return false;
  if (fee.feeAlgo) return validFeeAmount(fee.feeAlgo.baseFee);
  if (fee.feeDot && !validFeeAmount(fee.feeDot.extraTipInDot)) return false;
  if (gasEIP1559) {
    return (
      validFeeAmount(gasEIP1559.gasLimit) &&
      new BigNumber(gasEIP1559.gasLimit).gt(0) &&
      validFeeAmount(gasEIP1559.maxFeePerGas) &&
      validFeeAmount(gasEIP1559.maxPriorityFeePerGas) &&
      validFeeAmount(gasEIP1559.baseFeePerGas)
    );
  }
  if (feeUTXO) {
    return feeUTXO.feeValue !== undefined
      ? validFeeAmount(feeUTXO.feeValue)
      : validFeeAmount(feeUTXO.feeRate) && (txSize ?? 0) > 0;
  }
  if (fee.feeBudget) {
    const budget = fee.feeBudget;
    return (
      validFeeAmount(budget.budget) &&
      validFeeAmount(budget.gasPrice) &&
      [
        budget.computationCostBase,
        budget.storageCost,
        budget.storageRebate,
      ].every((cost) => cost === undefined || validFeeAmount(cost))
    );
  }
  if (gas) {
    return (
      validFeeAmount(gas.gasLimit) &&
      new BigNumber(gas.gasLimit).gt(0) &&
      validFeeAmount(gas.gasPrice)
    );
  }
  if (fee.feeSol) {
    const sol = estimateFeeParams?.estimateFeeParamsSol;
    return (
      !!sol &&
      validFeeAmount(fee.feeSol.computeUnitPrice) &&
      validFeeAmount(sol.baseFee) &&
      validFeeAmount(sol.computeUnitLimit) &&
      Number.isInteger(sol.computeUnitPriceDecimals)
    );
  }
  if (fee.feeCkb)
    return validFeeAmount(fee.feeCkb.feeRate) && (txSize ?? 0) > 0;
  if (fee.feeNeoN3) {
    const { networkFee, priorityFee, systemFee } = fee.feeNeoN3;
    return [networkFee, priorityFee, systemFee].every(validFeeAmount);
  }
  if (feeStarknet) {
    return (
      [feeStarknet.l1Gas, feeStarknet.l1DataGas, feeStarknet.l2Gas].every(
        (resource) =>
          validFeeAmount(resource?.maxAmount) &&
          validFeeAmount(resource?.maxPricePerUnit),
      ) && validFeeAmount(feeStarknet.deployAccountFee ?? '0')
    );
  }
  if (fee.feeTron) return validFeeAmount(fee.feeTron.originalFee);
  return new BigNumber(common.baseFee ?? '0').gt(0);
}

export function estimateNativeFeeFromUnit(
  feeInfo: IFeeInfoUnit | undefined,
  txSize?: number,
  estimateFeeParams?: IEstimateFeeParams,
): string {
  if (!feeInfo || !hasMigrationFeeQuote(feeInfo, txSize, estimateFeeParams)) {
    throw new OneKeyLocalError('Missing or invalid migration fee quote');
  }
  const { totalNative } = calculateFeeForSend({
    feeInfo,
    txSize,
    estimateFeeParams,
    nativeTokenPrice: feeInfo.common.nativeTokenPrice ?? 0,
  });
  if (!validFeeAmount(totalNative)) {
    throw new OneKeyLocalError('Invalid migration fee amount');
  }
  return new BigNumber(totalNative).toFixed();
}

// Use the vault's instruction parser for the final priority price and limit.
// The display calculator rounds fractional lamports up to whole base units.
export function splNetworkFee(
  feeInfo: IFeeInfoUnit,
  params: IEstimateFeeParams | undefined,
  final: boolean,
) {
  const sol = params?.estimateFeeParamsSol;
  const limit = new BigNumber(sol?.computeUnitLimit ?? '');
  const base = new BigNumber(sol?.baseFee ?? '');
  const price = new BigNumber(
    (final ? sol?.computeUnitPriceInTx : feeInfo.feeSol?.computeUnitPrice) ??
      '',
  );
  if (
    sol?.computeUnitPriceDecimals !== 6 ||
    feeInfo.common.nativeDecimals !== presetNetworksMap.sol.decimals ||
    !limit.isInteger() ||
    !limit.gt(0) ||
    !base.isInteger() ||
    !base.gt(0) ||
    !price.isInteger() ||
    price.isNegative()
  )
    throw new OneKeyLocalError('Missing migration gas quote');
  return estimateNativeFeeFromUnit(
    { common: feeInfo.common, feeSol: { computeUnitPrice: price.toFixed() } },
    undefined,
    params,
  );
}

export async function suiNetworkFee(
  estimate: string,
  quote: IFeeInfoUnit['feeBudget'],
  finalTx?: IEncodedTx,
) {
  const budget = new BigNumber(quote?.budget ?? '');
  const price = new BigNumber(quote?.gasPrice ?? '');
  if (
    !budget.isInteger() ||
    !budget.gt(0) ||
    !price.isInteger() ||
    !price.gt(0)
  )
    throw new OneKeyLocalError('Missing migration gas quote');
  if (finalTx !== undefined) {
    const { Transaction } = await import('@mysten/sui/transactions');
    const { gasData } = Transaction.from(
      (finalTx as IEncodedTxSui).rawTx,
    ).getData();
    if (!budget.eq(gasData.budget ?? '') || !price.eq(gasData.price ?? ''))
      throw new OneKeyLocalError('Review the new network fee.');
  }
  // The estimate accounts for rebates. The signer can spend the full budget.
  return BigNumber.max(
    estimate,
    budget.shiftedBy(-presetNetworksMap.sui.decimals),
  ).toFixed();
}

export async function nearTokenDeposit(encodedTx: IEncodedTx) {
  const { deserializeTransaction } =
    await import('../../vaults/impls/near/utils');
  if (typeof encodedTx !== 'string')
    throw new OneKeyLocalError('Invalid migration transaction');
  const { actions } = deserializeTransaction(encodedTx);
  let deposit = new BigNumber(0);
  for (const action of actions) {
    if (action.enum !== 'functionCall' || !action.functionCall)
      throw new OneKeyLocalError('Invalid migration transaction');
    // Include the smallest unit on ft_transfer as well as storage_deposit.
    deposit = deposit.plus(action.functionCall.deposit.toString());
  }
  if (!deposit.isInteger() || !deposit.gt(0))
    throw new OneKeyLocalError('Invalid migration transaction');
  return deposit.shiftedBy(-presetNetworksMap.near.decimals);
}

export function tonTokenDeposit(decoded: IDecodedTx) {
  // A Jetton transfer attaches native value even if some is later refunded.
  let deposit = new BigNumber(0);
  for (const action of decoded.actions) {
    for (const send of action.assetTransfer?.sends ?? []) {
      if (send.isNative) {
        const amount = new BigNumber(send.amount ?? '');
        if (!amount.isFinite() || !amount.gt(0))
          throw new OneKeyLocalError('Invalid migration transaction');
        deposit = deposit.plus(amount);
      }
    }
  }
  if (!deposit.gt(0))
    throw new OneKeyLocalError('Invalid migration transaction');
  return deposit;
}

/**
 * Recomputes max transferable native balance after deducting the estimated
 * native sweep transaction fee. Returns '0' if remaining balance is <= fee
 * or below the UTXO dust threshold.
 */
export function computeNativeMaxSweepAmount(params: {
  latestNativeBalance: string;
  estimatedFeeNative: string;
  decimals: number;
  networkId?: string;
  isUtxo?: boolean;
}): string {
  const balance = new BigNumber(params.latestNativeBalance || '0');
  const fee = new BigNumber(params.estimatedFeeNative || '0');
  const transferable = balance.minus(fee);
  if (!transferable.isFinite() || transferable.lte(0)) {
    return '0';
  }
  const precision = Math.max(params.decimals, 0);
  const rounded = transferable.decimalPlaces(precision, BigNumber.ROUND_DOWN);
  if (!rounded.gt(0)) {
    return '0';
  }
  if (params.networkId?.startsWith(DOGE_NETWORK_PREFIX)) {
    if (rounded.lt(DOGE_MIN_DUST_NATIVE)) return '0';
  } else if (isUtxoMigrationNetwork(params.networkId, Boolean(params.isUtxo))) {
    if (rounded.shiftedBy(precision).lt(UTXO_MIN_DUST_BASE_UNITS)) {
      return '0';
    }
  }
  return rounded.toFixed();
}

export function createEmptyNonDirectHoldingsSummary(): IKeylessNonDirectHoldingsSummary {
  return {
    defiFiatValue: '0',
    defiPositionCount: 0,
    perpsEquityUsd: '0',
    nftCount: 0,
    hasAny: false,
  };
}

export function summarizeProgressCounts(
  items: IKeylessMigrationAssetItem[],
  options?: { estimating?: boolean },
): Pick<
  IKeylessMigrationProgress,
  | 'totalCount'
  | 'completedCount'
  | 'succeededCount'
  | 'failedCount'
  | 'skippedCount'
> {
  let succeededCount = 0;
  let failedCount = 0;
  let skippedCount = 0;
  for (const item of items) {
    if (
      item.status === EKeylessMigrationItemStatus.Succeeded ||
      item.status === EKeylessMigrationItemStatus.Signed
    ) {
      succeededCount += 1;
    } else if (
      item.status === EKeylessMigrationItemStatus.Failed ||
      (options?.estimating &&
        item.status === EKeylessMigrationItemStatus.FeeEstimateFailed)
    ) {
      failedCount += 1;
    } else if (
      item.status === EKeylessMigrationItemStatus.Skipped ||
      item.status === EKeylessMigrationItemStatus.FeeEstimateFailed ||
      item.status === EKeylessMigrationItemStatus.NativeGasReserved ||
      item.status === EKeylessMigrationItemStatus.UnsupportedTarget ||
      item.status === EKeylessMigrationItemStatus.InsufficientGas
    ) {
      skippedCount += 1;
    }
  }
  return {
    totalCount: items.length,
    completedCount: succeededCount + failedCount + skippedCount,
    succeededCount,
    failedCount,
    skippedCount,
  };
}

export function sumTotalFiatValue(
  items: Array<Pick<IKeylessMigrationAssetItem, 'fiatValue'>>,
): string {
  return items
    .reduce(
      (acc, item) => acc.plus(new BigNumber(item.fiatValue || '0')),
      new BigNumber(0),
    )
    .toFixed(2);
}

export function flattenChainPlans(
  chains: IKeylessMigrationChainPlan[],
): IKeylessMigrationAssetItem[] {
  return chains.flatMap((chain) => chain.items);
}
