import { useEffect, useLayoutEffect, useRef } from 'react';

import { useIsFocused } from '@react-navigation/native';
import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import {
  Badge,
  Icon,
  Notice,
  YStack,
  useInPageDialog,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { formatLocalizedNumberString } from '@onekeyhq/shared/src/utils/numberUtils';
import { parseDexCoin } from '@onekeyhq/shared/src/utils/perpsUtils';
import type { IPerpsAssetPosition } from '@onekeyhq/shared/types/hyperliquid';

import { usePerpsAccountScopedPositionsState } from '../../hooks/usePerpsAccountScopedActivePositions';
import { usePerpsAssetCtx } from '../../hooks/usePerpsAssetCtx';
import { PerpsAccountSelectorProviderMirror } from '../../PerpsAccountSelectorProviderMirror';
import { PerpsProviderMirror } from '../../PerpsProviderMirror';
import { isPerpsAccountAddressMatched } from '../../utils/accountScopedData';
import { simplePrice } from '../../utils/simpleDisplay';

import { SimpleValue } from './SimpleValue';

import type { GestureResponderEvent } from 'react-native';

type IPosition = IPerpsAssetPosition['position'];

const LIQUIDATION_WARNING_PERCENT = 30;

function useLiquidationDistance(
  position: IPosition | undefined,
  assetId?: number,
  focused = true,
) {
  // The Easy home already owns the all-asset feed. Read just this contract.
  const active = focused && assetId !== undefined;
  const { assetCtx, isLoading } = usePerpsAssetCtx({
    assetId: assetId ?? -1,
    active,
    skipMarkRequired: true,
  });
  if (!position) return undefined;
  const size = new BigNumber(position.szi);
  if (!size.isFinite() || size.isZero()) return undefined;

  // Fall back to the position snapshot until the market quote arrives.
  const mark =
    active && !isLoading
      ? new BigNumber(assetCtx.markPrice)
      : new BigNumber(position.positionValue).div(size.abs());
  if (!mark.isFinite() || !mark.gt(0)) return undefined;

  const isLong = size.gt(0);
  const liquidation = new BigNumber(position.liquidationPx ?? '');
  if (
    isLong &&
    position.leverage.type === 'cross' &&
    (position.liquidationPx === null || liquidation.isZero())
  ) {
    // Display the full downside range without inventing a liquidation price.
    return {
      mark,
      liquidation: null,
      percent: null,
      showWarning: false,
      isLong,
      label: '100%',
    };
  }
  if (!liquidation.isFinite() || !liquidation.gt(0)) return undefined;

  const gap = isLong ? mark.minus(liquidation) : liquidation.minus(mark);
  // A crossed threshold should never look like a growing safety margin.
  const percent = BigNumber.maximum(gap, 0).times(100).div(mark);
  const label =
    percent.gt(0) && percent.lt(0.01)
      ? `<${formatLocalizedNumberString('0.01')}%`
      : `${formatLocalizedNumberString(percent.toFixed(2))}%`;
  return {
    mark,
    liquidation,
    percent,
    showWarning: percent.lte(LIQUIDATION_WARNING_PERCENT),
    isLong,
    label,
  };
}

function LiquidationDetails({
  coin,
  assetId,
  accountAddress,
}: {
  coin: string;
  assetId?: number;
  accountAddress: string;
}) {
  const intl = useIntl();
  const { activePositions, accountAddress: owner } =
    usePerpsAccountScopedPositionsState();
  const position = activePositions.find(
    (item) => item.position.coin === coin,
  )?.position;
  const distance = useLiquidationDistance(position, assetId);
  if (
    !position ||
    !distance ||
    !isPerpsAccountAddressMatched({
      activeAccountAddress: accountAddress,
      dataAccountAddress: owner,
    })
  ) {
    return null;
  }
  const cross = position.leverage.type === 'cross';
  const priceLabel = intl.formatMessage({
    id: ETranslations.perp_position_liq_price,
  });
  const noticeProps = distance.showWarning
    ? ({ type: 'warning' } as const)
    : ({ type: 'success', icon: 'InfoCircleOutline' } as const);
  return (
    <YStack gap="$3">
      <SimpleValue
        compact
        label={intl.formatMessage({
          id: ETranslations.perp_position_mark_price,
        })}
        value={simplePrice(distance.mark)}
      />
      <SimpleValue
        compact
        label={
          cross
            ? `${priceLabel} (${intl.formatMessage({ id: ETranslations.perp_trade_cross })})`
            : priceLabel
        }
        value={distance.liquidation ? simplePrice(distance.liquidation) : 'N/A'}
      />
      <Notice
        {...noticeProps}
        title={
          distance.percent?.isZero()
            ? intl.formatMessage({
                id: ETranslations.perp_liquidation_threshold_reached__msg,
              })
            : intl.formatMessage(
                {
                  id: distance.isLong
                    ? ETranslations.perp_liquidation_distance_long__desc
                    : ETranslations.perp_liquidation_distance_short__desc,
                },
                { distance: distance.label },
              )
        }
        description={
          cross
            ? intl.formatMessage({
                id: ETranslations.perp_cross_liquidation_price__desc,
              })
            : undefined
        }
      />
    </YStack>
  );
}

export function SimpleLiquidationDistance({
  variant = 'badge',
  position,
  assetId,
  accountAddress,
}: {
  variant?: 'badge' | 'row';
  position: IPosition;
  assetId?: number;
  accountAddress?: string;
}) {
  const { coin } = position;
  const intl = useIntl();
  const focused = useIsFocused();
  const liveDistance = useLiquidationDistance(
    accountAddress ? position : undefined,
    assetId,
    focused && !!accountAddress,
  );
  // Without a live owner, repeat the last live value instead of mixing new
  // prices with an unconfirmed position.
  const lastLive = useRef<
    { position: IPosition; distance: typeof liveDistance } | undefined
  >(undefined);
  useLayoutEffect(() => {
    if (accountAddress) lastLive.current = { position, distance: liveDistance };
  });
  const last = lastLive.current;
  const lastDistance =
    last?.position.coin === coin &&
    last.position.szi === position.szi &&
    last.position.liquidationPx === position.liquidationPx
      ? last.distance
      : undefined;
  const distance = accountAddress ? liveDistance : lastDistance;
  const available = Boolean(distance);
  const dialog = useInPageDialog();
  const dialogRef = useRef<ReturnType<typeof dialog.show> | undefined>(
    undefined,
  );
  useEffect(
    () => () => {
      void dialogRef.current?.close();
      dialogRef.current = undefined;
    },
    [accountAddress, coin, assetId, available],
  );
  if (!distance) return null;
  const label = intl.formatMessage({
    id: ETranslations.perp_liquidation_distance__title,
  });
  const title = `${parseDexCoin(coin).displayName} ${label}`;
  const testID = `perps-simple-liquidation-${coin}`;
  const openDetails = () => {
    if (!accountAddress || dialogRef.current) return;
    const instance = dialog.show({
      title,
      showFooter: false,
      contentContainerProps: { pb: '$1' },
      boundedSheetLayout: true,
      fixedHeaderFooterHeight: 'auto',
      sheetDragArea: 'header',
      renderContent: (
        <PerpsAccountSelectorProviderMirror>
          <PerpsProviderMirror>
            <LiquidationDetails
              coin={coin}
              assetId={assetId}
              accountAddress={accountAddress}
            />
          </PerpsProviderMirror>
        </PerpsAccountSelectorProviderMirror>
      ),
      onClose: () => {
        if (dialogRef.current === instance) dialogRef.current = undefined;
      },
    });
    dialogRef.current = instance;
  };
  if (variant === 'row') {
    return (
      <SimpleValue
        compact
        testID={testID}
        label={label}
        value={distance.label}
      />
    );
  }
  let badgeLabel = distance.label;
  if (distance.percent?.gte(100)) {
    badgeLabel = distance.percent.gt(100) ? '≥100%' : '100%';
  }
  return (
    <Badge
      testID={testID}
      accessibilityRole={accountAddress ? 'button' : 'text'}
      accessibilityLabel={`${title}, ${badgeLabel}`}
      bg="$transparent"
      borderColor="$borderSubdued"
      borderWidth="$px"
      height="$5"
      py="$0"
      gap="$0.5"
      px="$1.5"
      borderRadius="$full"
      hitSlop={6}
      pressStyle={accountAddress ? { opacity: 0.6 } : undefined}
      onPress={(event: GestureResponderEvent) => {
        event.stopPropagation();
        openDetails();
      }}
    >
      <Icon
        name={distance.showWarning ? 'ErrorOutline' : 'InfoCircleOutline'}
        size="$3"
        color="$iconSubdued"
      />
      <Badge.Text>{badgeLabel}</Badge.Text>
      <Icon name="ChevronRightSmallOutline" size="$3" color="$iconSubdued" />
    </Badge>
  );
}
