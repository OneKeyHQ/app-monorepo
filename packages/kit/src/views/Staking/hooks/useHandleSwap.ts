import { useCallback } from 'react';

import type { IPageNavigationProp } from '@onekeyhq/components';
import { useUserWalletProfile } from '@onekeyhq/kit/src/hooks/useUserWalletProfile';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type { IModalSwapParamList } from '@onekeyhq/shared/src/routes';
import { EModalRoutes } from '@onekeyhq/shared/src/routes/modal';
import { EModalSwapRoutes } from '@onekeyhq/shared/src/routes/swap';
import { getImportFromToken } from '@onekeyhq/shared/types/earn/earnProvider.constants';
import {
  ESwapSource,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';
import type { IToken } from '@onekeyhq/shared/types/token';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import useAppNavigation from '../../../hooks/useAppNavigation';
import { useActiveAccount } from '../../../states/jotai/contexts/accountSelector';

import type { IAppNavigation } from '../../../hooks/useAppNavigation';

async function resolveEarnSwapNetwork(networkId: string) {
  const serviceNetwork = backgroundApiProxy.serviceNetwork as
    | {
        getNetworkSafe?: (params: {
          networkId: string;
        }) => Promise<{ logoURI?: string } | undefined>;
        getNetwork?: (params: {
          networkId: string;
        }) => Promise<{ logoURI?: string } | undefined>;
      }
    | undefined;
  if (serviceNetwork?.getNetworkSafe) {
    return serviceNetwork.getNetworkSafe({ networkId }).catch(() => undefined);
  }
  if (serviceNetwork?.getNetwork) {
    return serviceNetwork.getNetwork({ networkId }).catch(() => undefined);
  }
  return undefined;
}

export async function openEarnSwapModal({
  navigation,
  token,
  networkId,
  fromToken,
  isCurrent,
  verifyCurrent,
  importAccountKey,
  onSwapBroadcast,
  onSwapModalClose,
  walletType = '',
  isSoftwareWalletOnlyUser = false,
}: {
  navigation: Pick<IAppNavigation, 'pushModal'>;
  token: IToken;
  networkId: string;
  fromToken?: ISwapToken;
  isCurrent?: () => boolean;
  verifyCurrent?: () => Promise<boolean>;
  importAccountKey?: string;
  onSwapBroadcast?: () => void | Promise<void>;
  onSwapModalClose?: () => void;
  walletType?: string;
  isSoftwareWalletOnlyUser?: boolean;
}) {
  if (isCurrent && !isCurrent()) return false;
  if (verifyCurrent && !(await verifyCurrent())) return false;
  if (isCurrent && !isCurrent()) return false;
  const fromNetworkId = fromToken?.networkId || networkId;
  const [toNetwork, resolvedFromNetwork] = await Promise.all([
    resolveEarnSwapNetwork(networkId),
    fromNetworkId !== networkId && !fromToken?.networkLogoURI
      ? resolveEarnSwapNetwork(fromNetworkId)
      : Promise.resolve(undefined),
  ]);
  if (isCurrent && !isCurrent()) return false;
  if (verifyCurrent && !(await verifyCurrent())) return false;
  if (isCurrent && !isCurrent()) return false;

  const fallbackImport = fromToken
    ? undefined
    : getImportFromToken({
        networkId,
        tokenAddress: token.address,
      });
  const resolvedFromLogoURI =
    fromToken?.networkLogoURI ??
    (fromNetworkId === networkId
      ? toNetwork?.logoURI
      : resolvedFromNetwork?.logoURI);
  const importFromToken = fromToken
    ? {
        ...fromToken,
        networkId: fromNetworkId,
        contractAddress: fromToken.isNative ? '' : fromToken.contractAddress,
        isNative: Boolean(fromToken.isNative),
        ...(resolvedFromLogoURI ? { networkLogoURI: resolvedFromLogoURI } : {}),
      }
    : fallbackImport?.importFromToken;
  let swapTabSwitchType =
    fallbackImport?.swapTabSwitchType ?? ESwapTabSwitchType.SWAP;
  if (fromToken) {
    swapTabSwitchType =
      fromNetworkId === networkId
        ? ESwapTabSwitchType.SWAP
        : ESwapTabSwitchType.BRIDGE;
  }

  defaultLogger.wallet?.walletActions?.actionTrade?.({
    walletType,
    networkId: fromNetworkId,
    source: 'earn',
    tradeType: swapTabSwitchType,
    isSoftwareWalletOnlyUser,
  });

  navigation.pushModal(EModalRoutes.SwapModal, {
    screen: EModalSwapRoutes.SwapMainLand,
    params: {
      importToToken: {
        ...token,
        contractAddress: token.isNative ? '' : token.address,
        isNative: Boolean(token.isNative),
        networkId,
        networkLogoURI: toNetwork?.logoURI,
      },
      importFromToken,
      ...(fromToken ? { importNetworkId: fromNetworkId } : {}),
      ...(importAccountKey ? { importAccountKey } : {}),
      ...(onSwapBroadcast ? { onSwapBroadcast } : {}),
      ...(onSwapModalClose ? { onSwapModalClose } : {}),
      swapTabSwitchType,
      swapSource: ESwapSource.EARN,
    },
  });
  return true;
}

export function useHandleSwap() {
  const {
    activeAccount: { wallet },
  } = useActiveAccount({ num: 0 });
  const navigation =
    useAppNavigation<IPageNavigationProp<IModalSwapParamList>>();
  const { isSoftwareWalletOnlyUser } = useUserWalletProfile();

  const handleSwap = useCallback(
    async ({
      token,
      networkId,
      fromToken,
      isCurrent,
      verifyCurrent,
      importAccountKey,
      onSwapBroadcast,
      onSwapModalClose,
    }: {
      token: IToken;
      networkId: string;
      fromToken?: ISwapToken;
      isCurrent?: () => boolean;
      verifyCurrent?: () => Promise<boolean>;
      importAccountKey?: string;
      onSwapBroadcast?: () => void | Promise<void>;
      onSwapModalClose?: () => void;
    }) => {
      await openEarnSwapModal({
        navigation,
        token,
        networkId,
        fromToken,
        isCurrent,
        verifyCurrent,
        importAccountKey,
        onSwapBroadcast,
        onSwapModalClose,
        walletType: wallet?.type ?? '',
        isSoftwareWalletOnlyUser,
      });
    },
    [navigation, wallet?.type, isSoftwareWalletOnlyUser],
  );

  return { handleSwap };
}
