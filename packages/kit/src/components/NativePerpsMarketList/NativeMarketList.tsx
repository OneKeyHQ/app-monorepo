import { useCallback, useContext, useMemo, useRef, useState } from 'react';
import type { ReactElement, RefObject } from 'react';

import { NativeList } from '@onekeyfe/react-native-native-list';
import { useIntl } from 'react-intl';
import { PixelRatio, StyleSheet } from 'react-native';

import {
  Icon,
  Image,
  SizableText,
  Stack,
  XStack,
  YStack,
  useTheme,
} from '@onekeyhq/components';
import { LazyPopover } from '@onekeyhq/components/src/actions/LazyPopover';
import { useNativeListSnapshot } from '@onekeyhq/kit/src/hooks/useNativeListSnapshot';
import { useThemeVariant } from '@onekeyhq/kit/src/hooks/useThemeVariant';
import { StockIsOpenBadge } from '@onekeyhq/kit/src/views/Market/components/PerpsBadges';
import type { IMarketToken } from '@onekeyhq/kit/src/views/Market/MarketHomeV2/components/MarketTokenList/MarketTokenData';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IMarketStockInfo } from '@onekeyhq/shared/types/marketV2';

import { MarketListWidthContext } from './MarketListWidthContext';
import {
  buildMarketNativeRowPatches,
  buildMarketNativeSnapshot,
} from './marketNativeListRows';
import { useSelectedMarketRow } from './useSelectedMarketRow';

import type {
  IMarketNativeListPresentation,
  IResponsiveMarketRow,
} from './marketNativeListRows';
import type {
  ActionAnchorInvalidatedEvent,
  MarketRow,
  NativeListActionAnchor,
  NativeListRef,
  RowActionEvent,
  VisibleRangeChangedEvent,
} from '@onekeyfe/react-native-native-list';
import type { LayoutChangeEvent, ViewInstance } from 'react-native';

export const NATIVE_LIST_STYLE = StyleSheet.create({
  fill: { flex: 1 },
});

export type IMarketColumnMode = 'compact' | 'two' | 'three';

export function resolveMarketColumnMode(
  width: number,
  hasLeadingAction: boolean,
): IMarketColumnMode {
  const fixedWidth = 40 + 32 + 14 + (hasLeadingAction ? 41 : 0);
  if (width >= 1024 && width - fixedWidth - 3 * 8 >= 256 + 3 * 104)
    return 'three';
  if (width >= 768 && width - fixedWidth - 2 * 8 >= 256 + 2 * 104) return 'two';
  return 'compact';
}

export function useMarketNativeListPresentation({
  labelVolumeSubtitle = false,
}: { labelVolumeSubtitle?: boolean } = {}): IMarketNativeListPresentation {
  const intl = useIntl();
  const theme = useTheme();
  const themeVariant = useThemeVariant();
  return useMemo(
    () => ({
      androidPixelRatio: platformEnv.isNativeAndroid
        ? PixelRatio.get()
        : undefined,
      theme: {
        background: theme.bgApp.val,
        rowBackground: theme.bgApp.val,
        rowSelectedBackground: theme.bgActive.val,
        rowPressedBackground: theme.bgActive.val,
        subduedBackground: theme.bgSubdued.val,
        strongBackground: theme.bgStrong.val,
        primaryText: theme.text.val,
        secondaryText: theme.textSubdued.val,
        disabledText: theme.textDisabled.val,
        icon: theme.icon.val,
        iconSubdued: theme.iconSubdued.val,
        separator: theme.borderSubdued.val,
        accent: theme.iconActive.val,
        positive: theme.textSuccess.val,
        negative: theme.textCritical.val,
        criticalBackground: theme.bgCritical.val,
        inverseBackground: theme.bgInverse.val,
        inverseText: theme.textInverse.val,
        info: theme.textInfo.val,
        caution: theme.textCaution.val,
      },
      communityRecognizedAccessibilityLabel: intl.formatMessage({
        id: ETranslations.dexmarket_communityRecognized,
      }),
      leverageAccessibilityLabel: intl.formatMessage({
        id: ETranslations.perp_leverage,
      }),
      providerAccessibilityLabel: intl.formatMessage({
        id: ETranslations.swap_history_detail_provider,
      }),
      successIconColor: theme.iconSuccess.val,
      positiveBackground: theme.bgAccent.val,
      negativeBackground: theme.bgCriticalStrong.val,
      neutralBackground: theme.neutral9.val,
      infoBackground: theme.bgInfo.val,
      infoText: theme.textInfo.val,
      tokenBackground:
        themeVariant === 'dark' ? theme.neutral6.val : theme.bgApp.val,
      tokenBorderColor:
        themeVariant === 'dark' ? theme.neutral2.val : undefined,
      volumeSubtitleLabel: labelVolumeSubtitle
        ? (value: string) =>
            intl.formatMessage(
              { id: ETranslations.market_vol_value },
              { value },
            )
        : undefined,
    }),
    [intl, labelVolumeSubtitle, theme, themeVariant],
  );
}

