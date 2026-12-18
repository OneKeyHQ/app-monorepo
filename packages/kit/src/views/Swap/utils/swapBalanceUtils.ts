import BigNumber from 'bignumber.js';

import type { IEncodedTx } from '@onekeyhq/core/src/types';
import type { ITransferInfo } from '@onekeyhq/kit-bg/src/vaults/types';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { calculateFeeForSend } from '@onekeyhq/shared/src/utils/feeUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { isXmrSwapNetwork } from '@onekeyhq/shared/src/utils/swapXmrUtils';
import tokenRebaseUtils from '@onekeyhq/shared/src/utils/tokenRebaseUtils';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';
import type { IFeeInfoUnit } from '@onekeyhq/shared/types/fee';
import type {
  IQuoteResultFeeOtherFeeInfo,
  ISwapGasInfo,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';

import { isSwapGasCoveredBySponsor } from './swapGasUtils';

type ISwapLatestBalanceCheckParams = {
  token: ISwapToken;
  amount: string;
  accountId?: string;
  accountAddress?: string;
  accountNetworkId?: string;
  /** Preserve request errors for flows that require a fresh balance. */
  throwOnError?: boolean;
};

export type ISwapLatestBalanceCheckResult =
  | {
      isSufficient: true;
      balance?: string;
      tokenSymbol?: string;
    }
  | {
      isSufficient: false;
      balance: string;
      requiredAmount: string;
      tokenSymbol: string;
    };

export function checkSwapBalanceSufficientFromAmount({
  balance,
  amount,
  tokenSymbol,
}: {
  balance: string;
  amount: string;
  tokenSymbol: string;
}): ISwapLatestBalanceCheckResult {
  const amountBN = new BigNumber(amount);
  if (amountBN.gt(balance)) {
    return {
      isSufficient: false,
      balance,
      requiredAmount: amountBN.toFixed(),
      tokenSymbol,
    };
  }
  return { isSufficient: true, balance, tokenSymbol };
}

export function getSwapQuoteBalanceRequirements({
  fromToken,
  fromAmount,
  otherFeeInfos,
}: {
  fromToken: ISwapToken;
  fromAmount?: string;
  otherFeeInfos?: IQuoteResultFeeOtherFeeInfo[];
}) {
  const requirements: {
    token: ISwapToken;
    amount: string;
    reserveAmount?: string;
  }[] = [{ token: fromToken, amount: fromAmount ?? '' }];

  for (const feeInfo of otherFeeInfos ?? []) {
    const feeAmount = toFiniteNonNegativeBigNumber(feeInfo.amount);
    if (feeAmount) {
      const existing = requirements.find((item) =>
        equalTokenNoCaseSensitive({
          token1: item.token,
          token2: feeInfo.token,
        }),
      );
      if (existing) {
        existing.amount = new BigNumber(existing.amount)
          .plus(feeAmount)
          .toFixed();
        existing.reserveAmount = new BigNumber(existing.reserveAmount ?? 0)
          .plus(feeAmount)
          .toFixed();
      } else {
        requirements.push({
          token: feeInfo.token,
          amount: feeAmount.toFixed(),
          reserveAmount: feeAmount.toFixed(),
        });
      }
    }
  }

  return requirements;
}

function toFiniteNonNegativeBigNumber(value?: string) {
  const valueBN = new BigNumber(value ?? '');
  if (valueBN.isNaN() || !valueBN.isFinite() || valueBN.lt(0)) {
    return undefined;
  }
  return valueBN;
}

export function getSwapSafeInputBalanceAmount({
  balance,
  fallbackBalance,
  fallbackBalanceMatchesAccount = true,
}: {
  balance?: string;
  fallbackBalance?: string;
  fallbackBalanceMatchesAccount?: boolean;
}) {
  const balanceBN = toFiniteNonNegativeBigNumber(balance);
  if (balanceBN) {
    return balanceBN;
  }

  if (!fallbackBalanceMatchesAccount) {
    return undefined;
  }

  return toFiniteNonNegativeBigNumber(fallbackBalance);
}

export async function getSwapTokenBalanceContractAddress(token: ISwapToken) {
  if (!token.isNative || token.contractAddress) {
    return token.contractAddress ?? '';
  }

  try {
    return (
      (await backgroundApiProxy.serviceToken.getNativeTokenAddress({
        networkId: token.networkId,
      })) ?? ''
    );
  } catch {
    return token.contractAddress ?? '';
  }
}

type ISwapGasInfoEntry = {
  gasInfo?: ISwapGasInfo;
  txSize?: number;
};

type ISwapNativeBalanceRequirementParams = {
  gasInfos?: ISwapGasInfoEntry[];
  networkId?: string;
  fromToken?: ISwapToken;
  fromAmount?: string;
  otherFeeInfos?: IQuoteResultFeeOtherFeeInfo[];
  solanaRent?: string;
};

export type ISwapNativeBalanceRequirement = {
  token: ISwapToken;
  amount: string;
  reserveAmount: string;
  includesFromAmount: boolean;
};

type IEncodedTxWithOutputs = {
  outputs?: {
    address?: string;
    value?: string | number;
    script?: string;
    payload?: {
      opReturn?: string;
    };
  }[];
};

type IEncodedTxWithTxSize = {
  txSize?: number;
};

export type ISwapBtcOutputValidationErrorType =
  | 'payment_output_missing'
  | 'payment_output_less_than_order_amount'
  | 'op_return_missing';

export type ISwapBtcOutputValidationError = {
  type: ISwapBtcOutputValidationErrorType;
  expectedAmount?: string;
  actualAmount?: string;
  expectedAmountBase?: string;
  actualAmountBase?: string;
  expectedOpReturn?: string;
};

function getEncodedTxOutputs(encodedTx?: IEncodedTx) {
  if (!encodedTx || typeof encodedTx !== 'object') {
    return undefined;
  }

  const { outputs } = encodedTx as IEncodedTxWithOutputs;
  if (!Array.isArray(outputs)) {
    return undefined;
  }

  return outputs;
}

export function getSwapEncodedTxSize(encodedTx?: IEncodedTx) {
  if (!encodedTx || typeof encodedTx !== 'object') {
    return undefined;
  }

  const { txSize } = encodedTx as IEncodedTxWithTxSize;
  if (typeof txSize !== 'number' || !Number.isFinite(txSize) || txSize <= 0) {
    return undefined;
  }

  return txSize;
}

export function validateSwapBtcOutputs({
  networkId,
  encodedTx,
  transferInfo,
}: {
  networkId?: string;
  encodedTx?: IEncodedTx;
  transferInfo?: ITransferInfo;
}): ISwapBtcOutputValidationError | undefined {
  if (!networkUtils.isBTCNetwork(networkId)) {
    return undefined;
  }

  const outputs = getEncodedTxOutputs(encodedTx);
  const tokenDecimals = transferInfo?.tokenInfo?.decimals;
  if (!outputs || !transferInfo?.to || tokenDecimals === undefined) {
    return undefined;
  }

  const expectedAmountBN = new BigNumber(transferInfo.amount ?? '');
  if (
    expectedAmountBN.isNaN() ||
    !expectedAmountBN.isFinite() ||
    expectedAmountBN.lte(0)
  ) {
    return undefined;
  }

  const expectedAmountBaseBN = expectedAmountBN
    .shiftedBy(tokenDecimals)
    .decimalPlaces(0, BigNumber.ROUND_DOWN);
  if (expectedAmountBaseBN.lte(0)) {
    return undefined;
  }

  let hasPaymentOutput = false;
  const actualAmountBaseBN = outputs.reduce((acc, output) => {
    if (output.address !== transferInfo.to) {
      return acc;
    }

    hasPaymentOutput = true;
    const outputValueBN = new BigNumber(output.value ?? '');
    if (
      outputValueBN.isNaN() ||
      !outputValueBN.isFinite() ||
      outputValueBN.lte(0)
    ) {
      return acc;
    }

    return acc.plus(outputValueBN);
  }, new BigNumber(0));

  if (!hasPaymentOutput) {
    return {
      type: 'payment_output_missing',
      expectedAmount: expectedAmountBN.toFixed(),
      actualAmount: actualAmountBaseBN.shiftedBy(-tokenDecimals).toFixed(),
      expectedAmountBase: expectedAmountBaseBN.toFixed(),
      actualAmountBase: actualAmountBaseBN.toFixed(),
    };
  }

  if (actualAmountBaseBN.lt(expectedAmountBaseBN)) {
    return {
      type: 'payment_output_less_than_order_amount',
      expectedAmount: expectedAmountBN.toFixed(),
      actualAmount: actualAmountBaseBN.shiftedBy(-tokenDecimals).toFixed(),
      expectedAmountBase: expectedAmountBaseBN.toFixed(),
      actualAmountBase: actualAmountBaseBN.toFixed(),
    };
  }

  if (
    transferInfo.opReturn &&
    !outputs.some(
      (output) =>
        output.payload?.opReturn === transferInfo.opReturn ||
        output.script === transferInfo.opReturn,
    )
  ) {
    return {
      type: 'op_return_missing',
      expectedOpReturn: transferInfo.opReturn,
    };
  }

  return undefined;
}

export function buildNativeTokenFromGasInfo({
  gasInfo,
  networkId,
  fromToken,
}: {
  gasInfo: ISwapGasInfo;
  networkId?: string;
  fromToken?: ISwapToken;
}) {
  if (!gasInfo.common || !networkId) {
    return undefined;
  }

  if (fromToken?.isNative && fromToken.networkId === networkId) {
    return fromToken;
  }

  return {
    networkId,
    contractAddress: '',
    isNative: true,
    symbol: gasInfo.common.nativeSymbol,
    decimals: gasInfo.common.nativeDecimals,
  } as ISwapToken;
}

export function getSwapRequiredNativeBalanceAmount({
  gasInfos,
  networkId,
  fromToken,
  fromAmount,
  otherFeeInfos,
  solanaRent,
}: ISwapNativeBalanceRequirementParams):
  | ISwapNativeBalanceRequirement
  | undefined {
  if (!gasInfos?.length || !networkId) {
    return undefined;
  }

  let nativeToken: ISwapToken | undefined;
  const networkFeeAmount = gasInfos.reduce((acc, item) => {
    if (!item.gasInfo?.common) {
      return acc;
    }

    nativeToken =
      nativeToken ??
      buildNativeTokenFromGasInfo({
        gasInfo: item.gasInfo,
        networkId,
        fromToken,
      });

    // Sponsored tx: OneKey pays this tx's network fee, so it must not count
    // toward the user's required native balance. estimate-fee only sets these
    // flags when sponsorship is actually available, so the original
    // insufficient-gas block still applies whenever sponsorship is off. The
    // later legs of a sponsored sequence are covered by the same funding.
    if (isSwapGasCoveredBySponsor(item.gasInfo)) {
      return acc;
    }

    const { totalNative } = calculateFeeForSend({
      feeInfo: item.gasInfo as IFeeInfoUnit,
      nativeTokenPrice: item.gasInfo.common.nativeTokenPrice ?? 0,
      txSize: item.txSize,
    });
    const totalNativeBN = new BigNumber(totalNative);

    if (totalNativeBN.isNaN() || !totalNativeBN.isFinite()) {
      return acc;
    }

    return acc.plus(totalNativeBN);
  }, new BigNumber(0));

  if (!nativeToken) {
    return undefined;
  }

  const fromAmountBN = new BigNumber(fromAmount ?? 0);
  const shouldAddFromAmount = Boolean(
    fromToken?.isNative &&
    fromToken.networkId === nativeToken.networkId &&
    !fromAmountBN.isNaN() &&
    fromAmountBN.isFinite() &&
    fromAmountBN.gt(0),
  );
  const otherNativeFeeAmount = (otherFeeInfos ?? []).reduce((acc, item) => {
    if (
      !item.token?.isNative ||
      item.token.networkId !== nativeToken?.networkId
    ) {
      return acc;
    }

    const amountBN = new BigNumber(item.amount ?? 0);
    if (amountBN.isNaN() || !amountBN.isFinite() || amountBN.lte(0)) {
      return acc;
    }

    return acc.plus(amountBN);
  }, new BigNumber(0));

  // balanceParsed already excludes the sender's rent-exempt frozen balance.
  // Only this transaction's additional ATA funding belongs on the cost side.
  const reserveAmount = networkFeeAmount
    .plus(otherNativeFeeAmount)
    .plus(solanaRent ?? 0);
  const requiredAmount = shouldAddFromAmount
    ? reserveAmount.plus(fromAmountBN)
    : reserveAmount;

  if (requiredAmount.lte(0)) {
    return undefined;
  }

  return {
    token: nativeToken,
    amount: requiredAmount.toFixed(),
    reserveAmount: reserveAmount.toFixed(),
    includesFromAmount: shouldAddFromAmount,
  };
}

export async function checkSwapLatestBalanceSufficient({
  token,
  amount,
  accountId,
  accountAddress,
  accountNetworkId,
  throwOnError = false,
}: ISwapLatestBalanceCheckParams): Promise<ISwapLatestBalanceCheckResult> {
  const amountBN = new BigNumber(amount || 0);
  const isXmr = isXmrSwapNetwork(token?.networkId);
  const isXmrAccount = isXmrSwapNetwork(accountNetworkId);
  const isScaled = tokenRebaseUtils.isScalingBalanceMultiplier(
    token?.balanceMultiplier,
  );
  const balanceUnavailable = () =>
    new OneKeyLocalError(
      isXmr || isXmrAccount
        ? 'XMR spendable balance is unavailable'
        : 'Scaled token balance is unavailable',
    );
  if (
    !token?.networkId ||
    !accountAddress ||
    (isXmr && !accountId) ||
    (isXmrAccount && !isXmr) ||
    amountBN.isNaN() ||
    !amountBN.isFinite() ||
    amountBN.lt(0)
  ) {
    if (isXmr || isXmrAccount || isScaled) {
      throw balanceUnavailable();
    }
    return { isSufficient: true };
  }

  let detail: ISwapToken | undefined;
  try {
    const contractAddress = await getSwapTokenBalanceContractAddress(token);
    const tokenBalanceInfo =
      await backgroundApiProxy.serviceSwap.fetchSwapTokenDetails({
        networkId: token.networkId,
        contractAddress,
        accountAddress,
        accountId,
        ...(isXmrAccount ? { accountNetworkId } : {}),
        currency: 'usd',
        ...(isScaled ? { balanceMultiplier: token.balanceMultiplier } : {}),
        ...(throwOnError || isXmr || isScaled ? { throwOnError: true } : {}),
      });
    detail =
      isXmr || isScaled
        ? tokenBalanceInfo?.find((item) =>
            equalTokenNoCaseSensitive({
              token1: item,
              token2: { ...token, contractAddress },
            }),
          )
        : tokenBalanceInfo?.[0];
  } catch (error) {
    if (throwOnError || isXmr || isScaled) throw error;
    console.error('checkSwapLatestBalanceSufficient error', error);
  }

  if (
    detail &&
    !tokenRebaseUtils.equalBalanceMultipliers(
      token.balanceMultiplier,
      detail.balanceMultiplier,
    )
  ) {
    throw new OneKeyLocalError('Swap token multiplier changed');
  }
  const balance = new BigNumber(detail?.balanceParsed ?? NaN);
  if (!balance.isFinite() || balance.isNegative()) {
    if (isXmr || isScaled) throw balanceUnavailable();
    return { isSufficient: true };
  }

  return checkSwapBalanceSufficientFromAmount({
    balance: balance.toFixed(),
    amount,
    tokenSymbol: token.symbol,
  });
}
