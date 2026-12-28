import { useIntl } from 'react-intl';

import {
  NumberSizeableText,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { useCurrency } from '@onekeyhq/kit/src/components/Currency';
import {
  BaseMarketTokenPrice,
  MarketTokenPrice,
} from '@onekeyhq/kit/src/views/Market/components/MarketTokenPrice';
import { PriceChangePercentage } from '@onekeyhq/kit/src/views/Market/components/PriceChangePercentage';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IMarketTokenDetailRouteParams } from '@onekeyhq/shared/src/routes';
import type { IMarketTokenDetail } from '@onekeyhq/shared/types/marketV2';

import { StockMarketStatusBadge } from '../../../components/PerpsBadges';
import { TokenTagsPopover } from '../../../components/TokenTagsPopover';
import { useBtcMetadataContext } from '../../hooks/BtcMetadataContext';
import {
  useMarketPriceChangeLabelId,
  useMarketSimpleChartRangePriceChange,
} from '../../hooks/MarketSimpleChartRangeChangeContext';
import { useMarketDetailDisplayData } from '../../hooks/useMarketDetailDisplayData';
import { resolveDisplayedPriceChange } from '../../utils/displayedPriceChange';
import {
  MARKET_CAP_FORMATTER,
  USD_CURRENCY_FORMATTER,
  formatPriceChangeDisplay,
  formatRatioValue,
  formatStatValueWithFormatter,
} from '../../utils/statValue';
import { TokenSecurityAlert } from '../TokenSecurityAlert';
import { useTokenSecurity } from '../TokenSecurityAlert/hooks';

import { InformationPanelSkeleton } from './InformationPanelSkeleton';
import { StockMobilePriceHeader } from './StockMobilePriceHeader';

import type { IMarketMobileDetailKind } from '../../utils/marketMobileDetailKind';

// 4pt top padding plus the 16pt stock badges.
const STOCK_TAG_ROW_MIN_HEIGHT = 20;

function formatPreviewQuote(value?: number) {
  return Number.isFinite(value) ? String(value) : '--';
}

function getPriceSizeByValue(price: string) {
  if (price.startsWith('0.0000')) {
    return '$headingLg';
  }
  if (price.startsWith('0.000')) {
    return '$headingXl';
  }
  return '$heading3xl';
}

function StatRow({ label, value }: { label: string; value: string }) {
  return (
    <XStack pointerEvents="none" gap="$1" width="100%" jc="space-between">
      <SizableText size="$bodySm" color="$textSubdued">
        {label}
      </SizableText>
      <SizableText size="$bodySmMedium">{value}</SizableText>
    </XStack>
  );
}

function HeaderStatRows({
  isStockToken,
  isPreview,
  stock,
  btcMetadata,
  fallback,
}: {
  isStockToken: boolean;
  isPreview: boolean;
  stock: IMarketTokenDetail['stock'];
  btcMetadata: ReturnType<typeof useBtcMetadataContext>;
  fallback: {
    marketCap: string;
    liquidity: string;
    holders: string;
  };
}) {
  const intl = useIntl();
  // A stock preview has no stock stats yet; keep the stock labels in place so
  // loading does not swap the rows under the user.
  if (isStockToken && (stock || isPreview)) {
    return (
      <>
        <StatRow
          label={intl.formatMessage({ id: ETranslations.global_market_cap })}
          value={formatStatValueWithFormatter(
            stock?.marketCap,
            USD_CURRENCY_FORMATTER,
          )}
        />
        <StatRow
          label={intl.formatMessage({
            id: ETranslations.dexmarket_stock_24h_volume,
          })}
          value={formatStatValueWithFormatter(
            stock?.assetAnalysis?.volume24h,
            USD_CURRENCY_FORMATTER,
          )}
        />
        <StatRow
          label={intl.formatMessage({
            id: ETranslations.dexmarket_stock_pe_ttm,
          })}
          value={formatRatioValue(stock?.tradingActivity?.peRatio)}
        />
      </>
    );
  }
  if (btcMetadata) {
    return (
      <>
        <StatRow
          label={intl.formatMessage({ id: ETranslations.global_market_cap })}
          value={formatStatValueWithFormatter(
            btcMetadata.marketCap,
            USD_CURRENCY_FORMATTER,
          )}
        />
        <StatRow
          label={intl.formatMessage({
            id: ETranslations.dexmarket_stock_24h_volume,
          })}
          value={formatStatValueWithFormatter(
            btcMetadata.volume24h,
            USD_CURRENCY_FORMATTER,
          )}
        />
        <StatRow
          label={intl.formatMessage({
            id: ETranslations.dexmarket_btc_circulating_supply,
          })}
          value={formatStatValueWithFormatter(
            btcMetadata.circulatingSupply,
            MARKET_CAP_FORMATTER,
          )}
        />
      </>
    );
  }
  return (
    <>
      <StatRow
        label={intl.formatMessage({ id: ETranslations.global_market_cap })}
        value={fallback.marketCap}
      />
      <StatRow
        label={intl.formatMessage({ id: ETranslations.global_liquidity })}
        value={fallback.liquidity}
      />
      <StatRow
        label={intl.formatMessage({ id: ETranslations.dexmarket_holders })}
        value={fallback.holders}
      />
    </>
  );
}