function useSnapshotGeneration(identity: string) {
  const identityRef = useRef(identity);
  const generationRef = useRef(1);
  if (identityRef.current !== identity) {
    identityRef.current = identity;
    generationRef.current += 1;
  }
  return generationRef.current;
}

type INativeMarketListProps = {
  listRef: RefObject<NativeListRef | null>;
  rows: readonly MarketRow[];
  loading: boolean;
  loadingMore?: boolean;
  loadMoreError?: boolean;
  errorMessage?: string;
  canLoadMore?: boolean;
  showEnd?: boolean;
  contentPaddingBottom: number;
  emptyContentHeight?: number;
  emptyContentTopSpacing?: number;
  testID?: string;
  onRowAction: (event: RowActionEvent) => void;
  onActionAnchorInvalidated?: (event: ActionAnchorInvalidatedEvent) => void;
  onEndReached?: () => void;
  onVisibleRangeChanged?: (event: VisibleRangeChangedEvent) => void;
  onRefresh?: () => void;
  refreshing?: boolean;
  listEmpty?: ReactElement;
  backgroundColor?: string;
  changeColumnTitle?: string;
  // Off when the page has its own header above the list.
  showColumnHeader?: boolean;
  onColumnModeChange?: (mode: IMarketColumnMode) => void;
};

