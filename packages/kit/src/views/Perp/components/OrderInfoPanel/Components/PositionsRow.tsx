import { memo, useCallback, useMemo, useRef, useState } from 'react';

import BigNumber from 'bignumber.js';
import { useAtomValue } from 'jotai';
import { selectAtom } from 'jotai/utils';
import { isEqual } from 'lodash';
import { useIntl } from 'react-intl';
import { Platform } from 'react-native';

import {
  Button,
  DashText,
  DebugRenderTracker,
  Divider,
  Icon,
  IconButton,
  SizableText,
  Tooltip,
  XStack,
  YStack,
  useInPageDialog,
} from '@onekeyhq/components';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useHyperliquidActions } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import {
  type IPerpsCustomSettings,
  perpsCustomSettingsAtom,
  usePerpsActiveAccountAtom,
  usePerpsCustomSettingsAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { INumberFormatProps } from '@onekeyhq/shared/src/utils/numberUtils';
import {
  formatLocalizedNumberString,
  numberFormat,
} from '@onekeyhq/shared/src/utils/numberUtils';
import { getTpSlKind } from '@onekeyhq/shared/src/utils/perpsTpSlUtils';
import {
  getValidPriceDecimals,
  parseDexCoin,
} from '@onekeyhq/shared/src/utils/perpsUtils';
import type {
  IPerpsAssetPosition,
  IUserFunding,
} from '@onekeyhq/shared/types/hyperliquid/sdk';

import { usePerpsAccountScopedOpenOrdersByCoin } from '../../../hooks/usePerpsAccountScopedOpenOrdersByCoin';
import { usePerpsMidPrice } from '../../../hooks/usePerpsMidPrice';
import { useShowPositionShare } from '../../../hooks/useShowPositionShare';
import { PerpTestIDs } from '../../../testIDs';
import { PERP_TEXT_ACTION_HOVER_STYLE } from '../../../utils/styleUtils';
import { PositionLeverageBadge } from '../../PositionLeverageBadge';
import { showAddPositionDialog } from '../AddPositionDialog';
import { showAdjustPositionMarginDialog } from '../AdjustPositionMarginModal';
import { showClosePositionDialog } from '../ClosePositionModal';
import { showReversePositionDialog } from '../ReversePositionModal';
import { showSetTpslDialog } from '../SetTpslModal';
import { calcCellAlign, getColumnStyle } from '../utils';
import { MOBILE_POSITION_ACTION_TEXT_SIZE } from '../utils/positionActionPresentation';
import {
  PERP_DESKTOP_TABLE_ROW_PADDING_LEFT,
  PERP_DESKTOP_TABLE_ROW_PADDING_RIGHT,
} from '../utils/tableLayout';

import { DesktopActionIconButton } from './DesktopActionIconButton';
import {
  PositionFundingDetails,
  showPositionFundingDetailsDialog,
} from './PositionFundingDetails';

import type { IColumnConfig, IRenderMode } from '../List/CommonTableListView';

export interface IPositionRowItem {
  index: number;
  accountAddress: string | undefined;
  activePosition: IPerpsAssetPosition;
  assetId?: number;
}

interface IPositionRowProps {
  mockedPosition: IPositionRowItem;
  isResuming?: boolean;
  cellMinWidth: number;
  columnConfigs: IColumnConfig[];
  handleViewTpslOrders: () => void;
  isMobile?: boolean;
  renderMode?: IRenderMode;
  isHovered?: boolean;
  onHoverChange?: (index: number | null) => void;
  fundingHistory: IUserFunding[];
  isFundingHistoryLoading: boolean;
  isFundingHistoryError: boolean;
}

interface IAssetInfo {
  assetSymbol: string;
  rawCoin: string;
  leverage: number | string;
  assetColor: string;
  assetMarkerColor: string;
  assetBadgeBgColor: string;
  assetBadgeTextColor: string;
  leverageType: string;
}

interface ISizeInfo {
  sizeAbsFormatted: string | number;
  sizeValue: string | number;
}

interface IPriceInfo {
  entryPriceFormatted: string;
  liquidationPriceFormatted: string;
}

interface IOtherInfo {
  unrealizedPnl: string | number;
  marginUsedFormatted: string | number;
  fundingAllTimeFormatted: string;
  fundingSinceOpenFormatted: string;
  fundingSinceChangeFormatted: string;
  fundingAllPlusOrMinus: string;
  fundingAllTimeColor: string;
  fundingSinceOpenPlusOrMinus: string;
  fundingSinceOpenColor: string;
  fundingSinceChangePlusOrMinus: string;
  fundingSinceChangeColor: string;
  roiPercent: string;
  pnlColor: string;
  pnlPlusOrMinus: string;
}

function MarkPrice({ coin }: { coin: string }) {
  const { midFormattedByDecimals } = usePerpsMidPrice({
    coin,
  });

  return useMemo(
    () => (
      <DebugRenderTracker position="bottom-right" name="MarkPrice" offsetY={10}>
        <SizableText numberOfLines={1} ellipsizeMode="tail" size="$bodySm">
          {midFormattedByDecimals
            ? formatLocalizedNumberString(midFormattedByDecimals)
            : midFormattedByDecimals}
        </SizableText>
      </DebugRenderTracker>
    ),
    [midFormattedByDecimals],
  );
}

const PositionRowDesktopSymbolAndLeverage = memo(
  ({
    columnConfig,
    assetInfo,
    onChangeAsset,
  }: {
    columnConfig: IColumnConfig;
    assetInfo: IAssetInfo;
    onChangeAsset: () => void;
  }) => {
    return (
      <DebugRenderTracker
        position="bottom-right"
        name="PositionRowDesktopSymbolAndLeverage"
      >
        <XStack
          {...getColumnStyle(columnConfig)}
          alignItems="center"
          justifyContent={calcCellAlign(columnConfig.align)}
          gap="$2"
        >
          <XStack alignItems="center" gap="$2">
            <Divider
              vertical
              height={30}
              borderWidth={2}
              borderRadius={2}
              borderColor={assetInfo.assetMarkerColor}
            />
            <YStack>
              <SizableText
                numberOfLines={1}
                ellipsizeMode="tail"
                size="$bodySmMedium"
                fontWeight={600}
                color={assetInfo.assetColor}
                hoverStyle={{ fontWeight: 700 }}
                pressStyle={{ fontWeight: 700 }}
                alignSelf="flex-start"
                maxWidth="100%"
                onPress={onChangeAsset}
                cursor="pointer"
              >
                {assetInfo.assetSymbol}
              </SizableText>

              <SizableText
                size="$bodySm"
                lineHeight={20}
                color="$textSubdued"
                fontSize={12}
              >
                {assetInfo.leverageType} {assetInfo.leverage}x
              </SizableText>
            </YStack>
          </XStack>
        </XStack>
      </DebugRenderTracker>
    );
  },
);
PositionRowDesktopSymbolAndLeverage.displayName =
  'PositionRowDesktopSymbolAndLeverage';

const PositionRowDesktopPositionSize = memo(
  ({
    columnConfig,
    sizeInfo,
  }: {
    columnConfig: IColumnConfig;
    sizeInfo: ISizeInfo;
  }) => {
    return (
      <DebugRenderTracker
        position="bottom-right"
        name="PositionRowDesktopPositionSize"
      >
        <YStack
          {...getColumnStyle(columnConfig)}
          justifyContent="center"
          alignItems={calcCellAlign(columnConfig.align)}
        >
          <SizableText numberOfLines={1} ellipsizeMode="tail" size="$bodySm">
            {`${sizeInfo.sizeAbsFormatted}`}
          </SizableText>
          <SizableText
            numberOfLines={1}
            ellipsizeMode="tail"
            size="$bodySm"
            color="$textSubdued"
          >
            {`${sizeInfo.sizeValue}`}
          </SizableText>
        </YStack>
      </DebugRenderTracker>
    );
  },
);
PositionRowDesktopPositionSize.displayName = 'PositionRowDesktopPositionSize';

const PositionRowDesktopEntryPrice = memo(
  ({
    columnConfig,
    priceInfo,
  }: {
    columnConfig: IColumnConfig;
    priceInfo: IPriceInfo;
  }) => {
    return (
      <DebugRenderTracker
        position="bottom-right"
        name="PositionRowDesktopEntryPrice"
      >
        <XStack
          {...getColumnStyle(columnConfig)}
          justifyContent={calcCellAlign(columnConfig.align)}
          alignItems="center"
        >
          <SizableText numberOfLines={1} ellipsizeMode="tail" size="$bodySm">
            {priceInfo.entryPriceFormatted}
          </SizableText>
        </XStack>
      </DebugRenderTracker>
    );
  },
);
PositionRowDesktopEntryPrice.displayName = 'PositionRowDesktopEntryPrice';

const PositionRowDesktopMarkPrice = memo(
  ({ columnConfig, coin }: { columnConfig: IColumnConfig; coin: string }) => {
    const { midFormattedByDecimals } = usePerpsMidPrice({ coin });
    return (
      <XStack
        {...getColumnStyle(columnConfig)}
        justifyContent={calcCellAlign(columnConfig.align)}
        alignItems="center"
      >
        <DebugRenderTracker
          position="bottom-right"
          name="MarkPrice"
          offsetY={10}
        >
          <SizableText numberOfLines={1} ellipsizeMode="tail" size="$bodySm">
            {midFormattedByDecimals
              ? formatLocalizedNumberString(midFormattedByDecimals)
              : midFormattedByDecimals}
          </SizableText>
        </DebugRenderTracker>
      </XStack>
    );
  },
);
PositionRowDesktopMarkPrice.displayName = 'PositionRowDesktopMarkPrice';

const PositionRowDesktopLiqPrice = memo(
  ({
    columnConfig,
    priceInfo,
  }: {
    columnConfig: IColumnConfig;
    priceInfo: IPriceInfo;
  }) => {
    return (
      <DebugRenderTracker
        position="bottom-right"
        name="PositionRowDesktopLiqPrice"
      >
        <XStack
          {...getColumnStyle(columnConfig)}
          justifyContent={calcCellAlign(columnConfig.align)}
          alignItems="center"
        >
          <SizableText numberOfLines={1} ellipsizeMode="tail" size="$bodySm">
            {priceInfo.liquidationPriceFormatted}
          </SizableText>
        </XStack>
      </DebugRenderTracker>
    );
  },
);
PositionRowDesktopLiqPrice.displayName = 'PositionRowDesktopLiqPrice';

const PositionRowDesktopPnL = memo(
  ({
    columnConfig,
    otherInfo,
    onShare,
  }: {
    columnConfig: IColumnConfig;
    otherInfo: IOtherInfo;
    onShare: () => void;
  }) => {
    return (
      <DebugRenderTracker position="bottom-right" name="PositionRowDesktopPnL">
        <XStack
          {...getColumnStyle(columnConfig)}
          justifyContent={calcCellAlign(columnConfig.align)}
          alignItems="center"
          gap="$1"
        >
          <SizableText
            size="$bodySm"
            color={otherInfo.pnlColor}
            numberOfLines={1}
            ellipsizeMode="tail"
          >
            {`${otherInfo.pnlPlusOrMinus}${otherInfo.unrealizedPnl}(${otherInfo.pnlPlusOrMinus}${otherInfo.roiPercent}%)`}
          </SizableText>
          <DesktopActionIconButton
            testID="perp-position-row-desktop-pn-l-icon-btn"
            icon="ShareOutline"
            size="medium"
            iconSize="$4"
            onPress={onShare}
          />
        </XStack>
      </DebugRenderTracker>
    );
  },
);
PositionRowDesktopPnL.displayName = 'PositionRowDesktopPnL';

const PositionRowDesktopMargin = memo(
  ({
    columnConfig,
    otherInfo,
    isIsolatedMode,
    onAdjustMargin,
  }: {
    columnConfig: IColumnConfig;
    otherInfo: IOtherInfo;
    isIsolatedMode: boolean;
    onAdjustMargin: () => void;
  }) => {
    return (
      <DebugRenderTracker
        position="bottom-right"
        name="PositionRowDesktopMargin"
      >
        <XStack
          {...getColumnStyle(columnConfig)}
          justifyContent={calcCellAlign(columnConfig.align)}
          alignItems="center"
        >
          <XStack alignItems="center" gap="$1">
            <SizableText
              numberOfLines={1}
              ellipsizeMode="tail"
              size="$bodySm"
            >{`${otherInfo.marginUsedFormatted}`}</SizableText>
            {isIsolatedMode ? (
              <DesktopActionIconButton
                testID="perp-position-row-desktop-margin-icon-btn"
                icon="PencilOutline"
                iconSize="$4"
                onPress={onAdjustMargin}
              />
            ) : null}
          </XStack>
        </XStack>
      </DebugRenderTracker>
    );
  },
);
PositionRowDesktopMargin.displayName = 'PositionRowDesktopMargin';

const PositionRowDesktopFunding = memo(
  ({
    columnConfig,
    otherInfo,
    coin,
    assetId,
    signedSize,
    fundingHistory,
    isFundingHistoryLoading,
    isFundingHistoryError,
  }: {
    columnConfig: IColumnConfig;
    otherInfo: IOtherInfo;
    coin: string;
    assetId?: number;
    signedSize: string;
    fundingHistory: IUserFunding[];
    isFundingHistoryLoading: boolean;
    isFundingHistoryError: boolean;
  }) => {
    return (
      <DebugRenderTracker
        position="bottom-right"
        name="PositionRowDesktopFunding"
      >
        <XStack
          {...getColumnStyle(columnConfig)}
          justifyContent={calcCellAlign(columnConfig.align)}
          alignItems="center"
        >
          <Tooltip
            hovering
            closeOnScroll
            placement="top"
            contentProps={{ p: 0, maxWidth: 300 }}
            renderTrigger={
              <SizableText
                numberOfLines={1}
                ellipsizeMode="tail"
                size="$bodySm"
                color={otherInfo.fundingSinceOpenColor}
                cursor="help"
              >{`${otherInfo.fundingSinceOpenPlusOrMinus}$${otherInfo.fundingSinceOpenFormatted}`}</SizableText>
            }
            renderContent={
              <PositionFundingDetails
                coin={coin}
                assetId={assetId}
                signedSize={signedSize}
                fundingHistory={fundingHistory}
                isFundingHistoryLoading={isFundingHistoryLoading}
                isFundingHistoryError={isFundingHistoryError}
              />
            }
          />
        </XStack>
      </DebugRenderTracker>
    );
  },
);
PositionRowDesktopFunding.displayName = 'PositionRowDesktopFunding';

const PositionRowDesktopTPSL = memo(
  ({
    columnConfig,
    coin,
    onSetTpsl,
    onViewTpslOrders,
  }: {
    columnConfig: IColumnConfig;
    coin: string;
    onSetTpsl: () => void;
    onViewTpslOrders: () => void;
  }) => {
    const intl = useIntl();
    const [settings] = usePerpsCustomSettingsAtom();
    const canSetTpsl = settings.positionActionVisibility?.tpsl !== false;
    const currentAssetOpenOrders = usePerpsAccountScopedOpenOrdersByCoin(coin);
    const tpslInfo = useMemo(() => {
      const emptyPrice = '--';
      let tpPrice = emptyPrice;
      let slPrice = emptyPrice;
      let showOrder = false; // show goToOrders button
      let hasNonPositionTpslOrder = false;

      currentAssetOpenOrders.forEach((order) => {
        if (order.isPositionTpsl) {
          // Reuse the shared classifier so 'Trigger'-form position TP/SL (whose
          // orderType is not Take/Stop-prefixed) is recognized here too, instead
          // of showing --/-- while the chart line renders fine.
          const kind = getTpSlKind(order);
          if (kind === 'tp') {
            tpPrice = order.triggerPx;
          } else if (kind === 'sl') {
            slPrice = order.triggerPx;
          }
        } else if (order.reduceOnly && getTpSlKind(order)) {
          hasNonPositionTpslOrder = true;
        }
      });

      if (
        hasNonPositionTpslOrder &&
        tpPrice === emptyPrice &&
        slPrice === emptyPrice
      ) {
        showOrder = true;
      }

      return {
        tpsl: `${formatLocalizedNumberString(
          tpPrice,
        )}/${formatLocalizedNumberString(slPrice)}`,
        showOrder,
      };
    }, [currentAssetOpenOrders]);

    return (
      <DebugRenderTracker position="bottom-right" name="PositionRowDesktopTPSL">
        <XStack
          {...getColumnStyle(columnConfig)}
          justifyContent={calcCellAlign(columnConfig.align)}
          alignItems="center"
        >
          {tpslInfo.showOrder ? (
            <XStack alignItems="center" gap="$1">
              <SizableText
                hoverStyle={PERP_TEXT_ACTION_HOVER_STYLE}
                color="$bgAccent"
                size="$bodySmMedium"
                onPress={onViewTpslOrders}
                cursor="pointer"
              >
                {intl.formatMessage({
                  id: ETranslations.perp_position_view_orders,
                })}
              </SizableText>
              {canSetTpsl ? (
                <DesktopActionIconButton
                  testID="perp-icon-btn"
                  icon="HighlightOutline"
                  iconSize="$3.5"
                  onPress={onSetTpsl}
                />
              ) : null}
            </XStack>
          ) : (
            <XStack
              alignItems="center"
              gap="$1"
              // oxlint-disable-next-line onekey/no-unsafe-android-fabric-flattening -- The desktop position row only mounts outside native.
              cursor={canSetTpsl ? 'pointer' : undefined}
              onPress={canSetTpsl ? onSetTpsl : undefined}
            >
              <SizableText
                numberOfLines={1}
                ellipsizeMode="tail"
                size="$bodySmMedium"
              >
                {tpslInfo.tpsl}
              </SizableText>
              {canSetTpsl ? (
                <DesktopActionIconButton
                  testID="perp-icon-btn"
                  icon="HighlightOutline"
                  iconSize="$3.5"
                />
              ) : null}
            </XStack>
          )}
        </XStack>
      </DebugRenderTracker>
    );
  },
);
PositionRowDesktopTPSL.displayName = 'PositionRowDesktopTPSL';

const PositionRowDesktopActions = memo(
  ({
    columnConfig,
    onAddPosition,
    onReversePosition,
    onClosePosition,
  }: {
    columnConfig: IColumnConfig;
    onAddPosition: () => void;
    onReversePosition: () => void;
    onClosePosition: (type: 'market' | 'limit') => void;
  }) => {
    const intl = useIntl();
    const [settings] = usePerpsCustomSettingsAtom();
    return (
      <DebugRenderTracker
        position="bottom-right"
        name="PositionRowDesktopActions"
        offsetY={10}
      >
        <XStack
          {...getColumnStyle(columnConfig)}
          justifyContent={calcCellAlign(columnConfig.align)}
          alignItems="center"
          gap="$2"
        >
          {settings.positionActionVisibility?.add !== false ? (
            <XStack
              onPress={onAddPosition}
              cursor="pointer"
              hoverStyle={PERP_TEXT_ACTION_HOVER_STYLE}
            >
              <SizableText
                testID={PerpTestIDs.PositionAddButton}
                color="$bgAccent"
                size="$bodySmMedium"
              >
                {intl.formatMessage({
                  id: ETranslations.add_position__action,
                })}
              </SizableText>
            </XStack>
          ) : null}
          {settings.positionActionVisibility?.reverse !== false ? (
            <XStack
              onPress={onReversePosition}
              cursor="pointer"
              hoverStyle={PERP_TEXT_ACTION_HOVER_STYLE}
            >
              <SizableText
                testID={PerpTestIDs.PositionReverseButton}
                color="$bgAccent"
                size="$bodySmMedium"
              >
                {intl.formatMessage({
                  id: ETranslations.perp_reverse_position__action,
                })}
              </SizableText>
            </XStack>
          ) : null}
          {settings.positionActionVisibility?.close !== false ? (
            <>
              <XStack
                onPress={() => onClosePosition('market')}
                cursor="pointer"
                hoverStyle={PERP_TEXT_ACTION_HOVER_STYLE}
              >
                <SizableText color="$bgAccent" size="$bodySmMedium">
                  {intl.formatMessage({
                    id: ETranslations.perp_position_market,
                  })}
                </SizableText>
              </XStack>
              <XStack
                onPress={() => onClosePosition('limit')}
                cursor="pointer"
                hoverStyle={PERP_TEXT_ACTION_HOVER_STYLE}
              >
                <SizableText color="$bgAccent" size="$bodySmMedium">
                  {intl.formatMessage({
                    id: ETranslations.perp_position_limit,
                  })}
                </SizableText>
              </XStack>
            </>
          ) : null}
        </XStack>
      </DebugRenderTracker>
    );
  },
);
PositionRowDesktopActions.displayName = 'PositionRowDesktopActions';

interface IPositionRowDesktopProps {
  mockedPosition: IPositionRowItem;
  cellMinWidth: number;
  columnConfigs: IColumnConfig[];
  assetInfo: IAssetInfo;
  sizeInfo: ISizeInfo;
  priceInfo: IPriceInfo;
  otherInfo: IOtherInfo;
  coin: string;
  isIsolatedMode: boolean;
  onChangeAsset: () => void;
  onSetTpsl: () => void;
  onAddPosition: () => void;
  onReversePosition: () => void;
  onClosePosition: (type: 'market' | 'limit') => void;
  onAdjustMargin: () => void;
  onViewTpslOrders: () => void;
  onShare: () => void;
  renderMode?: IRenderMode;
  isHovered?: boolean;
  onHoverChange?: (index: number | null) => void;
  fundingHistory: IUserFunding[];
  isFundingHistoryLoading: boolean;
  isFundingHistoryError: boolean;
}

const PositionRowDesktop = memo(
  ({
    mockedPosition,
    cellMinWidth,
    columnConfigs,
    assetInfo,
    sizeInfo,
    priceInfo,
    otherInfo,
    coin,
    isIsolatedMode,
    onChangeAsset,
    onSetTpsl,
    onAddPosition,
    onReversePosition,
    onClosePosition,
    onAdjustMargin,
    onViewTpslOrders,
    onShare,
    renderMode = 'full',
    isHovered,
    onHoverChange,
    fundingHistory,
    isFundingHistoryLoading,
    isFundingHistoryError,
  }: IPositionRowDesktopProps) => {
    const isOddRow = mockedPosition.index % 2 === 1;
    const baseBgColor = isOddRow ? '$bgSubdued' : '$bgApp';
    const bgColor = isHovered ? '$bgHover' : baseBgColor;

    const shouldRenderLeft = renderMode === 'full' || renderMode === 'left';
    const shouldRenderRight = renderMode === 'full' || renderMode === 'right';

    return (
      <DebugRenderTracker
        position="left-center"
        offsetX={10}
        name="PositionRowDesktop"
      >
        <XStack
          minWidth={renderMode === 'full' ? cellMinWidth : undefined}
          py="$1.5"
          pl={PERP_DESKTOP_TABLE_ROW_PADDING_LEFT}
          pr={PERP_DESKTOP_TABLE_ROW_PADDING_RIGHT}
          display="flex"
          flex={1}
          alignItems="center"
          backgroundColor={bgColor}
          onHoverIn={() => onHoverChange?.(mockedPosition.index)}
          onHoverOut={() => onHoverChange?.(null)}
        >
          {shouldRenderLeft ? (
            <>
              <PositionRowDesktopSymbolAndLeverage
                columnConfig={columnConfigs[0]}
                assetInfo={assetInfo}
                onChangeAsset={onChangeAsset}
              />
              <PositionRowDesktopPositionSize
                columnConfig={columnConfigs[1]}
                sizeInfo={sizeInfo}
              />
              <PositionRowDesktopEntryPrice
                columnConfig={columnConfigs[2]}
                priceInfo={priceInfo}
              />
              <PositionRowDesktopMarkPrice
                columnConfig={columnConfigs[3]}
                coin={coin}
              />
              <PositionRowDesktopLiqPrice
                columnConfig={columnConfigs[4]}
                priceInfo={priceInfo}
              />
              <PositionRowDesktopPnL
                columnConfig={columnConfigs[5]}
                otherInfo={otherInfo}
                onShare={onShare}
              />
              <PositionRowDesktopMargin
                columnConfig={columnConfigs[6]}
                otherInfo={otherInfo}
                isIsolatedMode={isIsolatedMode}
                onAdjustMargin={onAdjustMargin}
              />
              <PositionRowDesktopFunding
                columnConfig={columnConfigs[7]}
                otherInfo={otherInfo}
                coin={coin}
                assetId={mockedPosition.assetId}
                signedSize={mockedPosition.activePosition.position.szi}
                fundingHistory={fundingHistory}
                isFundingHistoryLoading={isFundingHistoryLoading}
                isFundingHistoryError={isFundingHistoryError}
              />
              <PositionRowDesktopTPSL
                columnConfig={columnConfigs[8]}
                coin={coin}
                onSetTpsl={onSetTpsl}
                onViewTpslOrders={onViewTpslOrders}
              />
            </>
          ) : null}
          {shouldRenderRight ? (
            <PositionRowDesktopActions
              columnConfig={columnConfigs[9]}
              onAddPosition={onAddPosition}
              onReversePosition={onReversePosition}
              onClosePosition={onClosePosition}
            />
          ) : null}
        </XStack>
      </DebugRenderTracker>
    );
  },
);
PositionRowDesktop.displayName = 'PositionRowDesktop';

const PositionRowMobileHeader = memo(
  ({
    side,
    assetInfo,
    onChangeAsset,
    onShare,
  }: {
    side: 'long' | 'short';
    assetInfo: IAssetInfo;
    onChangeAsset: () => void;
    onShare?: () => void;
  }) => {
    const intl = useIntl();

    return (
      <XStack justifyContent="space-between" flex={1} position="relative">
        <XStack flex={1} gap="$2" alignItems="center">
          <XStack
            w="$4"
            h="$4"
            justifyContent="center"
            alignItems="center"
            borderRadius={2}
            backgroundColor={assetInfo.assetBadgeBgColor}
          >
            <SizableText
              size="$bodySmMedium"
              color={assetInfo.assetBadgeTextColor}
            >
              {side === 'long'
                ? intl.formatMessage({
                    id: ETranslations.perp_position_b,
                  })
                : intl.formatMessage({
                    id: ETranslations.perp_position_s,
                  })}
            </SizableText>
          </XStack>
          <SizableText
            size="$bodyMdMedium"
            color="$text"
            onPress={onChangeAsset}
            cursor="pointer"
          >
            {assetInfo.assetSymbol}
          </SizableText>
          <PositionLeverageBadge
            marginMode={assetInfo.leverageType}
            leverage={assetInfo.leverage}
          />
        </XStack>
        <IconButton
          testID="perp-icon-btn"
          variant="tertiary"
          size="small"
          icon="ShareOutline"
          iconSize="$3.5"
          disabled={!onShare}
          onPress={onShare}
        />
      </XStack>
    );
  },
);
PositionRowMobileHeader.displayName = 'PositionRowMobileHeader';

const PositionRowMobilePnLAndROE = memo(
  ({ otherInfo }: { otherInfo: IOtherInfo }) => {
    const intl = useIntl();

    return (
      <XStack
        width="100%"
        justifyContent="space-between"
        alignItems="center"
        position="relative"
      >
        <YStack gap="$1" flexGrow={1} flexBasis={0} minWidth={0}>
          <SizableText size="$bodySm" color="$textSubdued">
            {intl.formatMessage({
              id: ETranslations.perp_position_pnl_mobile,
            })}
          </SizableText>
          <SizableText
            size="$bodyLgMedium"
            color={otherInfo.pnlColor}
            flexShrink={1}
            minWidth={0}
            numberOfLines={platformEnv.isNative ? 1 : 2}
            adjustsFontSizeToFit
            minimumFontScale={0.7}
          >
            {`${otherInfo.pnlPlusOrMinus}${otherInfo.unrealizedPnl}`}
          </SizableText>
        </YStack>
        <YStack
          gap="$1"
          flexGrow={1}
          flexBasis={0}
          minWidth={0}
          alignItems="flex-end"
        >
          <SizableText size="$bodySm" color="$textSubdued">
            {intl.formatMessage({
              id: ETranslations.perp_share_roe,
            })}
          </SizableText>
          <SizableText
            size="$bodyLgMedium"
            color={otherInfo.pnlColor}
            flexShrink={1}
            minWidth={0}
            numberOfLines={platformEnv.isNative ? 1 : 2}
            adjustsFontSizeToFit
            minimumFontScale={0.7}
          >
            {`${otherInfo.pnlPlusOrMinus}${otherInfo.roiPercent}%`}
          </SizableText>
        </YStack>
      </XStack>
    );
  },
);
PositionRowMobilePnLAndROE.displayName = 'PositionRowMobilePnLAndROE';

const PositionRowMobilePositionSize = memo(
  ({
    assetInfo,
    sizeInfo,
    isSizeViewChange,
    onSizeViewChange,
  }: {
    assetInfo: IAssetInfo;
    sizeInfo: ISizeInfo;
    isSizeViewChange: boolean;
    onSizeViewChange: () => void;
  }) => {
    const intl = useIntl();

    return (
      <YStack
        gap="$1"
        flexGrow={1.35}
        flexBasis={0}
        minWidth={0}
        position="relative"
      >
        <XStack
          alignItems="center"
          gap="$1"
          onPress={onSizeViewChange}
          cursor="default"
        >
          <XStack alignItems="center" gap="$0.5">
            <SizableText size="$bodySm" color="$textSubdued">
              {intl.formatMessage({
                id: ETranslations.perp_position_position_size,
              })}
            </SizableText>
            <SizableText size="$bodySm" color="$textSubdued">
              {isSizeViewChange ? '(USD)' : `(${assetInfo.assetSymbol})`}
            </SizableText>
          </XStack>
          <Icon name="RepeatOutline" size="$3" color="$textSubdued" />
        </XStack>
        <XStack alignItems="center" gap="$1">
          <SizableText
            size="$bodyMdMedium"
            flexShrink={1}
            minWidth={0}
            numberOfLines={platformEnv.isNative ? 1 : 2}
            adjustsFontSizeToFit
            minimumFontScale={0.7}
          >
            {isSizeViewChange
              ? `$${sizeInfo.sizeValue}`
              : sizeInfo.sizeAbsFormatted}
          </SizableText>
        </XStack>
      </YStack>
    );
  },
);
PositionRowMobilePositionSize.displayName = 'PositionRowMobilePositionSize';

const PositionRowMobileMargin = memo(
  ({
    marginUsedFormatted,
    isIsolatedMode,
    onAdjustMargin,
  }: {
    marginUsedFormatted: IOtherInfo['marginUsedFormatted'];
    isIsolatedMode: boolean;
    onAdjustMargin?: () => void;
  }) => {
    const intl = useIntl();

    return (
      <YStack
        gap="$1"
        flexGrow={0.65}
        flexBasis={0}
        minWidth={0}
        alignItems="flex-start"
        position="relative"
      >
        <SizableText size="$bodySm" color="$textSubdued">
          {intl.formatMessage({
            id: ETranslations.perp_position_margin,
          })}
        </SizableText>
        <XStack alignItems="center" gap="$1">
          <SizableText
            size="$bodyMdMedium"
            flexShrink={1}
            minWidth={0}
            numberOfLines={platformEnv.isNative ? 1 : 2}
            adjustsFontSizeToFit
            minimumFontScale={0.7}
          >
            {marginUsedFormatted}
          </SizableText>
          {isIsolatedMode ? (
            <IconButton
              testID="perp-intl-icon-btn"
              variant="tertiary"
              size="small"
              icon="PencilOutline"
              iconSize="$3"
              disabled={!onAdjustMargin}
              onPress={onAdjustMargin}
              cursor="default"
            />
          ) : null}
        </XStack>
      </YStack>
    );
  },
);
PositionRowMobileMargin.displayName = 'PositionRowMobileMargin';

const PositionRowMobileEntryPrice = memo(
  ({ priceInfo }: { priceInfo: IPriceInfo }) => {
    const intl = useIntl();

    return (
      <YStack
        gap="$1"
        flexGrow={1}
        flexBasis={0}
        minWidth={0}
        alignItems="flex-end"
        position="relative"
      >
        <SizableText size="$bodySm" color="$textSubdued">
          {intl.formatMessage({
            id: ETranslations.perp_position_entry_price,
          })}
        </SizableText>
        <SizableText
          size="$bodyMdMedium"
          flexShrink={1}
          minWidth={0}
          numberOfLines={platformEnv.isNative ? 1 : 2}
          adjustsFontSizeToFit
          minimumFontScale={0.7}
        >
          {priceInfo.entryPriceFormatted}
        </SizableText>
      </YStack>
    );
  },
);
PositionRowMobileEntryPrice.displayName = 'PositionRowMobileEntryPrice';

const PositionRowMobileFunding = memo(
  ({
    fundingColor,
    fundingText,
    coin,
    assetId,
  }: {
    fundingColor: string;
    fundingText: string;
    coin: string;
    assetId?: number;
  }) => {
    const intl = useIntl();
    const handleOpenFundingDetails = useCallback(() => {
      showPositionFundingDetailsDialog({
        coin,
        assetId,
        title: intl.formatMessage({
          id: ETranslations.perp_position_funding_2,
        }),
      });
    }, [assetId, coin, intl]);

    return (
      <YStack
        gap="$1"
        flexGrow={1.35}
        flexBasis={0}
        minWidth={0}
        position="relative"
        onPress={handleOpenFundingDetails}
        pressStyle={{ opacity: 0.7 }}
      >
        <DashText size="$bodySm" color="$textSubdued" dashThickness={0.5}>
          {intl.formatMessage({
            id: ETranslations.perp_position_funding_2,
          })}
        </DashText>

        <SizableText
          size="$bodyMdMedium"
          color={fundingColor}
          flexShrink={1}
          minWidth={0}
          numberOfLines={platformEnv.isNative ? 1 : 2}
          adjustsFontSizeToFit
          minimumFontScale={0.7}
        >
          {fundingText}
        </SizableText>
      </YStack>
    );
  },
);
PositionRowMobileFunding.displayName = 'PositionRowMobileFunding';

const PositionRowMobileTPSL = memo(({ coin }: { coin: string }) => {
  const intl = useIntl();
  const currentAssetOpenOrders = usePerpsAccountScopedOpenOrdersByCoin(coin);
  const tpslInfo = useMemo(() => {
    const emptyPrice = '--';
    let tpPrice = emptyPrice;
    let slPrice = emptyPrice;
    // Mobile only displays price, doesn't need showOrder logic
    currentAssetOpenOrders.forEach((order) => {
      if (order.isPositionTpsl) {
        // Same shared classifier as desktop so 'Trigger'-form position TP/SL
        // is recognized instead of showing --/--.
        const kind = getTpSlKind(order);
        if (kind === 'tp') {
          tpPrice = order.triggerPx;
        } else if (kind === 'sl') {
          slPrice = order.triggerPx;
        }
      }
    });

    return {
      tpsl: `${formatLocalizedNumberString(
        tpPrice,
      )}/${formatLocalizedNumberString(slPrice)}`,
    };
  }, [currentAssetOpenOrders]);

  return (
    <YStack
      gap="$1"
      flexGrow={0.65}
      flexBasis={0}
      minWidth={0}
      alignItems="flex-start"
      position="relative"
    >
      <SizableText size="$bodySm" color="$textSubdued">
        {intl.formatMessage({
          id: ETranslations.perp_position_tp_sl,
        })}
      </SizableText>
      <SizableText
        size="$bodyMdMedium"
        flexShrink={1}
        minWidth={0}
        numberOfLines={platformEnv.isNative ? 1 : 2}
        adjustsFontSizeToFit
        minimumFontScale={0.7}
      >
        {tpslInfo.tpsl}
      </SizableText>
    </YStack>
  );
});
PositionRowMobileTPSL.displayName = 'PositionRowMobileTPSL';

const PositionRowMobileMarkPrice = memo(({ coin }: { coin: string }) => {
  const intl = useIntl();
  const { midFormattedByDecimals } = usePerpsMidPrice({
    coin,
    source: 'display',
  });

  return (
    <YStack
      gap="$1"
      flexGrow={0.65}
      flexBasis={0}
      minWidth={0}
      alignItems="flex-start"
      position="relative"
    >
      <SizableText size="$bodySm" color="$textSubdued">
        {intl.formatMessage({
          id: ETranslations.perp_position_mark_price,
        })}
      </SizableText>
      <SizableText
        size="$bodyMdMedium"
        flexShrink={1}
        minWidth={0}
        numberOfLines={platformEnv.isNative ? 1 : 2}
        adjustsFontSizeToFit
        minimumFontScale={0.7}
      >
        {formatLocalizedNumberString(midFormattedByDecimals || '--')}
      </SizableText>
    </YStack>
  );
});
PositionRowMobileMarkPrice.displayName = 'PositionRowMobileMarkPrice';

const PositionRowMobileLiqPrice = memo(
  ({ priceInfo }: { priceInfo: IPriceInfo }) => {
    const intl = useIntl();
    return (
      <YStack
        gap="$1"
        flexGrow={1}
        flexBasis={0}
        minWidth={0}
        alignItems="flex-end"
        position="relative"
      >
        <SizableText size="$bodySm" color="$textSubdued">
          {intl.formatMessage({
            id: ETranslations.perp_position_liq_price,
          })}
        </SizableText>
        <SizableText
          size="$bodyMdMedium"
          flexShrink={1}
          minWidth={0}
          numberOfLines={platformEnv.isNative ? 1 : 2}
          adjustsFontSizeToFit
          minimumFontScale={0.7}
        >
          {priceInfo.liquidationPriceFormatted}
        </SizableText>
      </YStack>
    );
  },
);
PositionRowMobileLiqPrice.displayName = 'PositionRowMobileLiqPrice';

const selectPositionActionVisibility = (settings: IPerpsCustomSettings) =>
  settings.positionActionVisibility;

const PositionRowMobileActions = memo(
  ({
    isResuming,
    onAddPosition,
    onSetTpsl,
    onClosePosition,
    onReversePosition,
  }: {
    isResuming: boolean;
    onAddPosition: () => void;
    onSetTpsl: () => void;
    onClosePosition: (type: 'market' | 'limit') => void;
    onReversePosition: () => void;
  }) => {
    const intl = useIntl();
    const visibilityAtom = useMemo(
      () =>
        selectAtom(
          perpsCustomSettingsAtom.atom(),
          selectPositionActionVisibility,
          isEqual,
        ),
      [],
    );
    const visibility = useAtomValue(visibilityAtom);
    const actions = [
      {
        key: 'add',
        label: ETranslations.add_position__action,
        onPress: onAddPosition,
        testID: PerpTestIDs.PositionAddButton,
      },
      {
        key: 'reverse',
        label: ETranslations.perp_reverse_position__action,
        onPress: onReversePosition,
        testID: PerpTestIDs.PositionReverseButton,
      },
      {
        key: 'tpsl',
        label: ETranslations.perp_position_tp_sl_short,
        onPress: onSetTpsl,
        testID: PerpTestIDs.PositionSetTpslButton,
      },
      {
        key: 'close',
        label: ETranslations.perp_position_close_short,
        onPress: () => onClosePosition('market'),
        testID: PerpTestIDs.PositionCloseMarketButton,
      },
    ] as const;
    const visibleActions = actions.filter(
      (action) => visibility?.[action.key] !== false,
    );
    if (!visibleActions.length) return null;
    return (
      <XStack
        width="100%"
        gap="$2.5"
        justifyContent="space-between"
        position="relative"
      >
        {visibleActions.map((action) => {
          const label = (
            <SizableText
              size={MOBILE_POSITION_ACTION_TEXT_SIZE}
              width="100%"
              minWidth={0}
              numberOfLines={1}
              ellipsizeMode="tail"
              adjustsFontSizeToFit
              minimumFontScale={0.75}
              textAlign="center"
              // iOS keeps a fixed line height's baseline when shrinking the font.
              // A zero native line height uses natural metrics; the wrapper centers it.
              style={Platform.select({ ios: { lineHeight: 0 } })}
            >
              {intl.formatMessage({ id: action.label })}
            </SizableText>
          );
          return (
            <Button
              key={action.key}
              testID={action.testID}
              size="medium"
              variant="secondary"
              disabled={isResuming}
              onPress={isResuming ? undefined : action.onPress}
              flex={1}
              flexBasis={0}
              minWidth={0}
              childrenAsText={false}
            >
              {Platform.select({
                ios: (
                  <YStack
                    width="100%"
                    minWidth={0}
                    minHeight="$4"
                    justifyContent="center"
                  >
                    {label}
                  </YStack>
                ),
                default: label,
              })}
            </Button>
          );
        })}
      </XStack>
    );
  },
);
PositionRowMobileActions.displayName = 'PositionRowMobileActions';

interface IPositionRowMobileProps {
  side: 'long' | 'short';
  isResuming: boolean;
  assetInfo: IAssetInfo;
  sizeInfo: ISizeInfo;
  priceInfo: IPriceInfo;
  otherInfo: IOtherInfo;
  coin: string;
  assetId?: number;
  isIsolatedMode: boolean;
  isSizeViewChange: boolean;
  onChangeAsset: () => void;
  onSetTpsl: () => void;
  onAddPosition: () => void;
  onReversePosition: () => void;
  onClosePosition: (type: 'market' | 'limit') => void;
  onAdjustMargin: () => void;
  onSizeViewChange: () => void;
  onShare: () => void;
}

const PositionRowMobile = memo(
  ({
    side,
    isResuming,
    assetInfo,
    sizeInfo,
    priceInfo,
    otherInfo,
    coin,
    assetId,
    isIsolatedMode,
    isSizeViewChange,
    onChangeAsset,
    onSetTpsl,
    onAddPosition,
    onReversePosition,
    onClosePosition,
    onAdjustMargin,
    onSizeViewChange,
    onShare,
  }: IPositionRowMobileProps) => {
    return (
      <DebugRenderTracker
        position="bottom-left"
        offsetX={10}
        name="PositionRowMobile"
      >
        <ListItem
          flex={1}
          mt="$1.5"
          flexDirection="column"
          alignItems="flex-start"
        >
          <PositionRowMobileHeader
            side={side}
            assetInfo={assetInfo}
            onChangeAsset={onChangeAsset}
            onShare={isResuming ? undefined : onShare}
          />
          <PositionRowMobilePnLAndROE otherInfo={otherInfo} />
          <XStack width="100%" flex={1} alignItems="center">
            <PositionRowMobilePositionSize
              assetInfo={assetInfo}
              sizeInfo={sizeInfo}
              isSizeViewChange={isSizeViewChange}
              onSizeViewChange={onSizeViewChange}
            />
            <PositionRowMobileMargin
              marginUsedFormatted={otherInfo.marginUsedFormatted}
              isIsolatedMode={isIsolatedMode}
              onAdjustMargin={isResuming ? undefined : onAdjustMargin}
            />
            <PositionRowMobileEntryPrice priceInfo={priceInfo} />
          </XStack>
          <XStack width="100%" flex={1} alignItems="center">
            <PositionRowMobileFunding
              fundingColor={otherInfo.fundingSinceOpenColor}
              fundingText={`${otherInfo.fundingSinceOpenPlusOrMinus}$${otherInfo.fundingSinceOpenFormatted}`}
              coin={coin}
              assetId={assetId}
            />
            <PositionRowMobileMarkPrice coin={coin} />
            <PositionRowMobileLiqPrice priceInfo={priceInfo} />
          </XStack>
          <PositionRowMobileActions
            isResuming={isResuming}
            onAddPosition={onAddPosition}
            onReversePosition={onReversePosition}
            onSetTpsl={onSetTpsl}
            onClosePosition={onClosePosition}
          />
        </ListItem>
      </DebugRenderTracker>
    );
  },
);
PositionRowMobile.displayName = 'PositionRowMobile';

const PositionRow = memo(
  ({
    mockedPosition,
    isResuming = false,
    cellMinWidth,
    columnConfigs,
    isMobile,
    handleViewTpslOrders,
    renderMode = 'full',
    isHovered,
    onHoverChange,
    fundingHistory,
    isFundingHistoryLoading,
    isFundingHistoryError,
  }: IPositionRowProps) => {
    const navigation = useAppNavigation();
    const actions = useHyperliquidActions();
    const [activeAccount] = usePerpsActiveAccountAtom();
    const intl = useIntl();
    const pos = mockedPosition.activePosition.position;
    // Every account push replaces the position (its PnL moves), so actions
    // read the latest one at press time and keep stable identities; memoized
    // parts that show no live value then skip the re-render.
    const posRef = useRef(pos);
    posRef.current = pos;
    const coin = pos.coin;
    const side = useMemo(() => {
      return parseFloat(pos.szi || '0') >= 0 ? 'long' : 'short';
    }, [pos.szi]);

    const formatters = useMemo(() => {
      const priceFormatter: INumberFormatProps = {
        formatter: 'price',
        formatterOptions: {
          currency: '$',
        },
      };

      const valueFormatter: INumberFormatProps = {
        formatter: 'value',
        formatterOptions: {
          currency: '$',
        },
      };

      const balanceFormatter: INumberFormatProps = {
        formatter: 'balance',
      };

      const sizeValueFormatter: INumberFormatProps = {
        formatter: 'balance',
        formatterOptions: {
          currency: isMobile ? '' : '$',
        },
      };

      return {
        priceFormatter,
        valueFormatter,
        balanceFormatter,
        sizeValueFormatter,
      };
    }, [isMobile]);

    const assetInfo = useMemo(() => {
      const parsed = parseDexCoin(pos.coin);
      const leverageType =
        pos.leverage?.type === 'cross'
          ? intl.formatMessage({
              id: ETranslations.perp_trade_cross,
            })
          : intl.formatMessage({
              id: ETranslations.perp_trade_isolated,
            });
      return {
        assetSymbol: parsed.displayName,
        rawCoin: pos.coin,
        leverage: pos.leverage?.value ?? '',
        assetColor: side === 'long' ? '$green11' : '$red11',
        assetMarkerColor: side === 'long' ? '$bgAccent' : '$bgCriticalStrong',
        assetBadgeBgColor: side === 'long' ? '$bgAccent' : '$bgCriticalStrong',
        assetBadgeTextColor: side === 'long' ? '$textInverse' : '$textOnColor',
        leverageType,
      };
    }, [intl, pos.coin, pos.leverage?.type, pos.leverage?.value, side]);
    const decimals = useMemo(
      () => getValidPriceDecimals(pos.entryPx || '0'),
      [pos.entryPx],
    );

    const priceInfo = useMemo(() => {
      const entryPrice = new BigNumber(pos.entryPx || '0').toFixed(decimals);

      const liquidationPrice = new BigNumber(pos.liquidationPx || '0');
      const entryPriceFormatted = formatLocalizedNumberString(entryPrice);
      const liquidationPriceFormatted = formatLocalizedNumberString(
        liquidationPrice.isZero() ? 'N/A' : liquidationPrice.toFixed(decimals),
      );

      return {
        entryPriceFormatted,
        liquidationPriceFormatted,
      };
    }, [decimals, pos.entryPx, pos.liquidationPx]);

    const sizeInfo = useMemo(() => {
      const sizeBN = new BigNumber(pos.szi || '0');
      const sizeAbs = sizeBN.abs().toFixed();
      const sizeAbsFormatted = numberFormat(
        sizeAbs,
        formatters.balanceFormatter,
      );
      const sizeValue = new BigNumber(pos.positionValue || '0').toFixed();
      const sizeValueFormatted = numberFormat(
        sizeValue,
        formatters.sizeValueFormatter,
      );
      return {
        sizeAbsFormatted,
        sizeValue: sizeValueFormatted,
      };
    }, [
      pos.szi,
      pos.positionValue,
      formatters.balanceFormatter,
      formatters.sizeValueFormatter,
    ]);

    const otherInfo = useMemo(() => {
      const pnlBn = new BigNumber(pos.unrealizedPnl || '0');
      const pnlAbs = pnlBn.abs().toFixed();
      const pnlFormatted = numberFormat(pnlAbs, formatters.valueFormatter);
      let pnlColor = '$green11';
      let pnlPlusOrMinus = '+';
      if (pnlBn.lt(0)) {
        pnlColor = '$red11';
        pnlPlusOrMinus = '-';
      }
      const marginUsedBN = new BigNumber(pos.marginUsed || '0');
      const marginUsedFormatted = numberFormat(
        marginUsedBN.toFixed(),
        formatters.valueFormatter,
      );

      const fundingAllTimeBN = new BigNumber(pos.cumFunding.allTime);
      const fundingSinceOpenBN = new BigNumber(pos.cumFunding.sinceOpen);
      const fundingSinceChangeBN = new BigNumber(pos.cumFunding.sinceChange);
      const fundingAllPlusOrMinus = fundingAllTimeBN.gt(0) ? '-' : '+';
      const fundingAllTimeColor = fundingAllTimeBN.gt(0)
        ? '$red11'
        : '$green11';
      const fundingSinceOpenPlusOrMinus = fundingSinceOpenBN.gt(0) ? '-' : '+';
      const fundingSinceOpenColor = fundingSinceOpenBN.gt(0)
        ? '$red11'
        : '$green11';
      const fundingSinceChangeColor = fundingSinceChangeBN.gt(0)
        ? '$red11'
        : '$green11';
      const fundingSinceChangePlusOrMinus = fundingSinceChangeBN.gt(0)
        ? '-'
        : '+';
      const fundingAllTimeFormatted = fundingAllTimeBN.abs().toFixed(2);
      const fundingSinceOpenFormatted = fundingSinceOpenBN.abs().toFixed(2);
      const fundingSinceChangeFormatted = fundingSinceChangeBN.abs().toFixed(2);
      const roiPercentBN = new BigNumber(
        pos.returnOnEquity || '0',
      ).multipliedBy(100);
      const roiPercent = roiPercentBN.abs().toFixed(1);
      return {
        unrealizedPnl: pnlFormatted,
        marginUsedFormatted,
        fundingAllTimeFormatted,
        fundingSinceOpenFormatted,
        fundingSinceChangeFormatted,
        fundingAllPlusOrMinus,
        fundingAllTimeColor,
        fundingSinceOpenPlusOrMinus,
        fundingSinceOpenColor,
        fundingSinceChangePlusOrMinus,
        fundingSinceChangeColor,
        roiPercent,
        pnlColor,
        pnlPlusOrMinus,
      };
    }, [
      formatters.valueFormatter,
      pos.cumFunding.allTime,
      pos.cumFunding.sinceChange,
      pos.cumFunding.sinceOpen,
      pos.marginUsed,
      pos.returnOnEquity,
      pos.unrealizedPnl,
    ]);

    const [isSizeViewChange, setIsSizeViewChange] = useState(false);
    const handleSizeViewChange = useCallback(() => {
      setIsSizeViewChange(!isSizeViewChange);
    }, [isSizeViewChange]);

    const isIsolatedMode = useMemo(() => {
      return pos.leverage?.type === 'isolated';
    }, [pos.leverage?.type]);

    const dialog = useInPageDialog();

    const rowOwner = mockedPosition.accountAddress;
    const owner =
      rowOwner &&
      activeAccount?.accountAddress?.toLowerCase() === rowOwner.toLowerCase()
        ? rowOwner
        : undefined;
    const handleAdjustMargin = useCallback(() => {
      if (!owner) return;
      showAdjustPositionMarginDialog({
        coin,
        expectedAccountAddress: owner,
        dialog,
        intl,
      });
    }, [owner, coin, dialog, intl]);

    const handleSetTpsl = useCallback(async () => {
      if (!owner) return;
      await actions.current.showSetPositionTpslUI({
        expectedAccountAddress: owner,
        position: posRef.current,
        isMobile: isMobile ?? false,
        onShowDialog: (params) => showSetTpslDialog({ ...params, intl }),
        navigation,
      });
    }, [owner, isMobile, navigation, actions, intl]);

    const handleAddPosition = useCallback(() => {
      if (!activeAccount?.accountAddress) {
        return;
      }
      showAddPositionDialog({
        coin,
        isBuy: new BigNumber(posRef.current.szi || '0').gt(0),
        accountAddress: activeAccount.accountAddress,
        intl,
      });
    }, [activeAccount?.accountAddress, coin, intl]);

    const handleReversePosition = useCallback(() => {
      if (!activeAccount?.accountAddress) return;
      showReversePositionDialog(
        {
          coin,
          accountAddress: activeAccount.accountAddress,
          positionSize: posRef.current.szi,
        },
        intl.formatMessage({ id: ETranslations.perp_reverse_position__title }),
      );
    }, [activeAccount?.accountAddress, coin, intl]);

    const handleChangeAsset = useCallback(() => {
      void actions.current.changeActiveAsset({
        coin: assetInfo.rawCoin,
      });
    }, [actions, assetInfo.rawCoin]);

    const handleClosePosition = useCallback(
      (type: 'market' | 'limit') => {
        if (!owner) return;
        showClosePositionDialog({
          position: posRef.current,
          type,
          intl,
          expectedAccountAddress: owner,
        });
      },
      [intl, owner],
    );

    const { showPositionShare } = useShowPositionShare();

    const handleShare = useCallback(async () => {
      const latest = posRef.current;
      defaultLogger.perp.common.perpShareClick({ source: 'position' });
      const priceData = await actions.current.getMidPrice({ coin });
      const markPriceFormatted = priceData?.midFormattedByDecimals
        ? new BigNumber(priceData.midFormattedByDecimals).toFixed(decimals)
        : '0';

      const roiPercentBN = new BigNumber(latest.returnOnEquity || '0');
      const pnlPercent = roiPercentBN.multipliedBy(100).toFixed(1);
      const parsed = parseDexCoin(latest.coin);

      showPositionShare(
        {
          side: parseFloat(latest.szi) >= 0 ? 'long' : 'short',
          token: latest.coin,
          tokenDisplayName: parsed.displayName,
          pnl: latest.unrealizedPnl,
          pnlPercent,
          leverage: latest.leverage?.value || 0,
          entryPrice: latest.entryPx,
          markPrice: markPriceFormatted,
          priceType: 'mark',
        },
        'position',
      );
    }, [showPositionShare, decimals, coin, actions]);

    if (isMobile) {
      return (
        <PositionRowMobile
          side={side}
          isResuming={isResuming}
          assetInfo={assetInfo}
          sizeInfo={sizeInfo}
          priceInfo={priceInfo}
          otherInfo={otherInfo}
          coin={coin}
          assetId={mockedPosition.assetId}
          isIsolatedMode={isIsolatedMode}
          isSizeViewChange={isSizeViewChange}
          onChangeAsset={handleChangeAsset}
          onAddPosition={handleAddPosition}
          onReversePosition={handleReversePosition}
          onSetTpsl={handleSetTpsl}
          onClosePosition={handleClosePosition}
          onAdjustMargin={handleAdjustMargin}
          onSizeViewChange={handleSizeViewChange}
          onShare={handleShare}
        />
      );
    }

    return (
      <PositionRowDesktop
        mockedPosition={mockedPosition}
        cellMinWidth={cellMinWidth}
        columnConfigs={columnConfigs}
        assetInfo={assetInfo}
        sizeInfo={sizeInfo}
        priceInfo={priceInfo}
        otherInfo={otherInfo}
        coin={coin}
        isIsolatedMode={isIsolatedMode}
        onChangeAsset={handleChangeAsset}
        onAddPosition={handleAddPosition}
        onReversePosition={handleReversePosition}
        onSetTpsl={handleSetTpsl}
        onClosePosition={handleClosePosition}
        onAdjustMargin={handleAdjustMargin}
        onViewTpslOrders={handleViewTpslOrders}
        onShare={handleShare}
        renderMode={renderMode}
        isHovered={isHovered}
        onHoverChange={onHoverChange}
        fundingHistory={fundingHistory}
        isFundingHistoryLoading={isFundingHistoryLoading}
        isFundingHistoryError={isFundingHistoryError}
      />
    );
  },
  // Native snapshots recreate unchanged positions and the empty funding list.
  platformEnv.isNative ? isEqual : undefined,
);

PositionRow.displayName = 'PositionRow';
export { PositionRow, MarkPrice };
