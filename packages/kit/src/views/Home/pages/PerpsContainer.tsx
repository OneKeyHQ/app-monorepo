import { useCallback, useLayoutEffect, useMemo, useRef } from 'react';

import { useNavigation } from '@react-navigation/core';
import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';
import { StyleSheet } from 'react-native';

import {
  Button,
  DashText,
  Icon,
  Image,
  NumberSizeableText,
  SizableText,
  Skeleton,
  Stack,
  XStack,
  YStack,
  rootNavigationRef,
  useMedia,
  useScrollContentTabBarOffset,
} from '@onekeyhq/components';
import type { ISizableTextProps } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import NumberSizeableTextWrapper from '@onekeyhq/kit/src/components/NumberSizeableTextWrapper';
import { Token } from '@onekeyhq/kit/src/components/Token';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import {
  LeverageBadge,
  PerpDexBadge,
  SubtitleText,
} from '@onekeyhq/kit/src/views/Market/components/PerpsBadges';
import { useNavigateToMarketTab } from '@onekeyhq/kit/src/views/Market/hooks';
import {
  MARKET_CELL_LOGO_GAP,
  MARKET_CELL_SUBTITLE_SIZE,
} from '@onekeyhq/kit/src/views/Market/MarketHomeV2/components/MarketListCell';
import { useMarketPerpsTokenList } from '@onekeyhq/kit/src/views/Market/MarketHomeV2/components/MarketPerpsList/hooks/useMarketPerpsTokenList';
import { TokenIdentityItem } from '@onekeyhq/kit/src/views/Market/MarketHomeV2/components/MarketTokenList/components/TokenIdentityItem';
import { isSpotHoldingVisible } from '@onekeyhq/kit/src/views/Perp/components/OrderInfoPanel/utils';
import { isPerpsSimpleModeAvailable } from '@onekeyhq/kit/src/views/Perp/hooks/usePerpsTradingUiMode';
import { useShowDepositWithdrawModal } from '@onekeyhq/kit/src/views/Perp/hooks/useShowDepositWithdrawModal';
import {
  perpsCustomSettingsAtom,
  perpsPendingInfoPanelTabAtom,
  spotActiveAssetAtom,
  tradingModeAtom,
  useCurrencyPersistAtom,
  usePerpsCustomSettingsAtom,
  useSettingsPersistAtom,
  useSettingsValuePersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { USD_CURRENCY_ID } from '@onekeyhq/shared/src/consts/currencyConsts';
import { PERPS_NETWORK_ID } from '@onekeyhq/shared/src/consts/perp';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { EMarketHomeEntrySource } from '@onekeyhq/shared/src/logger/scopes/market/marketHomeEntry';
import {
  EPerpPageEnterSource,
  setPerpPageEnterSource,
} from '@onekeyhq/shared/src/logger/scopes/perp/perpPageSource';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EModalRoutes,
  ERootRoutes,
  ETabRoutes,
} from '@onekeyhq/shared/src/routes';
import { EModalPerpRoutes } from '@onekeyhq/shared/src/routes/perp';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import {
  type INumberFormatProps,
  numberFormat,
} from '@onekeyhq/shared/src/utils/numberUtils';
import type {
  IPerpsHomeHolding,
  IPerpsHomePosition,
} from '@onekeyhq/shared/src/utils/perpsHomeViewUtils';
import {
  formatPriceToSignificantDigits,
  getHyperliquidTokenImageUrl,
  getValidPriceDecimals,
  parseDexCoin,
} from '@onekeyhq/shared/src/utils/perpsUtils';

import { convertFiat } from '../../../utils/fiatConvert';
import { HomeScrollView } from '../components/HomeScrollView';
import { HOME_PERPS_HOT_REQUEST_CATEGORY_ID } from '../components/PopularTrading/constants';
import { PullToRefresh, onHomePageRefresh } from '../components/PullToRefresh';
import { RichBlock } from '../components/RichBlock';
import { HomeTestIDs } from '../testIDs';

import { debugPerpsChain } from './perpsChainTrace';
import { usePerpsHomePortfolio } from './usePerpsHomePortfolio';

import type { ViewInstance } from 'react-native';

debugPerpsChain('module.evaluated');

const isPerpsChainDebugEnabled =
  process.env.NODE_ENV !== 'production' && platformEnv.isNative;

const HYPER_EVM_LOGO_URI =
  'https://uni.onekey-asset.com/static/chain/hyper-evm.png';
const SPAN_1: React.CSSProperties = { gridColumnEnd: 'span 1' };
// Wide screens lay the account out on three equal columns, 16px apart. A tile
// takes one column. The position card shares the tiles' 16px inset, so its
// metrics start on the same lines when their columns are one gutter and two
// insets (48px) apart.
const ACCOUNT_GRID_COLUMNS = 3;
const ACCOUNT_GRID: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: `repeat(${ACCOUNT_GRID_COLUMNS}, minmax(0, 1fr))`,
};
const POSITION_METRIC_COLUMN_GAP = 48;
// Hot Markets keeps its names on the section edge, under the title, and puts
// price and turnover on the second and third metric lines above. Across a row's
// content width W the columns are (W-80)/3, (W-128)/3 and (W-80)/3.
const HOT_MARKETS_DESKTOP_GRID: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns:
    'calc((100% - 80px) / 3) calc((100% - 128px) / 3) calc((100% - 80px) / 3)',
  columnGap: POSITION_METRIC_COLUMN_GAP,
  alignItems: 'center',
  width: '100%',
};
// The network badge is 20px and sits 4px past the bottom-right corner of the
// 40px token, so the cutout around it is a 10px circle centered at 34px.
const TOKEN_BADGE_CUTOUT =
  'radial-gradient(circle at 34px 34px, transparent 10px, #000 10.5px)';
const TOKEN_BADGE_CUTOUT_MASK: React.CSSProperties = {
  maskImage: TOKEN_BADGE_CUTOUT,
  WebkitMaskImage: TOKEN_BADGE_CUTOUT,
};
const VIEW_MORE_CHEVRON_PROPS = { ml: '$0' } as const;
const DEPOSIT_ICON_PROPS = { mr: '$1.5' } as const;
// A 44 target around the 30 high small button. Native only: the web ignores it.
const DEPOSIT_HIT_SLOP = { top: 7, bottom: 7 };
const noop = () => undefined;
type IPerpsTradeMode = 'perp' | 'spot';
type IPerpsInfoPanelTab = 'Positions' | 'Balances';
const VALUE_FORMATTER: INumberFormatProps['formatter'] = 'value';
const VALUE_FORMATTER_OPTIONS: INumberFormatProps['formatterOptions'] = {
  currency: '$',
};
const PRICE_FORMATTER: INumberFormatProps['formatter'] = 'price';

// On the web `focusable` adds no tab stop, so a pressable stack needs its own,
// along with the keys a button answers to.
function getPressableKeyboardProps(onPress: (() => void) | undefined) {
  if (!onPress || platformEnv.isNative) {
    return undefined;
  }
  return {
    tabIndex: 0 as const,
    onKeyDown: (event: { key: string; preventDefault: () => void }) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        onPress();
      }
    },
  };
}

function isTradableSpotHolding(holding: IPerpsHomeHolding) {
  return Boolean(
    holding.symbol.toUpperCase() !== 'USDC' && holding.spotUniverseName,
  );
}

function useEnsureHomePerpsAccount() {
  const {
    activeAccount: { account, indexedAccount, wallet },
  } = useActiveAccount({ num: 0 });

  return useCallback(
    async (isCurrent?: () => boolean) => {
      if (!account?.id && !indexedAccount?.id) {
        return undefined;
      }
      const deriveType =
        await backgroundApiProxy.serviceNetwork.getGlobalDeriveTypeOfNetwork({
          networkId: PERPS_NETWORK_ID,
        });
      if (isCurrent && !isCurrent()) return undefined;
      return backgroundApiProxy.serviceHyperliquid.changeActivePerpsAccount({
        indexedAccountId: indexedAccount?.id ?? null,
        accountId: account?.id ?? null,
        walletId: wallet?.id ?? null,
        deriveType: deriveType ?? 'default',
      });
    },
    [account?.id, indexedAccount?.id, wallet?.id],
  );
}

