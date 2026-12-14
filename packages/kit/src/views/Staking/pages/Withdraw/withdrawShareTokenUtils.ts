import { getEarnProtocol } from '@onekeyhq/kit/src/views/Earn/protocols';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import type {
  IEarnToken,
  IEarnTokenInfo,
  IEarnWithdrawType,
  IProtocolInfo,
} from '@onekeyhq/shared/types/staking';

import {
  USD_AI_ARBITRUM_ADDRESSES,
  USD_AI_SHARE_TOKEN_METADATA,
} from '../../usdAiFunding/planner';

function matchesShareToken(token: IEarnToken | undefined, address?: string) {
  return Boolean(
    address &&
    token?.address &&
    token.address.toLowerCase() === address.toLowerCase() &&
    !token.isNative &&
    token.symbol &&
    Number.isInteger(token.decimals) &&
    token.decimals >= 0,
  );
}

export function resolveWithdrawShareToken({
  accountId,
  networkId,
  provider,
  protocolInfo,
  tokenInfo,
  initialAmount,
  withdrawType,
}: {
  accountId: string;
  networkId: string;
  provider: string;
  protocolInfo?: IProtocolInfo;
  tokenInfo?: IEarnTokenInfo;
  initialAmount?: string;
  withdrawType?: IEarnWithdrawType;
}): {
  ready: boolean;
  tokenInfo: IEarnTokenInfo | undefined;
  initialAmount: string | undefined;
  balance?: string;
} {
  const policy = getEarnProtocol(provider);
  if (
    withdrawType === 'cancel' ||
    policy.getWithdrawAmountUnit() !== 'shares'
  ) {
    return { ready: true, tokenInfo, initialAmount };
  }

  if (!protocolInfo) {
    return { ready: false, tokenInfo: undefined, initialAmount: undefined };
  }
  const shareAddress = policy.getWithdrawShareAddress(protocolInfo);
  const isUSDai = earnUtils.isUSDaiProvider({ providerName: provider });
  if (
    isUSDai &&
    (networkId !== getNetworkIdsMap().arbitrum ||
      protocolInfo.networkId !== networkId ||
      shareAddress?.toLowerCase() !== USD_AI_ARBITRUM_ADDRESSES.sUSDai)
  ) {
    return { ready: false, tokenInfo: undefined, initialAmount: undefined };
  }
  const matches = (token?: IEarnToken) =>
    isUSDai
      ? token?.networkId === networkId &&
        token.isNative === false &&
        token.address?.toLowerCase() === USD_AI_ARBITRUM_ADDRESSES.sUSDai
      : matchesShareToken(token, shareAddress);
  const originalMatches = matches(tokenInfo?.token);

  const actionData = protocolInfo.withdrawAction?.data;
  const actionToken =
    actionData && 'token' in actionData ? actionData.token : undefined;
  const actionReceipt =
    actionToken && 'info' in actionToken ? actionToken.info : actionToken;
  const actionMatches = matches(actionReceipt);
  let receiptToken = originalMatches ? tokenInfo?.token : undefined;
  if (actionMatches) {
    receiptToken = actionReceipt;
  }

  if (!receiptToken) {
    return { ready: false, tokenInfo: undefined, initialAmount: undefined };
  }

  // A prefill is only meaningful if it was entered in the same share units.
  const keepInitialAmount =
    originalMatches &&
    (!isUSDai ||
      (tokenInfo?.token.symbol === USD_AI_SHARE_TOKEN_METADATA.symbol &&
        tokenInfo.token.decimals === USD_AI_SHARE_TOKEN_METADATA.decimals &&
        (!tokenInfo.token.displaySymbol ||
          tokenInfo.token.displaySymbol ===
            USD_AI_SHARE_TOKEN_METADATA.symbol)));
  const balance =
    (actionMatches && actionData && 'balance' in actionData
      ? actionData.balance
      : undefined) ??
    protocolInfo.maxUnstakeAmount ??
    protocolInfo.activeBalance ??
    (originalMatches ? tokenInfo?.balanceParsed : undefined) ??
    '0';
  const price =
    (actionMatches && actionToken && 'info' in actionToken
      ? actionToken.price
      : undefined) ??
    (originalMatches ? tokenInfo?.price : undefined) ??
    '0';

  return {
    ready: true,
    balance,
    initialAmount: keepInitialAmount ? initialAmount : undefined,
    tokenInfo: {
      networkId,
      accountId,
      provider,
      vault: protocolInfo.vault,
      indexedAccountId: tokenInfo?.indexedAccountId,
      nativeToken: tokenInfo?.nativeToken,
      token: isUSDai
        ? {
            ...receiptToken,
            ...USD_AI_SHARE_TOKEN_METADATA,
            displaySymbol: undefined,
          }
        : receiptToken,
      balanceParsed: balance,
      price,
    },
  };
}
