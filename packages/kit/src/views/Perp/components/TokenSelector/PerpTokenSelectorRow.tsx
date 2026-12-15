import {
  type PropsWithChildren,
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useMemo,
} from 'react';

import {
  Checkbox,
  DebugRenderTracker,
  IconButton,
  NumberSizeableText,
  SizableText,
  SkeletonContainer,
  XStack,
  YStack,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { TradingModeBadge } from '@onekeyhq/kit/src/components/TradingModeBadge';
import {
  LeverageBadge,
  PerpDexBadge,
  SubtitleText,
  getSubtitleTextSize,
} from '@onekeyhq/kit/src/views/Market/components/PerpsBadges';
import {
  usePerpTokenFavoritesPersistAtom,
  usePerpsFavoritesOrderPersistAtom,
  useSpotExternalMarketCapsAtom,
  useSpotTokenFavoritesPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { shouldProxyAtomUpdateFromUiToBg } from '@onekeyhq/kit-bg/src/states/jotai/utils/wrapAtomPro';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { markPerpsColdStartPerfOnce } from '@onekeyhq/shared/src/performance/perpsColdStartPerf';
import {
  NUMBER_FORMATTER,
  formatDisplayNumber,
  formatLocalizedNumberString,
} from '@onekeyhq/shared/src/utils/numberUtils';
import {
  reconcileTokenSelectorFavoritesOrder,
  updateTokenSelectorFavoriteCoins,
} from '@onekeyhq/shared/src/utils/perpsTokenSelectorFavorites';
import {
  formatSpotPairDisplayName,
  formatSpotPriceToValid,
  formatWithPrecision,
  getHyperliquidTokenImageUris,
  getHyperliquidTokenImageUrl,
  getSpotMarketCapValue,
  getSpotTokenDisplayName,
  getValidSpotPriceDecimals,
  parseDexCoin,
} from '@onekeyhq/shared/src/utils/perpsUtils';
import type { ISpotUniverse } from '@onekeyhq/shared/types/hyperliquid';

import { usePerpsAssetCtx } from '../../hooks/usePerpsAssetCtx';
import { useSpotAssetCtxByPair } from '../../hooks/useSpotAssetCtxByPair';
import { PerpTestIDs } from '../../testIDs';

type IDesktopRowLayout = 'perp' | 'spot' | 'mixed' | 'sidebar';

interface IPerpTokenSelectorRowProps {
  mockedToken: {
    index: number;
    dexIndex: number;
    assetId?: number;
    tokenName?: string;
    tokenMaxLeverage?: number;
    tokenSubtitle?: string;
    spotUniverse?: ISpotUniverse;
  };
  onPress: (name: string) => void;
  quickAddChecked?: boolean;
  isOnModal?: boolean;
  skipMarkRequired?: boolean;
  desktopLayout?: IDesktopRowLayout;
  isCurrentMarket?: boolean;
  isKeyboardSelected?: boolean;
  registerKeyboardRow?: (coin: string, node: unknown) => void;
}

interface ITokenSelectorRowContextValue {
  quickAddChecked?: boolean;
  isCurrentMarket?: boolean;
  isKeyboardSelected?: boolean;
  registerKeyboardRow?: (coin: string, node: unknown) => void;
  isSpot?: boolean;
  desktopLayout?: IDesktopRowLayout;
  // Spot favorite key — the HL pair id ("PURR/USDC", "@149"), distinct from
  // token.name (base name used for image/display lookups).
  pairCoin?: string;
  token: {
    name: string;
    displayName: string;
    dexLabel?: string;
    subtitle?: string;
    maxLeverage: number;
    assetId: number;
  };
  assetCtx: {
    markPrice: string;
    change24h: string;
    change24hPercent: number;
    fundingRate: string;
    marketCap?: string;
    volume24h: string;
    openInterest: string;
  };
  isLoading: boolean;
  onPress: () => void;
}

const TokenSelectorRowContext =
  createContext<ITokenSelectorRowContextValue | null>(null);

const DESKTOP_METRIC_TEXT_LINE_HEIGHT = 16;

export const TOKEN_SELECTOR_SIDEBAR_PADDING = { px: '$4' } as const;
export const TOKEN_SELECTOR_SIDEBAR_ROW_HEIGHT = 56;
export const TOKEN_SELECTOR_DESKTOP_ROW_HEIGHT = 48;

export const SPOT_TOKEN_SELECTOR_DESKTOP_COLUMN_LAYOUT = {
  asset: { flex: 2.2, minWidth: 220 },
  price: { flex: 1.1, minWidth: 110 },
  change24h: { flex: 1.5, minWidth: 150 },
  volume: { flex: 1.1, minWidth: 110 },
  marketCap: { flex: 1.2, minWidth: 120 },
} as const;

export const MIXED_TOKEN_SELECTOR_DESKTOP_COLUMN_LAYOUT = {
  asset: { flex: 2, minWidth: 180 },
  price: { flex: 1, minWidth: 100 },
  change24h: { flex: 1.25, minWidth: 130 },
  fundingRate: { flex: 1, minWidth: 100 },
  volume: { flex: 1, minWidth: 100 },
  openInterest: { flex: 1.1, minWidth: 110 },
  marketCap: { flex: 1.1, minWidth: 110 },
} as const;

function getFlexibleDesktopColumnLayout(desktopLayout?: IDesktopRowLayout) {
  return desktopLayout === 'mixed'
    ? MIXED_TOKEN_SELECTOR_DESKTOP_COLUMN_LAYOUT
    : SPOT_TOKEN_SELECTOR_DESKTOP_COLUMN_LAYOUT;
}

function useTokenSelectorRowContext() {
  const context = useContext(TokenSelectorRowContext);
  if (!context) {
    throw new OneKeyLocalError(
      'useTokenSelectorRowContext must be used within TokenSelectorRowProvider',
    );
  }
  return context;
}

function TokenSelectorRowProvider({
  children,
  value,
}: PropsWithChildren<{ value: ITokenSelectorRowContextValue }>) {
  return (
    <TokenSelectorRowContext.Provider value={value}>
      {children}
    </TokenSelectorRowContext.Provider>
  );
}

export const FavoriteButton = memo(
  ({
    coin,
    isMobile,
    iconSize,
    isSpot,
    isSidebar,
  }: {
    coin: string;
    isMobile?: boolean;
    iconSize?: string;
    isSpot?: boolean;
    isSidebar?: boolean;
  }) => {
    const [perpFavs, setPerpFavs] = usePerpTokenFavoritesPersistAtom();
    const [spotFavs, setSpotFavs] = useSpotTokenFavoritesPersistAtom();
    const [, setFavoritesOrder] = usePerpsFavoritesOrderPersistAtom();
    const isFavorite = isSpot
      ? spotFavs.favorites.includes(coin)
      : perpFavs.favorites.includes(coin);

    const handleToggle = useCallback(() => {
      const mode = isSpot ? 'spot' : 'perp';
      // Let the owner serialize taps while its updated favorites are in transit.
      if (shouldProxyAtomUpdateFromUiToBg()) {
        void backgroundApiProxy.serviceHyperliquid.updateTokenSelectorFavorite({
          mode,
          coin,
          action: 'toggle',
        });
        return;
      }
      const action = isFavorite ? 'remove' : 'add';
      const updateFavorites = (favorites: string[]) =>
        updateTokenSelectorFavoriteCoins({
          favorites,
          coin,
          action,
        }).favorites;

      if (isSpot) {
        setSpotFavs((prev) => ({
          ...prev,
          favorites: updateFavorites(prev.favorites),
        }));
      } else {
        setPerpFavs((prev) => ({
          ...prev,
          favorites: updateFavorites(prev.favorites),
        }));
      }

      const nextPerpFavorites = isSpot
        ? perpFavs.favorites
        : updateFavorites(perpFavs.favorites);
      const nextSpotFavorites = isSpot
        ? updateFavorites(spotFavs.favorites)
        : spotFavs.favorites;
      setFavoritesOrder((prev) => ({
        sequence: reconcileTokenSelectorFavoritesOrder({
          sequence: prev.sequence,
          perpFavorites: nextPerpFavorites,
          spotFavorites: nextSpotFavorites,
        }),
      }));

      void backgroundApiProxy.serviceHyperliquid.updateTokenSelectorFavorite({
        mode,
        coin,
        action,
      });
    }, [
      coin,
      isFavorite,
      isSpot,
      perpFavs.favorites,
      setFavoritesOrder,
      setPerpFavs,
      setSpotFavs,
      spotFavs.favorites,
    ]);

    return (
      <IconButton
        testID="perp-already-favorite-icon-btn"
        icon={isFavorite ? 'StarSolid' : 'StarOutline'}
        variant="tertiary"
        size="small"
        {...(isSidebar && {
          cursor: 'pointer',
          hoverStyle: { bg: '$transparent' },
          pressStyle: { bg: '$transparent' },
        })}
        iconProps={{
          color: isFavorite ? '$iconActive' : '$iconSubdued',
          size: iconSize ?? (isMobile ? '$5' : '$3'),
        }}
        onPress={handleToggle}
        stopPropagation
      />
    );
  },
);

FavoriteButton.displayName = 'FavoriteButton';

function TokenCompactVolume() {
  const { assetCtx, isLoading, desktopLayout } = useTokenSelectorRowContext();
  return (
    <SkeletonContainer isLoading={isLoading} width={80} height={16}>
      <NumberSizeableText
        size={getSubtitleTextSize(desktopLayout === 'sidebar')}
        alignSelf={desktopLayout === 'sidebar' ? 'flex-start' : undefined}
        color="$textSubdued"
        formatter="marketCap"
        formatterOptions={{ currency: '$' }}
      >
        {assetCtx.volume24h}
      </NumberSizeableText>
    </SkeletonContainer>
  );
}

const TokenCompactPrice = memo(() => {
  const { assetCtx, isLoading, isSpot, desktopLayout } =
    useTokenSelectorRowContext();

  const size = desktopLayout === 'sidebar' ? '$bodySmMedium' : '$bodyMdMedium';
  const content = useMemo(
    () => (
      <DebugRenderTracker
        position="bottom-right"
        name="TokenCompactPrice"
        offsetY={10}
      >
        <SkeletonContainer
          alignSelf="flex-end"
          isLoading={isLoading}
          width={100}
          height={16}
        >
          {isSpot ? (
            <SizableText size={size} color="$text" alignSelf="flex-end">
              {assetCtx.markPrice}
            </SizableText>
          ) : (
            <NumberSizeableText
              formatter="price"
              size={size}
              color="$text"
              alignSelf="flex-end"
            >
              {assetCtx.markPrice}
            </NumberSizeableText>
          )}
        </SkeletonContainer>
      </DebugRenderTracker>
    ),
    [assetCtx.markPrice, isLoading, isSpot, size],
  );
  return content;
});

TokenCompactPrice.displayName = 'TokenCompactPrice';

const TokenCompactChange = memo(() => {
  const { assetCtx, isLoading, desktopLayout } = useTokenSelectorRowContext();

  const content = useMemo(
    () => (
      <DebugRenderTracker
        position="bottom-right"
        name="TokenCompactChange"
        offsetY={10}
      >
        <SkeletonContainer
          alignSelf="flex-end"
          isLoading={isLoading}
          width={80}
          height={16}
        >
          <NumberSizeableText
            size={getSubtitleTextSize(desktopLayout === 'sidebar')}
            alignSelf="flex-end"
            color={assetCtx.change24hPercent > 0 ? '$green11' : '$red11'}
            formatter="priceChange"
            formatterOptions={{ showPlusMinusSigns: true }}
          >
            {assetCtx.change24hPercent.toString()}
          </NumberSizeableText>
        </SkeletonContainer>
      </DebugRenderTracker>
    ),
    [assetCtx.change24hPercent, isLoading, desktopLayout],
  );
  return content;
});

TokenCompactChange.displayName = 'TokenCompactChange';

// Desktop cell components
const TokenInfoCellDesktop = memo(() => {
  const { token, isSpot, pairCoin, desktopLayout } =
    useTokenSelectorRowContext();
  const useFlexibleLayout = isSpot || desktopLayout === 'mixed';
  const columnLayout = getFlexibleDesktopColumnLayout(desktopLayout);

  const content = useMemo(
    () => (
      <DebugRenderTracker
        position="bottom-right"
        name="TokenInfoCellDesktop"
        offsetY={10}
      >
        <XStack
          width={useFlexibleLayout ? undefined : 180}
          flex={useFlexibleLayout ? columnLayout.asset.flex : undefined}
          flexBasis={useFlexibleLayout ? 0 : undefined}
          minWidth={0}
          flexShrink={1}
          justifyContent="flex-start"
          gap="$1.5"
          alignItems="center"
        >
          <FavoriteButton coin={pairCoin ?? token.name} isSpot={isSpot} />
          <XStack
            gap="$1.5"
            alignItems="center"
            overflow="hidden"
            pr="$1"
            flex={1}
            minWidth={0}
          >
            <Token
              size="sm"
              borderRadius="$full"
              {...(isSpot
                ? {
                    tokenImageUri: getHyperliquidTokenImageUrl(token.name),
                  }
                : {
                    tokenImageUris: getHyperliquidTokenImageUris(token.name),
                  })}
              symbol={token.displayName}
              fallbackIcon="CryptoCoinOutline"
            />
            <YStack flex={1} minWidth={0}>
              <XStack gap="$1" alignItems="center" minWidth={0}>
                <SizableText
                  size="$bodySmMedium"
                  numberOfLines={1}
                  flexShrink={1}
                >
                  {token.displayName}
                </SizableText>
                {isSpot ? (
                  <TradingModeBadge
                    isSpot
                    px="$1.5"
                    bg="$bgStrong"
                    color="$textSubdued"
                  />
                ) : null}
                {!isSpot && token.maxLeverage > 0 ? (
                  <LeverageBadge leverage={token.maxLeverage} />
                ) : null}
                {!isSpot ? (
                  <PerpDexBadge
                    dexLabel={token.dexLabel}
                    testID={PerpTestIDs.TokenSelectorDexBadge(token.name)}
                  />
                ) : null}
              </XStack>
              {token.subtitle ? (
                <SubtitleText subtitle={token.subtitle} maxWidth={120} />
              ) : null}
            </YStack>
          </XStack>
        </XStack>
      </DebugRenderTracker>
    ),
    [
      token.displayName,
      token.subtitle,
      token.dexLabel,
      token.maxLeverage,
      token.name,
      isSpot,
      pairCoin,
      useFlexibleLayout,
      columnLayout.asset.flex,
    ],
  );
  return content;
});

TokenInfoCellDesktop.displayName = 'TokenInfoCellDesktop';

const TokenPriceCellDesktop = memo(() => {
  const { assetCtx, isLoading, isSpot, desktopLayout } =
    useTokenSelectorRowContext();
  const useFlexibleLayout = isSpot || desktopLayout === 'mixed';
  const columnLayout = getFlexibleDesktopColumnLayout(desktopLayout);

  const content = useMemo(
    () => (
      <DebugRenderTracker
        position="bottom-right"
        name="TokenPriceCellDesktop"
        offsetY={10}
      >
        <XStack
          width={useFlexibleLayout ? undefined : 110}
          flex={useFlexibleLayout ? columnLayout.price.flex : undefined}
          flexBasis={useFlexibleLayout ? 0 : undefined}
          minWidth={0}
          flexShrink={1}
          justifyContent="flex-start"
          alignItems="center"
        >
          <SkeletonContainer isLoading={isLoading} width="80%" height={16}>
            {isSpot ? (
              <SizableText
                size="$bodySmMedium"
                color="$text"
                lineHeight={DESKTOP_METRIC_TEXT_LINE_HEIGHT}
              >
                {assetCtx.markPrice}
              </SizableText>
            ) : (
              <NumberSizeableText
                formatter="price"
                size="$bodySmMedium"
                color="$text"
                lineHeight={DESKTOP_METRIC_TEXT_LINE_HEIGHT}
              >
                {assetCtx.markPrice}
              </NumberSizeableText>
            )}
          </SkeletonContainer>
        </XStack>
      </DebugRenderTracker>
    ),
    [
      assetCtx.markPrice,
      isLoading,
      isSpot,
      useFlexibleLayout,
      columnLayout.price.flex,
    ],
  );
  return content;
});

TokenPriceCellDesktop.displayName = 'TokenPriceCellDesktop';

const Token24hChangeCellDesktop = memo(() => {
  const { assetCtx, isLoading, isSpot, desktopLayout } =
    useTokenSelectorRowContext();
  const useFlexibleLayout = isSpot || desktopLayout === 'mixed';
  const columnLayout = getFlexibleDesktopColumnLayout(desktopLayout);

  const content = useMemo(
    () => (
      <DebugRenderTracker
        position="bottom-right"
        name="Token24hChangeCellDesktop"
        offsetY={10}
      >
        <XStack
          width={useFlexibleLayout ? undefined : 150}
          flex={useFlexibleLayout ? columnLayout.change24h.flex : undefined}
          flexBasis={useFlexibleLayout ? 0 : undefined}
          minWidth={0}
          flexShrink={1}
          justifyContent="flex-start"
          alignItems="center"
        >
          <SkeletonContainer isLoading={isLoading} width="80%" height={16}>
            <SizableText
              size="$bodySm"
              color={assetCtx.change24hPercent > 0 ? '$green11' : '$red11'}
              lineHeight={DESKTOP_METRIC_TEXT_LINE_HEIGHT}
            >
              <SizableText
                size="$bodySm"
                color={assetCtx.change24hPercent > 0 ? '$green11' : '$red11'}
                lineHeight={DESKTOP_METRIC_TEXT_LINE_HEIGHT}
              >
                {assetCtx.change24h}
              </SizableText>{' '}
              /{' '}
              <NumberSizeableText
                size="$bodySm"
                color={assetCtx.change24hPercent > 0 ? '$green11' : '$red11'}
                formatter="priceChange"
                formatterOptions={{ showPlusMinusSigns: true }}
                lineHeight={DESKTOP_METRIC_TEXT_LINE_HEIGHT}
              >
                {assetCtx.change24hPercent.toString()}
              </NumberSizeableText>
            </SizableText>
          </SkeletonContainer>
        </XStack>
      </DebugRenderTracker>
    ),
    [
      assetCtx.change24h,
      assetCtx.change24hPercent,
      isLoading,
      useFlexibleLayout,
      columnLayout.change24h.flex,
    ],
  );
  return content;
});

Token24hChangeCellDesktop.displayName = 'Token24hChangeCellDesktop';

const TokenFundingCellDesktop = memo(() => {
  const { assetCtx, isLoading, isSpot, desktopLayout } =
    useTokenSelectorRowContext();
  const useFlexibleLayout = desktopLayout === 'mixed';
  const mixedColumnLayout = MIXED_TOKEN_SELECTOR_DESKTOP_COLUMN_LAYOUT;

  const content = useMemo(
    () => (
      <DebugRenderTracker
        position="bottom-right"
        name="TokenFundingCellDesktop"
        offsetY={10}
      >
        <XStack
          width={useFlexibleLayout ? undefined : 110}
          flex={
            useFlexibleLayout ? mixedColumnLayout.fundingRate.flex : undefined
          }
          flexBasis={useFlexibleLayout ? 0 : undefined}
          minWidth={0}
          flexShrink={1}
          justifyContent="flex-start"
          alignItems="center"
        >
          <SkeletonContainer
            isLoading={!isSpot ? isLoading : false}
            width="80%"
            height={16}
          >
            <SizableText
              size="$bodySm"
              color="$text"
              lineHeight={DESKTOP_METRIC_TEXT_LINE_HEIGHT}
            >
              {isSpot
                ? '-'
                : `${(Number(assetCtx.fundingRate) * 100).toFixed(4)}%`}
            </SizableText>
          </SkeletonContainer>
        </XStack>
      </DebugRenderTracker>
    ),
    [
      assetCtx.fundingRate,
      isLoading,
      isSpot,
      useFlexibleLayout,
      mixedColumnLayout.fundingRate.flex,
    ],
  );
  return content;
});

TokenFundingCellDesktop.displayName = 'TokenFundingCellDesktop';

const TokenVolumeCellDesktop = memo(() => {
  const { assetCtx, isLoading, isSpot, desktopLayout } =
    useTokenSelectorRowContext();
  const useFlexibleLayout = isSpot || desktopLayout === 'mixed';
  const columnLayout = getFlexibleDesktopColumnLayout(desktopLayout);

  const content = useMemo(
    () => (
      <DebugRenderTracker
        position="bottom-right"
        name="TokenVolumeCellDesktop"
        offsetY={10}
      >
        <XStack
          width={useFlexibleLayout ? undefined : 110}
          flex={useFlexibleLayout ? columnLayout.volume.flex : undefined}
          flexBasis={useFlexibleLayout ? 0 : undefined}
          minWidth={0}
          flexShrink={1}
          justifyContent="flex-start"
          alignItems="center"
        >
          <SkeletonContainer isLoading={isLoading} width="80%" height={16}>
            <SizableText
              size="$bodySm"
              color="$text"
              lineHeight={DESKTOP_METRIC_TEXT_LINE_HEIGHT}
            >
              $
              {formatDisplayNumber(
                NUMBER_FORMATTER.marketCap(assetCtx.volume24h),
              )}
            </SizableText>
          </SkeletonContainer>
        </XStack>
      </DebugRenderTracker>
    ),
    [
      assetCtx.volume24h,
      isLoading,
      useFlexibleLayout,
      columnLayout.volume.flex,
    ],
  );
  return content;
});

TokenVolumeCellDesktop.displayName = 'TokenVolumeCellDesktop';

const TokenMarketCapCellDesktop = memo(() => {
  const { assetCtx, isLoading, isSpot, desktopLayout } =
    useTokenSelectorRowContext();
  const useFlexibleLayout = isSpot || desktopLayout === 'mixed';
  const columnLayout = getFlexibleDesktopColumnLayout(desktopLayout);

  const content = useMemo(
    () => (
      <XStack
        width={useFlexibleLayout ? undefined : 120}
        flex={useFlexibleLayout ? columnLayout.marketCap.flex : undefined}
        flexBasis={useFlexibleLayout ? 0 : undefined}
        minWidth={0}
        flexShrink={1}
        justifyContent="flex-start"
        alignItems="center"
      >
        <SkeletonContainer
          isLoading={isSpot ? isLoading : false}
          width="80%"
          height={16}
        >
          <SizableText
            size="$bodySm"
            color="$text"
            lineHeight={DESKTOP_METRIC_TEXT_LINE_HEIGHT}
          >
            {assetCtx.marketCap ?? '-'}
          </SizableText>
        </SkeletonContainer>
      </XStack>
    ),
    [
      assetCtx.marketCap,
      isLoading,
      isSpot,
      useFlexibleLayout,
      columnLayout.marketCap.flex,
    ],
  );
  return content;
});

TokenMarketCapCellDesktop.displayName = 'TokenMarketCapCellDesktop';

const TokenOpenInterestCellDesktop = memo(() => {
  const { assetCtx, isLoading, isSpot, desktopLayout } =
    useTokenSelectorRowContext();
  const useFlexibleLayout = desktopLayout === 'mixed';
  const mixedColumnLayout = MIXED_TOKEN_SELECTOR_DESKTOP_COLUMN_LAYOUT;

  const openInterestDisplay = useMemo(() => {
    const formatted = formatDisplayNumber(
      NUMBER_FORMATTER.marketCap(
        (Number(assetCtx.openInterest) * Number(assetCtx.markPrice)).toString(),
      ),
    );
    return typeof formatted === 'string' ? `$${formatted}` : '-';
  }, [assetCtx.openInterest, assetCtx.markPrice]);

  const content = useMemo(
    () => (
      <DebugRenderTracker
        position="bottom-right"
        name="TokenOpenInterestCellDesktop"
        offsetY={10}
      >
        <XStack
          width={useFlexibleLayout ? undefined : 120}
          flex={
            useFlexibleLayout ? mixedColumnLayout.openInterest.flex : undefined
          }
          flexBasis={useFlexibleLayout ? 0 : undefined}
          minWidth={0}
          flexShrink={1}
          justifyContent="flex-start"
          alignItems="center"
        >
          <SkeletonContainer
            isLoading={!isSpot ? isLoading : false}
            width="80%"
            height={16}
          >
            <SizableText
              size="$bodySm"
              color="$text"
              lineHeight={DESKTOP_METRIC_TEXT_LINE_HEIGHT}
            >
              {isSpot ? '-' : openInterestDisplay}
            </SizableText>
          </SkeletonContainer>
        </XStack>
      </DebugRenderTracker>
    ),
    [
      openInterestDisplay,
      isLoading,
      isSpot,
      useFlexibleLayout,
      mixedColumnLayout.openInterest.flex,
    ],
  );
  return content;
});

TokenOpenInterestCellDesktop.displayName = 'TokenOpenInterestCellDesktop';

// Compact cells shared by the mobile selector and desktop sidebar.
const TokenCompactImage = memo(() => {
  const { token, isSpot, pairCoin, desktopLayout, quickAddChecked } =
    useTokenSelectorRowContext();

  const isSidebar = desktopLayout === 'sidebar';
  const content = useMemo(
    () => (
      <DebugRenderTracker
        position="bottom-right"
        name="TokenCompactImage"
        offsetY={10}
      >
        <XStack gap="$2" alignItems="center">
          {quickAddChecked === undefined ? (
            <FavoriteButton
              coin={pairCoin ?? token.name}
              iconSize={isSidebar ? '$4' : '$5'}
              isSpot={isSpot}
              isSidebar={isSidebar}
            />
          ) : null}
          <Token
            size={isSidebar ? 'md' : 'lg'}
            borderRadius="$full"
            {...(isSpot
              ? {
                  tokenImageUri: getHyperliquidTokenImageUrl(token.name),
                }
              : {
                  tokenImageUris: getHyperliquidTokenImageUris(token.name),
                })}
            symbol={token.displayName}
            fallbackIcon="CryptoCoinOutline"
          />
        </XStack>
      </DebugRenderTracker>
    ),
    [
      token.name,
      token.displayName,
      isSpot,
      pairCoin,
      isSidebar,
      quickAddChecked,
    ],
  );
  return content;
});

TokenCompactImage.displayName = 'TokenCompactImage';

const TokenCompactName = memo(() => {
  const { token, isSpot, desktopLayout } = useTokenSelectorRowContext();

  const isSidebar = desktopLayout === 'sidebar';
  const content = useMemo(
    () => (
      <DebugRenderTracker
        position="bottom-right"
        name="TokenCompactName"
        offsetY={10}
      >
        <YStack minWidth={0}>
          <XStack gap="$1.5" alignItems="center">
            <SizableText
              size={isSidebar ? '$bodySmMedium' : '$bodyMdMedium'}
              numberOfLines={1}
              flexShrink={1}
            >
              {token.displayName}
            </SizableText>

            <XStack gap="$1">
              {isSpot ? (
                <TradingModeBadge isSpot px="$1.5" bg="$bgStrong" />
              ) : null}
              {!isSpot && token.maxLeverage > 0 ? (
                <LeverageBadge
                  leverage={token.maxLeverage}
                  compact={isSidebar}
                  textSize={isSidebar ? 9 : undefined}
                />
              ) : null}
              {!isSpot ? (
                <PerpDexBadge
                  compact={isSidebar}
                  dexLabel={token.dexLabel}
                  testID={PerpTestIDs.TokenSelectorDexBadge(token.name)}
                />
              ) : null}
            </XStack>
          </XStack>
        </YStack>
      </DebugRenderTracker>
    ),
    [
      token.dexLabel,
      token.displayName,
      token.maxLeverage,
      token.name,
      isSpot,
      isSidebar,
    ],
  );
  return content;
});

TokenCompactName.displayName = 'TokenCompactName';

const TokenCompactSubtitle = memo(() => {
  const { token } = useTokenSelectorRowContext();

  const content = useMemo(
    () => (
      <DebugRenderTracker
        position="bottom-right"
        name="TokenCompactSubtitle"
        offsetY={10}
      >
        <XStack gap="$1" alignItems="center" minWidth={0}>
          {token.subtitle ? (
            <SubtitleText subtitle={token.subtitle} maxWidth={120} />
          ) : null}
          <TokenCompactVolume />
        </XStack>
      </DebugRenderTracker>
    ),
    [token.subtitle],
  );
  return content;
});

TokenCompactSubtitle.displayName = 'TokenCompactSubtitle';

function TokenSelectorCompactCells() {
  const { desktopLayout, quickAddChecked, token } =
    useTokenSelectorRowContext();
  const isSidebar = desktopLayout === 'sidebar';
  return (
    <>
      <TokenCompactImage />
      <YStack flex={1} minWidth={0} gap={isSidebar ? '$0.5' : '$1'}>
        <TokenCompactName />
        {isSidebar ? <TokenCompactVolume /> : <TokenCompactSubtitle />}
      </YStack>
      <YStack alignItems="flex-end" gap={isSidebar ? '$0.5' : '$1'}>
        <TokenCompactPrice />
        <TokenCompactChange />
      </YStack>
      {quickAddChecked !== undefined ? (
        <Checkbox
          testID={PerpTestIDs.TokenSelectorQuickAddCheckbox(token.name)}
          value={quickAddChecked}
          width="$4"
          height="$4"
          containerProps={{
            p: 0,
            ml: '$2',
            flexShrink: 0,
            alignItems: 'center',
            pointerEvents: 'none',
          }}
        />
      ) : null}
    </>
  );
}

const TokenSelectorRowDesktop = memo(() => {
  const {
    onPress,
    isSpot,
    desktopLayout,
    token,
    pairCoin,
    isCurrentMarket,
    quickAddChecked,
    isKeyboardSelected,
    registerKeyboardRow,
  } = useTokenSelectorRowContext();
  const isSidebar = desktopLayout === 'sidebar';
  const setRowRef = useCallback(
    (node: unknown) => {
      registerKeyboardRow?.(pairCoin ?? token.name, node);
    },
    [pairCoin, registerKeyboardRow, token.name],
  );

  const content = useMemo(
    () => (
      <DebugRenderTracker
        position="left-center"
        offsetX={10}
        name="TokenSelectorRowDesktop"
      >
        <XStack
          ref={setRowRef}
          onPress={onPress}
          testID={PerpTestIDs.TokenSelectorRow(token.name)}
          borderRadius="$0"
          justifyContent="flex-start"
          width="100%"
          hoverStyle={
            !isCurrentMarket && isKeyboardSelected === undefined
              ? { bg: '$bgHover' }
              : undefined
          }
          bg={isCurrentMarket || isKeyboardSelected ? '$bgHover' : undefined}
          {...(quickAddChecked !== undefined
            ? {
                render: <button type="button" aria-label={token.displayName} />,
                borderWidth: 0,
                bg: '$transparent',
                textAlign: 'left',
                role: 'checkbox',
                'aria-checked': quickAddChecked,
                focusVisibleStyle: {
                  outlineColor: '$focusRing',
                  outlineStyle: 'solid',
                  outlineWidth: 2,
                  outlineOffset: -2,
                },
              }
            : {
                accessibilityState: isSidebar
                  ? { selected: isCurrentMarket }
                  : undefined,
              })}
          {...(isSidebar ? TOKEN_SELECTOR_SIDEBAR_PADDING : { px: '$4' })}
          py={isSidebar ? '$1' : '$3'}
          gap={isSidebar ? '$2' : undefined}
          alignItems={isSidebar ? 'center' : undefined}
          minHeight={
            isSidebar
              ? TOKEN_SELECTOR_SIDEBAR_ROW_HEIGHT
              : TOKEN_SELECTOR_DESKTOP_ROW_HEIGHT
          }
          flex={1}
          cursor="default"
        >
          {isSidebar ? (
            <TokenSelectorCompactCells />
          ) : (
            <>
              <TokenInfoCellDesktop />
              <TokenPriceCellDesktop />
              <Token24hChangeCellDesktop />
              {desktopLayout === 'mixed' ? (
                <>
                  <TokenFundingCellDesktop />
                  <TokenVolumeCellDesktop />
                  <TokenOpenInterestCellDesktop />
                  <TokenMarketCapCellDesktop />
                </>
              ) : null}
              {!isSpot && desktopLayout !== 'mixed' ? (
                <>
                  <TokenFundingCellDesktop />
                  <TokenVolumeCellDesktop />
                  <TokenOpenInterestCellDesktop />
                </>
              ) : null}
              {isSpot && desktopLayout !== 'mixed' ? (
                <>
                  <TokenVolumeCellDesktop />
                  <TokenMarketCapCellDesktop />
                </>
              ) : null}
            </>
          )}
        </XStack>
      </DebugRenderTracker>
    ),
    [
      onPress,
      isSpot,
      isSidebar,
      desktopLayout,
      token.name,
      token.displayName,
      isCurrentMarket,
      quickAddChecked,
      isKeyboardSelected,
      setRowRef,
    ],
  );
  return content;
});

TokenSelectorRowDesktop.displayName = 'TokenSelectorRowDesktop';

const TokenSelectorRowMobile = memo(() => {
  const { onPress, token } = useTokenSelectorRowContext();

  const content = useMemo(
    () => (
      <DebugRenderTracker
        position="left-center"
        offsetX={10}
        name="TokenSelectorRowMobile"
      >
        <XStack
          px="$5"
          py="$2.5"
          flex={1}
          justifyContent="space-between"
          alignItems="center"
          onPress={onPress}
          testID={PerpTestIDs.TokenSelectorRow(token.name)}
          pressStyle={{
            bg: '$bgHover',
          }}
          gap="$2.5"
          cursor="default"
        >
          <TokenSelectorCompactCells />
        </XStack>
      </DebugRenderTracker>
    ),
    [onPress, token.name],
  );
  return content;
});

TokenSelectorRowMobile.displayName = 'TokenSelectorRowMobile';

const SpotTokenSelectorRowInner = memo(
  ({
    spotUniverse,
    onPress,
    isOnModal,
    desktopLayout,
    isCurrentMarket,
    isKeyboardSelected,
    registerKeyboardRow,
  }: {
    spotUniverse: ISpotUniverse;
    onPress: (name: string) => void;
    isOnModal?: boolean;
    desktopLayout?: IDesktopRowLayout;
    isCurrentMarket?: boolean;
    isKeyboardSelected?: boolean;
    registerKeyboardRow?: (coin: string, node: unknown) => void;
  }) => {
    // Use pair name (@107 or PURR/USDC) as key — matches universe.name
    const ctx = useSpotAssetCtxByPair(spotUniverse.name);
    const [spotMarketCaps] = useSpotExternalMarketCapsAtom();
    const markPx = ctx?.markPx || '0';
    const prevDayPx = Number(ctx?.prevDayPx || 0);
    const markPxNum = Number(markPx);
    const priceDecimals = getValidSpotPriceDecimals(
      markPx,
      spotUniverse.baseSzDecimals ?? 2,
    );
    const change24hPercent =
      prevDayPx > 0 ? ((markPxNum - prevDayPx) / prevDayPx) * 100 : 0;
    const change24h =
      prevDayPx > 0
        ? formatWithPrecision(markPxNum - prevDayPx, priceDecimals)
        : '0';
    const displayMarkPrice = formatSpotPriceToValid(
      markPx,
      spotUniverse.baseSzDecimals ?? 2,
    );
    const localizedDisplayMarkPrice =
      formatLocalizedNumberString(displayMarkPrice);

    const handlePress = useMemo(
      () => () => onPress(spotUniverse.name),
      [onPress, spotUniverse.name],
    );
    const marketCapDisplay = useMemo(() => {
      if (markPxNum <= 0) {
        return undefined;
      }
      const marketCap = getSpotMarketCapValue(
        {
          markPx,
          circulatingSupply: ctx?.circulatingSupply,
        },
        spotUniverse.baseName,
        spotMarketCaps,
      );
      if (!marketCap) {
        return undefined;
      }
      const formatted = formatDisplayNumber(
        NUMBER_FORMATTER.marketCap(marketCap),
      );
      if (typeof formatted !== 'string' || formatted.length === 0) {
        return undefined;
      }
      return `$${formatted}`;
    }, [
      ctx?.circulatingSupply,
      markPx,
      markPxNum,
      spotMarketCaps,
      spotUniverse.baseName,
    ]);

    const contextValue: ITokenSelectorRowContextValue = useMemo(
      () => ({
        isSpot: true,
        desktopLayout,
        isCurrentMarket,
        isKeyboardSelected,
        registerKeyboardRow,
        pairCoin: spotUniverse.name,
        token: {
          name: getSpotTokenDisplayName(spotUniverse.baseName),
          displayName: formatSpotPairDisplayName(
            spotUniverse.baseName,
            spotUniverse.quoteName,
          ),
          maxLeverage: 0,
          assetId: spotUniverse.assetId,
        },
        assetCtx: {
          markPrice: localizedDisplayMarkPrice,
          change24h,
          change24hPercent,
          fundingRate: '0',
          volume24h: ctx?.dayNtlVlm || '0',
          openInterest: '0',
          marketCap: marketCapDisplay,
        },
        isLoading: !ctx,
        onPress: handlePress,
      }),
      [
        spotUniverse,
        localizedDisplayMarkPrice,
        change24h,
        change24hPercent,
        ctx,
        marketCapDisplay,
        handlePress,
        desktopLayout,
        isCurrentMarket,
        isKeyboardSelected,
        registerKeyboardRow,
      ],
    );

    return (
      <TokenSelectorRowProvider value={contextValue}>
        {isOnModal ? <TokenSelectorRowMobile /> : <TokenSelectorRowDesktop />}
      </TokenSelectorRowProvider>
    );
  },
);
SpotTokenSelectorRowInner.displayName = 'SpotTokenSelectorRowInner';

const PerpTokenSelectorRowPerps = memo(
  ({
    mockedToken,
    onPress,
    isOnModal,
    skipMarkRequired,
    quickAddChecked,
    desktopLayout,
    isCurrentMarket,
    isKeyboardSelected,
    registerKeyboardRow,
  }: IPerpTokenSelectorRowProps) => {
    // Static token data is pre-computed in the parent list and passed via mockedToken.
    const tokenName = mockedToken.tokenName ?? '';
    const tokenAssetId = mockedToken.assetId ?? -1;
    const tokenMaxLeverage = mockedToken.tokenMaxLeverage ?? 0;

    const { assetCtx, isLoading } = usePerpsAssetCtx({
      assetId: tokenAssetId,
      dexIndex: mockedToken.dexIndex,
      skipMarkRequired,
    });

    const handlePress = useMemo(
      () => () => {
        onPress(tokenName);
      },
      [onPress, tokenName],
    );

    const parsed = useMemo(() => parseDexCoin(tokenName), [tokenName]);
    const subtitle = mockedToken.tokenSubtitle;

    const contextValue: ITokenSelectorRowContextValue = useMemo(
      () => ({
        desktopLayout,
        quickAddChecked,
        isCurrentMarket,
        isKeyboardSelected,
        registerKeyboardRow,
        token: {
          name: tokenName,
          displayName: parsed.displayName,
          dexLabel: parsed.dexLabel,
          subtitle,
          maxLeverage: tokenMaxLeverage,
          assetId: tokenAssetId,
        },
        assetCtx: {
          markPrice: assetCtx?.markPrice ?? '0',
          change24h: assetCtx?.change24h ?? '0',
          change24hPercent: assetCtx?.change24hPercent ?? 0,
          fundingRate: assetCtx?.fundingRate ?? '0',
          volume24h: assetCtx?.volume24h ?? '0',
          openInterest: assetCtx?.openInterest ?? '0',
        },
        isLoading,
        onPress: handlePress,
      }),
      [
        tokenName,
        tokenMaxLeverage,
        tokenAssetId,
        parsed.displayName,
        parsed.dexLabel,
        subtitle,
        assetCtx,
        isLoading,
        handlePress,
        desktopLayout,
        quickAddChecked,
        isCurrentMarket,
        isKeyboardSelected,
        registerKeyboardRow,
      ],
    );

    useEffect(() => {
      if (!isLoading && assetCtx?.markPrice && assetCtx.markPrice !== '0') {
        markPerpsColdStartPerfOnce('ui_token_selector_perp_row_ready', {
          tokenName,
          markPrice: assetCtx.markPrice,
        });
      }
    }, [assetCtx?.markPrice, isLoading, tokenName]);

    if (!tokenName) {
      return null;
    }

    return (
      <TokenSelectorRowProvider value={contextValue}>
        {isOnModal ? <TokenSelectorRowMobile /> : <TokenSelectorRowDesktop />}
      </TokenSelectorRowProvider>
    );
  },
);
PerpTokenSelectorRowPerps.displayName = 'PerpTokenSelectorRowPerps';

const PerpTokenSelectorRow = memo(
  ({
    mockedToken,
    onPress,
    isOnModal,
    skipMarkRequired,
    quickAddChecked,
    desktopLayout,
    isCurrentMarket,
    isKeyboardSelected,
    registerKeyboardRow,
  }: IPerpTokenSelectorRowProps) => {
    // Spot path: render from spotUniverse data
    if (mockedToken.spotUniverse) {
      return (
        <SpotTokenSelectorRowInner
          spotUniverse={mockedToken.spotUniverse}
          onPress={onPress}
          isOnModal={isOnModal}
          desktopLayout={desktopLayout}
          isCurrentMarket={isCurrentMarket}
          isKeyboardSelected={isKeyboardSelected}
          registerKeyboardRow={registerKeyboardRow}
        />
      );
    }

    // Perps path: existing logic
    return (
      <PerpTokenSelectorRowPerps
        mockedToken={mockedToken}
        onPress={onPress}
        isOnModal={isOnModal}
        quickAddChecked={quickAddChecked}
        skipMarkRequired={skipMarkRequired}
        desktopLayout={desktopLayout}
        isCurrentMarket={isCurrentMarket}
        isKeyboardSelected={isKeyboardSelected}
        registerKeyboardRow={registerKeyboardRow}
      />
    );
  },
);
PerpTokenSelectorRow.displayName = 'PerpTokenSelectorRow';

export { PerpTokenSelectorRow };