// Serialize Home entries across position rows and hot markets.
let homePerpsNavigationInFlight = false;

function useOpenPerpAsset() {
  const navigation = useAppNavigation();
  const { isFocused, addListener } = useNavigation();
  const { gtMd } = useMedia();
  const ensureHomePerpsAccount = useEnsureHomePerpsAccount();
  const generation = useRef(0);
  const currentAccount = useRef(ensureHomePerpsAccount);
  useLayoutEffect(() => {
    currentAccount.current = ensureHomePerpsAccount;
    const invalidate = () => {
      generation.current += 1;
    };
    const unsubscribe = addListener('blur', invalidate);
    return () => {
      unsubscribe();
      invalidate();
    };
  }, [addListener, ensureHomePerpsAccount]);

  return useCallback(
    (
      coin?: string,
      mode: IPerpsTradeMode = 'perp',
      openMarket = true,
      infoPanelTab?: IPerpsInfoPanelTab,
    ) => {
      if (homePerpsNavigationInFlight || !isFocused()) return;
      homePerpsNavigationInFlight = true;
      const requestGeneration = generation.current;
      const isCurrent = () =>
        generation.current === requestGeneration && isFocused();
      const requestId = generateUUID();
      void (async () => {
        let pendingInstrumentWritten = false;
        let navigationCommitted = false;
        let perpAssetCommitted = false;
        let isInstrumentCurrent: (() => boolean) | undefined;
        try {
          const activePerpsAccount = await ensureHomePerpsAccount(isCurrent);
          if (
            !isCurrent() ||
            !activePerpsAccount ||
            (coin && !activePerpsAccount.accountAddress)
          )
            return;
          await perpsCustomSettingsAtom.ready();
          if (!isCurrent()) return;
          const settings = await perpsCustomSettingsAtom.get();
          if (!isCurrent()) return;
          const simple =
            isPerpsSimpleModeAvailable(gtMd) &&
            settings.mobileTradingMode === 'simple';
          if (coin && mode === 'perp') {
            const { capturePerpsInstrumentChangeGuard } =
              await import('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/actions');
            if (!isCurrent()) return;
            isInstrumentCurrent = capturePerpsInstrumentChangeGuard();
            await backgroundApiProxy.serviceHyperliquid.changeActiveAsset({
              coin,
            });
            perpAssetCommitted = true;
            if (!isCurrent()) return;
            await tradingModeAtom.set('perp');
          } else if (coin && mode === 'spot') {
            await spotActiveAssetAtom.set({
              coin,
              assetId: undefined,
              universe: undefined,
            });
            if (!isCurrent()) return;
            await tradingModeAtom.set('spot');
          }
          if (!isCurrent()) return;
          if (infoPanelTab && (!simple || mode === 'spot')) {
            await perpsPendingInfoPanelTabAtom.set(infoPanelTab);
            if (!isCurrent()) return;
          }
          if (coin) {
            // Request-scoped cleanup cannot clear a newer entry's target.
            pendingInstrumentWritten = true;
            await backgroundApiProxy.serviceHyperliquid.setPendingInitialTradeInstrument(
              { coin, mode, requestId },
            );
            if (!isCurrent()) return;
          }
          setPerpPageEnterSource(EPerpPageEnterSource.Home);
          navigation.switchTab(ETabRoutes.Perp);
          navigationCommitted = true;
          if (coin && simple && mode === 'spot') {
            await perpsCustomSettingsAtom.set((previous) => ({
              ...previous,
              mobileTradingMode: 'pro',
            }));
            defaultLogger.perp.common.perpTradingModeSwitch({
              fromMode: 'simple',
              toMode: 'pro',
              source: 'spotEntry',
            });
          }
          if (!coin) return;
          appEventBus.emit(EAppEventBusNames.PerpSwitchActiveInstrument, {
            mode,
            coin,
          });
          if (infoPanelTab) {
            setTimeout(() => {
              if (
                rootNavigationRef.current?.getCurrentRoute()?.name !==
                ETabRoutes.Perp
              )
                return;
              appEventBus.emit(EAppEventBusNames.PerpSwitchInfoPanelTab, {
                tab: infoPanelTab,
              });
            }, 0);
          }
          if (simple && mode === 'perp') {
            navigation.pushModal(EModalRoutes.PerpModal, {
              screen: EModalPerpRoutes.MobilePerpSimpleMarket,
              params: {
                coin,
                ...(infoPanelTab === 'Positions'
                  ? { initialPortfolioTab: 'positions' as const }
                  : {}),
              },
            });
            return;
          }
          if (platformEnv.isNative && openMarket) {
            // Only complete the delayed stack push while still on the Perps tab.
            setTimeout(() => {
              if (
                currentAccount.current !== ensureHomePerpsAccount ||
                rootNavigationRef.current?.getCurrentRoute()?.name !==
                  ETabRoutes.Perp
              )
                return;
              rootNavigationRef.current?.navigate(ERootRoutes.Main, {
                screen: ETabRoutes.Perp,
                params: { screen: EModalPerpRoutes.MobilePerpMarket },
              });
            }, 500);
          }
        } catch (error) {
          if (isCurrent()) errorToastUtils.toastIfError(error);
        } finally {
          try {
            if (pendingInstrumentWritten && !navigationCommitted) {
              await backgroundApiProxy.serviceHyperliquid.clearPendingInitialTradeInstrument(
                { requestId },
              );
            }
            if (
              perpAssetCommitted &&
              !navigationCommitted &&
              isInstrumentCurrent?.() &&
              currentAccount.current === ensureHomePerpsAccount
            ) {
              const target =
                await backgroundApiProxy.serviceHyperliquid.getActiveTradeInstrumentTarget();
              if (
                isInstrumentCurrent() &&
                currentAccount.current === ensureHomePerpsAccount &&
                target.mode === 'perp' &&
                target.perpAsset &&
                target.perpAsset.coin === coin
              ) {
                // Cancellation stops navigation, not synchronization of a BG
                // write that is still the current account's actual target.
                appEventBus.emit(EAppEventBusNames.PerpSwitchActiveInstrument, {
                  mode: 'perp',
                  coin: target.perpAsset.coin,
                });
              }
            }
          } catch (error) {
            if (isCurrent()) errorToastUtils.toastIfError(error);
          } finally {
            homePerpsNavigationInFlight = false;
          }
        }
      })();
    },
    [ensureHomePerpsAccount, gtMd, isFocused, navigation],
  );
}

function PerpsUsd({
  value,
  ...rest
}: { value: number | undefined } & Omit<ISizableTextProps, 'children'>) {
  if (value === undefined) {
    return <SizableText {...rest}>--</SizableText>;
  }
  return (
    <NumberSizeableTextWrapper
      hideValue
      formatter="value"
      formatterOptions={{ currency: '$' }}
      {...rest}
    >
      {value}
    </NumberSizeableTextWrapper>
  );
}

function PerpsTotalUsd({
  value,
  isDegraded,
  ...rest
}: {
  value: number | undefined;
  isDegraded?: boolean;
} & Omit<ISizableTextProps, 'children'>) {
  const [settings] = useSettingsPersistAtom();
  const [{ hideValue }] = useSettingsValuePersistAtom();
  const [{ currencyMap }] = useCurrencyPersistAtom();
  if (hideValue) {
    return <SizableText {...rest}>****</SizableText>;
  }
  const displayValue =
    value === undefined
      ? undefined
      : convertFiat({
          value,
          sourceCurrency: USD_CURRENCY_ID,
          targetCurrency: settings.currencyInfo.id,
          currencyMap,
        });
  if (!isDegraded) {
    return (
      <NumberSizeableText
        formatter="value"
        formatterOptions={{ currency: settings.currencyInfo.symbol }}
        {...rest}
      >
        {displayValue}
      </NumberSizeableText>
    );
  }
  return (
    <XStack minWidth={0} alignItems="baseline" gap="$0.5">
      <SizableText size={rest.size} color={rest.color ?? '$textSubdued'}>
        ≈
      </SizableText>
      <NumberSizeableText
        formatter="value"
        formatterOptions={{ currency: settings.currencyInfo.symbol }}
        {...rest}
      >
        {displayValue}
      </NumberSizeableText>
    </XStack>
  );
}

