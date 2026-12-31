import { useRef } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import {
  Button,
  IconButton,
  SizableText,
  XStack,
  YStack,
  getTokenValue,
  useInPageDialog,
} from '@onekeyhq/components';
import { Token } from '@onekeyhq/kit/src/components/Token';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useHyperliquidActions } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import { LeverageBadge } from '@onekeyhq/kit/src/views/Market/components/PerpsBadges';
import {
  usePerpsActiveAccountAtom,
  useSettingsValuePersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { formatLocalizedNumberString } from '@onekeyhq/shared/src/utils/numberUtils';
import {
  getHyperliquidTokenImageUris,
  parseDexCoin,
} from '@onekeyhq/shared/src/utils/perpsUtils';
import type { IPerpsAssetPosition } from '@onekeyhq/shared/types/hyperliquid';

import { simplePrice, simpleUsd } from '../../utils/simpleDisplay';
import { showAdjustPositionMarginDialog } from '../OrderInfoPanel/AdjustPositionMarginModal';
import { showSetTpslDialog } from '../OrderInfoPanel/SetTpslModal';

import {
  SimpleLiquidationDistance,
  SimpleLiquidationDistanceRow,
} from './SimpleLiquidationDistance';
import { SimpleSideLabel } from './SimpleSideLabel';
import { simplePerpsCardStyle, simplePerpsDividerStyle } from './simpleStyles';
import { SimplePositionTpsl } from './SimpleTpsl';
import { SimpleValue } from './SimpleValue';

import type { IPositionTpslOrders } from '../OrderInfoPanel/utils/positionTpslSnapshot';

function PositionLeverageText({
  leverage,
}: {
  leverage: IPerpsAssetPosition['position']['leverage'];
}) {
  const intl = useIntl();
  const mode = intl.formatMessage({
    id:
      leverage.type === 'cross'
        ? ETranslations.perp_trade_cross
        : ETranslations.perp_trade_isolated,
  });
  return (
    <SizableText size="$bodySm" color="$textSubdued" numberOfLines={1}>
      {`${mode} ${leverage.value}x`}
    </SizableText>
  );
}

export function SimplePositionCard({
  item,
  assetId,
  accountAddress,
  syncing,
  onShare,
  tpslOrders,
}: {
  item: IPerpsAssetPosition;
  assetId?: number;
  accountAddress: string | undefined;
  syncing?: boolean;
  onShare: () => void;
  tpslOrders?: IPositionTpslOrders;
}) {
  const { position } = item;
  const intl = useIntl();
  const navigation = useAppNavigation();
  const dialog = useInPageDialog();
  const actions = useHyperliquidActions();
  const [activeAccount] = usePerpsActiveAccountAtom();
  const pnl = new BigNumber(position.unrealizedPnl);
  const pnlColor = pnl.gte(0) ? '$textSuccess' : '$textCritical';
  const roi = new BigNumber(position.returnOnEquity).times(100);
  const owner =
    accountAddress &&
    activeAccount.accountAddress?.toLowerCase() === accountAddress.toLowerCase()
      ? accountAddress
      : undefined;
  const editProtection = () => {
    if (!owner || syncing) return;
    void actions.current.showSetPositionTpslUI({
      tradingUiMode: 'simple',
      position,
      expectedAccountAddress: owner,
      isMobile: true,
      navigation,
      onShowDialog: (params) => showSetTpslDialog({ ...params, intl }),
    });
  };
  return (
    <YStack
      testID="perps-simple-position-card"
      borderRadius="$6"
      {...simplePerpsCardStyle}
      p="$5"
      gap="$4"
    >
      <YStack gap="$1.5">
        <XStack justifyContent="space-between" alignItems="center" gap="$2">
          <XStack gap="$1.5" alignItems="center" flex={1} minWidth={0}>
            <SimpleSideLabel positionSize={position.szi} badge />
            <SizableText size="$headingMd" numberOfLines={1} flexShrink={1}>
              {parseDexCoin(position.coin).displayName}
            </SizableText>
            <PositionLeverageText leverage={position.leverage} />
          </XStack>
          <IconButton
            testID={`perps-simple-position-share-${position.coin}`}
            variant="tertiary"
            size="small"
            icon="ShareOutline"
            iconSize="$3.5"
            accessibilityLabel={intl.formatMessage({
              id: ETranslations.perps_share_position_title,
            })}
            disabled={syncing}
            onPress={onShare}
          />
        </XStack>
        <YStack gap="$1.5">
          <XStack
            height={32}
            alignItems="center"
            justifyContent="space-between"
            gap="$3"
          >
            <SizableText
              flexShrink={1}
              size="$heading2xl"
              lineHeight={32}
              includeFontPadding={false}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {simpleUsd(position.positionValue)}
            </SizableText>
            <SizableText
              flexShrink={1}
              textAlign="right"
              size="$heading2xl"
              lineHeight={32}
              includeFontPadding={false}
              color={pnlColor}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {`${pnl.gt(0) ? '+' : ''}${simpleUsd(position.unrealizedPnl)}`}
            </SizableText>
          </XStack>
          <XStack
            height={20}
            alignItems="center"
            justifyContent="space-between"
            gap="$3"
          >
            <SizableText
              flexShrink={1}
              size="$bodySm"
              lineHeight={20}
              numberOfLines={1}
              adjustsFontSizeToFit
              includeFontPadding={false}
              color="$textSubdued"
            >
              {`${formatLocalizedNumberString(new BigNumber(position.szi).abs().toFixed())} ${parseDexCoin(position.coin).displayName}`}
            </SizableText>
            <SizableText
              flexShrink={1}
              textAlign="right"
              size="$bodySm"
              lineHeight={20}
              numberOfLines={1}
              adjustsFontSizeToFit
              includeFontPadding={false}
              color={pnlColor}
            >
              {`${roi.gt(0) ? '+' : ''}${roi.isFinite() ? `${formatLocalizedNumberString(roi.toFixed(2))}%` : '--'}`}
            </SizableText>
          </XStack>
        </YStack>
      </YStack>
      <YStack height={1} {...simplePerpsDividerStyle} mx="$-5" />
      <YStack gap="$1">
        <SimpleValue
          compact
          label={intl.formatMessage({
            id: ETranslations.perp_position_entry_price,
          })}
          value={simplePrice(position.entryPx)}
        />
        <SimpleValue
          compact
          label={intl.formatMessage({
            id: ETranslations.perp_position_liq_price,
          })}
          value={
            new BigNumber(position.liquidationPx || '0').isZero()
              ? 'N/A'
              : simplePrice(position.liquidationPx)
          }
        />
        {owner ? (
          <SimpleLiquidationDistanceRow
            syncing={syncing}
            position={position}
            assetId={assetId}
          />
        ) : null}
        {position.leverage.type === 'isolated' ? (
          <SimpleValue
            testID="perps-simple-position-margin"
            actionIcon="PencilOutline"
            disabled={syncing}
            onPress={() => {
              if (!owner || syncing) return;
              showAdjustPositionMarginDialog({
                dialog,
                expectedAccountAddress: owner,
                coin: position.coin,
                intl,
                tradingUiMode: 'simple',
              });
            }}
            compact
            label={intl.formatMessage({
              id: ETranslations.perp_position_margin,
            })}
            value={simpleUsd(position.marginUsed)}
          />
        ) : null}
        <SimplePositionTpsl
          orders={tpslOrders}
          position={position}
          disabled={syncing}
          onEdit={editProtection}
        />
      </YStack>
    </YStack>
  );
}

export function SimplePositionSummary({
  item,
  assetId,
  accountAddress,
  onPress,
}: {
  item: IPerpsAssetPosition;
  assetId?: number;
  accountAddress?: string;
  onPress: () => void;
}) {
  const intl = useIntl();
  const [{ hideValue }] = useSettingsValuePersistAtom();
  // Keep the last layout while the liquidation badge is absent on resume.
  const detailsHeight = useRef<number | undefined>(undefined);
  const resumeHeight = accountAddress ? undefined : detailsHeight.current;
  const displayValue = (value: string) => (hideValue ? '****' : value);
  const { position } = item;
  const pnl = new BigNumber(position.unrealizedPnl);
  const roi = new BigNumber(position.returnOnEquity).times(100);
  const roiColor = roi.gte(0) ? '$textSuccess' : '$textCritical';
  const pnlColor = pnl.gte(0) ? '$textSuccess' : '$textCritical';
  let pnlDisplay = '--';
  if (pnl.isFinite()) {
    let sign = '';
    if (pnl.gt(0)) sign = '+';
    if (pnl.lt(0)) sign = '-';
    const decimals = pnl.abs().gt(0) && pnl.abs().lt(1) ? 4 : 2;
    pnlDisplay = `${sign}$${formatLocalizedNumberString(pnl.abs().toFixed(decimals))}`;
  }
  return (
    <Button
      testID={`perps-simple-position-${position.coin}`}
      variant="tertiary"
      borderWidth={0}
      childrenAsText={false}
      height="auto"
      minHeight={72}
      mx="$0"
      my="$0"
      p="$4"
      {...simplePerpsCardStyle}
      borderRadius="$6"
      onPress={onPress}
    >
      <XStack width="100%" gap="$2.5" alignItems="center">
        <Token
          size="lg"
          borderRadius="$full"
          tokenImageUris={getHyperliquidTokenImageUris(position.coin)}
          fallbackIcon="CryptoCoinOutline"
        />
        <YStack flex={1} minWidth={0} gap="$1">
          <XStack gap="$2" alignItems="baseline" justifyContent="space-between">
            <XStack gap="$1.5" alignItems="center" flex={1} minWidth={0}>
              <SizableText
                size="$bodyMdMedium"
                numberOfLines={1}
                flexShrink={1}
              >
                {parseDexCoin(position.coin).displayName}
              </SizableText>
              <LeverageBadge leverage={position.leverage.value} compact />
            </XStack>
            <SizableText
              size="$bodyMdMedium"
              color={hideValue ? '$textSubdued' : pnlColor}
              flexShrink={0}
            >
              {hideValue ? '****' : pnlDisplay}
            </SizableText>
          </XStack>
          <XStack gap="$2" alignItems="center" justifyContent="space-between">
            <XStack
              gap="$1.5"
              alignItems="center"
              flexWrap="wrap"
              flex={1}
              minWidth={0}
              minHeight={resumeHeight}
              alignContent={
                resumeHeight &&
                Math.round(resumeHeight) <= getTokenValue('$5', 'size')
                  ? 'center'
                  : undefined
              }
              onLayout={({ nativeEvent }) => {
                detailsHeight.current = nativeEvent.layout.height;
              }}
            >
              <SimpleSideLabel positionSize={position.szi} />
              <SizableText size="$bodySm" color="$textDisabled">
                |
              </SizableText>
              <SizableText size="$bodySm" color="$textSubdued">
                {intl.formatMessage({
                  id:
                    position.leverage.type === 'cross'
                      ? ETranslations.perp_trade_cross
                      : ETranslations.perp_trade_isolated,
                })}
              </SizableText>
              {accountAddress && !hideValue ? (
                <SimpleLiquidationDistance
                  position={position}
                  assetId={assetId}
                  accountAddress={accountAddress}
                />
              ) : null}
            </XStack>
            <SizableText
              size="$bodySm"
              flexShrink={0}
              color={hideValue ? '$textSubdued' : roiColor}
            >
              {displayValue(
                roi.isFinite()
                  ? `${roi.gt(0) ? '+' : ''}${formatLocalizedNumberString(roi.toFixed(2))}%`
                  : '--',
              )}
            </SizableText>
          </XStack>
        </YStack>
      </XStack>
    </Button>
  );
}
