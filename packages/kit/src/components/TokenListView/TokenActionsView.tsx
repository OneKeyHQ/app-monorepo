import {
  memo,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';

import { useIntl } from 'react-intl';

import { Button, Toast, XStack } from '@onekeyhq/components';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { EModalRoutes, EModalSwapRoutes } from '@onekeyhq/shared/src/routes';
import deriveTypeCollapseUtils from '@onekeyhq/shared/src/utils/deriveTypeCollapseUtils';
import { buildSwapSelectedTokensColdStartAccountKey } from '@onekeyhq/shared/src/utils/swapColdStartCacheSnapshotUtils';
import { isSwapEntryDisabledToken } from '@onekeyhq/shared/src/utils/swapEntryUtils';
import tokenRebaseUtils from '@onekeyhq/shared/src/utils/tokenRebaseUtils';
import { sortTokensCommon } from '@onekeyhq/shared/src/utils/tokenUtils';
import {
  ESwapSource,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';
import type { IAccountToken, ITokenFiat } from '@onekeyhq/shared/types/token';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';
import { useAccountData } from '../../hooks/useAccountData';
import { useUserWalletProfile } from '../../hooks/useUserWalletProfile';
import { useActiveAccount } from '../../states/jotai/contexts/accountSelector';
import { useAggregateSubTokenFiat } from '../../states/jotai/contexts/tokenList/cells/useAggregateSubTokenFiatMap';
import { resolveSwapNetworkAccount } from '../../views/Swap/hooks/useSwapAccount';

import {
  buildTokenActionSwapFromToken,
  getHomeAggregateSwapOptions,
  getResolvedTokenActionToken,
  isResolvedTokenActionReady,
} from './TokenActionsView.utils';
import {
  HomeAggregateSwapContext,
  TokenSwapHandoffContext,
  useTokenListViewContext,
} from './TokenListViewContext';
import { useTokenBalanceMultiplier } from './useTokenFiatField';

import type { ITokenSwapHandoffParams } from './TokenListViewContext';
import type { XStackProps } from 'tamagui';

// Stable module-level empty default so the non-home fallback does not hand a
// fresh `{}` to the sort effect's deps every render.
const EMPTY_FIAT_MAP: Record<string, ITokenFiat> = {};

type IProps = {
  token: IAccountToken;
  nativeActionState?: (state: {
    disabled: boolean;
    onPress: () => void;
  }) => void;
} & XStackProps;

function TokenActionsView(props: IProps) {
  const { token, nativeActionState, ...rest } = props;
  const intl = useIntl();
  const { activeAccount } = useActiveAccount({ num: 0 });
  const homeAggregateSwap = useContext(HomeAggregateSwapContext);
  const isHomeAggregateSwap = Boolean(
    homeAggregateSwap && token.isAggregateToken,
  );
  const { tokenListMap: contextTokenListMap, ownedAggregateTokenListMap } =
    useTokenListViewContext();
  // PR-6/PR-7: the legacy `tokenListMapAtom` / `aggregateTokensListMapAtom` are
  // deleted; the wrapper threads the visible map + the owned aggregate sub-token
  // list-map through context instead.
  const tokenListMap = contextTokenListMap ?? EMPTY_FIAT_MAP;
  const aggregateTokens = ownedAggregateTokenListMap?.[token.$key]?.tokens;

  const [activeToken, setActiveToken] = useState<IAccountToken>(token);
  const resolvedActiveToken = getResolvedTokenActionToken({
    token,
    activeToken,
    aggregateTokens,
  });
  const accountDataToken = isHomeAggregateSwap
    ? undefined
    : (resolvedActiveToken ?? token);

  const { account, network, deriveType } = useAccountData({
    accountId: accountDataToken?.accountId,
    networkId: accountDataToken?.networkId,
  });
  const isTokenActionReady = isResolvedTokenActionReady({
    token,
    resolvedToken: resolvedActiveToken,
    resolvedAccountId: account?.id,
    resolvedNetworkId: network?.id,
  });
  const networkId =
    resolvedActiveToken?.networkId ?? activeAccount?.network?.id ?? '';
  const aggregateFromTokenFiat = useAggregateSubTokenFiat(
    token.isAggregateToken ? token.$key : '',
    resolvedActiveToken?.networkId,
  );
  const fromTokenBalanceMultiplier = useTokenBalanceMultiplier(
    resolvedActiveToken?.$key ?? '',
  );
  const balanceMultiplier = tokenRebaseUtils.pickBalanceMultiplier({
    balanceMultiplier: token.isAggregateToken
      ? aggregateFromTokenFiat?.balanceMultiplier
      : fromTokenBalanceMultiplier,
    info: resolvedActiveToken,
  });
  const isSwapEntryDisabled = isSwapEntryDisabledToken({
    contractAddress: resolvedActiveToken?.address,
    isNative: resolvedActiveToken?.isNative,
    networkId: resolvedActiveToken?.networkId,
  });

  useEffect(() => {
    if (isHomeAggregateSwap) return;
    let isStale = false;
    const setActiveAggregateToken = async () => {
      if (!token.isAggregateToken) {
        if (!isStale) {
          setActiveToken(token);
        }
        return;
      }

      if (!aggregateTokens?.length) {
        if (!isStale) {
          setActiveToken(token);
        }
        return;
      }

      const sortedAggregateTokens = sortTokensCommon({
        tokens: aggregateTokens,
        tokenListMap,
      });

      let _activeToken = sortedAggregateTokens[0];
      let firstCrossChainToken: IAccountToken | undefined;
      let foundSwapToken = false;

      for (const _token of sortedAggregateTokens) {
        try {
          const { isSupportSwap, isSupportCrossChain } =
            await backgroundApiProxy.serviceSwap.checkSupportSwap({
              networkId: _token.networkId ?? '',
            });
          if (isStale) {
            return;
          }
          if (isSupportSwap) {
            _activeToken = _token;
            foundSwapToken = true;
            break;
          }
          if (!firstCrossChainToken && isSupportCrossChain) {
            firstCrossChainToken = _token;
          }
        } catch {
          // Use the next candidate if a capability refresh fails.
        }
      }

      if (!foundSwapToken && firstCrossChainToken) {
        _activeToken = firstCrossChainToken;
      }

      if (!isStale && _activeToken) {
        setActiveToken(_activeToken);
      }
    };
    void setActiveAggregateToken();
    return () => {
      isStale = true;
    };
  }, [aggregateTokens, isHomeAggregateSwap, token, tokenListMap]);

  const { isSoftwareWalletOnlyUser } = useUserWalletProfile();
  const navigation = useAppNavigation();
  const swapHandoff = useContext(TokenSwapHandoffContext);

  const openSwap = useCallback(
    ({
      fromToken,
      fromNetworkId,
      fromNetworkLogoURI,
      fromDeriveType,
    }: {
      fromToken: IAccountToken;
      fromNetworkId: string;
      fromNetworkLogoURI?: string;
      fromDeriveType?: typeof deriveType;
    }) => {
      const importAccountKey =
        buildSwapSelectedTokensColdStartAccountKey(activeAccount);
      const importFromToken = buildTokenActionSwapFromToken({
        token: fromToken,
        networkId: fromNetworkId,
        networkLogoURI: fromNetworkLogoURI ?? activeAccount.network?.logoURI,
      });
      defaultLogger.wallet.walletActions.actionTrade({
        walletType: activeAccount?.wallet?.type ?? '',
        networkId: fromNetworkId,
        source: 'homeTokenList',
        tradeType: ESwapTabSwitchType.SWAP,
        isSoftwareWalletOnlyUser,
      });
      const swapParams: ITokenSwapHandoffParams = {
        importNetworkId: fromNetworkId,
        importAccountKey,
        importFromToken,
        // A merged Bitcoin row carries whichever derive type answered
        // first, so it must not decide the type Swap uses (or the default).
        importDeriveType:
          deriveTypeCollapseUtils.isDeriveTypeCollapseSupportedNetwork({
            networkId: fromNetworkId,
          })
            ? undefined
            : fromDeriveType,
        swapTabSwitchType: ESwapTabSwitchType.SWAP,
        swapSource: ESwapSource.WALLET_HOME_TOKEN_LIST,
      };
      if (swapHandoff) {
        swapHandoff(swapParams);
        return;
      }
      navigation.pushModal(EModalRoutes.SwapModal, {
        screen: EModalSwapRoutes.SwapMainLand,
        params: swapParams,
      });
    },
    [activeAccount, isSoftwareWalletOnlyUser, navigation, swapHandoff],
  );

  const selectingRef = useRef(false);
  const [isSelecting, setIsSelecting] = useState(false);
  const handleHomeAggregateSwap = useCallback(async () => {
    if (!homeAggregateSwap || selectingRef.current) return;
    const isCurrent = homeAggregateSwap.beginSelection();
    if (!isCurrent()) return;
    const { swapNetworks, readMembers } = homeAggregateSwap;
    const members = readMembers(token.$key);
    if (!swapNetworks || !members.length) {
      Toast.message({
        title: intl.formatMessage({ id: ETranslations.global_updating }),
      });
      return;
    }

    const readOptions = () =>
      getHomeAggregateSwapOptions({
        members: readMembers(token.$key),
        networks: swapNetworks,
      });
    const options = readOptions();
    if (!options.length) {
      Toast.message({
        title: intl.formatMessage({
          id: ETranslations.trading_unavailable__action,
        }),
      });
      return;
    }
    const fundedOptions = options.filter(({ funded }) => funded);
    if (!fundedOptions.length) {
      Toast.message({
        title: intl.formatMessage({
          id: options.every(({ balanceKnown }) => balanceKnown)
            ? ETranslations.swap_page_button_insufficient_balance
            : ETranslations.global_updating,
        }),
      });
      return;
    }
    const resolveAccount = (targetNetwork: string) =>
      resolveSwapNetworkAccount({
        accountId: activeAccount.account?.id,
        indexedAccountId: activeAccount.indexedAccount?.id,
        dbAccount: activeAccount.dbAccount,
        networkId: targetNetwork,
      })
        .then((result) => result.account)
        .catch(() => undefined);

    selectingRef.current = true;
    setIsSelecting(true);
    try {
      for (const option of fundedOptions) {
        if (!isCurrent()) return;
        const targetNetwork = option.network.networkId;
        const targetAccount = await resolveAccount(targetNetwork);
        if (!isCurrent()) return;
        if (targetAccount && targetAccount.id === option.token.accountId) {
          const latest = readOptions().find(
            ({ token: member, funded }) =>
              funded &&
              member.networkId === targetNetwork &&
              member.$key === option.token.$key &&
              member.accountId === targetAccount.id,
          );
          if (latest) {
            openSwap({
              fromToken: latest.token,
              fromNetworkId: targetNetwork,
              fromNetworkLogoURI: option.network.logoURI,
            });
            return;
          }
        }
      }

      if (!isCurrent()) return;
      Toast.message({
        title: intl.formatMessage({
          id: ETranslations.trading_unavailable__action,
        }),
      });
    } finally {
      selectingRef.current = false;
      setIsSelecting(false);
    }
  }, [activeAccount, homeAggregateSwap, intl, openSwap, token.$key]);

  const handleTokenOnSwap = useCallback(() => {
    if (isHomeAggregateSwap) {
      void handleHomeAggregateSwap();
      return;
    }
    if (!resolvedActiveToken || !isTokenActionReady || isSwapEntryDisabled)
      return;
    homeAggregateSwap?.beginSelection();
    openSwap({
      fromToken: { ...resolvedActiveToken, balanceMultiplier },
      fromNetworkId: networkId,
      fromNetworkLogoURI: network?.logoURI,
      fromDeriveType: deriveType,
    });
  }, [
    balanceMultiplier,
    network,
    deriveType,
    handleHomeAggregateSwap,
    homeAggregateSwap,
    isHomeAggregateSwap,
    isTokenActionReady,
    isSwapEntryDisabled,
    networkId,
    openSwap,
    resolvedActiveToken,
  ]);

  const swapDisabled = isHomeAggregateSwap
    ? !activeAccount.ready || isSelecting
    : !isTokenActionReady || isSwapEntryDisabled;
  useEffect(() => {
    nativeActionState?.({
      disabled: swapDisabled,
      onPress: handleTokenOnSwap,
    });
  }, [nativeActionState, swapDisabled, handleTokenOnSwap]);

  if (!token) {
    return null;
  }

  if (nativeActionState) {
    return null;
  }

  return (
    <XStack {...rest}>
      <Button
        testID="token-actions-swap-btn"
        size="small"
        variant="secondary"
        cursor="pointer"
        onPress={handleTokenOnSwap}
        disabled={swapDisabled}
        loading={isSelecting}
      >
        {intl.formatMessage({ id: ETranslations.global_swap })}
      </Button>
    </XStack>
  );
}

export default memo(TokenActionsView);