// formatValue collapses every negative to "< $0.01", so format the magnitude and
// carry the sign via a currency prefix + color (mirrors PositionsRow's pnl).
function PerpsSignedUsd({
  value,
  ...rest
}: { value: number | undefined } & Omit<
  ISizableTextProps,
  'children' | 'color'
>) {
  const [{ hideValue }] = useSettingsValuePersistAtom();
  if (hideValue || value === undefined) {
    return (
      <SizableText color="$textSubdued" {...rest}>
        {hideValue ? '****' : '--'}
      </SizableText>
    );
  }
  const negative = value < 0;
  return (
    <NumberSizeableText
      formatter="value"
      formatterOptions={{ currency: negative ? '-$' : '+$' }}
      color={negative ? '$red11' : '$green11'}
      {...rest}
    >
      {new BigNumber(value).abs().toFixed()}
    </NumberSizeableText>
  );
}

function PerpsHoldingCard({
  holding,
  hyperEvmLogoUri,
  onPress,
}: {
  holding: IPerpsHomeHolding;
  hyperEvmLogoUri: string;
  onPress?: () => void;
}) {
  const isPressable = Boolean(onPress);
  return (
    <XStack
      flex={1}
      bg="$bgSubdued"
      borderRadius="$3"
      px="$4"
      py="$4"
      alignItems="center"
      gap="$2.5"
      cursor="default"
      focusable={isPressable}
      focusVisibleStyle={{
        outlineColor: '$focusRing',
        outlineStyle: 'solid',
        outlineWidth: 2,
      }}
      hoverStyle={isPressable ? { bg: '$bgHover' } : undefined}
      pressStyle={isPressable ? { bg: '$bgActive' } : undefined}
      $platform-native={{
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: '$borderSubdued',
      }}
      onPress={onPress ?? noop}
      role={isPressable ? 'button' : undefined}
      {...getPressableKeyboardProps(onPress)}
    >
      {/* The token keeps to the top-left so its edge lands on the column line.
          With the badge the pair fills the 44px of the two lines of text. */}
      <Stack
        width={44}
        height={44}
        flexShrink={0}
        alignItems="flex-start"
        justifyContent="flex-start"
        position="relative"
      >
        {/* On the web the token is cut around the badge, so the gap shows the
            card itself in every state and theme. Native draws a ring. */}
        <Stack
          width={40}
          height={40}
          borderRadius="$full"
          bg="$bgApp"
          alignItems="center"
          justifyContent="center"
          style={platformEnv.isNative ? undefined : TOKEN_BADGE_CUTOUT_MASK}
        >
          <Token
            size="lg"
            tokenImageUri={getHyperliquidTokenImageUrl(holding.symbol)}
            symbol={holding.symbol}
          />
        </Stack>
        <Stack
          position="absolute"
          right={0}
          bottom={0}
          p="$0.5"
          bg={platformEnv.isNative ? '$bgApp' : '$transparent'}
          borderRadius="$full"
        >
          <Image
            source={{ uri: hyperEvmLogoUri }}
            w="$4"
            h="$4"
            borderRadius="$full"
          />
        </Stack>
      </Stack>
      <YStack flex={1} minWidth={0}>
        <SizableText
          size="$bodyMd"
          color="$textSubdued"
          numberOfLines={1}
          ellipsizeMode="tail"
        >
          {holding.displaySymbol}
        </SizableText>
        <PerpsUsd
          value={holding.valueUsd}
          size="$bodyLgMedium"
          color="$text"
          numberOfLines={1}
        />
      </YStack>
    </XStack>
  );
}

function PerpsHoldingsBlock({
  holdings,
  hyperEvmLogoUri,
}: {
  holdings: IPerpsHomeHolding[];
  hyperEvmLogoUri: string;
}) {
  const openPerp = useOpenPerpAsset();

  return (
    <XStack
      width="100%"
      gap="$4"
      style={ACCOUNT_GRID}
      // 12 below the heading; with the page gap, 16 above the position card.
      pt="$3"
      pb="$2"
    >
      {holdings.map((holding) => (
        <XStack key={holding.symbol} minWidth={0} style={SPAN_1}>
          <PerpsHoldingCard
            holding={holding}
            hyperEvmLogoUri={hyperEvmLogoUri}
            onPress={
              isTradableSpotHolding(holding)
                ? () =>
                    openPerp(
                      holding.spotUniverseName,
                      'spot',
                      false,
                      'Balances',
                    )
                : undefined
            }
          />
        </XStack>
      ))}
    </XStack>
  );
}

function PerpsHoldingsSkeletonBlock() {
  return (
    <XStack width="100%" gap="$4" style={ACCOUNT_GRID} pt="$3" pb="$2">
      {/* One row of the grid the holdings land in. */}
      {Array.from({ length: ACCOUNT_GRID_COLUMNS }).map((_, index) => (
        <XStack key={index} minWidth={0} style={SPAN_1}>
          <XStack
            bg="$bgSubdued"
            borderRadius="$3"
            px="$4"
            py="$4"
            gap="$2.5"
            alignItems="center"
            width="100%"
          >
            <Stack width={44} height={44}>
              <Skeleton w="$10" h="$10" radius="round" />
            </Stack>
            <YStack flex={1}>
              <Skeleton.BodyMd />
              <Skeleton.BodyLg />
            </YStack>
          </XStack>
        </XStack>
      ))}
    </XStack>
  );
}

function PerpsPositionSkeletonCard() {
  return (
    <YStack
      py="$4"
      $gtMd={{
        bg: '$bgSubdued',
        borderRadius: '$3',
        px: '$4',
        py: '$4',
      }}
      gap="$4"
    >
      <XStack justifyContent="space-between" alignItems="center">
        <XStack gap="$2" alignItems="center">
          <Skeleton w="$4" h="$4" />
          <Skeleton.BodyLg w={80} />
          <Skeleton.BodySm w={48} />
        </XStack>
        <Skeleton.BodySm w={40} />
      </XStack>
      <XStack justifyContent="space-between">
        <Skeleton.BodyLg w={96} />
        <Skeleton.BodyLg w={72} />
      </XStack>
      <XStack justifyContent="space-between">
        <XStack width={120}>
          <Skeleton.BodyMd w={100} />
        </XStack>
        <XStack flex={1} alignItems="center">
          <Skeleton.BodyMd w={88} />
        </XStack>
        <XStack width={120} alignItems="flex-end">
          <Skeleton.BodyMd w={104} />
        </XStack>
      </XStack>
      <XStack justifyContent="space-between">
        <XStack width={120}>
          <Skeleton.BodyMd w={80} />
        </XStack>
        <XStack flex={1} alignItems="center">
          <Skeleton.BodyMd w={88} />
        </XStack>
        <XStack width={120} alignItems="flex-end">
          <Skeleton.BodyMd w={104} />
        </XStack>
      </XStack>
    </YStack>
  );
}

