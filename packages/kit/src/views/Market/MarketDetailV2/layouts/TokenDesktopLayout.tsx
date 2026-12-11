import { memo, useMemo } from 'react';
import type { ComponentProps, ComponentType, ReactNode } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import {
  NumberSizeableText,
  SizableText,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { ITradingViewChartMode } from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls';
import {
  BaseMarketTokenPrice,
  MarketTokenPrice,
} from '@onekeyhq/kit/src/views/Market/components/MarketTokenPrice';
import { PriceChangePercentage } from '@onekeyhq/kit/src/views/Market/components/PriceChangePercentage';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IMarketAccountPortfolioItem } from '@onekeyhq/shared/types/marketV2';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import {
  MARKET_DESKTOP_CONTENT_FRAME_PROPS,
  MARKET_DETAIL_TABS_MIN_HEIGHT,
  MARKET_DETAIL_TRADE_COLUMN_PROPS,
  MARKET_DETAIL_TRADE_COLUMN_TOP_OFFSET,
} from '../../marketDesktopLayoutConstants';
import { PerpetualTradingBanner } from '../components/PerpetualTradingBanner/PerpetualTradingBanner';
import { TokenActivityOverview } from '../components/TokenActivityOverview/TokenActivityOverview';
import { TokenDetailHeader } from '../components/TokenDetailHeader/TokenDetailHeader';
import { TokenSupplementaryInfo } from '../components/TokenSupplementaryInfo/TokenSupplementaryInfo';
import {
  useMarketPriceChangeLabelId,
  useMarketSimpleChartRangePriceChange,
} from '../hooks/MarketSimpleChartRangeChangeContext';
import { useMarketDetailDisplayData } from '../hooks/useMarketDetailDisplayData';
import { formatPriceChangeDisplay } from '../utils/statValue';

import { TokenDetailChart } from './components/TokenDetailChart';
import { MarketEmbeddedSwap } from './MarketEmbeddedSwap';

import type { DesktopInformationTabs } from '../components/InformationTabs/layout/DesktopInformationTabs';

const TOKEN_DETAIL_MAIN_COLUMN_WIDTH = 832;
const TOKEN_DETAIL_COLUMN_GAP = 0;
const TOKEN_DETAIL_HORIZONTAL_GUTTER = 20;
const TOKEN_DETAIL_CHART_SECTION_MIN_HEIGHT = 848;

const MARKET_CHART_FULLSCREEN_STYLE = {
  position: 'fixed',
  left: 0,
  top: 0,
  right: 0,
  bottom: platformEnv.isWeb ? 40 : 0,
} as const;

type IDesktopInformationTabsProps = ComponentProps<
  typeof DesktopInformationTabs
>;

function getAbsolutePriceChange(price?: string, priceChangePercent?: string) {
  const priceBN = new BigNumber(price ?? NaN);
  const percentBN = new BigNumber(priceChangePercent ?? NaN);
  if (!priceBN.isFinite() || !percentBN.isFinite()) {
    return undefined;
  }

  const ratio = percentBN.dividedBy(100).plus(1);
  if (!ratio.isFinite() || ratio.isZero()) {
    return undefined;
  }

  return priceBN.minus(priceBN.dividedBy(ratio)).toFixed();
}

export function TokenPriceHeader() {
  const intl = useIntl();
  const { tokenDetail, isPreviewTokenDetail } = useMarketDetailDisplayData();
  const price = tokenDetail?.price;
  // The simple chart's selected range replaces the 24h move while it is drawn.
  const rangePriceChange = useMarketSimpleChartRangePriceChange('token');
  const priceChangeLabelId = useMarketPriceChangeLabelId('token');
  const priceChangePercent =
    rangePriceChange?.priceChangePercent ?? tokenDetail?.priceChange24hPercent;
  const rangePriceChangeValue = rangePriceChange?.priceChangeValue;
  const priceChangeValue = useMemo(
    () =>
      rangePriceChangeValue ??
      getAbsolutePriceChange(price, priceChangePercent),
    [price, priceChangePercent, rangePriceChangeValue],
  );
  const { color: priceChangeColor } =
    formatPriceChangeDisplay(priceChangePercent);

  return (
    <XStack
      testID="market-token-detail-price-header"
      height={40}
      alignItems="baseline"
      gap="$3.5"
    >
      {isPreviewTokenDetail ? (
        <BaseMarketTokenPrice
          size="$heading4xl"
          price={price ?? '--'}
          tokenName={tokenDetail?.name ?? ''}
          tokenSymbol={tokenDetail?.symbol ?? ''}
        />
      ) : (
        <MarketTokenPrice
          size="$heading4xl"
          price={price ?? '--'}
          tokenName={tokenDetail?.name ?? ''}
          tokenSymbol={tokenDetail?.symbol ?? ''}
          lastUpdated={tokenDetail?.lastUpdated?.toString()}
        />
      )}

      <XStack alignItems="baseline" gap="$1.5">
        {priceChangeValue ? (
          <NumberSizeableText
            size="$bodyLgMedium"
            color={priceChangeColor}
            formatter="price"
            formatterOptions={{ showPlusMinusSigns: true }}
          >
            {priceChangeValue}
          </NumberSizeableText>
        ) : null}
        <XStack alignItems="baseline">
          {priceChangeValue ? (
            <SizableText size="$bodyLgMedium" color={priceChangeColor}>
              (
            </SizableText>
          ) : null}
          <PriceChangePercentage size="$bodyLgMedium">
            {priceChangePercent ?? '--'}
          </PriceChangePercentage>
          {priceChangeValue ? (
            <SizableText size="$bodyLgMedium" color={priceChangeColor}>
              )
            </SizableText>
          ) : null}
        </XStack>
        <SizableText
          testID="market-token-price-change-label"
          // Figma 25227:67442: 10px from the change, past the row's 6px gap.
          ml="$1"
          size="$bodyLg"
          color="$textSubdued"
        >
          {intl.formatMessage({ id: priceChangeLabelId })}
        </SizableText>
      </XStack>
    </XStack>
  );
}

