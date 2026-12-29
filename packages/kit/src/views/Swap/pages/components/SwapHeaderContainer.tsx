import { memo, useCallback, useEffect, useLayoutEffect, useRef } from 'react';

import { useIntl } from 'react-intl';

import type {
  EPageType,
  IPageNavigationProp,
  IStackProps,
} from '@onekeyhq/components';
import {
  SegmentControl,
  SizableText,
  Stack,
  XStack,
  useMedia,
} from '@onekeyhq/components';
import {
  ScrollableFilterBar,
  useScrollableFilterBar,
} from '@onekeyhq/kit/src/components/ScrollableFilterBar';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useWindowControlsLeadingMargin } from '@onekeyhq/kit/src/hooks/useWindowControlsLeadingMargin';
import { useAccountSelectorActions } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector/actions';
import {
  useSwapActions,
  useSwapProSelectTokenAtom,
  useSwapSelectFromTokenAtom,
  useSwapTypeSwitchAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { useSwapProJumpTokenAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/swap';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { ITabSwapParamList } from '@onekeyhq/shared/src/routes';
import {
  ESwapDirectionType,
  ESwapProAnalyticsEnterFrom,
  ESwapSource,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';

import { useSwapAddressInfo } from '../../hooks/useSwapAccount';
import { useSwapProTokenCarryOptions } from '../../hooks/useSwapProTokenCarry';
import { SwapTestIDs } from '../../testIDs';
import {
  getSwapAnalyticsCategoryFromSwapType,
  getSwapAnalyticsEnterFrom,
} from '../../utils/swapStockAnalytics';
import {
  getSwapTopTabType,
  getVisibleSwapTabSwitchType,
  isSwapProModeActive,
} from '../../utils/swapTypeUtils';

import SwapHeaderRightActionContainer from './SwapHeaderRightActionContainer';
import { useSwapHistoryTradeAgainHandler } from './SwapHistoryTradeAgainContext';

import type { IMarketPresetSettingsState } from '../../../Market/MarketDetailV2/components/SwapPanel/hooks/useMarketPresetSettings';

type ICustomTabItemProps = IStackProps & {
  itemId: ESwapTabSwitchType;
  isSelected?: boolean;
  compact?: boolean;
  plain?: boolean;
  onPress?: IStackProps['onPress'];
};

function getRouteTabParamFromSwapType(type: ESwapTabSwitchType) {
  const visibleType = getVisibleSwapTabSwitchType(type) ?? type;
  if (visibleType === ESwapTabSwitchType.STOCK) {
    return 'stock';
  }
  if (visibleType === ESwapTabSwitchType.TWAP) {
    return 'twap';
  }
  if (visibleType === ESwapTabSwitchType.LIMIT) {
    return 'limit';
  }
  return 'swap';
}

function CustomTabItem({
  itemId,
  children,
  isSelected,
  compact,
  plain,
  onPress,
  ...rest
}: ICustomTabItemProps) {
  const { handleItemLayout } = useScrollableFilterBar();
  const tabPadding = compact ? '$2' : '$2.5';
  return (
    <Stack
      py="$1"
      px={plain ? '$0' : tabPadding}
      borderRadius="$2"
      borderCurve="continuous"
      userSelect="none"
      hitSlop={{
        top: 4,
        bottom: 4,
      }}
      bg={isSelected && !plain ? '$bgStrong' : undefined}
      {...(!isSelected &&
        !plain && {
          hoverStyle: {
            bg: '$bgHover',
          },
          pressStyle: {
            bg: '$bgActive',
          },
        })}
      {...rest}
      testID={SwapTestIDs.typeTab(itemId)}
      onPress={onPress}
      onLayout={(event) => {
        handleItemLayout(itemId, event);
      }}
    >
      <SizableText
        size="$headingMd"
        color="$textSubdued"
        {...(isSelected && {
          color: '$text',
        })}
      >
        {children}
      </SizableText>
    </Stack>
  );
}

interface ISwapHeaderContainerProps {
  storeName?: EJotaiContextStoreNames;
  pageType?: EPageType;
  defaultSwapType?: ESwapTabSwitchType;
  onSwapTypeSwitch?: (nextType: ESwapTabSwitchType) => void;
  showSwapPro?: boolean;
  /** Hide right action buttons (settings/history) - used when they're shown elsewhere in desktop layout */
  hideRightActions?: boolean;
  hideStockAndProTabs?: boolean;
  /** A swap with one job: the Swap & Bridge title alone, no Limit tab either. */
  swapBridgeOnly?: boolean;
  singleSwapBridgeTab?: boolean;
  singleSwapBridgeTitle?: string;
  marketPresetSettings?: IMarketPresetSettingsState;
  enterFrom?: ESwapSource;
}

const DESKTOP_TRADE_TAB_ITEM_WIDTH = 144;
const DESKTOP_TRADE_TAB_GROUP_WIDTH = DESKTOP_TRADE_TAB_ITEM_WIDTH * 3;

const SwapHeaderContainer = ({
  storeName,
  pageType,
  defaultSwapType,
  onSwapTypeSwitch,
  showSwapPro,
  hideRightActions,
  hideStockAndProTabs,
  swapBridgeOnly,
  singleSwapBridgeTab,
  singleSwapBridgeTitle,
  marketPresetSettings,
  enterFrom,
}: ISwapHeaderContainerProps) => {
  const intl = useIntl();
  const { gtLg } = useMedia();
  // The tab row of the Trade tab page sits beside the iPadOS window controls;
  // it already keeps 20pt ($5) from its own edge. A modal never starts in the
  // window corner.
  const {
    ref: headerRowRef,
    onLayout: handleHeaderRowLayout,
    margin: windowControlsMargin,
  } = useWindowControlsLeadingMargin({
    contentPadding: 20,
    enabled: pageType !== 'modal',
  });
  const navigation = useAppNavigation<IPageNavigationProp<ITabSwapParamList>>();
  const [swapTypeSwitch] = useSwapTypeSwitchAtom();
  const twapEntry = useSwapHistoryTradeAgainHandler()?.twapEntry;
  const [swapProEntryIntent] = useSwapProJumpTokenAtom();
  const [swapProSelectToken] = useSwapProSelectTokenAtom();
  const { swapTypeSwitchAction } = useSwapActions().current;
  const { networkId } = useSwapAddressInfo(ESwapDirectionType.FROM);
  const { updateSelectedAccountNetwork } = useAccountSelectorActions().current;
  const [fromToken] = useSwapSelectFromTokenAtom();
  const swapProTokenCarryOptions = useSwapProTokenCarryOptions({
    enabled: Boolean(
      isSwapProModeActive(ESwapTabSwitchType.LIMIT, platformEnv.isNative) &&
      showSwapPro,
    ),
  });
  const networkIdRef = useRef(networkId);
  if (networkIdRef.current !== networkId) {
    networkIdRef.current = networkId;
  }
  if (networkIdRef.current !== fromToken?.networkId) {
    networkIdRef.current = fromToken?.networkId;
  }
  const hasPendingSwapProEntry = Boolean(
    isSwapProModeActive(ESwapTabSwitchType.LIMIT, platformEnv.isNative) &&
    pageType !== 'modal' &&
    swapProEntryIntent.token,
  );
  const isSwapProCategory = Boolean(
    isSwapProModeActive(ESwapTabSwitchType.LIMIT, platformEnv.isNative) &&
    showSwapPro,
  );
  const isSwapProActive = Boolean(
    isSwapProCategory && swapTypeSwitch === ESwapTabSwitchType.LIMIT,
  );
  // The Trade header outlives the forms. Remember the settled order type
  // independently of amount drafts, including changes from explicit routes.
  const lastSwapOrderType = useRef(ESwapTabSwitchType.SWAP);
  useLayoutEffect(() => {
    const type = getVisibleSwapTabSwitchType(swapTypeSwitch);
    if (
      storeName === EJotaiContextStoreNames.swap &&
      !isSwapProCategory &&
      (type === ESwapTabSwitchType.SWAP || type === ESwapTabSwitchType.LIMIT)
    ) {
      lastSwapOrderType.current = type;
    }
  }, [isSwapProCategory, storeName, swapTypeSwitch]);

  const swapProEntryFromRef = useRef<ESwapProAnalyticsEnterFrom | undefined>(
    hasPendingSwapProEntry
      ? ESwapProAnalyticsEnterFrom.MARKET_DETAIL
      : undefined,
  );
  const wasSwapProActiveRef = useRef<boolean | undefined>(undefined);
  if (hasPendingSwapProEntry) {
    swapProEntryFromRef.current = ESwapProAnalyticsEnterFrom.MARKET_DETAIL;
  }
  useEffect(() => {
    if (!isSwapProActive) {
      wasSwapProActiveRef.current = false;
      return;
    }
    if (wasSwapProActiveRef.current && !hasPendingSwapProEntry) {
      return;
    }
    const token = swapProEntryIntent.token ?? swapProSelectToken;
    if (!token) {
      return;
    }
    defaultLogger.swap.swapPro.enterSwapPro({
      enterFrom:
        swapProEntryFromRef.current ??
        (wasSwapProActiveRef.current === false
          ? ESwapProAnalyticsEnterFrom.TRADE_TAB
          : ESwapProAnalyticsEnterFrom.DEFAULT),
      tokenSymbol: token.symbol,
      network: token.networkId,
    });
    wasSwapProActiveRef.current = true;
    swapProEntryFromRef.current = undefined;
  }, [
    isSwapProActive,
    hasPendingSwapProEntry,
    swapProEntryIntent.token,
    swapProSelectToken,
  ]);
  const hadPendingSwapProEntryOnMountRef = useRef(hasPendingSwapProEntry);
  useEffect(() => {
    if (hasPendingSwapProEntry) {
      navigation.setParams({
        tab: getRouteTabParamFromSwapType(ESwapTabSwitchType.LIMIT),
        swapPrefill: undefined,
      });
    }
  }, [hasPendingSwapProEntry, navigation]);
  useEffect(() => {
    if (
      hadPendingSwapProEntryOnMountRef.current ||
      !defaultSwapType ||
      (pageType === 'modal' &&
        (enterFrom === ESwapSource.WALLET_HOME_TOKEN_LIST ||
          enterFrom === ESwapSource.TOKEN_DETAIL ||
          enterFrom === ESwapSource.MARKET))
    ) {
      return;
    }
    // Avoid switching the default toToken before it has been loaded,
    // resulting in the default network toToken across chains
    const timer = setTimeout(
      () => {
        void swapTypeSwitchAction(defaultSwapType, networkIdRef.current);
      },
      platformEnv.isExtension ? 100 : 10,
    );
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const updateSelectedAccountNetworkAction = useCallback(
    async (targetNetworkId: string) => {
      await updateSelectedAccountNetwork({
        num: 0,
        networkId: targetNetworkId,
        reason: 'swapTypeNetworkSync',
      });
    },
    [updateSelectedAccountNetwork],
  );

  const syncRouteTabParam = useCallback(
    (type: ESwapTabSwitchType) => {
      if (pageType === 'modal') {
        return;
      }
      const tab = getRouteTabParamFromSwapType(type);
      navigation.setParams({ tab, swapPrefill: undefined });
    },
    [navigation, pageType],
  );

  const handleSwapTypeChange = useCallback(
    async (value: string | number) => {
      const newType =
        value === ESwapTabSwitchType.SWAP || value === ESwapTabSwitchType.BRIDGE
          ? lastSwapOrderType.current
          : (value as ESwapTabSwitchType);
      if (swapTypeSwitch === newType) return;

      twapEntry?.mark(newType === ESwapTabSwitchType.TWAP ? 'tab' : undefined);
      onSwapTypeSwitch?.(newType);

      defaultLogger.swap.tradeCategorySwitch.tradeCategorySwitch({
        fromCategory: getSwapAnalyticsCategoryFromSwapType(
          swapTypeSwitch,
          isSwapProCategory,
        ),
        toCategory: getSwapAnalyticsCategoryFromSwapType(
          newType,
          isSwapProCategory,
        ),
        enterFrom: getSwapAnalyticsEnterFrom(enterFrom),
      });

      if (swapTypeSwitch === ESwapTabSwitchType.STOCK) {
        syncRouteTabParam(newType);
        await swapTypeSwitchAction(newType, networkId, {
          carryTargetToken: true,
          initializeSwapDefaultsFromHome: pageType !== 'modal',
          ...swapProTokenCarryOptions,
        });
        return;
      }

      syncRouteTabParam(newType);

      if (
        newType === ESwapTabSwitchType.LIMIT ||
        newType === ESwapTabSwitchType.STOCK
      ) {
        void swapTypeSwitchAction(newType, networkId, {
          carryTargetToken: true,
          ...swapProTokenCarryOptions,
        });
      } else {
        const settledFromToken = await swapTypeSwitchAction(
          newType,
          fromToken?.networkId || networkId,
          {
            carryTargetToken: true,
            ...swapProTokenCarryOptions,
          },
        );
        // Leave the Pro owner before awaiting account synchronization so its
        // network effect cannot switch the account back while this is in flight.
        // Cross-network carry can replace From with the target network's
        // native token, so synchronize from the settled pair.
        const settledFromNetworkId = settledFromToken?.networkId;
        if (settledFromNetworkId && settledFromNetworkId !== networkId) {
          await updateSelectedAccountNetworkAction(settledFromNetworkId);
        }
      }
    },
    [
      swapTypeSwitch,
      swapTypeSwitchAction,
      onSwapTypeSwitch,
      twapEntry,
      syncRouteTabParam,
      networkId,
      fromToken?.networkId,
      updateSelectedAccountNetworkAction,
      enterFrom,
      pageType,
      isSwapProCategory,
      swapProTokenCarryOptions,
    ],
  );

  // Desktop layout (gtLg and not modal): use SegmentControl
  const showDesktopLayout =
    gtLg &&
    pageType !== 'modal' &&
    !platformEnv.isNative &&
    !platformEnv.isExtensionUiSidePanel;
  // Single source key shared with the history modal title/dropdown so the
  // tab label never drifts from them per locale; composing
  // `swap_page_swap & swap_page_bridge` also hardcodes the "&" connector,
  // which is wrong for locales like bn/hi. (OK-58055)
  const swapBridgeLabel = intl.formatMessage({
    id: ETranslations.swap_history_title,
  });
  const stockLabel = intl.formatMessage({
    id: ETranslations.perps_token_selector_stocks,
  });

  const activeTopTab = getSwapTopTabType(swapTypeSwitch);

  const segmentOptions = [
    {
      label: swapBridgeLabel,
      value: ESwapTabSwitchType.SWAP,
      testID: SwapTestIDs.typeTab(ESwapTabSwitchType.SWAP),
    },
    {
      label: stockLabel,
      value: ESwapTabSwitchType.STOCK,
      testID: SwapTestIDs.typeTab(ESwapTabSwitchType.STOCK),
    },
    {
      label: intl.formatMessage({
        id: ETranslations.swap_twap__title,
      }),
      value: ESwapTabSwitchType.TWAP,
      testID: SwapTestIDs.typeTab(ESwapTabSwitchType.TWAP),
    },
  ];

  if (showDesktopLayout) {
    return (
      <XStack justifyContent="center" px="$5">
        <SegmentControl
          width={DESKTOP_TRADE_TAB_GROUP_WIDTH}
          fullWidth
          value={activeTopTab}
          options={segmentOptions.map((opt) => ({
            ...opt,
            label: (
              <SizableText
                size="$headingSm"
                textAlign="center"
                numberOfLines={1}
                color={activeTopTab === opt.value ? '$text' : '$textSubdued'}
              >
                {opt.label}
              </SizableText>
            ),
          }))}
          onChange={handleSwapTypeChange}
          slotBackgroundColor="$neutral3"
          activeBackgroundColor="$bg"
          borderRadius="$full"
          p="$1"
          h="auto"
          segmentControlItemStyleProps={{
            py: '$2',
            px: '$0',
            borderRadius: '$full',
            alignItems: 'center',
            justifyContent: 'center',
            '$platform-web': {
              boxShadow: 'none',
            },
          }}
        />
      </XStack>
    );
  }

  const isCompactLayout = !showDesktopLayout;
  const useDesktopModalHeaderActions =
    pageType === 'modal' &&
    gtLg &&
    !platformEnv.isNative &&
    !platformEnv.isExtensionUiSidePanel;
  const hideStockModalKLine = Boolean(
    (platformEnv.isDesktop ||
      platformEnv.isExtensionUiExpandTab ||
      (platformEnv.isNative && enterFrom === ESwapSource.MARKET)) &&
    pageType === 'modal' &&
    swapTypeSwitch === ESwapTabSwitchType.STOCK,
  );
  const tabs = segmentOptions
    .filter(
      ({ value }) =>
        !hideStockAndProTabs ||
        (value !== ESwapTabSwitchType.STOCK &&
          value !== ESwapTabSwitchType.TWAP),
    )
    .map(({ value, label }) => (
      <CustomTabItem
        key={value}
        itemId={value}
        compact={isCompactLayout}
        plain={hideStockAndProTabs && value === ESwapTabSwitchType.SWAP}
        isSelected={activeTopTab === value}
        onPress={() => {
          void handleSwapTypeChange(value);
        }}
      >
        {label}
      </CustomTabItem>
    ));

  if (singleSwapBridgeTab) {
    // Embedded swaps: the Market detail pages and the desktop home's trade
    // column. Market carries no "Swap & Bridge" title (OK-62956), so only the
    // right actions remain, pinned to the trailing edge; the home column
    // passes a title for the left. All 8px of padding sits on top: the
    // buttons' -7px margin would otherwise lift their 34px hover background
    // past the panel's `overflow: hidden` top edge.
    return (
      <XStack
        alignItems="center"
        justifyContent={singleSwapBridgeTitle ? 'space-between' : 'flex-end'}
        gap="$2"
        px="$5"
        pt="$2"
        pb="$0"
      >
        {singleSwapBridgeTitle ? (
          <SizableText size="$headingMd" numberOfLines={1}>
            {singleSwapBridgeTitle}
          </SizableText>
        ) : null}
        {!hideRightActions ? (
          // The actions match the stock trade panel sitting in the same slot:
          // the roomier icon size and spacing rather than `compact`.
          // `iconSize` has to be a size token — `Icon` resolves its `size`
          // variant through the token table, and a raw number silently falls
          // back to the 24px default.
          <SwapHeaderRightActionContainer
            storeName={storeName}
            pageType={pageType}
            marketPresetSettings={marketPresetSettings}
            routeSwapType={defaultSwapType}
            iconSize="$5"
            iconColor="$iconStrong"
            // A Market page already shows the chart beside its form; the home
            // column (the one that passes a title) has none.
            hideKLine={!singleSwapBridgeTitle}
          />
        ) : null}
      </XStack>
    );
  }

  return (
    <XStack
      alignItems="center"
      gap="$2"
      px="$5"
      py="$1"
      // iOS: fixed 56pt height (== Wallet header Row 1) so this header centers
      // its content at the same top+28 line as Wallet (see SwapMainLand
      // contentTopPadding=$0). Android keeps its intrinsic height unchanged.
      // zIndex lifts the header (and its glass capsule's shadow) above the
      // sibling content below it (e.g. the Pro panel), which otherwise paints
      // over and clips the glass shadow.
      {...(platformEnv.isNativeIOS && {
        height: 56,
        zIndex: 1,
        // Measured for the window controls margin applied to the tabs below.
        ref: headerRowRef,
        collapsable: false,
        onLayout: handleHeaderRowLayout,
      })}
    >
      <Stack flex={1} minWidth={0} ml={windowControlsMargin}>
        {swapBridgeOnly || (hideStockAndProTabs && showSwapPro) ? (
          <SizableText size="$headingMd" color="$text" py="$1">
            {swapBridgeLabel}
          </SizableText>
        ) : (
          <ScrollableFilterBar
            selectedItemId={activeTopTab}
            itemGap="$1.5"
            itemPr="$5"
          >
            {tabs}
          </ScrollableFilterBar>
        )}
      </Stack>
      {!hideRightActions ? (
        <SwapHeaderRightActionContainer
          storeName={storeName}
          pageType={pageType}
          marketPresetSettings={marketPresetSettings}
          routeSwapType={defaultSwapType}
          compact={Boolean(isCompactLayout && !useDesktopModalHeaderActions)}
          hideKLine={hideStockModalKLine}
        />
      ) : null}
    </XStack>
  );
};

export default memo(SwapHeaderContainer);
