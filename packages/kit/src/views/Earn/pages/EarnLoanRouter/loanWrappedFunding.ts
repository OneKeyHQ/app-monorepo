import {
  checkWrappedTokenPair,
  equalTokenNoCaseSensitive,
} from '@onekeyhq/shared/src/utils/tokenUtils';

import { shouldUseAaveNativeGateway } from '../../../Borrow/components/borrowNativeReserve.utils';

import type {
  ILoanPayPath,
  ILoanRoute,
  ILoanRouterToken,
} from './loanRouter.utils';
import type { IEarnDesktopMarketReserves } from '../../components/desktopHome/earnDesktopHome.utils';
import type { IEarnRouterPayToken } from '../EarnRouter/earnRouter.utils';

export function getLoanPayPathForToken({
  route,
  payToken,
  wrappedFundingToken,
}: {
  route: ILoanRoute;
  payToken?: IEarnRouterPayToken;
  wrappedFundingToken?: ILoanRouterToken;
}): ILoanPayPath {
  if (!payToken) return 'direct';
  if (payToken.networkId !== route.collateral.networkId) return 'bridge';
  const targetAddress = wrappedFundingToken
    ? wrappedFundingToken.address
    : route.collateral.address;
  if (payToken.token.isNative) return targetAddress ? 'swap' : 'direct';
  if (!payToken.token.address || !targetAddress) return 'swap';
  return equalTokenNoCaseSensitive({
    token1: {
      networkId: payToken.networkId,
      contractAddress: payToken.token.address,
    },
    token2: {
      networkId: route.collateral.networkId,
      contractAddress: targetAddress,
    },
  })
    ? 'direct'
    : 'swap';
}

export function isAaveWrappedNativeCollateralRoute(
  route: Pick<ILoanRoute, 'market' | 'collateral'>,
) {
  return (
    Boolean(route.collateral.address) &&
    route.collateral.address.toLowerCase() ===
      route.collateral.reserveAddress.toLowerCase() &&
    shouldUseAaveNativeGateway({
      networkId: route.market.networkId,
      providerName: route.market.provider,
      reserveAddress: '',
    }) &&
    checkWrappedTokenPair({
      fromToken: {
        networkId: route.market.networkId,
        contractAddress: route.collateral.address,
        isNative: false,
      },
      toToken: {
        networkId: route.market.networkId,
        contractAddress: '',
        isNative: true,
      },
    })
  );
}

export function isValidLoanWrappedFundingToken({
  route,
  token,
}: {
  route: ILoanRoute;
  token: ILoanRouterToken;
}) {
  if (!route.collateral.address) {
    return (
      shouldUseAaveNativeGateway({
        networkId: route.market.networkId,
        providerName: route.market.provider,
        reserveAddress: route.collateral.reserveAddress,
      }) &&
      token.networkId === route.market.networkId &&
      Boolean(token.address) &&
      token.address.toLowerCase() === token.reserveAddress.toLowerCase() &&
      token.decimals === route.collateral.decimals &&
      checkWrappedTokenPair({
        fromToken: {
          networkId: token.networkId,
          contractAddress: token.address,
          isNative: false,
        },
        toToken: {
          networkId: route.market.networkId,
          contractAddress: '',
          isNative: true,
        },
      })
    );
  }
  if (!isAaveWrappedNativeCollateralRoute(route)) {
    return false;
  }
  return (
    token.networkId === route.market.networkId &&
    token.address === '' &&
    token.reserveAddress === '' &&
    shouldUseAaveNativeGateway({
      networkId: route.market.networkId,
      providerName: route.market.provider,
      reserveAddress: token.reserveAddress,
    }) &&
    token.decimals === route.collateral.decimals
  );
}

// Aave exposes the same reserve as a native gateway and an ERC20 supply.
// Bind payment in either direction to the exact twin reserve returned for
// this market so neither native ETH nor wrapped WETH routes through Swap wrap.
export function getLoanWrappedFundingToken({
  route,
  payToken,
  accountId,
  markets,
}: {
  route?: ILoanRoute;
  payToken?: IEarnRouterPayToken;
  accountId?: string;
  markets: IEarnDesktopMarketReserves[];
}): ILoanRouterToken | undefined {
  if (
    !route ||
    !payToken ||
    !accountId ||
    payToken.accountId !== accountId ||
    payToken.networkId !== route.market.networkId
  ) {
    return undefined;
  }
  const isNativeForWrappedRoute =
    Boolean(payToken.token.isNative) &&
    isAaveWrappedNativeCollateralRoute(route);
  const isWrappedForNativeRoute =
    !payToken.token.isNative &&
    Boolean(payToken.token.address) &&
    !route.collateral.address &&
    shouldUseAaveNativeGateway({
      networkId: route.market.networkId,
      providerName: route.market.provider,
      reserveAddress: route.collateral.reserveAddress,
    }) &&
    checkWrappedTokenPair({
      fromToken: {
        networkId: payToken.networkId,
        contractAddress: payToken.token.address,
        isNative: false,
      },
      toToken: {
        networkId: route.market.networkId,
        contractAddress: '',
        isNative: true,
      },
    });
  if (!isNativeForWrappedRoute && !isWrappedForNativeRoute) {
    return undefined;
  }

  const matches = markets.flatMap(({ market, reserves }) => {
    if (
      market.networkId !== route.market.networkId ||
      market.provider.toLowerCase() !== route.market.provider.toLowerCase() ||
      market.marketAddress.toLowerCase() !==
        route.market.marketAddress.toLowerCase()
    ) {
      return [];
    }
    return (reserves?.supply?.assets ?? []).filter((asset) => {
      if (
        !asset.canBeCollateral ||
        asset.token.decimals !== route.collateral.decimals ||
        asset.token.decimals !== payToken.token.decimals
      ) {
        return false;
      }
      if (isNativeForWrappedRoute) {
        return asset.reserveAddress === '' && asset.token.address === '';
      }
      return (
        asset.reserveAddress.toLowerCase() ===
          payToken.token.address.toLowerCase() &&
        asset.token.address.toLowerCase() ===
          payToken.token.address.toLowerCase()
      );
    });
  });
  if (matches.length !== 1) return undefined;
  const { token, reserveAddress } = matches[0];
  const result = {
    symbol: token.symbol,
    name: token.name,
    logoURI: token.logoURI,
    address: token.address,
    decimals: token.decimals,
    networkId: route.market.networkId,
    reserveAddress,
  };
  return isValidLoanWrappedFundingToken({ route, token: result })
    ? result
    : undefined;
}
