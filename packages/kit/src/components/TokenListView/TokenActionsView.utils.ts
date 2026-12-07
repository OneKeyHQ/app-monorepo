import BigNumber from 'bignumber.js';

import { isSwapEntryDisabledToken } from '@onekeyhq/shared/src/utils/swapEntryUtils';
import { sortTokensByOrder } from '@onekeyhq/shared/src/utils/tokenUtils';
import type {
  ISwapNetwork,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';
import type { IAccountToken } from '@onekeyhq/shared/types/token';

import type { IHomeAggregateSwapMember } from './TokenListViewContext';

export function getHomeAggregateSwapOptions({
  members,
  networks,
}: {
  members: IHomeAggregateSwapMember[];
  networks: ISwapNetwork[];
}) {
  const networksById = new Map(
    networks.map((network) => [network.networkId, network]),
  );
  const balances = new Map(
    members.map(({ token, balanceParsed }) => [token, balanceParsed]),
  );
  const tokens = sortTokensByOrder({
    tokens: members.map(({ token }) => token),
  });
  const options = tokens.flatMap((token) => {
    const network = networksById.get(token.networkId ?? '');
    if (
      !token.accountId ||
      !network ||
      (!network.supportSingleSwap && !network.supportCrossChainSwap) ||
      isSwapEntryDisabledToken({
        contractAddress: token.address,
        isNative: token.isNative,
        networkId: network.networkId,
      })
    )
      return [];
    const balance = new BigNumber(balances.get(token) ?? '');
    const balanceKnown = balance.isFinite() && !balance.isNegative();
    return [
      { token, network, balanceKnown, funded: balanceKnown && balance.gt(0) },
    ];
  });
  return [
    ...options.filter(({ network }) => network.supportSingleSwap),
    ...options.filter(({ network }) => !network.supportSingleSwap),
  ];
}

export function buildTokenActionSwapFromToken({
  token,
  networkId,
  networkLogoURI,
}: {
  token: IAccountToken;
  networkId: string;
  networkLogoURI?: string;
}): ISwapToken {
  // Home owns the token selection intent; Swap resolves address-scoped balance.
  return {
    contractAddress: token.isNative ? '' : token.address,
    symbol: token.symbol,
    networkId,
    isNative: token.isNative,
    decimals: token.decimals,
    name: token.name,
    logoURI: token.logoURI,
    networkLogoURI,
    balanceMultiplier: token.balanceMultiplier,
  };
}

export function getResolvedTokenActionToken({
  token,
  activeToken,
  aggregateTokens,
}: {
  token: IAccountToken;
  activeToken: IAccountToken;
  aggregateTokens?: IAccountToken[];
}) {
  if (!token.isAggregateToken) {
    return token;
  }

  if (activeToken.isAggregateToken) {
    return undefined;
  }

  return aggregateTokens?.find(
    (aggregateToken) => aggregateToken.$key === activeToken.$key,
  );
}

export function isResolvedTokenActionReady({
  token,
  resolvedToken,
  resolvedAccountId,
  resolvedNetworkId,
}: {
  token: IAccountToken;
  resolvedToken?: IAccountToken;
  resolvedAccountId?: string;
  resolvedNetworkId?: string;
}) {
  if (!resolvedToken) {
    return false;
  }

  if (!token.isAggregateToken) {
    return true;
  }

  if (
    !resolvedToken.networkId ||
    resolvedToken.networkId !== resolvedNetworkId
  ) {
    return false;
  }

  return (
    !resolvedToken.accountId || resolvedToken.accountId === resolvedAccountId
  );
}
