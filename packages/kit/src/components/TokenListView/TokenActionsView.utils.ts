import BigNumber from 'bignumber.js';

import {
  getSwapEntryNetworkSupport,
  isSwapEntryDisabledToken,
} from '@onekeyhq/shared/src/utils/swapEntryUtils';
import { canNetworkEnterSwap } from '@onekeyhq/shared/src/utils/swapTypeUtils';
import { sortTokensByOrder } from '@onekeyhq/shared/src/utils/tokenUtils';
import type {
  ISwapInitParams,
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
      !canNetworkEnterSwap(network) ||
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

// A merged All Networks row picks its network on press. Once the catalog rules
// out every network the row holds there is nothing left to pick, so the row can
// say so ahead of the press. `networkName` is set when the one network held is
// itself the reason.
export function getHomeAggregateSwapBlock({
  members,
  swapNetworks,
}: {
  members?: IAccountToken[];
  swapNetworks?: ISwapNetwork[];
}) {
  if (!members?.length) return undefined;
  const checks = members.map((member) => ({
    networkUnsupported:
      getSwapEntryNetworkSupport({
        networkId: member.networkId,
        swapNetworks,
      }) === 'unsupported',
    tokenDisabled: isSwapEntryDisabledToken({
      contractAddress: member.address,
      isNative: member.isNative,
      networkId: member.networkId,
    }),
  }));
  if (
    !checks.every(
      ({ networkUnsupported, tokenDisabled }) =>
        networkUnsupported || tokenDisabled,
    )
  )
    return undefined;
  return {
    // The cached catalog may predate a network Swap has added since.
    recheckNetworks: checks.some(
      ({ networkUnsupported }) => networkUnsupported,
    ),
    networkName:
      members.length === 1 && !checks[0].tokenDisabled
        ? members[0].networkName
        : undefined,
  };
}

type IHomeSwapSource = {
  accountId: string;
  importFromAccount?: ISwapInitParams['importFromAccount'];
};

export async function selectHomeAggregateSwapSource({
  readMembers,
  swapNetworks,
  refreshSwapNetworks,
  isCurrent,
  resolveSource,
}: {
  readMembers: () => IHomeAggregateSwapMember[];
  swapNetworks?: ISwapNetwork[];
  refreshSwapNetworks: () => Promise<ISwapNetwork[] | undefined>;
  isCurrent: () => boolean;
  resolveSource: (
    networkId: string,
    token: IAccountToken,
  ) => Promise<IHomeSwapSource | undefined>;
}) {
  if (!isCurrent()) return undefined;
  let members = readMembers();
  if (!members.length) return { status: 'updating' } as const;

  let networks = swapNetworks ?? [];
  let options = getHomeAggregateSwapOptions({ members, networks });
  if (!options.some(({ funded }) => funded)) {
    const refreshed = await refreshSwapNetworks();
    if (!isCurrent()) return undefined;
    if (!refreshed) return { status: 'networkError' } as const;
    networks = refreshed;
    members = readMembers();
    if (!members.length) return { status: 'updating' } as const;
    options = getHomeAggregateSwapOptions({ members, networks });
  }

  if (!options.length) return { status: 'unavailable' } as const;
  const fundedOptions = options.filter(({ funded }) => funded);
  if (!fundedOptions.length) {
    return {
      status: options.every(({ balanceKnown }) => balanceKnown)
        ? 'insufficient'
        : 'updating',
    } as const;
  }

  for (const option of fundedOptions) {
    const { token, network } = option;
    const source = await resolveSource(network.networkId, token).catch(
      () => undefined,
    );
    if (!isCurrent()) return undefined;
    if (source && source.accountId === token.accountId) {
      const latest = getHomeAggregateSwapOptions({
        members: readMembers(),
        networks,
      }).find(
        ({ token: member, funded }) =>
          funded &&
          member.networkId === network.networkId &&
          member.$key === token.$key &&
          member.accountId === source.accountId,
      );
      if (latest) {
        return {
          status: 'selected',
          token: latest.token,
          network,
          importFromAccount: source.importFromAccount,
        } as const;
      }
    }
  }

  return { status: 'unavailable' } as const;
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
