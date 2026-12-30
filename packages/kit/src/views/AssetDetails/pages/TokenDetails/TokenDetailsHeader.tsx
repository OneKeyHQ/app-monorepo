import { memo, useCallback, useEffect, useMemo } from 'react';

import { type IProps } from '.';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import {
  DebugRenderTracker,
  Divider,
  Icon,
  Notice,
  SizableText,
  Stack,
  XStack,
  YStack,
  useClipboard,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useAppPagerPage } from '@onekeyhq/kit/src/components/AppPager/useAppPagerPage';
import {
  blockIfWalletLocalSecretEnvelopeUnavailable,
  useWalletLocalSecretEnvelopeIssue,
} from '@onekeyhq/kit/src/components/LocalSecretEnvelopeRecovery/walletLocalSecretEnvelopeGuard';
import { ReviewControl } from '@onekeyhq/kit/src/components/ReviewControl';
import { useAccountData } from '@onekeyhq/kit/src/hooks/useAccountData';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import type { IAppNavigation } from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useBotWalletDeactivatedStatus } from '@onekeyhq/kit/src/hooks/useBotWalletDeactivatedStatus';
import { useCopyAccountAddress } from '@onekeyhq/kit/src/hooks/useCopyAccountAddress';
import { useDisplayAccountAddress } from '@onekeyhq/kit/src/hooks/useDisplayAccountAddress';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useReceiveToken } from '@onekeyhq/kit/src/hooks/useReceiveToken';
import { useRouteIsFocused } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import { useUserWalletProfile } from '@onekeyhq/kit/src/hooks/useUserWalletProfile';
import {
  privacyChainPoolOwnerKey,
  usePrivacyChainPoolDisplayAtom,
  withPrivacyChainPoolProvider,
} from '@onekeyhq/kit/src/states/jotai/contexts/privacyChainPool';
import { showBotWalletDisabledToast } from '@onekeyhq/kit/src/utils/botWalletDisabledToast';
import {
  shouldBlockBotWalletCopyAddress,
  shouldBlockBotWalletReceive,
} from '@onekeyhq/kit/src/utils/botWalletStatusUtils';
import { RawActions } from '@onekeyhq/kit/src/views/Home/components/WalletActions/RawActions';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type { IAccountDeriveTypes } from '@onekeyhq/kit-bg/src/vaults/types';
import {
  WALLET_TYPE_HD,
  WALLET_TYPE_WATCHING,
} from '@onekeyhq/shared/src/consts/dbConsts';
import { POLLING_DEBOUNCE_INTERVAL } from '@onekeyhq/shared/src/consts/walletConsts';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  EModalRoutes,
  EModalSignatureConfirmRoutes,
  EModalSwapRoutes,
} from '@onekeyhq/shared/src/routes';
import { listItemPressStyle } from '@onekeyhq/shared/src/style';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import cacheUtils from '@onekeyhq/shared/src/utils/cacheUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { isSwapEntryDisabledToken } from '@onekeyhq/shared/src/utils/swapEntryUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import tokenRebaseUtils from '@onekeyhq/shared/src/utils/tokenRebaseUtils';
import {
  ESwapSource,
  ESwapTabSwitchType,
  type ISwapToken,
} from '@onekeyhq/shared/types/swap/types';
import type {
  IAccountToken,
  IFetchTokenDetailItem,
} from '@onekeyhq/shared/types/token';

import { AssetDetailsTestIDs } from '../../testIDs';

import ActionBuy from './ActionBuy';
import { LocalWalletPoolStatus } from './LocalWalletPoolStatus';
import StarknetPrivacyBlock from './StarknetPrivacyBlock';
import TokenDetailsBalanceHero from './TokenDetailsBalanceHero';
import {
  buildTokenDetailsKey,
  useTokenDetailsContext,
} from './TokenDetailsContext';
import { TokenDetailsDeFiBlock } from './TokenDetailsDeFiBlock';
import { TokenPrivacyPanel } from './TokenPrivacyPanel';
import {
  TokenPrivacyPreviewEntry,
  useTokenPrivacyStatus,
} from './TokenPrivacyStatus';
import {
  resolveSelectedPoolId,
  useLocalWalletPool,
} from './useLocalWalletPool';
import { useTokenDetailsSwapEntry } from './useTokenDetailsSwapEntry';
import { WalletTokenDividend } from './WalletTokenDividend';

