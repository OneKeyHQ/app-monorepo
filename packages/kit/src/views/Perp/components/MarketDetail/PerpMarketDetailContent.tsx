import { useEffect, useMemo, useState } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  DashText,
  Icon,
  Illustration,
  ScrollView,
  SizableText,
  Spinner,
  Stack,
  Tooltip,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { useStockSecurityStats } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/hooks/useStockSecurityStats';
import { PerpTestIDs } from '@onekeyhq/kit/src/views/Perp/testIDs';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { formatDate } from '@onekeyhq/shared/src/utils/dateUtils';
import { numberFormat } from '@onekeyhq/shared/src/utils/numberUtils';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';
import {
  getHyperliquidTokenImageUris,
  getHyperliquidTokenImageUrl,
  isSpotInstrument,
} from '@onekeyhq/shared/src/utils/perpsUtils';

import { usePerpResolvedMarketDetail } from '../../hooks/usePerpMarketDetail';

import { formatExternalLinkLabel } from './linkLabelUtils';

const DETAIL_LINK_LABEL_WIDTH = 96;
const DETAIL_LINK_CHIP_MAX_WIDTH = 200;

function formatUsdValue(value?: string | null) {
  if (!value) {
    return '--';
  }
  const formatted = numberFormat(String(value), {
    formatter: 'marketCap',
  });
  return formatted ? `$${formatted}` : '--';
}

function formatUsdPriceValue(value?: string | number | null) {
  if (value === null || value === undefined || value === '') {
    return '--';
  }
  return (
    numberFormat(String(value), {
      formatter: 'price',
      formatterOptions: { currency: '$' },
    }) || '--'
  );
}

function formatPlainNumber(value?: string | null) {
  if (!value) {
    return '--';
  }
  return (
    numberFormat(String(value), {
      formatter: 'marketCap',
    }) || '--'
  );
}

function formatMarketDate(value?: Date | string | number | null) {
  if (!value) {
    return '--';
  }
  const parsedDate = new Date(value);
  if (Number.isNaN(parsedDate.getTime())) {
    return '--';
  }
  return formatDate(parsedDate, {
    hideSeconds: true,
  });
}

function formatTokenAmount(
  value?: string | number | null,
  suffix?: string | null,
) {
  const formatted = formatPlainNumber(
    value === null || value === undefined ? undefined : String(value),
  );
  if (formatted === '--') {
    return formatted;
  }
  return suffix ? `${formatted} ${suffix.toUpperCase()}` : formatted;
}