export function InformationPanel({
  mobileDetailKind,
  pendingMarketAsset,
  isTokenDetailRequestPending,
}: {
  mobileDetailKind?: IMarketMobileDetailKind;
  pendingMarketAsset?: IMarketTokenDetailRouteParams['pendingMarketAsset'];
  isTokenDetailRequestPending?: boolean;
}) {
  const intl = useIntl();
  const currencyInfo = useCurrency();
  const shouldReserveConvertedPrice =
    platformEnv.isNative && currencyInfo.id !== 'usd';
  const {
    tokenDetail,
    networkId,
    tokenAddress: routeTokenAddress,
    isNative,
    isPreviewTokenDetail,
    isStockToken,
    isLoading,
  } = useMarketDetailDisplayData();
  const btcMetadata = useBtcMetadataContext();
  const isMobileLayout = platformEnv.isNative || mobileDetailKind !== undefined;
  // Read before the early returns below; only the mobile header shows it.
  const rangePriceChange = useMarketSimpleChartRangePriceChange('token');
  const priceChangeLabelId = useMarketPriceChangeLabelId('token');
  // The route names a contract before its detail lands, so the security
  // request starts with the page instead of after the detail response.
  const tokenAddress =
    tokenDetail?.address ?? (isNative ? '' : routeTokenAddress);

  const { securityData } = useTokenSecurity({
    tokenAddress: pendingMarketAsset ? '' : (tokenAddress ?? ''),
    networkId: pendingMarketAsset ? '' : (networkId ?? ''),
    isDetailReady: Boolean(tokenDetail),
  });

  if (
    !pendingMarketAsset &&
    isMobileLayout &&
    (isStockToken || mobileDetailKind === 'stock')
  ) {
    return <StockMobilePriceHeader />;
  }

  const hasPendingQuote =
    pendingMarketAsset !== undefined &&
    (pendingMarketAsset.price !== undefined ||
      pendingMarketAsset.change24h !== undefined);
  const isAwaitingQuoteForPreview =
    isPreviewTokenDetail &&
    tokenDetail?.price === undefined &&
    tokenDetail?.priceChange24hPercent === undefined &&
    (isTokenDetailRequestPending ?? isLoading);

  if (
    pendingMarketAsset
      ? !hasPendingQuote
      : !tokenDetail || isAwaitingQuoteForPreview
  ) {
    return (
      <InformationPanelSkeleton
        showConvertedPrice={shouldReserveConvertedPrice}
      />
    );
  }

  const {
    name = pendingMarketAsset?.name ?? '',
    symbol = pendingMarketAsset?.symbol ?? '',
    price: currentPrice = formatPreviewQuote(pendingMarketAsset?.price),
    priceChange24hPercent: tokenPriceChange24hPercent = formatPreviewQuote(
      pendingMarketAsset?.change24h,
    ),
    marketCap,
    liquidity,
    priceConverted,
    holders = 0,
    communityRecognized,
    stock,
  } = (pendingMarketAsset ? undefined : tokenDetail) ?? {};

  const formattedMarketCap = formatStatValueWithFormatter(
    marketCap,
    USD_CURRENCY_FORMATTER,
  );

  const formattedLiquidity = formatStatValueWithFormatter(
    liquidity,
    USD_CURRENCY_FORMATTER,
  );

  const formattedHolders = formatStatValueWithFormatter(
    holders,
    MARKET_CAP_FORMATTER,
  );

  const mobileRangePriceChange =
    isMobileLayout && !pendingMarketAsset ? rangePriceChange : undefined;
  const priceChange24hPercent =
    mobileRangePriceChange?.priceChangePercent ?? tokenPriceChange24hPercent;
  const { color: priceChangeColor, display: priceChangeDisplay } =
    formatPriceChangeDisplay(priceChange24hPercent);

  const priceChangeValue = isMobileLayout
    ? resolveDisplayedPriceChange({
        price: currentPrice,
        priceChangePercent: priceChange24hPercent,
        reportedPriceChangeValue: mobileRangePriceChange?.priceChangeValue,
      })?.toFixed()
    : undefined;

  return (
    <XStack
      px="$5"
      py="$4"
      gap="$4"
      jc="space-between"
      ai="flex-start"
      width="100%"
    >
      {/* A long price change runs on below the audit badge, which it would
          otherwise push out of a narrow column. */}
      <YStack {...(isMobileLayout ? { flexShrink: 1, minWidth: 0 } : null)}>
        <YStack pointerEvents="none">
          {isPreviewTokenDetail || pendingMarketAsset ? (
            <BaseMarketTokenPrice
              size={getPriceSizeByValue(currentPrice)}
              price={currentPrice}
              tokenName={name}
              tokenSymbol={symbol}
            />
          ) : (
            <MarketTokenPrice
              size={getPriceSizeByValue(currentPrice)}
              price={currentPrice}
              tokenName={name}
              tokenSymbol={symbol}
              lastUpdated={tokenDetail?.lastUpdated?.toString()}
            />
          )}
          {priceConverted || shouldReserveConvertedPrice ? (
            <NumberSizeableText
              testID="market-detail-converted-price"
              size="$bodySm"
              color="$textSubdued"
              formatter="price"
              formatterOptions={{ currency: currencyInfo.symbol }}
            >
              {priceConverted ?? '--'}
            </NumberSizeableText>
          ) : null}
          <XStack
            pt="$1"
            ai={isMobileLayout ? 'baseline' : 'center'}
            gap={isMobileLayout ? '$1' : '$1.5'}
          >
            {priceChangeValue !== undefined ? (
              <NumberSizeableText
                testID="market-mobile-price-change-value"
                size="$bodyMdMedium"
                color={priceChangeColor}
                formatter="price"
                formatterOptions={{ currency: '$', showPlusMinusSigns: true }}
              >
                {priceChangeValue}
              </NumberSizeableText>
            ) : null}
            {isMobileLayout ? (
              // A range move is a full-precision string that can run to many
              // digits (1Y, All), so it goes through the capped number
              // formatter rather than the 24h figure's character cut.
              <XStack alignItems="baseline">
                {priceChangeValue !== undefined ? (
                  <SizableText size="$bodyMdMedium" color={priceChangeColor}>
                    (
                  </SizableText>
                ) : null}
                <PriceChangePercentage size="$bodyMdMedium">
                  {priceChange24hPercent}
                </PriceChangePercentage>
                {priceChangeValue !== undefined ? (
                  <SizableText size="$bodyMdMedium" color={priceChangeColor}>
                    )
                  </SizableText>
                ) : null}
              </XStack>
            ) : (
              <SizableText size="$bodyLgMedium" color={priceChangeColor}>
                {priceChangeDisplay}
              </SizableText>
            )}
            {isMobileLayout ? (
              <SizableText
                testID="market-mobile-price-change-label"
                // Same place and style as the share title's close time.
                ml="$1"
                size="$bodySm"
                color="$textSubdued"
              >
                {intl.formatMessage({ id: priceChangeLabelId })}
              </SizableText>
            ) : null}
          </XStack>
        </YStack>
        <XStack
          ai="center"
          gap="$1"
          pt="$1"
          // Stock badges land with the detail response; hold their 16pt row.
          minHeight={isStockToken ? STOCK_TAG_ROW_MIN_HEIGHT : undefined}
        >
          <TokenTagsPopover
            communityRecognized={communityRecognized}
            stock={stock}
            showAllInTrigger
            hideCommunityInTrigger
            noTruncateSubtitle
          />
          <StockMarketStatusBadge stock={stock} />
        </XStack>
      </YStack>

      {isMobileLayout &&
      (mobileDetailKind === 'trending' ||
        (!platformEnv.isNative && mobileDetailKind === 'topCoin')) &&
      securityData ? (
        <XStack testID="market-detail-security-row" py="$1">
          <TokenSecurityAlert variant="badge" />
        </XStack>
      ) : null}
      {isMobileLayout ? null : (
        <YStack gap="$1" width="$40" pt="$1">
          <HeaderStatRows
            isStockToken={Boolean(isStockToken)}
            isPreview={isPreviewTokenDetail}
            stock={stock}
            btcMetadata={btcMetadata}
            fallback={{
              marketCap: formattedMarketCap,
              liquidity: formattedLiquidity,
              holders: formattedHolders,
            }}
          />
          {securityData ? (
            <XStack
              testID="market-detail-security-row"
              gap="$1"
              ai="center"
              width="100%"
              jc="space-between"
            >
              <SizableText
                pointerEvents="none"
                size="$bodySm"
                color="$textSubdued"
              >
                {intl.formatMessage({ id: ETranslations.dexmarket_audit })}
              </SizableText>
              <TokenSecurityAlert />
            </XStack>
          ) : null}
        </YStack>
      )}
    </XStack>
  );
}