const tokenDetailsCache = new cacheUtils.LRUCache<
  string,
  IFetchTokenDetailItem
>({
  max: 100,
  ttl: timerUtils.getTimeDurationMs({ minute: 10 }),
  ttlAutopurge: true,
});

// Shared with the aggregate Overview tab, which resolves the concrete member
// network / derive type before delegating here.
export function pushSwapFromTokenDetails({
  navigation,
  token,
  networkId,
  networkLogoURI,
  deriveType,
  walletType,
  isSoftwareWalletOnlyUser,
}: {
  navigation: IAppNavigation;
  token: {
    address: string;
    symbol: string;
    isNative?: boolean;
    decimals: number;
    name?: string;
    logoURI?: string;
    balanceMultiplier?: string;
  };
  networkId: string;
  networkLogoURI?: string;
  deriveType?: IAccountDeriveTypes;
  walletType?: string;
  isSoftwareWalletOnlyUser: boolean;
}) {
  if (
    isSwapEntryDisabledToken({
      contractAddress: token.address,
      isNative: token.isNative,
      networkId,
    })
  ) {
    return;
  }

  const importFromToken: ISwapToken = {
    contractAddress: token.address,
    symbol: token.symbol,
    networkId,
    isNative: token.isNative,
    decimals: token.decimals,
    name: token.name,
    logoURI: token.logoURI,
    balanceMultiplier: token.balanceMultiplier,
    networkLogoURI,
  };
  defaultLogger.wallet.walletActions.actionTrade({
    walletType: walletType ?? '',
    networkId,
    source: 'tokenDetails',
    tradeType: ESwapTabSwitchType.SWAP,
    isSoftwareWalletOnlyUser,
  });
  navigation.pushModal(EModalRoutes.SwapModal, {
    screen: EModalSwapRoutes.SwapMainLand,
    params: {
      importNetworkId: networkId,
      importFromToken,
      importDeriveType: deriveType,
      swapTabSwitchType: ESwapTabSwitchType.SWAP,
      swapSource: ESwapSource.TOKEN_DETAIL,
    },
  });
}

type ITokenDetailsAddressBlockProps = {
  shouldShow: boolean;
  label: string;
  address: string;
  onPress: () => void | Promise<void>;
  testID?: string;
  disabled?: boolean;
};

const TokenDetailsAddressBlock = memo(
  ({
    shouldShow,
    label,
    address,
    onPress,
    testID,
    disabled,
  }: ITokenDetailsAddressBlockProps) => {
    if (!shouldShow) {
      return null;
    }

    return (
      <>
        <Divider />
        <YStack
          testID={testID}
          userSelect="none"
          onPress={onPress}
          opacity={disabled ? 0.5 : 1}
          px="$5"
          py="$3"
          gap="$1"
          {...listItemPressStyle}
        >
          <SizableText size="$bodyMd" color="$textSubdued">
            {label}
          </SizableText>
          <XStack gap="$4">
            <SizableText
              size="$bodyMd"
              color="$text"
              flexShrink={1}
              $platform-web={{
                wordBreak: 'break-word',
              }}
            >
              {address}
            </SizableText>
            <Icon
              name="Copy3Outline"
              color="$iconSubdued"
              size="$5"
              flexShrink={0}
              marginLeft="auto"
            />
          </XStack>
        </YStack>
      </>
    );
  },
);
TokenDetailsAddressBlock.displayName = 'TokenDetailsAddressBlock';