export function NativeMarketList({
  listRef,
  rows: inputRows,
  loading,
  loadingMore,
  loadMoreError,
  errorMessage,
  canLoadMore,
  showEnd,
  contentPaddingBottom,
  emptyContentHeight,
  emptyContentTopSpacing,
  testID,
  onRowAction,
  onActionAnchorInvalidated,
  onEndReached,
  onVisibleRangeChanged,
  onRefresh,
  refreshing,
  listEmpty,
  backgroundColor,
  changeColumnTitle,
  showColumnHeader = true,
  onColumnModeChange,
}: INativeMarketListProps) {
  const rows = useSelectedMarketRow(inputRows);
  const intl = useIntl();
  const basePresentation = useMarketNativeListPresentation();
  const presentation = useMemo(
    () =>
      backgroundColor
        ? {
            ...basePresentation,
            theme: {
              ...basePresentation.theme,
              background: backgroundColor,
              rowBackground: backgroundColor,
            },
          }
        : basePresentation,
    [backgroundColor, basePresentation],
  );
  const settledWidth = useContext(MarketListWidthContext);
  const [measuredWidth, setMeasuredWidth] = useState(0);
  const hasLeadingAction = rows.some((row) => Boolean(row.leadingAction));
  const columnMode = platformEnv.isNative
    ? resolveMarketColumnMode(settledWidth ?? measuredWidth, hasLeadingAction)
    : 'compact';
  const reconfigureQuotes = platformEnv.isNativeIOS && columnMode === 'compact';
  // iOS invalidates the entire list's action anchor when any row reconfigures.
  // Keep using quote-only patches while a badge or menu owns the anchor.
  const activeAnchor = useRef<string | undefined>(undefined);
  const bindList = useCallback(
    (list: NativeListRef | null) => {
      if (!list || !platformEnv.isNativeIOS) {
        listRef.current = list;
        return;
      }
      listRef.current = {
        ...list,
        setActionAnchorState(state) {
          if (state.open) {
            activeAnchor.current = state.token;
          } else if (activeAnchor.current === state.token) {
            activeAnchor.current = undefined;
          }
          list.setActionAnchorState(state);
        },
      };
    },
    [listRef],
  );
  const handleAnchorInvalidated = useCallback(
    (event: ActionAnchorInvalidatedEvent) => {
      if (activeAnchor.current === event.token) {
        activeAnchor.current = undefined;
      }
      onActionAnchorInvalidated?.(event);
    },
    [onActionAnchorInvalidated],
  );
  const responsiveRows = useMemo(
    () =>
      rows.map((row) => {
        const { metrics, volumeSubtitle, wideSubtitle, ...compactRow } =
          row as IResponsiveMarketRow;
        if (columnMode === 'compact' || !metrics) return compactRow;
        const wideRow = wideSubtitle
          ? { ...compactRow, ...wideSubtitle }
          : compactRow;
        if (columnMode === 'three' && volumeSubtitle) {
          const {
            subtitle: _subtitle,
            subtitleSegments: _subtitleSegments,
            subtitlePrefix,
            ...identityRow
          } = wideRow;
          // A lone name goes where compact rows show theirs. iOS lays the row
          // out again in place, and loses a name that moves between the two.
          return {
            ...identityRow,
            ...(subtitlePrefix ? { subtitle: subtitlePrefix.text } : undefined),
            metrics,
          };
        }
        return {
          ...wideRow,
          metrics:
            columnMode === 'two'
              ? metrics.filter((metric) => metric.key !== 'volume')
              : metrics,
        };
      }),
    [columnMode, rows],
  );
  const onListLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const width = event.nativeEvent.layout.width;
      if (settledWidth === undefined) setMeasuredWidth(width);
      onColumnModeChange?.(
        resolveMarketColumnMode(settledWidth ?? width, hasLeadingAction),
      );
    },
    [hasLeadingAction, onColumnModeChange, settledWidth],
  );
  const structuralIdentity = `${rows.map((row) => row.key).join('|')}:${
    loading && rows.length === 0
  }:${Boolean(errorMessage && rows.length === 0)}:${Boolean(
    loadingMore,
  )}:${Boolean(loadMoreError)}:${Boolean(canLoadMore)}:${Boolean(showEnd)}:${
    rows.length === 0 ? (emptyContentHeight ?? 0) : 0
  }`;
  const generation = useSnapshotGeneration(structuralIdentity);
  const hasCustomEmpty = Boolean(listEmpty);
  const snapshot = useMemo(() => {
    const result = buildMarketNativeSnapshot({
      rows: responsiveRows,
      generation,
      presentation,
      loading,
      loadingMore,
      loadMoreError,
      errorMessage,
      noDataMessage: intl.formatMessage({
        id: ETranslations.global_no_data,
      }),
      retryMessage: intl.formatMessage({ id: ETranslations.global_retry }),
      canLoadMore,
      showEnd,
      contentPaddingBottom,
      canRefresh: Boolean(onRefresh),
      refreshing,
      emptyContentHeight,
      emptyContentTopSpacing,
    });
    return hasCustomEmpty ? { ...result, emptyState: undefined } : result;
  }, [
    canLoadMore,
    contentPaddingBottom,
    emptyContentHeight,
    emptyContentTopSpacing,
    errorMessage,
    hasCustomEmpty,
    refreshing,
    onRefresh,
    generation,
    intl,
    loadMoreError,
    loading,
    loadingMore,
    presentation,
    responsiveRows,
    showEnd,
  ]);
  const planPatches = useCallback<typeof buildMarketNativeRowPatches>(
    (previous, next) =>
      buildMarketNativeRowPatches(previous, next, {
        reconfigureQuotes: reconfigureQuotes && !activeAnchor.current,
      }),
    [reconfigureQuotes],
  );
  const nativeSnapshot = useNativeListSnapshot({
    snapshot,
    listRef,
    planPatches,
  });
  const listHeader =
    showColumnHeader && columnMode !== 'compact' ? (
      <XStack px={20} py="$2">
        <Stack width={hasLeadingAction ? 87 : 46} />
        <XStack flex={1} gap="$2">
          <SizableText flex={2} size="$bodySmMedium" color="$textSubdued">
            {columnMode === 'three'
              ? intl.formatMessage({ id: ETranslations.global_name })
              : `${intl.formatMessage({
                  id: ETranslations.global_name,
                })} / ${intl.formatMessage({
                  id: ETranslations.market_stock_volume__title,
                })}`}
          </SizableText>
          <SizableText
            flex={1}
            textAlign="right"
            size="$bodySmMedium"
            color="$textSubdued"
          >
            {intl.formatMessage({ id: ETranslations.global_price })}
          </SizableText>
          {columnMode === 'three' ? (
            <SizableText
              flex={1}
              textAlign="right"
              size="$bodySmMedium"
              color="$textSubdued"
            >
              {intl.formatMessage({
                id: ETranslations.market_stock_volume__title,
              })}
            </SizableText>
          ) : null}
          <SizableText
            flex={1}
            textAlign="right"
            size="$bodySmMedium"
            color="$textSubdued"
          >
            {changeColumnTitle ??
              intl.formatMessage({
                id: ETranslations.dexmarket_banner_token_24hchange,
              })}
          </SizableText>
        </XStack>
      </XStack>
    ) : undefined;
  return (
    <NativeList
      ref={bindList}
      style={NATIVE_LIST_STYLE.fill}
      snapshot={nativeSnapshot}
      listHeader={listHeader}
      listEmpty={listEmpty}
      onRefresh={onRefresh}
      testID={testID}
      onLayout={onListLayout}
      onRowAction={onRowAction}
      onActionAnchorInvalidated={handleAnchorInvalidated}
      onEndReached={onEndReached}
      onVisibleRangeChanged={onVisibleRangeChanged}
    />
  );
}