// The wide position card's shape: header, P&L headline, two rows of metrics.
function PerpsWidePositionSkeletonCard() {
  return (
    <YStack bg="$bgSubdued" borderRadius="$3" px="$4" py="$4" gap="$3">
      <XStack gap="$2" alignItems="center">
        <Skeleton w="$4" h="$4" />
        <Skeleton.BodyLg w={48} />
        <Skeleton.BodySm w={48} />
      </XStack>
      <YStack gap="$4">
        <YStack>
          <Skeleton.BodySm w={56} />
          <Skeleton.HeadingLg w={120} />
        </YStack>
        <YStack gap="$2">
          {Array.from({ length: 2 }).map((_row, rowIndex) => (
            <XStack key={rowIndex} gap={POSITION_METRIC_COLUMN_GAP}>
              {Array.from({ length: ACCOUNT_GRID_COLUMNS }).map(
                (_column, columnIndex) => (
                  <YStack key={columnIndex} flexGrow={1} flexBasis={0}>
                    <Skeleton.BodySm w={72} />
                    <Skeleton.BodyMd w={88} />
                  </YStack>
                ),
              )}
            </XStack>
          ))}
        </YStack>
      </YStack>
    </YStack>
  );
}

function PerpsLoadingState() {
  const skeletonRef = useRef<ViewInstance>(null);
  debugPerpsChain('skeleton.render');
  useLayoutEffect(() => {
    debugPerpsChain('skeleton.commit');
    return () => debugPerpsChain('skeleton.unmount');
  }, []);
  return (
    <>
      <YStack
        testID={isPerpsChainDebugEnabled ? 'perps-chain-skeleton' : undefined}
        ref={isPerpsChainDebugEnabled ? skeletonRef : undefined}
        onLayout={
          isPerpsChainDebugEnabled
            ? (event) => {
                debugPerpsChain(
                  'skeleton.nativeLayout',
                  event.nativeEvent.layout,
                );
                skeletonRef.current?.measureInWindow((x, y, width, height) =>
                  debugPerpsChain('skeleton.nativeWindow', {
                    x,
                    y,
                    width,
                    height,
                  }),
                );
              }
            : undefined
        }
        display="flex"
        $gtMd={{ display: 'none' }}
        gap="$3"
        py="$2"
      >
        <XStack alignItems="center" justifyContent="space-between" gap="$4">
          <XStack flex={1} minWidth={0} alignItems="center" gap="$1">
            <Skeleton.HeadingXl w={112} />
          </XStack>
          <Skeleton w={72} h={28} borderRadius="$full" />
        </XStack>
        <YStack gap="$0.5">
          <XStack alignItems="center" gap="$3" pt="$1.5">
            <XStack flexGrow={1} flexBasis={0}>
              <Skeleton.BodySm w={80} />
            </XStack>
            <XStack flexGrow={1} flexBasis={0} justifyContent="flex-end">
              <Skeleton.BodySm w={80} />
            </XStack>
          </XStack>
          {Array.from({ length: 2 }).map((_, index) => (
            <XStack
              key={index}
              py="$2"
              alignItems="center"
              justifyContent="space-between"
              gap="$3"
            >
              <XStack flex={1} minWidth={0} alignItems="center" gap="$3">
                <Skeleton w="$10" h="$10" radius="round" />
                <YStack flex={1} gap="$2">
                  <Skeleton.BodyLg />
                  <Skeleton.BodyMd />
                </YStack>
              </XStack>
              <YStack alignItems="flex-end" gap="$2">
                <Skeleton.BodyLg w={72} />
                <Skeleton.BodyMd w={48} />
              </YStack>
            </XStack>
          ))}
        </YStack>
      </YStack>
      <YStack display="none" $gtMd={{ display: 'flex' }}>
        <RichBlock
          withTitleSeparator
          title={<Skeleton.BodyLg w={120} />}
          subTitle={<Skeleton.HeadingXl w={120} />}
          headerContainerProps={{ px: 0, pb: 0 }}
          headerActions={<Skeleton w={94} h={28} borderRadius="$full" />}
          content={null}
          plainContentContainer
        />
        <PerpsHoldingsSkeletonBlock />
      </YStack>
      <YStack display="flex" $gtMd={{ display: 'none' }} gap="$3">
        {Array.from({ length: 2 }).map((_, index) => (
          <PerpsPositionSkeletonCard key={index} />
        ))}
      </YStack>
      <YStack display="none" $gtMd={{ display: 'flex' }} gap="$3">
        {Array.from({ length: 2 }).map((_, index) => (
          <PerpsWidePositionSkeletonCard key={index} />
        ))}
      </YStack>
    </>
  );
}

