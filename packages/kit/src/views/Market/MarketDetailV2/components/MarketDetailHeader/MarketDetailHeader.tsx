import { useCallback, useMemo, useRef } from 'react';

import { useIsFocused } from '@react-navigation/native';
import { useIntl } from 'react-intl';

import {
  Divider,
  GlassButtonCapsule,
  HeaderIconButton,
  Icon,
  IconButton,
  InteractiveIcon,
  NavBackButton,
  NavCloseButton,
  Page,
  SizableText,
  Skeleton,
  XStack,
  YStack,
  glassBarItem,
  useClipboard,
  useIsOverlayPage,
  useMedia,
  useSafeAreaInsets,
  useShare,
  useTabContainerWidth,
  useTabSceneWindow,
} from '@onekeyhq/components';
import { AccountSelectorTriggerHome } from '@onekeyhq/kit/src/components/AccountSelector';
import { TabPageHeader } from '@onekeyhq/kit/src/components/TabPageHeader';
import { FOLDABLE_IPHONE_TITLE_ITEM_WIDTH } from '@onekeyhq/kit/src/components/TabPageHeader/headerLayout';
import { Token } from '@onekeyhq/kit/src/components/Token';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useNetworkLogoUri } from '@onekeyhq/kit/src/hooks/useNetworkLogoUri';
import { formatMarketStockListingLines } from '@onekeyhq/kit/src/utils/marketStockListingLines';
import { getCopyableMarketTokenAddress } from '@onekeyhq/kit/src/views/Market/utils/marketContractAddress';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  ECopyFrom,
  EWatchlistFrom,
} from '@onekeyhq/shared/src/logger/scopes/dex';
import { isFoldableIPhone } from '@onekeyhq/shared/src/modules/DualScreenInfo/isFoldableIPhone';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalRoutes, ETabRoutes } from '@onekeyhq/shared/src/routes';
import type { IMarketTokenDetailRouteParams } from '@onekeyhq/shared/src/routes';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import type { IMarketTokenDetailPreview } from '@onekeyhq/shared/types/marketV2';

import {
  MarketStarV2,
  useStarV2Checked,
} from '../../../components/MarketStarV2';
import { TokenTagsPopover } from '../../../components/TokenTagsPopover';
import { getTokenAgeLabel } from '../../../MarketHomeV2/components/MarketTokenList/hooks/useMarketTokenColumns/tokenAgeLabel';
import { marketDetailFullscreenStore } from '../../../MarketTabLayout/marketTabLayoutState';
import { useMarketTwoColumn } from '../../../MarketTabLayout/MarketTwoColumnContext';
import {
  buildMarketFullUrlV2,
  buildMarketStockFullUrlV2,
} from '../../../marketUtils';
import { EModalMarketRoutes } from '../../../router/types';
import { useStockDetail } from '../../hooks/StockDetailContext';
import { useMarketDetailBackNavigation } from '../../hooks/useMarketDetailBackNavigation';
import { useMarketDetailHeaderDisplayData } from '../../hooks/useMarketDetailDisplayData';
import { useMarketDetailWatchlistIdentity } from '../../hooks/useMarketDetailWatchlistIdentity';
import { uniqueImageUris } from '../../utils/marketDetailPreview';
import { resolveMarketMobileDetailKind } from '../../utils/marketMobileDetailKind';
import { isMatchingMarketTokenIdentity } from '../../utils/marketTokenIdentity';
import { ShareButton } from '../TokenDetailHeader/ShareButton';
import { TokenLaunchpad } from '../TokenDetailHeader/TokenLaunchpad';

import { resolveMarketDetailHeaderIdentity } from './marketDetailHeaderIdentity';
import { TabPageHeaderContainer } from './TabPageHeaderContainer';

import type { NativeStackHeaderItem } from '@react-navigation/native-stack';

function getMobileSelectorDefaultCategory(listingIdentity: {
  stockId?: string;
  assetId?: string;
}): 'stocks' | 'top_coins' | 'trending' {
  if (listingIdentity.stockId) {
    return 'stocks';
  }
  if (listingIdentity.assetId) {
    return 'top_coins';
  }
  return 'trending';
}

// Holds the address line while a stock route resolves its token, so the
// title does not re-center when the address arrives.
function AddressLineSkeleton() {
  return <Skeleton.BodySm w={96} />;
}