function TokenDetailsHeaderContent({
  focusParam,
  ...props
}: IProps & { focusParam: boolean }) {
  const {
    accountId,
    networkId,
    walletId,
    tokenInfo,
    tokenMap,
    allowTokenMapAsInitialDetails = true,
    isAllNetworks,
    indexedAccountId,
    isTabView,
    deriveInfo,
    deriveType,
    privacyHistoryPoolId: selectedPoolIdProp,
    privacyChainVaultSettings,
    starknetPrivacyMode,
  } = props;
  const navigation = useAppNavigation();
  const intl = useIntl();
  const { copyText } = useClipboard();
  const copyAccountAddress = useCopyAccountAddress();
  const {
    updateTokenMetadata,
    tokenDetails: tokenDetailsContext,
    balanceRefreshSeq,
    readTokenDetails,
  } = useTokenDetailsContext();

  const [settings] = useSettingsPersistAtom();

  const {
    network,
    wallet,
    account,
    vaultSettings: accountVaultSettings,
  } = useAccountData({
    accountId,
    networkId,
    walletId,
  });
  const vaultSettings = accountVaultSettings ?? privacyChainVaultSettings;
  const isStarknetPrivate = starknetPrivacyMode === 'private';
  const privacyHistoryPoolId = resolveSelectedPoolId({
    settings: vaultSettings?.localWallet,
    selectedPoolId: selectedPoolIdProp,
  });
  // Monero has no pool tab, so its pool is only known once settings load;
  // until then it already counts as a pool page instead of a plain token one.
  const hasSelectedPool =
    privacyHistoryPoolId !== undefined ||
    (!vaultSettings && networkUtils.isLocalWalletNetwork({ networkId }));
  const selectedPool = vaultSettings?.localWallet?.pools.find(
    (pool) => pool.id === privacyHistoryPoolId,
  );
  const isPublicPool = selectedPool?.kind === 'public';
  // Until settings resolve a selected pool counts as private: that hides the
  // generic action row instead of flashing it on a private tab.
  const isPrivatePool = hasSelectedPool && !isPublicPool;
  // Pools that can no longer receive do not expose transfer actions.
  const isLegacyPoolTab = selectedPool?.receivesFunds === false;
  const localWalletPool = useLocalWalletPool({
    networkId,
    accountId,
    poolId: privacyHistoryPoolId,
    isActive: focusParam,
    accountData: { account, vaultSettings },
  });
  const poolDisplayKey = privacyChainPoolOwnerKey({
    accountId,
    networkId,
    poolId: privacyHistoryPoolId,
  });
  const privacyStatus = useTokenPrivacyStatus({
    pool: localWalletPool,
    ownerKey: poolDisplayKey,
  });
  const isPrivateSynced = isPrivatePool && privacyStatus.state === 'synced';
  // One gate for every private-UI decision below, so the page settles once.
  const isLocalWalletReady = localWalletPool.isReady;
  const isLocalWalletEnabled = localWalletPool.enabled;
  const isPrivatePoolDisabled =
    isPrivatePool && isLocalWalletReady && !isLocalWalletEnabled;
  // Off swaps the balance and actions for the enable card, so a private pool
  // shows neither until it knows which.
  const shouldShowOverview =
    !isPrivatePool || (isLocalWalletReady && !isPrivatePoolDisabled);

  // Scoped per tab; ownerKey guards an account switch inside one mounted tab.
  const [privacyChainPoolDisplay] = usePrivacyChainPoolDisplayAtom();
  const poolDisplay =
    privacyChainPoolDisplay?.ownerKey === poolDisplayKey
      ? privacyChainPoolDisplay
      : undefined;

  const tokenDetailsKey = buildTokenDetailsKey({
    accountId,
    networkId,
    tokenAddress: tokenInfo.address,
  });
  // Moves when this account's history reports new or settled transactions.
  const balanceRefreshCount =
    balanceRefreshSeq[
      accountUtils.buildAccountValueKey({ accountId, networkId })
    ] ?? 0;
  const tokenDetailsCacheKey = `${accountId}_${networkId}_${
    tokenInfo.address ?? ''
  }_${settings.currencyInfo.id}`;
  const tokenMapKey = (tokenInfo as IAccountToken).$key;

  const cachedTokenDetails = useMemo(() => {
    const contextTokenDetails = tokenDetailsContext[tokenDetailsKey]?.data;
    if (contextTokenDetails) {
      return contextTokenDetails;
    }

    const memoryCachedTokenDetails =
      tokenDetailsCache.get(tokenDetailsCacheKey);
    if (memoryCachedTokenDetails) {
      return memoryCachedTokenDetails;
    }

    const tokenFiat =
      allowTokenMapAsInitialDetails && tokenMapKey
        ? tokenMap?.[tokenMapKey]
        : undefined;
    if (!tokenFiat) {
      return undefined;
    }

    return {
      info: tokenInfo,
      ...tokenFiat,
    };
  }, [
    tokenDetailsContext,
    tokenDetailsKey,
    tokenDetailsCacheKey,
    allowTokenMapAsInitialDetails,
    tokenMap,
    tokenMapKey,
    tokenInfo,
  ]);

  const { handleOnReceive } = useReceiveToken({
    localWalletAddressForm: selectedPool?.kind,
    accountId,
    networkId,
    walletId,
    indexedAccountId: indexedAccountId ?? '',
    isAllNetworks,
  });

  const { isBotWallet, isBotWalletDeactivated, isKeylessSunsetWallet } =
    useBotWalletDeactivatedStatus({
      walletId,
    });
  const isBotWalletReceiveBlocked = shouldBlockBotWalletReceive({
    isBotWallet,
    isBotWalletDeactivated,
  });
  const isBotWalletCopyBlocked = shouldBlockBotWalletCopyAddress({
    isBotWallet,
    isBotWalletDeactivated,
  });
  const isLocalSecretEnvelopeUnavailable = Boolean(
    useWalletLocalSecretEnvelopeIssue({
      walletId: wallet?.id ?? walletId,
      accountId,
    }),
  );

  const tokenDetailsPromiseOptions = useMemo(
    () => ({
      watchLoading: true,
      overrideIsFocused: (isPageFocused: boolean) =>
        isPageFocused && (isTabView ? focusParam : true),
      debounced: POLLING_DEBOUNCE_INTERVAL,
      ...(cachedTokenDetails !== undefined
        ? { initResult: cachedTokenDetails }
        : {}),
    }),
    [cachedTokenDetails, focusParam, isTabView],
  );
  const { result: tokenDetailsResult, isLoading: isLoadingTokenDetails } =
    usePromiseResult(
      async () => {
        const { data, isStale } = await readTokenDetails({
          accountId,
          networkId,
          tokenAddress: tokenInfo.address,
        });

        if (isStale) {
          // The newer details are in the context, which the header falls back to.
          return undefined;
        }

        if (!data) {
          tokenDetailsCache.delete(tokenDetailsCacheKey);
          return undefined;
        }

        tokenDetailsCache.set(tokenDetailsCacheKey, data);
        return data;
      },
      // `balanceRefreshCount` is not read by the request; it is what makes the
      // hook read the balance again. As a dependency, a change that falls on a
      // covered page is kept until the page returns.
      // oxlint-disable-next-line react-hooks/exhaustive-deps
      [
        accountId,
        networkId,
        tokenInfo.address,
        readTokenDetails,
        tokenDetailsCacheKey,
        balanceRefreshCount,
      ],
      tokenDetailsPromiseOptions,
    );

  // The Overview may have read this balance since this header last did.
  const tokenDetails =
    tokenDetailsContext[tokenDetailsKey]?.data ??
    tokenDetailsResult ??
    cachedTokenDetails;

  useEffect(() => {
    if (!tokenDetails || (isTabView && !focusParam)) {
      return;
    }

    updateTokenMetadata({
      price: tokenDetails.price ?? 0,
      priceChange24h: tokenDetails.price24h ?? 0,
      coingeckoId:
        tokenDetails.info?.coingeckoId ?? tokenInfo.coingeckoId ?? '',
      networkId,
      tokenAddress: tokenInfo.address,
      currency: tokenDetails.currency,
    });
  }, [
    focusParam,
    isTabView,
    networkId,
    tokenDetails,
    tokenInfo.address,
    tokenInfo.coingeckoId,
    updateTokenMetadata,
  ]);

  const showLoadingState = useMemo(() => {
    if (tokenDetails) {
      return false;
    }
    if (tokenDetailsContext[tokenDetailsKey]?.init) {
      return false;
    }
    return isLoadingTokenDetails ?? true;
  }, [
    tokenDetails,
    tokenDetailsContext,
    tokenDetailsKey,
    isLoadingTokenDetails,
  ]);
  const shouldUsePoolBalance =
    hasSelectedPool &&
    (!isPrivatePool || (isLocalWalletReady && isLocalWalletEnabled));
  const shouldShowPoolBalance =
    shouldUsePoolBalance ||
    (isPrivatePool &&
      isLocalWalletEnabled &&
      localWalletPool.balance !== undefined);
  let balanceParsed: string | undefined;
  if (shouldShowPoolBalance) {
    balanceParsed = poolDisplay?.balanceParsed ?? '0';
  } else if (isPrivatePool) {
    balanceParsed = '0';
  } else if (!hasSelectedPool) {
    balanceParsed = tokenRebaseUtils.applyBalanceMultiplier({
      amount: tokenDetails?.balanceParsed,
      balanceMultiplier: tokenRebaseUtils.pickBalanceMultiplier(tokenDetails),
    });
  }
  let fiatValue = tokenDetails?.fiatValue;
  if (shouldShowPoolBalance) {
    const price = new BigNumber(tokenDetails?.price ?? NaN);
    fiatValue =
      balanceParsed !== undefined && price.isFinite() && price.isGreaterThan(0)
        ? new BigNumber(balanceParsed).times(price).toFixed()
        : undefined;
  } else if (isPrivatePool) {
    fiatValue = '0';
  }
  let isBalanceLoading = showLoadingState;
  if (shouldShowPoolBalance) {
    isBalanceLoading = !poolDisplay?.balanceSettled;
  }
  const tokenLogoURI = tokenDetails?.info?.logoURI ?? tokenInfo.logoURI;

  const { isSoftwareWalletOnlyUser } = useUserWalletProfile();

  const tokenDetailsBalanceMultiplier =
    tokenRebaseUtils.pickBalanceMultiplier(tokenDetails) ??
    tokenInfo.balanceMultiplier;

  const swapCandidates = useMemo(
    () => [
      {
        networkId,
        contractAddress: tokenInfo.address,
        isNative: tokenInfo.isNative,
        networkName: network?.name,
        networkUnsupported: Boolean(vaultSettings?.disabledSwapAction),
      },
    ],
    [
      network?.name,
      networkId,
      tokenInfo.address,
      tokenInfo.isNative,
      vaultSettings?.disabledSwapAction,
    ],
  );
  const { swapUnavailableReason, pressSwap } = useTokenDetailsSwapEntry({
    candidates: swapCandidates,
    isActive: focusParam,
  });
  const handleOnSwap = useCallback(
    () =>
      pressSwap(() =>
        pushSwapFromTokenDetails({
          navigation,
          token: {
            address: tokenInfo.address,
            symbol: tokenInfo.symbol,
            isNative: tokenInfo.isNative,
            decimals: tokenInfo.decimals,
            name: tokenInfo.name,
            logoURI: tokenInfo.logoURI,
            balanceMultiplier: tokenDetailsBalanceMultiplier,
          },
          networkId,
          networkLogoURI: network?.logoURI,
          deriveType,
          walletType: wallet?.type,
          isSoftwareWalletOnlyUser,
        }),
      ),
    [
      pressSwap,
      wallet?.type,
      network?.logoURI,
      navigation,
      networkId,
      tokenInfo.address,
      tokenInfo.symbol,
      tokenInfo.isNative,
      tokenInfo.decimals,
      tokenInfo.name,
      tokenInfo.logoURI,
      tokenDetailsBalanceMultiplier,
      deriveType,
      isSoftwareWalletOnlyUser,
    ],
  );

  // A URL account cannot trade at all; the other cases look disabled and say
  // why when pressed.
  const isSwapBlockedAccount = accountUtils.isUrlAccountFn({ accountId });
  const disableSwapAction =
    isSwapBlockedAccount || Boolean(swapUnavailableReason);

  const localWalletSourcePool =
    selectedPool && selectedPool.receivesFunds !== false
      ? selectedPool.key
      : undefined;

  const handleSendPress = useCallback(() => {
    defaultLogger.wallet.walletActions.actionSend({
      walletType: wallet?.type ?? '',
      networkId: network?.id ?? '',
      source: 'tokenDetails',
      isSoftwareWalletOnlyUser,
    });
    navigation.pushModal(EModalRoutes.SignatureConfirmModal, {
      screen: EModalSignatureConfirmRoutes.TxDataInput,
      params: {
        networkId,
        accountId,
        isNFT: false,
        token: tokenDetails?.info ?? tokenInfo,
        isAllNetworks,
        disableAddressTypeSelector: true,
        showAddressTypeSelectorWhenDisabled: !accountUtils.isOthersWallet({
          walletId,
        }),
        localWalletSourcePool,
      },
    });
  }, [
    wallet?.type,
    network?.id,
    isSoftwareWalletOnlyUser,
    navigation,
    networkId,
    accountId,
    tokenDetails?.info,
    tokenInfo,
    isAllNetworks,
    walletId,
    localWalletSourcePool,
  ]);

  const isWatchOnly = useMemo(
    () => wallet?.type === WALLET_TYPE_WATCHING,
    [wallet?.type],
  );

  const { hideAccountAddress } = useDisplayAccountAddress({ networkId });
  const shouldShowAddressBlock = useMemo(() => {
    if (networkUtils.isLightningNetworkByNetworkId(networkId)) return false;

    if (wallet?.type === WALLET_TYPE_HD && !wallet?.backuped) return false;

    if (hideAccountAddress) return false;

    if (vaultSettings?.localWallet?.hideAddressOnTokenDetails) return false;

    return true;
  }, [
    wallet?.type,
    networkId,
    wallet?.backuped,
    hideAccountAddress,
    vaultSettings?.localWallet?.hideAddressOnTokenDetails,
  ]);

  const addressBlockLabel = useMemo(
    () =>
      intl.formatMessage({
        id: ETranslations.global_my_address,
      }),
    [intl],
  );

  const addressBlockValue = useMemo(() => {
    let address = account?.address ?? '';
    if (isPrivatePool) {
      address = '';
    }
    if (shouldUsePoolBalance) {
      address = poolDisplay?.address ?? '';
    }

    // For deactivated bot wallets or wallets with unavailable local encrypted
    // credentials, mask the full address so users cannot read/copy it via
    // long-press and mistakenly deposit funds.
    if (isBotWalletCopyBlocked || isLocalSecretEnvelopeUnavailable) {
      return accountUtils.shortenAddress({ address });
    }

    if (
      accountUtils.isHwWallet({ walletId }) ||
      accountUtils.isQrWallet({ walletId })
    ) {
      return accountUtils.shortenAddress({ address });
    }

    return address;
  }, [
    account?.address,
    isBotWalletCopyBlocked,
    isLocalSecretEnvelopeUnavailable,
    isPrivatePool,
    shouldUsePoolBalance,
    walletId,
    poolDisplay?.address,
  ]);

  const handleCopyAddressPress = useCallback(async () => {
    if (isBotWalletCopyBlocked) {
      if (isKeylessSunsetWallet) {
        showBotWalletDisabledToast('copyAddress', { isKeylessSunset: true });
      } else {
        showBotWalletDisabledToast('copyAddress');
      }
      return;
    }
    if (
      await blockIfWalletLocalSecretEnvelopeUnavailable({
        walletId: wallet?.id ?? walletId,
        accountId,
      })
    ) {
      return;
    }
    if (shouldUsePoolBalance) {
      if (!poolDisplay?.address) return;
      if (
        !accountUtils.isHwAccount({ accountId }) &&
        !accountUtils.isQrAccount({ accountId })
      ) {
        copyText(poolDisplay.address);
        return;
      }
    } else if (isPrivatePool) {
      return;
    }
    void copyAccountAddress({
      accountId,
      networkId,
      token: tokenInfo,
      deriveInfo,
      ...(shouldUsePoolBalance
        ? { localWalletAddressForm: isPrivatePool ? 'private' : 'public' }
        : {}),
    });
  }, [
    copyAccountAddress,
    accountId,
    networkId,
    tokenInfo,
    deriveInfo,
    isBotWalletCopyBlocked,
    isKeylessSunsetWallet,
    copyText,
    isPrivatePool,
    shouldUsePoolBalance,
    poolDisplay?.address,
    wallet?.id,
    walletId,
  ]);

  const handleReceivePress = useCallback(async () => {
    if (isBotWalletReceiveBlocked) {
      if (isKeylessSunsetWallet) {
        showBotWalletDisabledToast('receive', { isKeylessSunset: true });
      } else {
        showBotWalletDisabledToast('receive');
      }
      return;
    }
    if (
      await blockIfWalletLocalSecretEnvelopeUnavailable({
        walletId: wallet?.id ?? walletId,
        accountId,
      })
    ) {
      return;
    }
    if (
      await backgroundApiProxy.serviceAccount.checkIsWalletNotBackedUp({
        walletId: wallet?.id ?? '',
      })
    ) {
      return;
    }
    defaultLogger.wallet.walletActions.actionReceive({
      walletType: wallet?.type ?? '',
      networkId: network?.id ?? '',
      source: 'tokenDetails',
      isSoftwareWalletOnlyUser,
    });
    void handleOnReceive({
      token: tokenInfo,
      switchEntry: 'token',
      allowAddressTypeMenu: true,
      source: 'tokenDetails',
    });
  }, [
    accountId,
    handleOnReceive,
    isBotWalletReceiveBlocked,
    isKeylessSunsetWallet,
    isSoftwareWalletOnlyUser,
    network?.id,
    tokenInfo,
    wallet?.id,
    wallet?.type,
    walletId,
  ]);

  return (
    <DebugRenderTracker position="top-right" name="TokenDetailsHeader">
      <>
        {isWatchOnly ? (
          // In tab view the alert must sit at the same offset as the
          // aggregate Overview tab's alert (pt $5), or switching tabs
          // visibly shifts it. Standalone pages keep the tighter offset
          // under the navigation header.
          <Stack pt={isTabView ? '$5' : '$2'} px="$5">
            <Notice
              type="warning"
              title={intl.formatMessage({
                id: ETranslations.watch_only_alert_do_not_send,
              })}
            />
          </Stack>
        ) : null}
        {/* Shown once the pool's state is read: a Preparing panel during loading would vanish again
            for the usual synced account and shift the page. */}
        {isPrivatePool && isLocalWalletReady && !isPrivateSynced ? (
          <Stack px="$5" pt="$4" pb={isPrivatePoolDisabled ? '$5' : undefined}>
            {isPrivatePoolDisabled ? (
              <LocalWalletPoolStatus
                networkId={networkId}
                accountId={accountId}
                pool={localWalletPool}
                presentation="tokenDetails"
              />
            ) : (
              <TokenPrivacyPanel {...privacyStatus} />
            )}
          </Stack>
        ) : null}
        {isStarknetPrivate ? (
          <Stack px="$5" py="$5">
            <StarknetPrivacyBlock
              accountAddress={account?.address ?? ''}
              onReceive={handleReceivePress}
              receiveDisabled={isWatchOnly || isBotWalletReceiveBlocked}
              allowReceiveWhenDisabled={isBotWalletReceiveBlocked}
              networkId={networkId}
              accountId={accountId}
              token={tokenInfo}
              publicBalanceParsed={tokenDetails?.balanceParsed}
              price={tokenDetails?.price}
              currency={tokenDetails?.currency}
            />
          </Stack>
        ) : null}
        {/* Overview */}
        {shouldShowOverview && !isStarknetPrivate ? (
          <Stack px="$5" py="$5">
            <TokenDetailsBalanceHero
              isLoading={isBalanceLoading}
              currency={tokenDetails?.currency}
              fiatValue={fiatValue}
              balanceParsed={balanceParsed}
              balanceInfo={
                !hasSelectedPool && tokenInfo.address && !tokenInfo.isNative ? (
                  <WalletTokenDividend
                    key={`${networkId}:${tokenInfo.address}`}
                    networkId={networkId}
                    contractAddress={tokenInfo.address}
                  />
                ) : undefined
              }
              sync={
                isPrivateSynced
                  ? {
                      isRefreshing: localWalletPool.busy,
                      lastSyncedAt: localWalletPool.lastSyncedAt,
                      onRefresh: privacyStatus.onSync,
                    }
                  : undefined
              }
            />
            <LocalWalletPoolStatus
              networkId={networkId}
              accountId={accountId}
              pool={localWalletPool}
              presentation="tokenDetails"
            />
            {isLegacyPoolTab ? null : (
              <RawActions testID="token-details-primary-actions">
                <RawActions.Send
                  testID={AssetDetailsTestIDs.sendBtn}
                  disabled={isPrivatePool && localWalletPool.isSyncPaused}
                  onPress={handleSendPress}
                  trackID="wallet-token-details-send"
                />
                <RawActions.Receive
                  testID={AssetDetailsTestIDs.receiveBtn}
                  disabled={
                    isWatchOnly ||
                    isBotWalletReceiveBlocked ||
                    (isPrivatePool && localWalletPool.isSyncPaused)
                  }
                  allowPressWhenDisabled={isBotWalletReceiveBlocked}
                  onPress={handleReceivePress}
                  trackID="wallet-token-details-receive"
                />
                <RawActions.Swap
                  testID={AssetDetailsTestIDs.swapBtn}
                  onPress={handleOnSwap}
                  disabled={disableSwapAction}
                  allowPressWhenDisabled={
                    !isSwapBlockedAccount && Boolean(swapUnavailableReason)
                  }
                  trackID="wallet-token-details-swap"
                />
                <ReviewControl>
                  <ActionBuy
                    disabled={showLoadingState}
                    isTabView={isTabView}
                    walletId={wallet?.id ?? ''}
                    networkId={networkId}
                    accountId={accountId}
                    walletType={wallet?.type}
                    tokenAddress={tokenInfo.address}
                    tokenSymbol={tokenInfo.symbol}
                    source="tokenDetails"
                    trackID="wallet-token-details-buy"
                  />
                </ReviewControl>
              </RawActions>
            )}
          </Stack>
        ) : null}

        {/* DeFi Entry Block */}
        {isStarknetPrivate ? null : (
          <TokenDetailsDeFiBlock
            networkId={networkId}
            tokenAddress={tokenInfo.address}
            walletType={wallet?.type}
            tokenLogoURI={tokenLogoURI}
            balanceFiatValue={fiatValue}
            balanceFiatCurrency={tokenDetails?.currency}
          />
        )}
        <TokenDetailsAddressBlock
          shouldShow={Boolean(
            !isStarknetPrivate &&
            shouldShowAddressBlock &&
            (!hasSelectedPool || addressBlockValue),
          )}
          label={addressBlockLabel}
          address={addressBlockValue}
          onPress={handleCopyAddressPress}
          testID={AssetDetailsTestIDs.copyAddressBtn}
          disabled={isBotWalletCopyBlocked}
        />
        {isPrivatePool ? <TokenPrivacyPreviewEntry /> : null}
        {/* History */}
        <Divider mb="$3" />
      </>
    </DebugRenderTracker>
  );
}

// One pool store per mounted header (one per tab) so tabs do not publish over each other.
const TokenDetailsHeaderScoped = withPrivacyChainPoolProvider(
  TokenDetailsHeaderContent,
);

function TokenDetailsHeaderWithTabFocus(props: IProps) {
  const { isFocused } = useAppPagerPage();
  const isRouteFocused = useRouteIsFocused();

  return (
    <TokenDetailsHeaderScoped
      {...props}
      focusParam={isFocused && isRouteFocused}
    />
  );
}

function TokenDetailsHeader(props: IProps) {
  if (props.isTabView) {
    return <TokenDetailsHeaderWithTabFocus {...props} />;
  }

  return <TokenDetailsHeaderScoped {...props} focusParam />;
}

export default memo(TokenDetailsHeader);