function PerpsEmptyRecommendSection() {
  const intl = useIntl();
  const media = useMedia();
  const openPerp = useOpenPerpAsset();
  const navigateToMarketTab = useNavigateToMarketTab();
  const { tokens, isLoading } = useMarketPerpsTokenList({
    selectedCategoryId: HOME_PERPS_HOT_REQUEST_CATEGORY_ID,
  });

  const displayTokens = useMemo(
    () => tokens.slice(0, media.gtMd ? 6 : 5),
    [media.gtMd, tokens],
  );

  if (!isLoading && displayTokens.length === 0) {
    return null;
  }

  return (
    // The wide table's header row has 8px of padding above its labels, so a 4px
    // gap keeps them 12 below the title, as the tiles are below Account Value.
    <YStack mt="$6" gap="$3" $gtMd={{ gap: '$1' }}>
      <XStack alignItems="center" justifyContent="space-between" gap="$3">
        <SizableText size="$headingXl">
          {intl.formatMessage({
            id: ETranslations.perp_home_hot_markets__title,
          })}
        </SizableText>
        <Button
          display="none"
          $gtMd={{ display: 'flex' }}
          size="small"
          variant="tertiary"
          color="$textSubdued"
          iconAfter="ChevronRightSmallOutline"
          // The chevron has 6.4px of air on each side of its 18px box. With no
          // gap before it and 2px after, it sits next to the label and the
          // hover fill reaches about 9px past both ends. The margin then puts
          // its tip on the right edge of Deposit and the cards.
          iconAfterProps={VIEW_MORE_CHEVRON_PROPS}
          pr="$0.5"
          mr={-9.5}
          testID={HomeTestIDs.popularViewMoreBtn}
          onPress={() =>
            navigateToMarketTab({
              entrySource: EMarketHomeEntrySource.WalletHome,
              tabToSelect: 'perps',
              perpsCategoryToSelect: HOME_PERPS_HOT_REQUEST_CATEGORY_ID,
            })
          }
          cursor="default"
        >
          {intl.formatMessage({ id: ETranslations.global_view_more })}
        </Button>
      </XStack>
      <YStack display="none" $gtMd={{ display: 'flex' }}>
        <XStack mx="$-3" px="$3" py="$2">
          <Stack style={HOT_MARKETS_DESKTOP_GRID}>
            <SizableText
              size="$headingXs"
              color="$textSubdued"
              textTransform="uppercase"
            >
              {intl.formatMessage({ id: ETranslations.global_name })}
            </SizableText>
            <SizableText
              size="$headingXs"
              color="$textSubdued"
              textTransform="uppercase"
            >
              {intl.formatMessage({ id: ETranslations.global_price })}
            </SizableText>
            <SizableText
              size="$headingXs"
              color="$textSubdued"
              textTransform="uppercase"
            >
              {intl.formatMessage({ id: ETranslations.dexmarket_turnover })}
            </SizableText>
          </Stack>
        </XStack>
        {displayTokens.map((token) => (
          <XStack
            key={token.name}
            hoverStyle={{ bg: '$bgHover' }}
            pressStyle={{ bg: '$bgActive' }}
            onPress={() => openPerp(token.name, 'perp', false)}
            {...getPressableKeyboardProps(() =>
              openPerp(token.name, 'perp', false),
            )}
            cursor="default"
            role="button"
            focusVisibleStyle={{
              outlineColor: '$focusRing',
              outlineStyle: 'solid',
              outlineWidth: 2,
              outlineOffset: -2,
            }}
            borderRadius="$3"
            mx="$-3"
            px="$3"
            py="$2"
            minHeight={64}
          >
            <Stack style={HOT_MARKETS_DESKTOP_GRID}>
              <XStack
                alignItems="center"
                gap={MARKET_CELL_LOGO_GAP}
                minWidth={0}
              >
                <Token
                  size="md"
                  borderRadius="$full"
                  tokenImageUri={token.tokenImageUrl}
                  symbol={token.displayName}
                  fallbackIcon="CryptoCoinOutline"
                />
                <YStack flex={1} minWidth={0}>
                  <XStack
                    alignItems="center"
                    gap="$1"
                    minWidth={0}
                    overflow="hidden"
                  >
                    <SizableText
                      size="$bodyLgMedium"
                      numberOfLines={1}
                      flexShrink={1}
                      ellipsizeMode="tail"
                      userSelect="none"
                    >
                      {token.displayName}
                    </SizableText>
                    <LeverageBadge leverage={token.maxLeverage} />
                    <PerpDexBadge dexLabel={token.dexLabel} />
                  </XStack>
                  {token.subtitle ? (
                    <XStack alignItems="center" minWidth={0}>
                      <SubtitleText
                        subtitle={token.subtitle}
                        size={MARKET_CELL_SUBTITLE_SIZE}
                      />
                    </XStack>
                  ) : null}
                </YStack>
              </XStack>
              <YStack minWidth={0}>
                {token.markPrice ? (
                  <NumberSizeableText
                    numberOfLines={1}
                    size="$bodyLgMedium"
                    formatter="price"
                    formatterOptions={{ currency: '$' }}
                  >
                    {token.markPrice}
                  </NumberSizeableText>
                ) : (
                  <SizableText size="$bodyLgMedium" color="$textSubdued">
                    --
                  </SizableText>
                )}
                {token.change24hPercent === undefined ? (
                  <SizableText size="$bodyMd" color="$textSubdued">
                    --
                  </SizableText>
                ) : (
                  <NumberSizeableText
                    numberOfLines={1}
                    size="$bodyMd"
                    color={
                      token.change24hPercent >= 0
                        ? '$textSuccess'
                        : '$textCritical'
                    }
                    formatter="priceChange"
                    formatterOptions={{ showPlusMinusSigns: true }}
                  >
                    {token.change24hPercent}
                  </NumberSizeableText>
                )}
              </YStack>
              {token.volume24h ? (
                <NumberSizeableText
                  numberOfLines={1}
                  size="$bodyLgMedium"
                  formatter="marketCap"
                  formatterOptions={{ currency: '$' }}
                >
                  {token.volume24h}
                </NumberSizeableText>
              ) : (
                <SizableText size="$bodyLgMedium" color="$textSubdued">
                  --
                </SizableText>
              )}
            </Stack>
          </XStack>
        ))}
      </YStack>
      <YStack display="flex" $gtMd={{ display: 'none' }}>
        {displayTokens.map((token) => {
          const hasChange24hPercent =
            token.change24hPercent !== undefined &&
            token.change24hPercent !== null;
          let change24hPercentColor = '$textSubdued';
          if (hasChange24hPercent) {
            change24hPercentColor =
              token.change24hPercent >= 0 ? '$textSuccess' : '$textCritical';
          }
          return (
            <Stack key={token.name}>
              <XStack
                hoverStyle={{ bg: '$bgHover' }}
                pressStyle={{ bg: '$bgActive' }}
                onPress={() => openPerp(token.name, 'perp', false)}
                cursor="default"
                role="button"
                borderRadius="$3"
                mx="$-3"
                px="$3"
                py="$3"
                alignItems="center"
                alignSelf="stretch"
              >
                <Stack flex={1} minWidth={0}>
                  <TokenIdentityItem
                    tokenLogoURI={token.tokenImageUrl}
                    symbol={token.displayName}
                    address=""
                    showVolume
                    volume={Number(token.volume24h)}
                    maxLeverage={token.maxLeverage}
                    perpsSubtitle={token.subtitle}
                    perpsDexLabel={token.dexLabel}
                  />
                </Stack>

                <YStack alignItems="flex-end">
                  <NumberSizeableText
                    userSelect="none"
                    flexShrink={1}
                    numberOfLines={1}
                    size="$bodyLgMedium"
                    formatter="price"
                    formatterOptions={{ currency: '$' }}
                  >
                    {token.markPrice ?? '-'}
                  </NumberSizeableText>
                  <NumberSizeableText
                    size="$bodyMd"
                    color={change24hPercentColor}
                    formatter="priceChange"
                    formatterOptions={{ showPlusMinusSigns: true }}
                  >
                    {token.change24hPercent ?? '-'}
                  </NumberSizeableText>
                </YStack>
              </XStack>
            </Stack>
          );
        })}
        <XStack
          px="$0"
          pt="$2"
          pb="$5"
          width="100%"
          display="flex"
          $gtMd={{ display: 'none' }}
        >
          <Button
            size="medium"
            variant="secondary"
            width="100%"
            cursor="default"
            testID={HomeTestIDs.popularViewMoreBtn}
            onPress={() =>
              navigateToMarketTab({
                entrySource: EMarketHomeEntrySource.WalletHome,
                tabToSelect: 'perps',
                perpsCategoryToSelect: HOME_PERPS_HOT_REQUEST_CATEGORY_ID,
              })
            }
            childrenAsText={false}
          >
            <XStack alignItems="center" gap="$2">
              <SizableText size="$bodyMdMedium">
                {intl.formatMessage({ id: ETranslations.global_view_more })}
              </SizableText>
              <Icon name="ChevronRightSmallOutline" size="$5.5" />
            </XStack>
          </Button>
        </XStack>
      </YStack>
    </YStack>
  );
}

function PerpsDepositButton({
  testID,
  canDeposit,
  isDepositDisabled,
}: {
  testID: string;
  canDeposit: boolean;
  isDepositDisabled: boolean;
}) {
  const intl = useIntl();
  const { showDepositWithdrawModal } = useShowDepositWithdrawModal('home');
  const ensureHomePerpsAccount = useEnsureHomePerpsAccount();

  const handleDeposit = useCallback(async () => {
    if (!canDeposit || isDepositDisabled) {
      return;
    }
    const activePerpsAccount = await ensureHomePerpsAccount();
    if (!activePerpsAccount?.accountId || !activePerpsAccount.accountAddress) {
      return;
    }
    await showDepositWithdrawModal('deposit');
  }, [
    canDeposit,
    ensureHomePerpsAccount,
    isDepositDisabled,
    showDepositWithdrawModal,
  ]);

  if (!canDeposit) {
    return null;
  }

  return (
    <Button
      testID={testID}
      size="small"
      variant="accent"
      icon="AlignBottomOutline"
      // The glyph sits 3px inside its box, so its side gets a tighter edge and
      // gap to keep the icon and label optically centered.
      pl="$2"
      iconProps={DEPOSIT_ICON_PROPS}
      // 30 tall in the 28 tall title row.
      my={-1}
      hitSlop={DEPOSIT_HIT_SLOP}
      cursor="default"
      disabled={isDepositDisabled}
      onPress={() => void handleDeposit()}
    >
      {intl.formatMessage({ id: ETranslations.perp_trade_deposit })}
    </Button>
  );
}

function PerpsHeaderActions({
  canDeposit,
  isDepositDisabled,
}: {
  canDeposit: boolean;
  isDepositDisabled: boolean;
}) {
  if (!canDeposit) {
    return null;
  }

  return (
    <XStack alignItems="center" gap="$2">
      <PerpsDepositButton
        testID={HomeTestIDs.perpsDesktopDepositButton}
        canDeposit={canDeposit}
        isDepositDisabled={isDepositDisabled}
      />
    </XStack>
  );
}

