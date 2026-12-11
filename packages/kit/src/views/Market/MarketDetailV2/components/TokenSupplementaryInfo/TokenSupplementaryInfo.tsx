import { useCallback, useMemo } from 'react';
import type { CSSProperties, ComponentProps } from 'react';

import { useIntl } from 'react-intl';

import {
  DashText,
  InteractiveIcon,
  Popover,
  SizableText,
  Tooltip,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { openBlockExplorerUrl } from '@onekeyhq/kit/src/utils/explorerUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

import { useBtcMetadataContext } from '../../hooks/BtcMetadataContext';
import { useTokenDetail } from '../../hooks/useTokenDetail';
import {
  MARKET_CAP_FORMATTER,
  USD_CURRENCY_FORMATTER,
  formatBlockHeightValue,
  formatMarketCapValue,
  formatStatValueWithFormatter,
} from '../../utils/statValue';
import { useTokenDetailHeaderLeftActions } from '../TokenDetailHeader/hooks/useTokenDetailHeaderLeftActions';
import { TokenSecurityAlert } from '../TokenSecurityAlert/TokenSecurityAlert';

const DESKTOP_OVERVIEW_GRID_STYLE: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 144px), 1fr))',
  rowGap: 24,
};

interface ISupplementaryRow {
  key: string;
  label: string;
  value: string;
  tooltip?: string;
  onPress?: () => void;
}

function OverviewStatLabel({
  item,
  isMobileOverview,
}: {
  item: ISupplementaryRow;
  isMobileOverview: boolean;
}) {
  if (!item.tooltip) {
    return (
      <SizableText size="$bodyMd" color="$textSubdued" numberOfLines={1}>
        {item.label}
      </SizableText>
    );
  }
  const trigger = (
    <DashText
      testID={`token-mobile-overview-info-${item.key}`}
      size="$bodyMd"
      color="$textSubdued"
      dashThickness={0.5}
      cursor="help"
      numberOfLines={1}
    >
      {item.label}
    </DashText>
  );
  if (isMobileOverview && platformEnv.isNative) {
    return (
      <Popover
        title={item.label}
        renderTrigger={trigger}
        renderContent={
          <YStack p="$5">
            <SizableText size="$bodyLg">{item.tooltip}</SizableText>
          </YStack>
        }
      />
    );
  }
  return (
    <XStack alignSelf="flex-start">
      <Tooltip
        placement="top"
        renderTrigger={trigger}
        renderContent={<SizableText size="$bodySm">{item.tooltip}</SizableText>}
      />
    </XStack>
  );
}

function TokenOverviewLinks() {
  const { tokenDetail } = useTokenDetail();
  const { handleOpenWebsite, handleOpenTwitter, handleOpenXSearch } =
    useTokenDetailHeaderLeftActions({ tokenDetail });
  const website = tokenDetail?.extraData?.website;
  const twitter = tokenDetail?.extraData?.twitter;
  const address = tokenDetail?.address;

  if (!website && !twitter && !address) {
    return null;
  }

  return (
    <XStack testID="token-mobile-overview-links" ai="center" gap="$2">
      <TokenSecurityAlert variant="overview" />
      {website ? (
        <XStack bg="$bgStrong" borderRadius="$full" p={5}>
          <InteractiveIcon
            testID="token-mobile-overview-website"
            icon="GlobusOutline"
            onPress={handleOpenWebsite}
            size="$5"
          />
        </XStack>
      ) : null}
      {twitter ? (
        <XStack bg="$bgStrong" borderRadius="$full" p={5}>
          <InteractiveIcon
            testID="token-mobile-overview-twitter"
            icon="Xbrand"
            onPress={handleOpenTwitter}
            size="$5"
          />
        </XStack>
      ) : null}
      {address ? (
        <XStack bg="$bgStrong" borderRadius="$full" p={5}>
          <InteractiveIcon
            testID="token-mobile-overview-search"
            icon="SearchOutline"
            onPress={handleOpenXSearch}
            size="$5"
          />
        </XStack>
      ) : null}
    </XStack>
  );
}