export function MarketDetailHeader({
  showFavoriteButton = true,
  marketTokenCategory,
  pendingMarketAsset,
  routeTokenPreview,
}: {
  showFavoriteButton?: boolean;
  marketTokenCategory?: string;
  pendingMarketAsset?: IMarketTokenDetailRouteParams['pendingMarketAsset'];
  routeTokenPreview?: IMarketTokenDetailPreview;
}) {
  const media = useMedia();
  const intl = useIntl();
  const isFocused = useIsFocused();
  const { width: windowWidth, height: windowHeight } = useTabSceneWindow();
  // The navigation bar spans the page, not the window: an iPad modal or a
  // column is narrower than the window.
  const containerWidth = useTabContainerWidth();
  const {
    top: safeAreaTop,
    left: safeAreaLeft,
    right: safeAreaRight,
  } = useSafeAreaInsets();
  const { watchlistContractAddress, ...listingIdentity } =
    useMarketDetailWatchlistIdentity();
  const { stockId: listingStockId, assetId: listingAssetId } = listingIdentity;
  const { handleBackPress } = useMarketDetailBackNavigation();
  const navigation = useAppNavigation();
  const { isListShown, detailMotion } = useMarketTwoColumn();
  // A detail beside the market list can take the whole width. It is closed
  // there rather than gone back from.
  const canFullscreen = Boolean(detailMotion);
  const isDetailFullscreen = marketDetailFullscreenStore.useIsFullscreen();
  const LeaveButton = canFullscreen ? NavCloseButton : NavBackButton;
  const leaveLabel = intl.formatMessage({
    id: canFullscreen ? ETranslations.global_close : ETranslations.global_back,
  });
  // The width of the column beside the market list.
  const columnWidth = isListShown ? detailMotion?.besideListWidth : undefined;
  const headerBarWidth =
    columnWidth ??
    (typeof containerWidth === 'number' ? containerWidth : windowWidth);
  const fullscreenIcon = isDetailFullscreen
    ? 'CornersCollapseCustom'
    : 'CornersExpandCustom';
  const fullscreenLabel = intl.formatMessage({
    id: ETranslations.menu_toggle_full_screen,
  });
  const {
    tokenDetail,
    tokenDetailPreview,
    tokenAddress,
    networkId,
    isNative,
    isStockToken,
  } = useMarketDetailHeaderDisplayData();
  const { stockDetail, stockPreview, isStockRoute } = useStockDetail();
  const { copyText } = useClipboard();
  const isOverlayPage = useIsOverlayPage();
  const isInPageHeaderTarget =
    platformEnv.isNativeIOS26Plus &&
    !platformEnv.isNativeIOSPad &&
    !isFoldableIPhone() &&
    !isOverlayPage;
  const portraitHeaderGeometryRef = useRef<{
    width: number;
    top: number;
    left: number;
    right: number;
  } | null>(null);
  if (
    isInPageHeaderTarget &&
    isFocused &&
    media.md &&
    windowWidth <= windowHeight &&
    safeAreaTop > 0
  ) {
    portraitHeaderGeometryRef.current = {
      width: windowWidth,
      top: safeAreaTop,
      left: safeAreaLeft,
      right: safeAreaRight,
    };
  }
  const inPageHeaderGeometry = isInPageHeaderTarget
    ? portraitHeaderGeometryRef.current
    : null;
  const isCompactDetailLayout =
    !media.gtLg &&
    (platformEnv.isWeb || (!platformEnv.isNative && isStockRoute));
  // DApp mode hides the sidebar above md, so this header owns global navigation.
  const showDappHeaderAboveDetail =
    platformEnv.isWebDappMode && media.gtMd && isCompactDetailLayout;

  const networkLogoUri = useNetworkLogoUri({ networkId });
  const useListingStockHeader = Boolean(
    !pendingMarketAsset &&
    (platformEnv.isNative || isCompactDetailLayout) &&
    isStockToken,
  );
  const detailKind = resolveMarketMobileDetailKind({
    isStockToken: !pendingMarketAsset && isStockToken,
    marketTokenCategory,
  });
  let headerSubtitle: string | undefined;
  if (detailKind === 'stock') {
    headerSubtitle =
      stockDetail?.name || stockPreview?.name || tokenDetail?.stock?.subtitle;
  } else if (detailKind === 'topCoin') {
    headerSubtitle =
      pendingMarketAsset?.name ??
      pendingMarketAsset?.symbol ??
      tokenDetail?.name ??
      routeTokenPreview?.name;
  }
  const firstTradeTime =
    tokenDetail?.firstTradeTime ?? tokenDetailPreview?.firstTradeTime;
  const tokenAgeLabel =
    detailKind === 'trending' &&
    (typeof firstTradeTime === 'string' || typeof firstTradeTime === 'number')
      ? getTokenAgeLabel(intl, Number(firstTradeTime))
      : undefined;
  const headerNetworkLogoUri =
    useListingStockHeader || pendingMarketAsset ? undefined : networkLogoUri;

  const onPressTokenSelector = useCallback(() => {
    navigation.pushModal(EModalRoutes.MarketModal, {
      screen: EModalMarketRoutes.MobileTokenSelector,
      params: {
        showFavoriteButton,
        defaultCategory: getMobileSelectorDefaultCategory({
          stockId: listingStockId,
          assetId: listingAssetId,
        }),
      },
    });
  }, [listingAssetId, listingStockId, navigation, showFavoriteButton]);

  const isNativeToken = isNative || tokenDetail?.isNative;
  const copyableAddress = getCopyableMarketTokenAddress({
    address: tokenDetail?.address,
    isNative: isNativeToken,
    networkId,
  });
  const handleCopyAddress = useCallback(() => {
    if (!copyableAddress) {
      return;
    }
    copyText(copyableAddress);
    defaultLogger.dex.actions.dexCopyCA({
      copyFrom: ECopyFrom.Detail,
      copiedContent: copyableAddress,
    });
  }, [copyText, copyableAddress]);

  // Stabilize logoUrls to prevent re-renders from polling returning fresh array references
  const logoUrls = tokenDetail?.logoUrls;
  const logoUrlsCacheKey = useMemo(() => logoUrls?.join('|') ?? '', [logoUrls]);
  const stableLogoUrlsRef = useRef(logoUrls);
  const stableLogoUrlsKeyRef = useRef(logoUrlsCacheKey);
  if (stableLogoUrlsKeyRef.current !== logoUrlsCacheKey) {
    stableLogoUrlsRef.current = logoUrls;
    stableLogoUrlsKeyRef.current = logoUrlsCacheKey;
  }
  const stableLogoUrls = stableLogoUrlsRef.current;
  const matchingRouteTokenPreview =
    routeTokenPreview &&
    (!tokenDetail ||
      isMatchingMarketTokenIdentity(routeTokenPreview, {
        tokenAddress: tokenDetail.address ?? tokenAddress ?? '',
        networkId: tokenDetail.networkId ?? networkId ?? '',
        isNative: Boolean(tokenDetail.isNative ?? isNative),
      }))
      ? routeTokenPreview
      : undefined;
  const previewLogoUrl =
    pendingMarketAsset?.logoUrl ?? matchingRouteTokenPreview?.tokenImageUri;
  const previewLogoUrls = useMemo(
    () => (previewLogoUrl ? [previewLogoUrl] : undefined),
    [previewLogoUrl],
  );
  const mergedTokenLogoUrls = useMemo(() => {
    const merged = uniqueImageUris([
      ...(stableLogoUrls ?? []),
      tokenDetail?.logoUrl,
      ...(matchingRouteTokenPreview?.tokenImageUris ?? []),
      matchingRouteTokenPreview?.tokenImageUri,
    ]);
    if (merged.length === 0) {
      return undefined;
    }
    if (
      stableLogoUrls &&
      merged.length === stableLogoUrls.length &&
      merged.every((uri, index) => uri === stableLogoUrls[index])
    ) {
      return stableLogoUrls;
    }
    return merged;
  }, [
    matchingRouteTokenPreview?.tokenImageUri,
    matchingRouteTokenPreview?.tokenImageUris,
    stableLogoUrls,
    tokenDetail?.logoUrl,
  ]);
  const headerIdentity = resolveMarketDetailHeaderIdentity({
    isStockToken: useListingStockHeader,
    stockSymbol: stockDetail?.symbol || stockPreview?.symbol,
    stockLogoUrl: stockDetail?.logoUrl || stockPreview?.logoUrl,
    tokenSymbol:
      pendingMarketAsset?.symbol ??
      tokenDetail?.symbol ??
      matchingRouteTokenPreview?.symbol,
    tokenLogoUrl: pendingMarketAsset
      ? pendingMarketAsset.logoUrl
      : tokenDetail?.logoUrl || matchingRouteTokenPreview?.tokenImageUri,
    tokenLogoUrls: pendingMarketAsset ? previewLogoUrls : mergedTokenLogoUrls,
  });
  // A stock leads with the company name over the ticker, like the Stocks list.
  const stockTitleLines =
    detailKind === 'stock'
      ? formatMarketStockListingLines({
          name: headerSubtitle,
          ticker: headerIdentity.symbol,
        })
      : undefined;
  const headerTitle = stockTitleLines?.title ?? headerIdentity.symbol;
  if (stockTitleLines) headerSubtitle = stockTitleLines.subtitle;

  const customHeaderLeft = useMemo(
    () => (
      <XStack gap="$3" ai="center">
        <NavBackButton onPress={handleBackPress} />
        {platformEnv.isWeb || platformEnv.isExtensionUiExpandTab ? null : (
          <AccountSelectorTriggerHome num={0} />
        )}
      </XStack>
    ),
    [handleBackPress],
  );

  const customHeaderRight = useMemo(() => null, []);

  // Reserve the bar margins, back/action capsules, and the title's side gaps.
  // Custom bar items resist native compression, so constrain long identities
  // before UIKit lays out the left and right item groups.
  const isTitleInLeftItem = isFoldableIPhone();
  let nativeHeaderButtonsWidth = showFavoriteButton ? 100 : 44;
  if (canFullscreen) nativeHeaderButtonsWidth = showFavoriteButton ? 112 : 72;
  const nativeHeaderTitleMaxWidth = isTitleInLeftItem
    ? FOLDABLE_IPHONE_TITLE_ITEM_WIDTH
    : Math.max(
        0,
        (inPageHeaderGeometry?.width ?? headerBarWidth) -
          (inPageHeaderGeometry?.left ?? safeAreaLeft) -
          (inPageHeaderGeometry?.right ?? safeAreaRight) -
          40 -
          44 -
          nativeHeaderButtonsWidth -
          // A column has no room to spare beyond the bar's own spacing.
          (columnWidth ? 12 : 32),
      );

  const renderNativeHeaderTitle = useCallback(
    () => (
      <XStack
        testID="market-detail-native-header-title"
        ai="center"
        gap="$3"
        flexShrink={1}
        minWidth={0}
        // Android's custom row must fill the space between the back and action
        // buttons instead of distributing it around an iOS-sized title.
        {...(!platformEnv.isNative || platformEnv.isNativeAndroid
          ? { flex: 1 }
          : {
              width: nativeHeaderTitleMaxWidth,
              maxWidth: nativeHeaderTitleMaxWidth,
            })}
      >
        <Token
          size={platformEnv.isNativeIOS26Plus ? 'sm' : 'md'}
          tokenImageUri={headerIdentity.logoUrl}
          symbol={headerIdentity.symbol}
          tokenImageUris={headerIdentity.logoUrls}
          networkImageUri={headerNetworkLogoUri}
          fallbackIcon="CryptoCoinOutline"
        />
        <YStack flexShrink={1} minWidth={0}>
          <XStack
            ai="center"
            gap="$1.5"
            flexShrink={1}
            {...(!isOverlayPage && {
              onPress: onPressTokenSelector,
              hoverStyle: { opacity: 0.8 },
              pressStyle: { opacity: 0.6 },
              cursor: platformEnv.isNativeAndroid ? undefined : 'pointer',
            })}
          >
            <SizableText size="$headingLg" numberOfLines={1} flexShrink={1}>
              {headerTitle}
            </SizableText>
            {detailKind === 'trending' && tokenDetail?.communityRecognized ? (
              <TokenTagsPopover
                communityRecognized
                customTrigger={
                  <Icon
                    name="BadgeRecognizedSolid"
                    size="$4"
                    color="$iconSuccess"
                  />
                }
              />
            ) : null}
            {detailKind === 'trending' ? (
              <TokenLaunchpad launchpad={tokenDetail?.launchpad} iconOnly />
            ) : null}
            {!isOverlayPage ? (
              <Icon
                name="ChevronDownSmallOutline"
                size="$5"
                color="$iconSubdued"
              />
            ) : null}
          </XStack>

          {detailKind !== 'trending' ? (
            <SizableText
              testID="market-detail-native-header-subtitle"
              size="$bodySm"
              color="$textSubdued"
              numberOfLines={1}
            >
              {headerSubtitle || '--'}
            </SizableText>
          ) : null}
          {detailKind === 'trending' && (copyableAddress || !isNativeToken) ? (
            <XStack ai="center" gap="$1" minWidth={0}>
              {tokenAgeLabel ? (
                <>
                  <SizableText
                    testID="market-detail-native-header-age"
                    size="$bodySm"
                    color="$textSubdued"
                  >
                    {tokenAgeLabel}
                  </SizableText>
                  {copyableAddress ? (
                    <Divider
                      vertical
                      backgroundColor="$borderSubdued"
                      h="$3"
                      mx="$1"
                    />
                  ) : null}
                </>
              ) : null}
              {copyableAddress ? (
                <XStack ai="center" gap="$1" flexShrink={1} minWidth={0}>
                  <SizableText
                    size="$bodySm"
                    color="$textSubdued"
                    numberOfLines={1}
                    flexShrink={1}
                    cursor="pointer"
                    hoverStyle={{ opacity: 0.8 }}
                    pressStyle={{ opacity: 0.6 }}
                    onPress={handleCopyAddress}
                  >
                    {accountUtils.shortenAddress({
                      address: copyableAddress,
                      leadingLength: 6,
                      trailingLength: 4,
                    })}
                  </SizableText>
                  <InteractiveIcon
                    testID="market-icon"
                    icon="Copy3Outline"
                    size="$4"
                    onPress={handleCopyAddress}
                  />
                </XStack>
              ) : null}
              {!copyableAddress && !isNativeToken ? (
                <AddressLineSkeleton />
              ) : null}
            </XStack>
          ) : null}
        </YStack>
      </XStack>
    ),
    [
      headerIdentity.logoUrl,
      headerIdentity.logoUrls,
      headerIdentity.symbol,
      headerTitle,
      detailKind,
      headerSubtitle,
      tokenAgeLabel,
      tokenDetail?.communityRecognized,
      tokenDetail?.launchpad,
      copyableAddress,
      isNativeToken,
      headerNetworkLogoUri,
      isOverlayPage,
      onPressTokenSelector,
      handleCopyAddress,
      nativeHeaderTitleMaxWidth,
    ],
  );

  // The native bar buttons render OneKey SVG icon buttons (custom items)
  // driven by the parent's React state. MarketDetailHeader is rendered
  // inside MarketWatchListProviderMirrorV2 so useStarV2Checked has access to
  // the watchlist store; the checked flag + onPress are captured here and
  // passed into the bar-item elements as plain props, so those elements
  // don't consume the watchlist store directly and need no Mirror wrap.
  const { checked: starChecked, onPress: onStarPress } = useStarV2Checked({
    ...listingIdentity,
    chainId: networkId ?? '',
    contractAddress: watchlistContractAddress ?? tokenDetail?.address ?? '',
    from: EWatchlistFrom.Detail,
    tokenSymbol: headerIdentity.symbol,
    isNative,
  });

  const { shareText } = useShare();
  const shareAddress = isStockToken
    ? (tokenDetail?.address ?? '')
    : tokenAddress;
  const canShare = Boolean(
    !pendingMarketAsset &&
    (listingStockId ||
      (networkId && (isStockToken || isNative || shareAddress))),
  );

  const handleShareNative = useCallback(() => {
    if (listingStockId) {
      void shareText(buildMarketStockFullUrlV2({ stockId: listingStockId }));
      return;
    }
    if (!networkId || !canShare) return;
    const shortCode =
      networkUtils.getNetworkShortCode({ networkId }) || networkId;
    const url = buildMarketFullUrlV2({
      network: shortCode,
      address: shareAddress ?? '',
      isNative,
    });
    void shareText(url);
  }, [listingStockId, canShare, networkId, shareAddress, isNative, shareText]);

  const handleStarNative = useCallback(() => {
    void onStarPress();
  }, [onStarPress]);

  const buildNativeHeaderRightItems = useCallback(() => {
    const favoriteButton = showFavoriteButton ? (
      <HeaderIconButton
        icon={starChecked ? 'StarSolid' : 'StarOutline'}
        iconProps={starChecked ? { color: '$iconActive' } : undefined}
        onPress={handleStarNative}
      />
    ) : null;
    const shareButton = (
      <HeaderIconButton
        icon="ShareOutline"
        onPress={handleShareNative}
        disabled={!canShare}
      />
    );
    if (canFullscreen) {
      // Side by side in one item: the bar's gaps between separate items would
      // leave the name of a half-width page hardly any room.
      return [
        glassBarItem(
          <XStack alignItems="center">
            <HeaderIconButton
              testID="market-detail-pane-fullscreen"
              icon={fullscreenIcon}
              accessibilityLabel={fullscreenLabel}
              onPress={marketDetailFullscreenStore.toggleFullscreen}
            />
            {favoriteButton}
            {shareButton}
          </XStack>,
        ),
      ];
    }
    return [
      ...(favoriteButton ? [glassBarItem(favoriteButton)] : []),
      glassBarItem(shareButton),
    ];
  }, [
    canFullscreen,
    fullscreenIcon,
    fullscreenLabel,
    showFavoriteButton,
    starChecked,
    handleStarNative,
    handleShareNative,
    canShare,
  ]);

  // Drive the back button through useMarketDetailBackNavigation so the
  // detail-specific routing (Search → Discovery, single-route stacks
  // resetting to Market home, SwapPro return) keeps working under iOS 26's
  // native bar. Keep this as a native bar item so UIKit does not expose a
  // React custom-view frame during pop transitions.
  const buildNativeHeaderLeftItems = useCallback(
    (): NativeStackHeaderItem[] => [
      {
        type: 'button',
        label: leaveLabel,
        accessibilityLabel: leaveLabel,
        icon: {
          type: 'sfSymbol',
          name: canFullscreen ? 'xmark' : 'chevron.backward',
        },
        identifier: 'market-detail-back',
        onPress: handleBackPress,
      },
      ...(isTitleInLeftItem
        ? [
            {
              type: 'custom' as const,
              element: renderNativeHeaderTitle(),
              hidesSharedBackground: true,
            },
          ]
        : []),
    ],
    [
      canFullscreen,
      handleBackPress,
      isTitleInLeftItem,
      leaveLabel,
      renderNativeHeaderTitle,
    ],
  );

  if (inPageHeaderGeometry) {
    return (
      <>
        <Page.Header headerShown={false} />
        <XStack
          testID="market-detail-in-page-header"
          alignItems="center"
          width={inPageHeaderGeometry.width}
          px="$4"
          pt={inPageHeaderGeometry.top}
          pb={10}
          gap="$3"
        >
          <GlassButtonCapsule circular>
            <NavBackButton
              onPress={handleBackPress}
              borderWidth={0}
              hitSlop={4}
              accessibilityLabel={leaveLabel}
            />
          </GlassButtonCapsule>
          <XStack flex={1} minWidth={0}>
            {renderNativeHeaderTitle()}
          </XStack>
          <GlassButtonCapsule circular={!showFavoriteButton}>
            <XStack alignItems="center" gap="$4">
              {showFavoriteButton ? (
                <HeaderIconButton
                  icon={starChecked ? 'StarSolid' : 'StarOutline'}
                  iconProps={starChecked ? { color: '$iconActive' } : undefined}
                  onPress={handleStarNative}
                  borderWidth={0}
                  hitSlop={4}
                />
              ) : null}
              <HeaderIconButton
                icon="ShareOutline"
                onPress={handleShareNative}
                disabled={!canShare}
                borderWidth={0}
                hitSlop={4}
              />
            </XStack>
          </GlassButtonCapsule>
        </XStack>
      </>
    );
  }

  if (media.md && platformEnv.isNativeIOS26Plus) {
    // Explicit headerShown is required because this route can also be
    // reached as a modal where the parent stack defaults headerShown to
    // false; without it the bar wouldn't render and the page body would
    // sit under the status bar.
    return (
      <Page.Header
        headerShown
        // A fixed-width titleView avoids the initial intrinsic-size growth that
        // previously let long identities overlap the bar items. Keeping it in
        // the native title slot also avoids a custom left-item snapshot on pop.
        headerTitle={isTitleInLeftItem ? '' : renderNativeHeaderTitle}
        unstable_headerLeftItems={buildNativeHeaderLeftItems}
        unstable_headerRightItems={buildNativeHeaderRightItems}
      />
    );
  }

  const tabPageHeader = (
    <TabPageHeader
      sceneName={EAccountSelectorSceneName.home}
      tabRoute={ETabRoutes.Market}
      customHeaderLeftItems={customHeaderLeft}
      customHeaderRightItems={platformEnv.isNative ? customHeaderRight : null}
      hideSearch={!media.gtMd}
    />
  );

  return (
    <>
      {showDappHeaderAboveDetail ? tabPageHeader : null}
      {media.md || isCompactDetailLayout ? (
        <TabPageHeaderContainer
          hideNavigationHeader={!showDappHeaderAboveDetail}
        >
          <LeaveButton
            onPress={handleBackPress}
            accessibilityLabel={leaveLabel}
          />
          {platformEnv.isNativeIOS ? null : <XStack w="$3" flexShrink={0} />}

          {platformEnv.isNative || isCompactDetailLayout ? (
            renderNativeHeaderTitle()
          ) : (
            <XStack flex={1} ai="center" gap="$2">
              <Token
                size="md"
                tokenImageUri={headerIdentity.logoUrl}
                symbol={headerIdentity.symbol}
                tokenImageUris={headerIdentity.logoUrls}
                networkImageUri={headerNetworkLogoUri}
                fallbackIcon="CryptoCoinOutline"
              />
              <YStack>
                <XStack
                  alignItems="center"
                  gap="$2"
                  {...(!isOverlayPage && {
                    onPress: onPressTokenSelector,
                    hoverStyle: { opacity: 0.8 },
                    pressStyle: { opacity: 0.6 },
                    cursor: platformEnv.isNativeAndroid ? undefined : 'pointer',
                  })}
                >
                  <SizableText size="$headingLg" numberOfLines={1}>
                    {headerIdentity.symbol}
                  </SizableText>
                  {!isOverlayPage ? (
                    <Icon
                      name="ChevronDownSmallOutline"
                      size="$4"
                      color="$iconSubdued"
                    />
                  ) : null}
                </XStack>

                <XStack ai="center" gap="$1">
                  {tokenDetail?.communityRecognized ? (
                    <TokenTagsPopover
                      communityRecognized={tokenDetail.communityRecognized}
                      stock={tokenDetail.stock}
                      customTrigger={
                        <Icon
                          name="BadgeRecognizedSolid"
                          size="$4"
                          color="$iconSuccess"
                        />
                      }
                    />
                  ) : null}
                  {copyableAddress ? (
                    <XStack ai="center" gap="$1">
                      <SizableText
                        size="$bodySm"
                        color="$textSubdued"
                        numberOfLines={1}
                        cursor="pointer"
                        hoverStyle={{ opacity: 0.8 }}
                        pressStyle={{ opacity: 0.6 }}
                        onPress={handleCopyAddress}
                      >
                        {accountUtils.shortenAddress({
                          address: copyableAddress,
                          leadingLength: 6,
                          trailingLength: 4,
                        })}
                      </SizableText>
                      <InteractiveIcon
                        testID="market-icon"
                        icon="Copy3Outline"
                        size="$4"
                        onPress={handleCopyAddress}
                      />
                    </XStack>
                  ) : null}
                  {!copyableAddress && !isNativeToken ? (
                    <AddressLineSkeleton />
                  ) : null}
                </XStack>
              </YStack>
            </XStack>
          )}

          {networkId ||
          listingIdentity.assetId ||
          listingIdentity.stockId ||
          pendingMarketAsset ? (
            <XStack gap={isCompactDetailLayout ? '$6' : '$3'} ai="center">
              {canFullscreen ? (
                <IconButton
                  testID="market-detail-pane-fullscreen"
                  icon={fullscreenIcon}
                  variant="tertiary"
                  size="large"
                  accessibilityLabel={fullscreenLabel}
                  onPress={marketDetailFullscreenStore.toggleFullscreen}
                />
              ) : null}
              {showFavoriteButton ? (
                <MarketStarV2
                  {...listingIdentity}
                  chainId={networkId ?? ''}
                  contractAddress={
                    watchlistContractAddress ?? tokenDetail?.address ?? ''
                  }
                  size="large"
                  from={EWatchlistFrom.Detail}
                  tokenSymbol={headerIdentity.symbol}
                  isNative={isNative}
                />
              ) : null}
              {canShare && (
                <ShareButton
                  stockId={listingStockId}
                  networkId={networkId}
                  address={shareAddress ?? ''}
                  isNative={isNative}
                  useIconButton
                  size="large"
                />
              )}
              {pendingMarketAsset ? (
                <IconButton
                  testID="market-url-icon-btn"
                  icon="ShareOutline"
                  variant="tertiary"
                  size="large"
                  disabled
                />
              ) : null}
            </XStack>
          ) : null}
        </TabPageHeaderContainer>
      ) : (
        tabPageHeader
      )}
    </>
  );
}