// The zero total goes through PerpsTotalUsd so it follows the selected display
// currency like the ready state does, instead of a hard-coded "$0.00" (OK-64029).
function PerpsEmptyState({
  canDeposit,
  isDepositDisabled,
}: {
  canDeposit: boolean;
  isDepositDisabled: boolean;
}) {
  const intl = useIntl();

  return (
    <>
      <YStack display="flex" $gtMd={{ display: 'none' }} gap="$3" py="$2">
        <XStack alignItems="center" justifyContent="space-between" gap="$4">
          <XStack flex={1} minWidth={0} alignItems="center" gap="$1">
            <SizableText size="$headingXl" color="$text" numberOfLines={1}>
              {intl.formatMessage({ id: ETranslations.global_perp })}
            </SizableText>
            <SizableText size="$headingXl" color="$textSubdued">
              ·
            </SizableText>
            <PerpsTotalUsd
              value={0}
              size="$headingXl"
              color="$textSubdued"
              numberOfLines={1}
            />
          </XStack>
          <PerpsDepositButton
            testID={HomeTestIDs.perpsDepositButton}
            canDeposit={canDeposit}
            isDepositDisabled={isDepositDisabled}
          />
        </XStack>
      </YStack>
      <YStack display="none" $gtMd={{ display: 'flex' }}>
        <RichBlock
          withTitleSeparator
          title={intl.formatMessage({
            id: ETranslations.perp_account_panel_account_value,
          })}
          subTitle={
            <PerpsTotalUsd value={0} size="$headingXl" color="$textSubdued" />
          }
          headerContainerProps={{ px: 0, pb: 0 }}
          headerActions={
            <PerpsHeaderActions
              canDeposit={canDeposit}
              isDepositDisabled={isDepositDisabled}
            />
          }
          content={null}
          plainContentContainer
        />
      </YStack>
    </>
  );
}

function PerpsMobileHoldingRow({
  holding,
  hyperEvmLogoUri,
  onPress,
}: {
  holding: IPerpsHomeHolding;
  hyperEvmLogoUri: string;
  onPress?: () => void;
}) {
  const isPressable = Boolean(onPress);
  return (
    <XStack
      py="$2"
      px="$3"
      mx="$-3"
      borderRadius="$3"
      alignItems="center"
      justifyContent="space-between"
      gap="$3"
      cursor="default"
      hoverStyle={isPressable ? { bg: '$bgHover' } : undefined}
      pressStyle={isPressable ? { bg: '$bgActive' } : undefined}
      onPress={onPress ?? noop}
      role={isPressable ? 'button' : undefined}
    >
      <XStack
        flexGrow={1}
        flexBasis={0}
        minWidth={0}
        alignItems="center"
        gap="$3"
      >
        <Stack
          width={44}
          height={44}
          flexShrink={0}
          alignItems="center"
          justifyContent="center"
        >
          <Stack
            width={40}
            height={40}
            borderRadius="$full"
            bg="$bgApp"
            alignItems="center"
            justifyContent="center"
            position="relative"
          >
            <Token
              size="lg"
              tokenImageUri={getHyperliquidTokenImageUrl(holding.symbol)}
              symbol={holding.symbol}
            />
            <Stack
              position="absolute"
              right="$-1"
              bottom="$-1"
              p="$0.5"
              bg="$bgApp"
              borderRadius="$full"
            >
              <Image
                source={{ uri: hyperEvmLogoUri }}
                w="$3.5"
                h="$3.5"
                borderRadius="$full"
              />
            </Stack>
          </Stack>
        </Stack>
        <YStack flex={1} minWidth={0} gap="$0.5">
          <SizableText size="$bodyLgMedium" numberOfLines={1}>
            {holding.displaySymbol}
          </SizableText>
          <NumberSizeableTextWrapper
            hideValue
            formatter="balance"
            size="$bodyMd"
            color="$textSubdued"
            numberOfLines={1}
          >
            {holding.balance}
          </NumberSizeableTextWrapper>
        </YStack>
      </XStack>
      <YStack flexShrink={0} alignItems="flex-end" gap="$0.5">
        <PerpsUsd
          value={holding.valueUsd}
          size="$bodyLgMedium"
          numberOfLines={1}
          textAlign="right"
        />
        <PerpsSignedUsd
          value={holding.pnlUsd}
          size="$bodyMd"
          numberOfLines={1}
          textAlign="right"
        />
      </YStack>
    </XStack>
  );
}

function PerpsMobileHoldingsSummary({
  totalUsd,
  holdings,
  isDegraded,
  canDeposit,
  isDepositDisabled,
}: {
  totalUsd: number;
  holdings: IPerpsHomeHolding[];
  isDegraded?: boolean;
  canDeposit: boolean;
  isDepositDisabled: boolean;
}) {
  const intl = useIntl();
  const media = useMedia();
  const openPerp = useOpenPerpAsset();
  const tooltipText = media.gtMd
    ? undefined
    : intl.formatMessage({
        id: ETranslations.marketdex_un_pnl,
      });
  const tooltipTitle = media.gtMd
    ? undefined
    : intl.formatMessage({
        id: ETranslations.marketdex_unrealized_pnl,
      });

  return (
    <YStack display="flex" $gtMd={{ display: 'none' }} gap="$3" py="$2">
      <XStack alignItems="center" justifyContent="space-between" gap="$4">
        <XStack flex={1} minWidth={0} alignItems="center" gap="$1">
          <SizableText size="$headingXl" color="$text" numberOfLines={1}>
            {intl.formatMessage({ id: ETranslations.global_perp })}
          </SizableText>
          <SizableText size="$headingXl" color="$textSubdued">
            ·
          </SizableText>
          <PerpsTotalUsd
            value={totalUsd}
            isDegraded={isDegraded}
            size="$headingXl"
            color="$textSubdued"
            numberOfLines={1}
          />
        </XStack>
        <PerpsDepositButton
          testID={HomeTestIDs.perpsDepositButton}
          canDeposit={canDeposit}
          isDepositDisabled={isDepositDisabled}
        />
      </XStack>
      <YStack gap="$0.5">
        <XStack alignItems="center" gap="$3" pt="$1.5">
          <XStack flexGrow={1} flexBasis={0} alignItems="center" gap="$1">
            <SizableText size="$bodyXs" color="$textSubdued">
              {intl.formatMessage({ id: ETranslations.global_name })}
            </SizableText>
            <SizableText size="$bodyXs" color="$textSubdued">
              /
            </SizableText>
            <SizableText size="$bodyXs" color="$textSubdued">
              {intl.formatMessage({ id: ETranslations.global_balance })}
            </SizableText>
          </XStack>
          <XStack
            flexGrow={1}
            flexBasis={0}
            justifyContent="flex-end"
            gap="$1"
            alignItems="center"
          >
            <SizableText size="$bodyXs" color="$textSubdued">
              {`${intl.formatMessage({ id: ETranslations.global_value })} / `}
            </SizableText>
            <DashText
              size="$bodyXs"
              color="$textSubdued"
              dashThickness={0.5}
              tooltip={tooltipText}
              tooltipTitle={tooltipTitle}
            >
              {intl.formatMessage({
                id: ETranslations.perp_position_pnl_mobile,
              })}
            </DashText>
          </XStack>
        </XStack>
        <YStack>
          {holdings.map((holding) => (
            <PerpsMobileHoldingRow
              key={holding.symbol}
              holding={holding}
              hyperEvmLogoUri={HYPER_EVM_LOGO_URI}
              onPress={
                isTradableSpotHolding(holding)
                  ? () =>
                      openPerp(
                        holding.spotUniverseName,
                        'spot',
                        false,
                        'Balances',
                      )
                  : undefined
              }
            />
          ))}
        </YStack>
      </YStack>
    </YStack>
  );
}