type IMarketBadgeInfo =
  | {
      kind: 'token-tags';
      communityRecognized?: boolean;
      stock?: IMarketStockInfo;
      anchor: NativeListActionAnchor;
      left: number;
      top: number;
    }
  | {
      kind: 'perps-dex';
      dexLabel: string;
      anchor: NativeListActionAnchor;
      left: number;
      top: number;
    };

function getPerpsDexDescriptionId(dexLabel: string) {
  if (dexLabel === 'xyz') return ETranslations.perp_xyz_market__desc;
  if (dexLabel === 'para') return ETranslations.perp_para_market__desc;
  return ETranslations.perp_io_market__desc;
}

function getStockLabelId(stock: IMarketStockInfo | undefined) {
  if (stock?.source === 'ondo') {
    return ETranslations.dexmarket_tokenized_ondo;
  }
  if (stock?.source === 'xstock') {
    return ETranslations.dexmarket_tokenized_xstock;
  }
  return undefined;
}

export function NativeMarketBadgeInfo({
  info,
  onClose,
}: {
  info: IMarketBadgeInfo | undefined;
  onClose: () => void;
}) {
  const intl = useIntl();
  if (!info) return null;

  const anchorElement = (
    <Stack
      width={info.anchor.windowRect.width}
      height={info.anchor.windowRect.height}
      pointerEvents="none"
    />
  );

  let popover;
  if (info.kind === 'perps-dex') {
    const descriptionId = getPerpsDexDescriptionId(info.dexLabel);
    popover = (
      <LazyPopover
        open
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        title={info.dexLabel}
        placement="top"
        renderTrigger={anchorElement}
        renderContent={
          <YStack px="$5" pb="$4" maxWidth={360}>
            <SizableText size="$bodyLg">
              {intl.formatMessage({ id: descriptionId })}
            </SizableText>
          </YStack>
        }
      />
    );
  } else {
    const { communityRecognized, stock } = info;
    const stockLabelId = getStockLabelId(stock);
    popover = (
      <LazyPopover
        open
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        title={intl.formatMessage({ id: ETranslations.send_tag })}
        placement="bottom"
        renderTrigger={anchorElement}
        renderContent={
          <YStack px="$5" pb="$5" pt="$1" gap="$4">
            {communityRecognized ? (
              <XStack alignItems="center" gap="$3">
                <Icon
                  name="BadgeRecognizedSolid"
                  size="$6"
                  color="$iconSuccess"
                />
                <SizableText size="$bodyLgMedium" flex={1} flexWrap="wrap">
                  {intl.formatMessage({
                    id: ETranslations.dexmarket_communityRecognized,
                  })}
                </SizableText>
              </XStack>
            ) : null}
            {stock?.sourceLogoUri ? (
              <XStack alignItems="center" gap="$3">
                <Stack
                  width="$6"
                  height="$6"
                  alignItems="center"
                  justifyContent="center"
                >
                  <Image
                    width={20}
                    height={20}
                    borderRadius="$full"
                    source={{ uri: stock.sourceLogoUri }}
                  />
                </Stack>
                <SizableText size="$bodyLgMedium" flex={1} flexWrap="wrap">
                  {stockLabelId
                    ? intl.formatMessage({ id: stockLabelId })
                    : stock.title}
                </SizableText>
              </XStack>
            ) : null}
            {stock ? (
              <YStack gap="$2">
                <XStack>
                  <StockIsOpenBadge stock={stock} />
                </XStack>
                {stock.description ? (
                  <SizableText size="$bodyMd" color="$textSubdued">
                    {stock.description}
                  </SizableText>
                ) : null}
              </YStack>
            ) : null}
          </YStack>
        }
      />
    );
  }

  return (
    <Stack
      position="absolute"
      left={info.left}
      top={info.top}
      width={info.anchor.windowRect.width}
      height={info.anchor.windowRect.height}
      pointerEvents="box-none"
    >
      {popover}
    </Stack>
  );
}