export function TokenSupplementaryInfo({
  variant = 'sidebar',
  px,
  columns,
}: {
  variant?: 'sidebar' | 'overview';
  px?: ComponentProps<typeof XStack>['px'];
  // Mobile overview is two columns and adds the contract address plus links.
  columns?: 2;
}) {
  const intl = useIntl();
  const { tokenDetail, networkId, isNative } = useTokenDetail();
  const btcMetadata = useBtcMetadataContext();
  const { copyableAddress, handleCopyAddress } =
    useTokenDetailHeaderLeftActions({
      tokenDetail,
      isNative,
      networkId,
    });
  const isMobileOverview = columns === 2;

  const handleBlockHeightPress = useCallback(() => {
    if (!btcMetadata) {
      return;
    }
    void openBlockExplorerUrl({
      networkId,
      blockHeight: btcMetadata.blockHeight,
    });
  }, [btcMetadata, networkId]);

  const rows = useMemo<ISupplementaryRow[]>(() => {
    if (btcMetadata) {
      return [
        {
          key: 'totalSupply',
          label: intl.formatMessage({
            id: ETranslations.dexmarket_btc_total_supply,
          }),
          value: formatMarketCapValue(btcMetadata.totalSupply),
        },
        {
          key: 'remainingSupply',
          label: intl.formatMessage({
            id: ETranslations.dexmarket_btc_remaining_supply,
          }),
          value: formatMarketCapValue(btcMetadata.remainingSupply),
        },
        {
          key: 'blockHeight',
          label: intl.formatMessage({
            id: ETranslations.dexmarket_btc_block_height,
          }),
          value: formatBlockHeightValue(btcMetadata.blockHeight),
          onPress: handleBlockHeightPress,
        },
        {
          key: 'blockReward',
          label: intl.formatMessage({
            id: ETranslations.dexmarket_btc_block_reward,
          }),
          value: `${btcMetadata.blockReward} BTC`,
        },
        {
          key: 'nextHalving',
          label: intl.formatMessage({
            id: ETranslations.dexmarket_btc_next_halving,
          }),
          value: btcMetadata.nextHalvingDisplay,
        },
      ];
    }

    if (!tokenDetail) {
      return [];
    }

    if (variant === 'overview') {
      const overviewRows: ISupplementaryRow[] = [
        {
          key: 'marketCap',
          label: intl.formatMessage({ id: ETranslations.dexmarket_market_cap }),
          value: formatStatValueWithFormatter(
            tokenDetail.marketCap,
            USD_CURRENCY_FORMATTER,
          ),
          tooltip: intl.formatMessage({ id: ETranslations.dexmarket_mc_tips }),
        },
        {
          key: 'liquidity',
          label: intl.formatMessage({ id: ETranslations.global_liquidity }),
          value: formatStatValueWithFormatter(
            isMobileOverview
              ? (tokenDetail.liquidity ?? tokenDetail.tvl)
              : tokenDetail.liquidity,
            USD_CURRENCY_FORMATTER,
          ),
        },
        {
          key: 'holders',
          label: intl.formatMessage({ id: ETranslations.dexmarket_holders }),
          value: formatStatValueWithFormatter(
            tokenDetail.holders,
            MARKET_CAP_FORMATTER,
          ),
        },
        {
          key: 'volume24h',
          label: intl.formatMessage({
            id: ETranslations.dexmarket_stock_24h_volume,
          }),
          value: formatStatValueWithFormatter(
            tokenDetail.volume24h,
            USD_CURRENCY_FORMATTER,
          ),
        },
        {
          key: 'fdv',
          label: intl.formatMessage({ id: ETranslations.global_fdv }),
          value: formatStatValueWithFormatter(
            tokenDetail.fdv,
            USD_CURRENCY_FORMATTER,
          ),
          tooltip: intl.formatMessage({ id: ETranslations.dexmarket_fdv_desc }),
        },
      ];
      if (isMobileOverview && copyableAddress) {
        overviewRows.push({
          key: 'contractAddress',
          label: intl.formatMessage({
            id: ETranslations.global_contract_address,
          }),
          value: accountUtils.shortenAddress({
            address: copyableAddress,
            leadingLength: 6,
            trailingLength: 4,
          }),
          onPress: handleCopyAddress,
        });
      }
      return overviewRows;
    }

    return [
      {
        key: 'circulating',
        label: intl.formatMessage({
          id: ETranslations.global_circulating_supply,
        }),
        value: formatStatValueWithFormatter(
          tokenDetail.circulatingSupply,
          MARKET_CAP_FORMATTER,
        ),
        tooltip: intl.formatMessage({
          id: ETranslations.dexmarket_circulating_supply_tips,
        }),
      },
      {
        key: 'marketCap',
        label: intl.formatMessage({ id: ETranslations.dexmarket_market_cap }),
        value: formatStatValueWithFormatter(
          tokenDetail.marketCap,
          USD_CURRENCY_FORMATTER,
        ),
        tooltip: intl.formatMessage({ id: ETranslations.dexmarket_mc_tips }),
      },
      {
        key: 'fdv',
        label: intl.formatMessage({ id: ETranslations.global_fdv }),
        value: formatStatValueWithFormatter(
          tokenDetail.fdv,
          USD_CURRENCY_FORMATTER,
        ),
        tooltip: intl.formatMessage({ id: ETranslations.dexmarket_fdv_desc }),
      },
    ];
  }, [
    btcMetadata,
    copyableAddress,
    handleBlockHeightPress,
    handleCopyAddress,
    intl,
    isMobileOverview,
    tokenDetail,
    variant,
  ]);

  if (!tokenDetail) {
    return null;
  }

  if (variant === 'overview') {
    const items = rows.map((item) => (
      <YStack
        key={item.key}
        width={isMobileOverview ? '50%' : undefined}
        minWidth={0}
        pr="$2.5"
        gap={isMobileOverview ? '$1.5' : '$1'}
      >
        <OverviewStatLabel item={item} isMobileOverview={isMobileOverview} />
        {isMobileOverview ? (
          <XStack ai="center" gap="$1">
            <SizableText
              size="$headingMd"
              numberOfLines={1}
              onPress={item.onPress}
              color={
                item.onPress && item.key !== 'contractAddress'
                  ? '$textInfo'
                  : '$text'
              }
            >
              {item.value}
            </SizableText>
            {item.key === 'contractAddress' && item.onPress ? (
              <InteractiveIcon
                testID="token-mobile-overview-copy-address"
                icon="Copy3Outline"
                size="$4"
                onPress={item.onPress}
              />
            ) : null}
          </XStack>
        ) : (
          <SizableText size="$headingMd" numberOfLines={1}>
            {item.value}
          </SizableText>
        )}
      </YStack>
    ));
    return (
      <YStack
        width="100%"
        px={px ?? '$5'}
        py={isMobileOverview ? '$8' : '$6'}
        gap={isMobileOverview ? '$8' : '$5'}
      >
        {isMobileOverview ? (
          <XStack width="100%" flexWrap="wrap" rowGap="$6">
            {items}
          </XStack>
        ) : (
          <div style={DESKTOP_OVERVIEW_GRID_STYLE}>{items}</div>
        )}
        {isMobileOverview && !btcMetadata ? <TokenOverviewLinks /> : null}
      </YStack>
    );
  }

  return (
    <YStack pl="$3" pr="$5" pt="$3" gap="$2.5">
      {rows.map((item) => (
        <XStack key={item.key} gap="$2" jc="space-between" ai="center">
          {item.tooltip ? (
            <Tooltip
              placement="top"
              renderTrigger={
                <DashText
                  size="$bodySm"
                  color="$textSubdued"
                  dashThickness={0.5}
                  cursor="help"
                >
                  {item.label}
                </DashText>
              }
              renderContent={
                <SizableText size="$bodySm">{item.tooltip}</SizableText>
              }
            />
          ) : (
            <SizableText size="$bodySm" color="$textSubdued">
              {item.label}
            </SizableText>
          )}
          <SizableText
            size="$bodySmMedium"
            color={item.onPress ? '$textInfo' : '$text'}
            cursor={item.onPress ? 'pointer' : undefined}
            hoverStyle={
              item.onPress ? { textDecorationLine: 'underline' } : undefined
            }
            onPress={item.onPress}
          >
            {item.value}
          </SizableText>
        </XStack>
      ))}
    </YStack>
  );
}