function PerpsMetric({
  labelId,
  value,
  formatter,
  formatterOptions,
  align = 'left',
  positive,
  negative,
  labelExtra,
  column,
  emphasis,
}: {
  labelId: ETranslations;
  value: string | number;
  formatter?: INumberFormatProps['formatter'];
  formatterOptions?: INumberFormatProps['formatterOptions'];
  align?: 'left' | 'right';
  positive?: boolean;
  negative?: boolean;
  labelExtra?: string;
  column?: 'left' | 'center' | 'right';
  emphasis?: boolean;
}) {
  const intl = useIntl();
  const [{ hideValue }] = useSettingsValuePersistAtom();
  // `align` and `column` shape the small-screen card only. From gtMd up every
  // metric takes an equal, left-aligned column of the account grid.
  const alignItems = align === 'right' ? 'flex-end' : 'flex-start';
  let columnFlexGrow = 1;
  if (column === 'left') {
    columnFlexGrow = 1.35;
  } else if (column === 'center') {
    columnFlexGrow = 0.65;
  }
  let valueColor = '$text';
  if (hideValue) {
    valueColor = '$textSubdued';
  } else if (positive) {
    valueColor = '$green11';
  } else if (negative) {
    valueColor = '$red11';
  }
  const valueSize = emphasis ? '$bodyLgMedium' : '$bodyMdMedium';
  const valueGtMdSize = emphasis ? '$bodyLgMedium' : '$bodyMdMedium';

  return (
    <YStack
      flexGrow={columnFlexGrow}
      flexBasis={0}
      minWidth={0}
      $gtMd={{ flexGrow: 1 }}
    >
      <XStack
        width="100%"
        justifyContent={alignItems}
        $gtMd={{ justifyContent: 'flex-start' }}
      >
        <YStack
          width="100%"
          minWidth={0}
          gap="$1"
          alignItems={alignItems}
          $gtMd={{ gap: '$0', alignItems: 'flex-start' }}
        >
          <XStack alignItems="center" gap="$1">
            <SizableText
              size="$bodySm"
              color="$textSubdued"
              numberOfLines={1}
              $gtMd={{ size: '$bodySm' }}
            >
              {intl.formatMessage({ id: labelId })}
              {labelExtra}
            </SizableText>
          </XStack>
          {formatter || hideValue ? (
            <NumberSizeableText
              hideValue={hideValue}
              size={valueSize}
              color={valueColor}
              $gtMd={{ size: valueGtMdSize }}
              formatter={formatter}
              formatterOptions={formatterOptions}
              flexShrink={1}
              minWidth={0}
              numberOfLines={platformEnv.isNative ? 1 : 2}
              adjustsFontSizeToFit
              minimumFontScale={0.7}
              contentStyle={{ color: valueColor }}
              decimalTextStyle={{ color: valueColor }}
              subTextStyle={{ color: valueColor }}
            >
              {value}
            </NumberSizeableText>
          ) : (
            <SizableText
              size={valueSize}
              color={valueColor}
              $gtMd={{ size: valueGtMdSize }}
              flexShrink={1}
              minWidth={0}
              numberOfLines={platformEnv.isNative ? 1 : 2}
              adjustsFontSizeToFit
              minimumFontScale={0.7}
            >
              {value}
            </SizableText>
          )}
        </YStack>
      </XStack>
    </YStack>
  );
}

// The wide card's headline: the P&L amount with its ROE as one figure, e.g.
// "-$0.14 (-3.8%)" under "PNL (ROE)".
function PerpsPositionPnl({
  position,
  roiPercent,
}: {
  position: IPerpsHomePosition;
  roiPercent: string;
}) {
  const intl = useIntl();
  const [{ hideValue }] = useSettingsValuePersistAtom();
  const negative = position.pnlUsd < 0;
  let pnlColor = negative ? '$red11' : '$green11';
  if (hideValue) {
    pnlColor = '$textSubdued';
  }
  return (
    <YStack>
      <SizableText size="$bodySm" color="$textSubdued" numberOfLines={1}>
        {`${intl.formatMessage({
          id: ETranslations.perp_position_pnl_mobile,
        })} (${intl.formatMessage({ id: ETranslations.perp_share_roe })})`}
      </SizableText>
      <XStack alignItems="baseline" gap="$1.5" flexWrap="wrap">
        <NumberSizeableText
          hideValue={hideValue}
          size="$headingLg"
          color={pnlColor}
          formatter="value"
          formatterOptions={{ currency: negative ? '-$' : '+$' }}
          contentStyle={{ color: pnlColor }}
          decimalTextStyle={{ color: pnlColor }}
          subTextStyle={{ color: pnlColor }}
        >
          {new BigNumber(position.pnlUsd).abs().toFixed()}
        </NumberSizeableText>
        {hideValue ? null : (
          <SizableText
            size="$bodyMdMedium"
            color={position.roi < 0 ? '$red11' : '$green11'}
          >
            {`(${position.roi < 0 ? '-' : '+'}${roiPercent}%)`}
          </SizableText>
        )}
      </XStack>
    </YStack>
  );
}