function sanitizeDescriptionText(value?: string | null) {
  if (!value) {
    return '';
  }

  return value
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function LinkChip({
  label,
  url,
  iconAfter,
}: {
  label: string;
  url?: string | null;
  iconAfter?: string;
}) {
  if (!url) {
    return null;
  }

  return (
    <Button
      testID={PerpTestIDs.MarketDetailLinkButton(label)}
      size="small"
      variant="secondary"
      maxWidth={DETAIL_LINK_CHIP_MAX_WIDTH}
      childrenAsText={false}
      iconAfter={iconAfter as any}
      onPress={() => openUrlExternal(url)}
    >
      <SizableText numberOfLines={1} ellipsizeMode="middle">
        {formatExternalLinkLabel({
          label,
          url: url ?? undefined,
        })}
      </SizableText>
    </Button>
  );
}

function DetailInfoTable({
  rows,
}: {
  rows: Array<{
    label: string;
    value: string;
    secondaryValue?: string;
    tooltip?: string;
  }>;
}) {
  const visibleRows = rows.filter((item) => item.value && item.value !== '--');

  if (!visibleRows.length) {
    return null;
  }

  return (
    <YStack gap="$2.5">
      {visibleRows.map((item) => (
        <XStack
          key={item.label}
          py="$1"
          alignItems="flex-start"
          justifyContent="space-between"
          gap="$4"
        >
          <XStack flex={1} minWidth={0}>
            {item.tooltip ? (
              <DashText
                size="$bodyMd"
                color="$textSubdued"
                dashColor="$borderStrong"
                dashThickness={0.5}
                tooltip={item.tooltip}
                tooltipTitle={item.label}
              >
                {item.label}
              </DashText>
            ) : (
              <SizableText size="$bodyMd" color="$textSubdued">
                {item.label}
              </SizableText>
            )}
          </XStack>
          <YStack flex={1} alignItems="flex-end" minWidth={0} gap="$0.5">
            <SizableText
              size="$bodyMdMedium"
              textAlign="right"
              numberOfLines={1}
            >
              {item.value}
            </SizableText>
            {item.secondaryValue ? (
              <SizableText
                size="$bodySm"
                color="$textSubdued"
                numberOfLines={1}
                ellipsizeMode="tail"
                textAlign="right"
              >
                {item.secondaryValue}
              </SizableText>
            ) : null}
          </YStack>
        </XStack>
      ))}
    </YStack>
  );
}

function DetailLinkTable({
  rows,
}: {
  rows: Array<{
    label: string;
    items: Array<{ label: string; url: string }>;
  }>;
}) {
  const visibleRows = rows.filter((item) => item.items.length > 0);

  if (!visibleRows.length) {
    return null;
  }

  return (
    <YStack gap="$2.5">
      {visibleRows.map((item) => (
        <XStack key={item.label} py="$1" alignItems="flex-start" gap="$4">
          <SizableText
            size="$bodyMd"
            color="$textSubdued"
            width={DETAIL_LINK_LABEL_WIDTH}
            flexShrink={0}
          >
            {item.label}
          </SizableText>
          <XStack
            flex={1}
            minWidth={0}
            gap="$2"
            flexWrap="wrap"
            justifyContent="flex-end"
          >
            {item.items.map((link) => (
              <LinkChip
                key={`${item.label}-${link.label}-${link.url}`}
                label={link.label}
                url={link.url}
                iconAfter="OpenOutline"
              />
            ))}
          </XStack>
        </XStack>
      ))}
    </YStack>
  );
}

function SectionLoading() {
  return (
    <YStack py="$8" alignItems="center" justifyContent="center">
      <Spinner size="large" />
    </YStack>
  );
}

function MarketInfoEmptyState() {
  const intl = useIntl();

  return (
    <YStack
      flex={1}
      minHeight={320}
      px="$6"
      alignItems="center"
      justifyContent="center"
      gap="$4"
    >
      <Illustration name="SearchDocument" size={100} />
      <SizableText
        size="$bodySm"
        color="$textSubdued"
        textAlign="center"
        maxWidth={360}
      >
        {intl.formatMessage({
          id: ETranslations.perp_market_info_data_unavailable__desc,
        })}
      </SizableText>
    </YStack>
  );
}

export function PerpMarketDetailContent({
  coin,
  displayName,
  paddingX = '$4',
  paddingBottom = '$4',
}: {
  coin?: string;
  displayName?: string;
  paddingX?: number | string;
  paddingBottom?: number | string;
}) {
  const intl = useIntl();
  const [isInfoDescriptionExpanded, setIsInfoDescriptionExpanded] =
    useState(false);

  useEffect(() => {
    setIsInfoDescriptionExpanded(false);
  }, [coin, displayName]);

  const resolvedMarketDetail = usePerpResolvedMarketDetail({
    coin,
    displayName,
  });
  const marketDetail = resolvedMarketDetail.result?.detail;
  const stockDetail = resolvedMarketDetail.result?.stockDetail;
  const localizedDescription = resolvedMarketDetail.result?.localizedMessage;
  const {
    assetAnalysisRows: stockAssetAnalysisRows,
    tradingActivityRows: stockTradingActivityRows,
    descriptionRows: stockDescriptionRows,
  } = useStockSecurityStats(stockDetail?.stock);
  const marketDetailReferenceNote = intl.formatMessage({
    id: ETranslations.perp_market_info_reference_note__desc,
  });

  const aboutText = useMemo(
    () =>
      sanitizeDescriptionText(
        localizedDescription ||
          stockDetail?.introduction ||
          marketDetail?.about,
      ) || '',
    [localizedDescription, marketDetail?.about, stockDetail?.introduction],
  );

  const renderInfoCombined = () => {
    const isInitialLoading = resolvedMarketDetail.isLoading;
    const hasMarketInfoContent = Boolean(
      marketDetail || stockDetail || aboutText,
    );
    const showRawSourceNote = Boolean(
      marketDetail?.about && !localizedDescription,
    );

    if (isInitialLoading) {
      return <SectionLoading />;
    }

    if (!hasMarketInfoContent) {
      return <MarketInfoEmptyState />;
    }

    const marketReferenceRows = marketDetail
      ? [
          {
            label: intl.formatMessage({
              id: ETranslations.dexmarket_details_holders_rank,
            }),
            value: marketDetail.stats.marketCapRank
              ? `#${marketDetail.stats.marketCapRank}`
              : '--',
            tooltip: intl.formatMessage({
              id: ETranslations.perp_market_info_rank_tooltip__desc,
            }),
          },
          {
            label: intl.formatMessage({ id: ETranslations.global_market_cap }),
            value: formatUsdValue(String(marketDetail.stats.marketCap)),
            tooltip: intl.formatMessage({
              id: ETranslations.perp_market_info_market_cap_tooltip__desc,
            }),
          },
          {
            label: intl.formatMessage({
              id: ETranslations.perp_market_info_fully_diluted_valuation__title,
            }),
            value: formatUsdValue(String(marketDetail.stats.fdv)),
            tooltip: intl.formatMessage({
              id: ETranslations.dexmarket_fdv_desc,
            }),
          },
          {
            label: intl.formatMessage({
              id: ETranslations.market_twenty_four_hour_volume,
            }),
            value: formatUsdValue(String(marketDetail.stats.volume24h)),
            tooltip: intl.formatMessage({
              id: ETranslations.perp_market_info_24h_volume_tooltip__desc,
            }),
          },
          {
            label: intl.formatMessage({
              id: ETranslations.global_circulating_supply,
            }),
            value: formatTokenAmount(
              marketDetail.stats.circulatingSupply,
              marketDetail.symbol,
            ),
            tooltip: intl.formatMessage({
              id: ETranslations.dexmarket_circulating_supply_tips,
            }),
          },
          {
            label: intl.formatMessage({ id: ETranslations.global_max_supply }),
            value: formatTokenAmount(
              marketDetail.stats.maxSupply,
              marketDetail.symbol,
            ),
            tooltip: intl.formatMessage({
              id: ETranslations.dexmarket_max_supply_tips,
            }),
          },
          {
            label: intl.formatMessage({
              id: ETranslations.global_total_supply,
            }),
            value: formatTokenAmount(
              marketDetail.stats.totalSupply,
              marketDetail.symbol,
            ),
            tooltip: intl.formatMessage({
              id: ETranslations.perp_market_info_total_supply_tooltip__desc,
            }),
          },
          {
            label: intl.formatMessage({
              id: ETranslations.perp_market_info_24h_high__title,
            }),
            value: formatUsdPriceValue(marketDetail.stats.high24h),
            tooltip: intl.formatMessage({
              id: ETranslations.perp_market_info_24h_high_tooltip__desc,
            }),
          },
          {
            label: intl.formatMessage({
              id: ETranslations.perp_market_info_24h_low__title,
            }),
            value: formatUsdPriceValue(marketDetail.stats.low24h),
            tooltip: intl.formatMessage({
              id: ETranslations.perp_market_info_24h_low_tooltip__desc,
            }),
          },
          {
            label: intl.formatMessage({
              id: ETranslations.market_all_time_high,
            }),
            value: formatUsdPriceValue(marketDetail.stats.ath.value),
            secondaryValue: formatMarketDate(marketDetail.stats.ath.time),
            tooltip: intl.formatMessage({
              id: ETranslations.perp_market_info_all_time_high_tooltip__desc,
            }),
          },
          {
            label: intl.formatMessage({
              id: ETranslations.market_all_time_low,
            }),
            value: formatUsdPriceValue(marketDetail.stats.atl.value),
            secondaryValue: formatMarketDate(marketDetail.stats.atl.time),
            tooltip: intl.formatMessage({
              id: ETranslations.perp_market_info_all_time_low_tooltip__desc,
            }),
          },
        ]
      : [];

    const linkRows = marketDetail
      ? [
          {
            label: intl.formatMessage({ id: ETranslations.global_website }),
            items: [
              {
                label: intl.formatMessage({
                  id: ETranslations.global_official_website,
                }),
                url: marketDetail.links.homePageUrl,
              },
              {
                label: intl.formatMessage({
                  id: ETranslations.global_white_paper,
                }),
                url: marketDetail.links.whitepaper,
              },
            ].filter((item) => Boolean(item.url)),
          },
          {
            label: intl.formatMessage({
              id: ETranslations.global_block_explorer,
            }),
            items:
              marketDetail.explorers
                ?.slice(0, 2)
                .map((item) => ({
                  label: item.name,
                  url: item.url,
                }))
                .filter((item) => Boolean(item.url)) ?? [],
          },
          {
            label: intl.formatMessage({
              id: ETranslations.perp_market_info_social_media__title,
            }),
            items: [
              { label: 'X', url: marketDetail.links.twitterUrl },
              { label: 'Telegram', url: marketDetail.links.telegramUrl },
              { label: 'Discord', url: marketDetail.links.discordUrl },
            ].filter((item) => Boolean(item.url)),
          },
        ]
      : [];

    const showDescriptionToggle = aboutText.length > 320;
    const hasAnyLinks = linkRows.some((item) => item.items.length > 0);
    const stockAssetReferenceRows = [
      ...stockDescriptionRows,
      ...stockAssetAnalysisRows.flat(),
    ];
    const stockTradingReferenceRows = stockTradingActivityRows.flat();
    const hasStockTradingActivity = stockTradingReferenceRows.some(
      (item) => Boolean(item.value) && item.value !== '--',
    );
    const renderReferenceNote = () => (
      <SizableText
        size="$bodyXs"
        color="$textDisabled"
        lineHeight={16}
        flexShrink={1}
      >
        {`* ${marketDetailReferenceNote}`}
      </SizableText>
    );

    return (
      <YStack pt="$4" gap="$6">
        <XStack alignItems="center" gap="$2.5">
          <Token
            size="sm"
            {...(coin && !isSpotInstrument(coin)
              ? { tokenImageUris: getHyperliquidTokenImageUris(coin) }
              : {
                  tokenImageUri:
                    displayName || marketDetail?.symbol
                      ? getHyperliquidTokenImageUrl(
                          displayName || marketDetail?.symbol || '',
                        )
                      : marketDetail?.image,
                })}
            symbol={
              displayName || stockDetail?.ticker || marketDetail?.symbol || coin
            }
          />
          <SizableText size="$headingLg">
            {displayName ||
              stockDetail?.ticker ||
              marketDetail?.symbol?.toUpperCase() ||
              coin ||
              '--'}
          </SizableText>
          {stockDetail?.name || marketDetail?.name ? (
            <SizableText size="$bodyLg" color="$textSubdued">
              {stockDetail?.name || marketDetail?.name}
            </SizableText>
          ) : null}
        </XStack>

        {stockDetail ? (
          <XStack
            flexWrap="wrap"
            gap="$6"
            alignItems="flex-start"
            $gtMd={{ flexWrap: 'nowrap', gap: '$16' } as any}
          >
            <YStack flex={1} flexBasis={0} minWidth={0} width="100%" gap="$2.5">
              <SizableText size="$headingSm">
                {intl.formatMessage({
                  id: ETranslations.dexmarket_stock_asset_analysis,
                })}
              </SizableText>
              <DetailInfoTable rows={stockAssetReferenceRows} />
            </YStack>

            <YStack flex={1} flexBasis={0} minWidth={0} width="100%" gap="$2.5">
              {hasStockTradingActivity ? (
                <SizableText size="$headingSm">
                  {intl.formatMessage({
                    id: ETranslations.dexmarket_stock_trading_activity,
                  })}
                </SizableText>
              ) : null}
              <YStack gap="$3">
                {hasStockTradingActivity ? (
                  <DetailInfoTable rows={stockTradingReferenceRows} />
                ) : null}
                {renderReferenceNote()}
              </YStack>
            </YStack>
          </XStack>
        ) : null}

        {marketDetail ? (
          <XStack
            flexWrap="wrap"
            gap="$6"
            alignItems="flex-start"
            $gtMd={{ flexWrap: 'nowrap', gap: '$16' } as any}
          >
            <YStack flex={1} flexBasis={0} minWidth={0} width="100%" gap="$2.5">
              <SizableText size="$headingSm">
                {intl.formatMessage({
                  id: ETranslations.perp_market_info_coin_info__title,
                })}
              </SizableText>
              {marketReferenceRows.length ? (
                <DetailInfoTable rows={marketReferenceRows} />
              ) : (
                <SizableText size="$bodySm" color="$textSubdued">
                  {intl.formatMessage({
                    id: ETranslations.perp_market_info_no_reference_data__desc,
                  })}
                </SizableText>
              )}
            </YStack>

            <YStack flex={1} flexBasis={0} width="100%" minWidth={0} gap="$2.5">
              <SizableText size="$headingSm">
                {intl.formatMessage({ id: ETranslations.global_links })}
              </SizableText>
              {hasAnyLinks ? (
                <YStack gap="$3">
                  <DetailLinkTable rows={linkRows} />
                  {renderReferenceNote()}
                </YStack>
              ) : (
                <SizableText size="$bodySm" color="$textSubdued">
                  {intl.formatMessage({
                    id: ETranslations.perp_market_info_no_external_links__desc,
                  })}
                </SizableText>
              )}
            </YStack>
          </XStack>
        ) : null}

        {aboutText ? (
          <YStack gap="$3.5">
            <XStack alignItems="center" justifyContent="space-between" gap="$3">
              <SizableText size="$headingSm">
                {intl.formatMessage({
                  id: ETranslations.perp_market_info_introduction__title,
                })}
              </SizableText>
              {showRawSourceNote ? (
                <Tooltip
                  placement="top"
                  renderTrigger={
                    <DashText
                      size="$bodySm"
                      dashThickness={0.5}
                      color="$textSubdued"
                      cursor="help"
                      alignSelf="flex-start"
                    >
                      {intl.formatMessage({
                        id: ETranslations.perp_market_info_raw_source__title,
                      })}
                    </DashText>
                  }
                  renderContent={
                    <SizableText size="$bodySm">
                      {intl.formatMessage({
                        id: ETranslations.perp_market_info_raw_source_tooltip__desc,
                      })}
                    </SizableText>
                  }
                />
              ) : null}
            </XStack>
            <SizableText
              size="$bodyMd"
              color="$textSubdued"
              lineHeight={26}
              numberOfLines={isInfoDescriptionExpanded ? undefined : 4}
            >
              {aboutText}
            </SizableText>
            {showDescriptionToggle ? (
              <XStack
                alignItems="center"
                gap="$1"
                alignSelf="flex-start"
                onPress={() => setIsInfoDescriptionExpanded((prev) => !prev)}
                cursor="default"
              >
                <SizableText size="$bodyMd" color="$textSubdued">
                  {intl.formatMessage({
                    id: isInfoDescriptionExpanded
                      ? ETranslations.global_collapse
                      : ETranslations.global_expand,
                  })}
                </SizableText>
                <Icon
                  name={
                    isInfoDescriptionExpanded
                      ? 'ChevronTopSmallOutline'
                      : 'ChevronDownSmallOutline'
                  }
                  size="$4"
                  color="$iconSubdued"
                />
              </XStack>
            ) : null}
            {hasAnyLinks || stockDetail ? null : renderReferenceNote()}
          </YStack>
        ) : null}
      </YStack>
    );
  };

  return (
    <YStack flex={1} minHeight={0} gap="$4">
      <ScrollView flex={1} minHeight={0} showsVerticalScrollIndicator={false}>
        <Stack px={paddingX} pb={paddingBottom}>
          {renderInfoCombined()}
        </Stack>
      </ScrollView>
    </YStack>
  );
}