function TokenDesktopLayoutBase({
  active,
  marketTradingView,
  swapToken,
  swapInputDraftKey,
  portfolioData,
  isRefreshing,
  isPortfolioPending,
  isPortfolioFailed,
  isBTCNetwork,
  isBTCMainnet,
  tokenLogoUrl,
  showFavoriteButton,
  isChartFullscreen,
  chartFullscreenZIndex,
  chartMode,
  isChartSwitchDisabled,
  disableTrade,
  onChartSwitch,
  onEnterChartFullscreen,
  InformationTabsComponent,
  accountAddress,
  informationTabsScrollHost,
}: {
  active?: boolean;
  marketTradingView: ReactNode;
  swapToken: ISwapToken;
  swapInputDraftKey: string;
  portfolioData: IMarketAccountPortfolioItem[];
  isRefreshing?: boolean;
  isPortfolioPending?: boolean;
  isPortfolioFailed?: boolean;
  isBTCNetwork: boolean;
  isBTCMainnet: boolean;
  tokenLogoUrl?: string;
  showFavoriteButton: boolean;
  isChartFullscreen: boolean;
  chartFullscreenZIndex: number;
  chartMode: ITradingViewChartMode;
  isChartSwitchDisabled?: boolean;
  disableTrade?: boolean;
  onChartSwitch: () => void;
  onEnterChartFullscreen: () => void;
  InformationTabsComponent: ComponentType<IDesktopInformationTabsProps>;
  accountAddress?: string;
  informationTabsScrollHost: HTMLElement | null;
}) {
  return (
    <YStack
      testID="market-token-detail-standard-desktop"
      {...(isChartFullscreen
        ? { width: '100%' as const }
        : MARKET_DESKTOP_CONTENT_FRAME_PROPS)}
      py="$5"
    >
      <TokenDetailHeader
        showStats={false}
        showFavoriteButton={showFavoriteButton}
        desktopRedesign
        showDivider={false}
        containerProps={{
          width: '100%',
          height: 72,
          px: '$5',
          py: '$3',
          gap: '$5',
        }}
      />

      <XStack
        testID="market-token-detail-standard-columns"
        width="100%"
        alignItems="flex-start"
        gap={TOKEN_DETAIL_COLUMN_GAP}
      >
        <YStack
          testID="market-token-detail-standard-main"
          width={TOKEN_DETAIL_MAIN_COLUMN_WIDTH}
          flex={1}
          minWidth={0}
        >
          <YStack
            minHeight={TOKEN_DETAIL_CHART_SECTION_MIN_HEIGHT}
            px={TOKEN_DETAIL_HORIZONTAL_GUTTER}
            pt="$5"
            pb="$8"
            gap="$4"
          >
            <TokenPriceHeader />
            <TokenDetailChart
              active={active}
              chartContainerTestID="market-token-detail-standard-chart"
              fullscreenZIndex={chartFullscreenZIndex}
              fullscreenStyle={MARKET_CHART_FULLSCREEN_STYLE}
              marketTradingView={marketTradingView}
              isChartFullscreen={isChartFullscreen}
              chartMode={chartMode}
              isChartSwitchDisabled={isChartSwitchDisabled}
              onChartSwitch={onChartSwitch}
              onEnterChartFullscreen={onEnterChartFullscreen}
            />

            {isBTCMainnet ? null : (
              // The stack's gap tightened to 16px for the price header above
              // the chart; this block keeps the 24px it had.
              <YStack gap="$0" mt="$2">
                <TokenActivityOverview px="$0" desktopRedesign />
                <TokenSupplementaryInfo variant="overview" px="$0" />
              </YStack>
            )}
          </YStack>

          {isBTCMainnet ? <TokenSupplementaryInfo variant="overview" /> : null}

          <Stack minHeight={MARKET_DETAIL_TABS_MIN_HEIGHT}>
            <InformationTabsComponent
              accountAddress={accountAddress}
              scrollHost={informationTabsScrollHost}
              portfolioData={portfolioData}
              isRefreshing={isRefreshing}
              isPortfolioPending={isPortfolioPending}
              isPortfolioFailed={isPortfolioFailed}
              isBTCNetwork={isBTCNetwork}
              tokenLogoUrl={tokenLogoUrl}
            />
          </Stack>
        </YStack>

        <YStack
          testID="market-token-detail-standard-trade"
          {...MARKET_DETAIL_TRADE_COLUMN_PROPS}
          mt={MARKET_DETAIL_TRADE_COLUMN_TOP_OFFSET}
        >
          <MarketEmbeddedSwap
            swapToken={swapToken}
            inputDraftKey={swapInputDraftKey}
            disabled={disableTrade}
          />
          <PerpetualTradingBanner px="$5" py="$2" iconGap="$1.5" />
        </YStack>
      </XStack>
    </YStack>
  );
}

export const TokenDesktopLayout = memo(TokenDesktopLayoutBase);