export function useNativeMarketBadgeInfo(
  listRef: RefObject<NativeListRef | null>,
) {
  const containerRef = useRef<ViewInstance>(null);
  const [info, setInfo] = useState<IMarketBadgeInfo>();

  const close = useCallback(() => {
    setInfo((current) => {
      if (current?.anchor) {
        listRef.current?.setActionAnchorState({
          token: current.anchor.token,
          open: false,
          restoreFocus: true,
        });
      }
      return undefined;
    });
  }, [listRef]);

  const openTokenTags = useCallback(
    (item: IMarketToken, anchor?: NativeListActionAnchor) => {
      if (!anchor) return;
      listRef.current?.setActionAnchorState({
        token: anchor.token,
        open: true,
      });
      containerRef.current?.measureInWindow((x, y) => {
        setInfo({
          kind: 'token-tags',
          communityRecognized: item.communityRecognized,
          stock: item.stock,
          anchor,
          left: anchor.windowRect.x - x,
          top: anchor.windowRect.y - y,
        });
      });
    },
    [listRef],
  );

  const openPerpsDex = useCallback(
    (dexLabel: string | undefined, anchor?: NativeListActionAnchor) => {
      const normalizedDexLabel = dexLabel?.toLowerCase();
      if (
        normalizedDexLabel !== 'xyz' &&
        normalizedDexLabel !== 'para' &&
        normalizedDexLabel !== 'io'
      ) {
        return;
      }
      if (!anchor) return;
      listRef.current?.setActionAnchorState({
        token: anchor.token,
        open: true,
      });
      containerRef.current?.measureInWindow((x, y) => {
        setInfo({
          kind: 'perps-dex',
          dexLabel: normalizedDexLabel,
          anchor,
          left: anchor.windowRect.x - x,
          top: anchor.windowRect.y - y,
        });
      });
    },
    [listRef],
  );

  const onActionAnchorInvalidated = useCallback(
    (event: ActionAnchorInvalidatedEvent) => {
      if (event.token === info?.anchor?.token) close();
    },
    [close, info?.anchor?.token],
  );

  return {
    containerRef,
    info,
    close,
    openTokenTags,
    openPerpsDex,
    onActionAnchorInvalidated,
  };
}

export type ISharedListProps = {
  listContainerProps: {
    emptyContentPaddingTop?: number;
    emptyContentHeight?: number;
    emptyScrollContentMinHeight?: number;
    paddingBottom: number;
  };
  shouldSuppressItemPress?: () => boolean;
  onColumnModeChange?: (mode: IMarketColumnMode) => void;
};
