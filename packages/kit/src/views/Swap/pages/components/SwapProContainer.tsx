import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { ScrollView } from 'react-native';

import {
  IconButton,
  RefreshControl,
  XStack,
  YStack,
  useScrollContentTabBarOffset,
} from '@onekeyhq/components';
import type { EPageType, IElement } from '@onekeyhq/components';
import {
  useActiveAccount,
  useSelectedAccount,
} from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import {
  useSwapFromTokenAmountAtom,
  useSwapProDirectionAtom,
  useSwapProErrorAlertAtom,
  useSwapProInputAmountAtom,
  useSwapProSelectTokenAtom,
  useSwapProTradeTypeAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import {
  type EJotaiContextStoreNames,
  useSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';
import type { IMarketBasicConfigNetwork } from '@onekeyhq/shared/types/marketV2';
import type {
  IFetchLimitOrderRes,
  ISwapProSpeedConfig,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';
import {
  ESwapProAnalyticsTokenSelectFrom,
  ESwapProTradeType,
} from '@onekeyhq/shared/types/swap/types';

import {
  estimateMarketPresetGasFeeFiatValues,
  resolveMarketPresetNativeTokenPrice,
} from '../../../Market/MarketDetailV2/components/SwapPanel/hooks/marketDirectSendTx';
import SwapProErrorAlert from '../../components/SwapProErrorAlert';
import { useSwapDepositEntryPress } from '../../hooks/useSwapDepositEntry';
import {
  useSwapPositionsSupportTokenListAction,
  useSwapProInputToken,
  useSwapProToToken,
  useSwapProTokenDetailInfo,
  useSwapProTokenInfoSync,
} from '../../hooks/useSwapPro';
import { SwapTestIDs } from '../../testIDs';
import { getSwapProDepositAccountInfo } from '../../utils/swapProAccountUtils';

import { useSwapAmountKeypadStore } from './SwapAmountKeypadContext';
import { useSwapHistoryScrollToTop } from './SwapHistoryTradeAgainContext';
import SwapProTabListContainer from './SwapProTabListContainer';
import SwapProTokenSelector from './SwapProTokenSelect';
import SwapProTradeInfoPanel from './SwapProTradeInfoPanel';
import SwapProTradingPanel from './SwapProTradingPanel';
import SwapTipsContainer from './SwapTipsContainer';

import type {
  IEstimateMarketPresetPriorityFeeFiatValues,
  IMarketPresetPriorityFeeFiatEstimateMap,
} from '../../../Market/MarketDetailV2/components/SwapPanel/components/MarketPresetSelector';
import type { IMarketPresetSettingsState } from '../../../Market/MarketDetailV2/components/SwapPanel/hooks/useMarketPresetSettings';
import type { ScrollViewInstance } from 'react-native';

interface ISwapProContainerProps {
  storeName: EJotaiContextStoreNames;
  pageType?: EPageType;
  isFocused: boolean;
  onProSelectToken: (autoSearch?: boolean) => void;
  onOpenOrdersClick: (item: IFetchLimitOrderRes) => void;
  onSwapProActionClick: () => void;
  handleSelectAccountClick: () => void;
  onProMarketDetail: () => void;
  onSelectPercentageStage: (stage: number) => void;
  onBalanceMaxPress: () => void;
  onTokenPress: (token: ISwapToken) => void;
  supportNetworksList: IMarketBasicConfigNetwork[];
  supportNetworksReady: boolean;
  marketPresetSettings?: IMarketPresetSettingsState;
  config: {
    isLoading: boolean;
    isAccountContextReady: boolean;
    speedConfigReady: boolean;
    speedConfig: ISwapProSpeedConfig;
    balanceLoading: boolean;
    supportSpeedSwap?: boolean;
    isMEV?: boolean;
    hasEnoughBalance: boolean;
  };
}

const SwapProContainer = ({
  storeName,
  pageType,
  isFocused,
  onProSelectToken,
  onOpenOrdersClick,
  onSwapProActionClick,
  handleSelectAccountClick,
  onProMarketDetail,
  onBalanceMaxPress,
  onSelectPercentageStage,
  onTokenPress,
  supportNetworksList,
  supportNetworksReady,
  marketPresetSettings,
  config,
}: ISwapProContainerProps) => {
  const {
    isAccountContextReady,
    speedConfigReady,
    speedConfig,
    balanceLoading,
    isMEV,
    hasEnoughBalance,
    supportSpeedSwap,
  } = config;
  const [refreshing, setRefreshing] = useState(false);
  const [limitPriceUseMarketPrice, setLimitPriceUseMarketPrice] = useState({
    value: '',
    change: false,
  });
  const [swapProInputAmount, setSwapProInputAmount] =
    useSwapProInputAmountAtom();
  const [, setFromInputAmount] = useSwapFromTokenAmountAtom();
  const tabBarHeight = useScrollContentTabBarOffset();
  const scrollViewRef = useRef<ScrollViewInstance>(null);
  const amountKeypadStore = useSwapAmountKeypadStore();
  // Where this page's column is on screen, for the amount's keypad to keep
  // to (an iPad split view's left column)
  const paneRef = useRef<IElement | null>(null);
  const measurePane = useCallback(() => {
    paneRef.current?.measureInWindow((x, _y, width) => {
      amountKeypadStore?.setState({
        paneX: Math.round(x),
        paneWidth: Math.round(width),
      });
    });
  }, [amountKeypadStore]);
  useSwapHistoryScrollToTop(scrollViewRef);
  const { fetchTokenMarketDetailInfo } = useSwapProTokenDetailInfo();
  const [swapProErrorAlert] = useSwapProErrorAlertAtom();
  const [swapProSelectToken] = useSwapProSelectTokenAtom();
  const [swapProDirection] = useSwapProDirectionAtom();
  const [swapProTradeType] = useSwapProTradeTypeAtom();
  const [settingsAtom] = useSettingsPersistAtom();
  const {
    syncInputTokenBalance,
    syncSwapProReceiveTokenDetail,
    netAccountRes,
    indexedAccountId: resolvedIndexedAccountId,
    accountId: resolvedAccountId,
  } = useSwapProTokenInfoSync();
  const inputToken = useSwapProInputToken();
  const toToken = useSwapProToToken();
  const { activeAccount } = useActiveAccount({ num: 0 });
  const { selectedAccount } = useSelectedAccount({ num: 0 });
  // The Pro pay token can sit on another network than the selected account's.
  // Wait for its selected identity and wallet metadata together. Pro owns the
  // selected derive type, so its pending account must not use the generic
  // on-demand lookup (which resolves the network's global derive type).
  const depositAccountInfo = useMemo(
    () =>
      getSwapProDepositAccountInfo({
        activeAccount,
        networkAccount: netAccountRes.result,
        indexedAccountId: resolvedIndexedAccountId,
        accountId: resolvedAccountId,
        selectedWalletId: selectedAccount.walletId,
      }),
    [
      activeAccount,
      netAccountRes.result,
      resolvedAccountId,
      resolvedIndexedAccountId,
      selectedAccount.walletId,
    ],
  );
  const onDepositToTrade = useSwapDepositEntryPress({
    token: inputToken as ISwapToken | undefined,
    accountInfo: depositAccountInfo,
    activeAccount: depositAccountInfo,
    enabled: Boolean(depositAccountInfo),
    onClose: syncInputTokenBalance,
  });
  // The Pro panel's Top up chip is always visible, so it must not count the
  // low-balance funnel event the way the zero-balance action button does.
  const onProTopUpPress = useSwapDepositEntryPress({
    token: inputToken as ISwapToken | undefined,
    accountInfo: depositAccountInfo,
    activeAccount: depositAccountInfo,
    enabled: Boolean(depositAccountInfo),
    onClose: syncInputTokenBalance,
    logLowBalance: false,
  });
  const { swapProLoadSupportNetworksTokenListRun } =
    useSwapPositionsSupportTokenListAction();
  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        fetchTokenMarketDetailInfo(),
        supportNetworksReady
          ? swapProLoadSupportNetworksTokenListRun(supportNetworksList, {
              forceRefresh: true,
            })
          : Promise.resolve(),
        syncInputTokenBalance(),
        syncSwapProReceiveTokenDetail(swapProDirection),
      ]);
    } finally {
      setRefreshing(false);
    }
  }, [
    fetchTokenMarketDetailInfo,
    swapProLoadSupportNetworksTokenListRun,
    syncInputTokenBalance,
    syncSwapProReceiveTokenDetail,
    swapProDirection,
    supportNetworksList,
    supportNetworksReady,
  ]);
  const cleanInputAmount = useCallback(() => {
    setSwapProInputAmount('');
    setFromInputAmount({
      value: '',
      isInput: true,
    });
  }, [setSwapProInputAmount, setFromInputAmount]);

  const onSearchClickCallback = useCallback(() => {
    onProSelectToken(true);
    scrollViewRef.current?.scrollTo({
      y: 0,
      animated: false,
    });
  }, [onProSelectToken]);

  const onTokenPressCallback = useCallback(
    (token: ISwapToken) => {
      if (
        !token.isStock &&
        !equalTokenNoCaseSensitive({
          token1: token,
          token2: swapProSelectToken,
        })
      ) {
        defaultLogger.swap.swapPro.swapProTokenSwitch({
          selectFrom: ESwapProAnalyticsTokenSelectFrom.POSITIONS,
          tokenSymbol: token.symbol,
          network: token.networkId,
        });
      }
      onTokenPress(token);
      scrollViewRef.current?.scrollTo({
        y: 0,
        animated: true,
      });
    },
    [onTokenPress, swapProSelectToken],
  );

  const netAccountAddress = netAccountRes.result?.addressDetail.address;
  useEffect(() => {
    cleanInputAmount();
  }, [netAccountAddress, cleanInputAmount]);

  const showMarketPresetSelector =
    swapProTradeType === ESwapProTradeType.MARKET &&
    !!marketPresetSettings?.enabled;
  const estimatePriorityFeeFiatValues =
    useCallback<IEstimateMarketPresetPriorityFeeFiatValues>(
      async ({ items }) => {
        const estimates: IMarketPresetPriorityFeeFiatEstimateMap = {};
        const accountAddress =
          netAccountRes.result?.addressDetail.address ?? '';
        const accountId = netAccountRes.result?.id ?? '';
        const networkId = inputToken?.networkId ?? '';

        if (!accountAddress || !accountId || !networkId || !inputToken) {
          items.forEach((item) => {
            estimates[item.type] = undefined;
          });
          return estimates;
        }

        const nativeTokenPrice = await resolveMarketPresetNativeTokenPrice({
          networkId,
          currencyId: settingsAtom.currencyInfo.id,
          tokens: [inputToken, toToken],
        });

        const feeValues = await estimateMarketPresetGasFeeFiatValues({
          accountAddress,
          accountId,
          amount: swapProInputAmount,
          networkId,
          nativeTokenPrice,
          token: inputToken,
          items: items.map((item) => ({
            customPriorityFee: item.customPriorityFee,
            networkFeeLevel: item.networkFeeLevel,
          })),
        });

        items.forEach((item, index) => {
          estimates[item.type] = feeValues[index];
        });

        return estimates;
      },
      [
        inputToken,
        netAccountRes.result?.addressDetail.address,
        netAccountRes.result?.id,
        settingsAtom.currencyInfo.id,
        swapProInputAmount,
        toToken,
      ],
    );

  const page = (
    <ScrollView
      testID={SwapTestIDs.proContainer}
      style={{ flex: 1 }}
      ref={scrollViewRef}
      contentContainerStyle={{
        flexGrow: 1,
        paddingHorizontal: 20,
        paddingBottom: tabBarHeight,
      }}
      showsVerticalScrollIndicator={false}
      stickyHeaderIndices={[1]}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      // The in-app keypad isn't the system keyboard, which on-drag dismissal
      // puts away
      onScrollBeginDrag={amountKeypadStore?.handleScrollBeginDrag}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />
      }
    >
      <YStack mx="$-5">
        <SwapTipsContainer pageType={pageType} />
      </YStack>
      <XStack
        justifyContent="space-between"
        pb="$2"
        pt="$2"
        alignItems="center"
        bg="$bgApp"
      >
        <SwapProTokenSelector
          onSelectTokenClick={() => {
            cleanInputAmount();
            onProSelectToken();
          }}
          configLoading={!speedConfigReady}
        />
        {/* On mobile this candlestick button moved up into the top header
            capsule (SwapProKLineHeaderButton); keep it inline on desktop. */}
        {platformEnv.isNative ? null : (
          <IconButton
            testID="swap-icon-btn"
            icon="TradingViewCandlesOutline"
            variant="tertiary"
            flexShrink={0}
            onPress={onProMarketDetail}
          />
        )}
      </XStack>
      <XStack mt="$2" gap="$4" pb="$2.5" alignItems="stretch">
        <YStack flexBasis="40%" flexShrink={1} alignSelf="stretch">
          <SwapProTradeInfoPanel
            isFocused={isFocused}
            supportSpeedSwap={supportSpeedSwap}
            onPricePress={(price) => {
              if (swapProTradeType === ESwapProTradeType.LIMIT) {
                setLimitPriceUseMarketPrice((prev) => ({
                  value: price,
                  change: !prev.change,
                }));
              }
            }}
          />
        </YStack>
        <YStack flexBasis="60%" flexShrink={1} alignSelf="stretch">
          <SwapProTradingPanel
            storeName={storeName}
            supportSpeedSwap={!!supportSpeedSwap}
            swapProConfig={speedConfig}
            configLoading={!speedConfigReady}
            configReady={speedConfigReady}
            balanceLoading={balanceLoading}
            limitPriceUseMarketPrice={limitPriceUseMarketPrice}
            onBalanceMax={onBalanceMaxPress}
            onSelectPercentageStage={onSelectPercentageStage}
            onSwapProActionClick={onSwapProActionClick}
            onDepositToTrade={depositAccountInfo ? onDepositToTrade : undefined}
            onTopUpPress={depositAccountInfo ? onProTopUpPress : undefined}
            hasEnoughBalance={hasEnoughBalance}
            handleSelectAccountClick={handleSelectAccountClick}
            cleanInputAmount={cleanInputAmount}
            marketPresetSettings={marketPresetSettings}
            showMarketPresetSelector={showMarketPresetSelector}
            antiMEV={isMEV}
            estimatePriorityFeeFiatValues={estimatePriorityFeeFiatValues}
          />
        </YStack>
      </XStack>
      <SwapProErrorAlert
        type={swapProErrorAlert?.type}
        title={isAccountContextReady ? swapProErrorAlert?.title : undefined}
        message={isAccountContextReady ? swapProErrorAlert?.message : undefined}
      />
      <SwapProTabListContainer
        onTokenPress={onTokenPressCallback}
        onOpenOrdersClick={onOpenOrdersClick}
        onSearchClick={onSearchClickCallback}
        supportNetworksList={supportNetworksList}
        supportNetworksReady={supportNetworksReady}
      />
    </ScrollView>
  );
  if (!amountKeypadStore) return page;
  return (
    <YStack flex={1} ref={paneRef} onLayout={measurePane}>
      {page}
    </YStack>
  );
};

export default SwapProContainer;