function PerpsPositionCard({ position }: { position: IPerpsHomePosition }) {
  const intl = useIntl();
  const media = useMedia();
  const openPerp = useOpenPerpAsset();
  const isLong = position.side === 'long';
  const isWide = media.gtMd;
  const assetBadgeBgColor = isLong ? '$bgAccent' : '$bgCriticalStrong';
  const assetBadgeTextColor = isLong ? '$textInverse' : '$textOnColor';
  const handleOpenPerp = useCallback(() => {
    openPerp(position.coin, 'perp', false, 'Positions');
  }, [openPerp, position.coin]);
  const leverageTypeText = intl.formatMessage({
    id:
      position.leverageType === 'cross'
        ? ETranslations.perp_trade_cross
        : ETranslations.perp_trade_isolated,
  });
  const roiPercent = new BigNumber(position.roi).times(100).abs().toFixed(1);
  const displayCoin = parseDexCoin(position.coin).displayName;
  const priceDecimals = useMemo(
    () => getValidPriceDecimals(position.entryPx || '0'),
    [position.entryPx],
  );
  const positionSizeFormatted = useMemo(
    () =>
      numberFormat(position.sizeCoin, {
        formatter: 'balance',
      }),
    [position.sizeCoin],
  );
  const entryPriceFormatted = useMemo(
    () => new BigNumber(position.entryPx || '0').toFixed(priceDecimals),
    [position.entryPx, priceDecimals],
  );
  const liquidationPriceFormatted = useMemo(() => {
    const liquidationPrice = new BigNumber(position.liqPx || '0');
    return liquidationPrice.isZero()
      ? 'N/A'
      : liquidationPrice.toFixed(priceDecimals);
  }, [position.liqPx, priceDecimals]);
  const markPriceFormatted = useMemo(
    () => formatPriceToSignificantDigits(position.markPx || '0'),
    [position.markPx],
  );
  const fundingAmount = useMemo(
    () => new BigNumber(position.fundingUsd).abs().toFixed(2),
    [position.fundingUsd],
  );

  // The wide card shows prices the way the Hot Markets table below it does.
  const getPriceProps = (price: string | null | undefined, text: string) =>
    isWide && text !== 'N/A'
      ? {
          value: price || '0',
          formatter: PRICE_FORMATTER,
          formatterOptions: VALUE_FORMATTER_OPTIONS,
        }
      : { value: text };
  // Funding that rounds to $0.00 was neither paid nor received, so the wide
  // card gives it no sign and no color.
  const isFundingNeutral = isWide && new BigNumber(fundingAmount).isZero();
  let fundingCurrency = position.fundingUsd > 0 ? '-$' : '+$';
  if (isFundingNeutral) {
    fundingCurrency = '$';
  }

  return (
    <YStack
      py="$3"
      cursor="default"
      focusable={isWide}
      role={isWide ? 'button' : undefined}
      hoverStyle={isWide ? { bg: '$bgHover' } : undefined}
      pressStyle={isWide ? { bg: '$bgActive' } : undefined}
      focusVisibleStyle={
        isWide
          ? {
              outlineColor: '$focusRing',
              outlineStyle: 'solid',
              outlineWidth: 2,
            }
          : undefined
      }
      onPress={isWide ? handleOpenPerp : undefined}
      {...getPressableKeyboardProps(isWide ? handleOpenPerp : undefined)}
      $gtMd={{
        bg: '$bgSubdued',
        borderRadius: '$3',
        px: '$4',
        py: '$4',
      }}
      gap="$3"
    >
      <XStack justifyContent="space-between" flex={1} position="relative">
        <XStack flex={1} gap="$2" alignItems="center">
          <XStack
            bg={assetBadgeBgColor}
            borderRadius={2}
            w="$4"
            h="$4"
            justifyContent="center"
            alignItems="center"
          >
            <SizableText
              size="$bodySmMedium"
              color={assetBadgeTextColor}
              $gtMd={{ size: '$bodyMdMedium' }}
            >
              {intl.formatMessage({
                id: isLong
                  ? ETranslations.perp_position_b
                  : ETranslations.perp_position_s,
              })}
            </SizableText>
          </XStack>
          <SizableText
            size="$bodyMdMedium"
            color="$text"
            $gtMd={{ size: '$bodyLgMedium' }}
          >
            {displayCoin}
          </SizableText>
          <SizableText
            bg="$bgSubdued"
            borderRadius={2}
            px="$1"
            color="$textSubdued"
            fontSize={10}
            $gtMd={{ size: '$bodySm' }}
          >
            {leverageTypeText} {position.leverageValue}x
          </SizableText>
        </XStack>
      </XStack>

      <YStack gap="$3" $gtMd={{ gap: '$4' }}>
        {isWide ? (
          <PerpsPositionPnl position={position} roiPercent={roiPercent} />
        ) : (
          <XStack
            width="100%"
            justifyContent="space-between"
            alignItems="center"
          >
            <PerpsMetric
              labelId={ETranslations.perp_position_pnl_mobile}
              value={new BigNumber(position.pnlUsd).abs().toFixed()}
              formatter={VALUE_FORMATTER}
              formatterOptions={{
                currency: position.pnlUsd < 0 ? '-$' : '+$',
              }}
              positive={position.pnlUsd >= 0}
              negative={position.pnlUsd < 0}
              emphasis
            />
            <PerpsMetric
              labelId={ETranslations.perp_share_roe}
              value={`${position.roi < 0 ? '-' : '+'}${roiPercent}%`}
              align="right"
              positive={position.roi >= 0}
              negative={position.roi < 0}
              emphasis
            />
          </XStack>
        )}

        <YStack gap="$3" $gtMd={{ gap: '$2' }}>
          <XStack width="100%" $gtMd={{ gap: POSITION_METRIC_COLUMN_GAP }}>
            <PerpsMetric
              labelId={ETranslations.perp_position_position_size}
              labelExtra={` (${displayCoin})`}
              value={positionSizeFormatted}
              column="left"
            />
            <PerpsMetric
              labelId={ETranslations.perp_position_margin}
              value={position.marginUsd}
              formatter={VALUE_FORMATTER}
              formatterOptions={VALUE_FORMATTER_OPTIONS}
              column="center"
            />
            <PerpsMetric
              labelId={ETranslations.perp_position_entry_price}
              {...getPriceProps(position.entryPx, entryPriceFormatted)}
              align="right"
              column="right"
            />
          </XStack>

          <XStack width="100%" $gtMd={{ gap: POSITION_METRIC_COLUMN_GAP }}>
            {/* fundingUsd > 0 = paid -> red '-$' (mirrors PositionsRow) */}
            <PerpsMetric
              labelId={ETranslations.perp_position_funding_2}
              value={fundingAmount}
              formatter={VALUE_FORMATTER}
              formatterOptions={{ currency: fundingCurrency }}
              positive={!isFundingNeutral && position.fundingUsd <= 0}
              negative={!isFundingNeutral && position.fundingUsd > 0}
              column="left"
            />
            <PerpsMetric
              labelId={ETranslations.perp_position_mark_price}
              {...getPriceProps(position.markPx, markPriceFormatted)}
              column="center"
            />
            <PerpsMetric
              labelId={ETranslations.perp_position_liq_price}
              {...getPriceProps(position.liqPx, liquidationPriceFormatted)}
              align="right"
              column="right"
            />
          </XStack>
        </YStack>
      </YStack>
      <Button
        testID={HomeTestIDs.perpsManageButton}
        size="small"
        display="flex"
        $gtMd={{ display: 'none' }}
        onPress={handleOpenPerp}
      >
        {intl.formatMessage({ id: ETranslations.global_manage })}
      </Button>
    </YStack>
  );
}

export function PerpsContainer() {
  const intl = useIntl();
  const tabBarHeight = useScrollContentTabBarOffset();
  const { viewState, view, canDeposit, isDepositDisabled } =
    usePerpsHomePortfolio();
  debugPerpsChain('container.render', { viewState });
  useLayoutEffect(() => {
    debugPerpsChain('container.commit', { viewState });
  }, [viewState]);
  const [perpsCustomSettings] = usePerpsCustomSettingsAtom();
  const visibleHoldings = useMemo(
    () =>
      view?.holdings.filter((holding) =>
        isSpotHoldingVisible(
          {
            rawCoin: holding.symbol,
            total: holding.balance,
            usdcValueNum: holding.valueUsd ?? 0,
            hasPriceSource: holding.valueUsd !== undefined,
          },
          perpsCustomSettings.hideSmallSpotHoldings ?? false,
        ),
      ) ?? [],
    [view?.holdings, perpsCustomSettings.hideSmallSpotHoldings],
  );

  return (
    <Stack flex={1}>
      <HomeScrollView
        onLayout={
          isPerpsChainDebugEnabled
            ? (event) =>
                debugPerpsChain('scroll.nativeLayout', event.nativeEvent.layout)
            : undefined
        }
        onContentSizeChange={
          isPerpsChainDebugEnabled
            ? (width, height) =>
                debugPerpsChain('scroll.nativeContentSize', { width, height })
            : undefined
        }
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: tabBarHeight }}
        nestedScrollEnabled={platformEnv.isNativeAndroid}
        refreshControl={
          !platformEnv.isNativeAndroid ? (
            <PullToRefresh onRefresh={onHomePageRefresh} />
          ) : undefined
        }
      >
        <YStack
          onLayout={
            isPerpsChainDebugEnabled
              ? (event) =>
                  debugPerpsChain('body.nativeLayout', {
                    ...event.nativeEvent.layout,
                    viewState,
                  })
              : undefined
          }
          px="$5"
          py="$3"
          pb="$4"
          gap="$2"
          $gtMd={{ px: '$pagePadding', pb: '$8' }}
        >
          {viewState === 'loading' ? <PerpsLoadingState /> : null}
          {viewState === 'empty' ? (
            <PerpsEmptyState
              canDeposit={canDeposit}
              isDepositDisabled={isDepositDisabled}
            />
          ) : null}
          {viewState === 'ready' && view ? (
            <>
              <PerpsMobileHoldingsSummary
                totalUsd={view.accountValueUsd}
                holdings={visibleHoldings}
                isDegraded={view.isDegraded}
                canDeposit={canDeposit}
                isDepositDisabled={isDepositDisabled}
              />
              <YStack display="none" $gtMd={{ display: 'flex' }}>
                <RichBlock
                  withTitleSeparator
                  title={intl.formatMessage({
                    id: ETranslations.perp_account_panel_account_value,
                  })}
                  subTitle={
                    <PerpsTotalUsd
                      value={view.accountValueUsd}
                      isDegraded={view.isDegraded}
                      size="$headingXl"
                      color="$text"
                    />
                  }
                  headerContainerProps={{ px: 0, pb: 0 }}
                  headerActions={
                    <PerpsHeaderActions
                      canDeposit={canDeposit}
                      isDepositDisabled={isDepositDisabled}
                    />
                  }
                  content={null}
                  plainContentContainer
                />
                <PerpsHoldingsBlock
                  holdings={visibleHoldings}
                  hyperEvmLogoUri={HYPER_EVM_LOGO_URI}
                />
              </YStack>
              {view.positions.length > 0 ? (
                <YStack gap="$2" $gtMd={{ gap: '$3' }}>
                  {view.positions.map((position) => (
                    <PerpsPositionCard
                      key={`${position.coin}-${position.side}`}
                      position={position}
                    />
                  ))}
                </YStack>
              ) : null}
            </>
          ) : null}
          {viewState !== 'loading' ? <PerpsEmptyRecommendSection /> : null}
        </YStack>
      </HomeScrollView>
    </Stack>
  );
}
