import { useCallback, useMemo } from 'react';

import { useIntl } from 'react-intl';

import { SizableText, Stack, Table, useMedia } from '@onekeyhq/components';
import { useTabBarHeight } from '@onekeyhq/components/src/layouts/Page/hooks';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { buildPerpsMarketRow } from '@onekeyhq/kit/src/components/NativePerpsMarketList/marketNativeListRows';
import { SelectedMarketRowContext } from '@onekeyhq/kit/src/components/NativePerpsMarketList/useSelectedMarketRow';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EPerpPageEnterSource } from '@onekeyhq/shared/src/logger/scopes/perp/perpPageSource';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

import { usePerpsNavigation } from '../hooks/usePerpsNavigation';
import {
  MARKET_LIST_HEADER_ROW_HEIGHT,
  MARKET_LIST_ROW_HEIGHT,
} from '../marketDesktopLayoutConstants';
import {
  PERPS_METRIC_COLUMN_MINIMUM_WIDTHS,
  PERPS_SORTABLE_FIELDS,
} from '../MarketHomeV2/components/MarketPerpsList/constants';
import {
  type IMarketPerpsToken,
  mapServerToken,
} from '../MarketHomeV2/components/MarketPerpsList/hooks/useMarketPerpsTokenList';
import { usePerpsColumns } from '../MarketHomeV2/components/MarketPerpsList/hooks/usePerpsColumns';
import { MarketPerpsTokenListItem } from '../MarketHomeV2/components/MarketPerpsList/MarketPerpsTokenListItem';
import { useMarketDesktopResponsiveColumns } from '../MarketHomeV2/components/useMarketDesktopResponsiveColumns';

import { BannerDetailMobileList } from './BannerDetailMobileList';
import { useBannerDetailTableSort } from './useBannerDetailTableSort';

import type { IBannerDetailSortType } from './BannerDetailListColumnHeader';
import type { IBannerDetailMobileListKind } from './BannerDetailMobileList';

// The mobile Perps tab's rows.
const PERPS_LIST: IBannerDetailMobileListKind<IMarketPerpsToken> = {
  changeField: 'change24hPercent',
  keyExtractor: (item) => item.name,
  renderRow: ({ onPress, ...props }) => (
    <MarketPerpsTokenListItem {...props} onPress={() => onPress(props.item)} />
  ),
  buildRow: buildPerpsMarketRow,
  getBadgeInfo: ({ dexLabel }) => ({ dexLabel }),
};

export function PerpsTokenListSection({
  tokenListId,
  isActive = true,
  changeSortType,
  change24hColumnTitle,
  onChangeSortPress,
}: {
  tokenListId: string;
  isActive?: boolean;
  changeSortType?: IBannerDetailSortType;
  change24hColumnTitle: string;
  onChangeSortPress: () => void;
}) {
  const { navigateToPerps } = usePerpsNavigation(
    EPerpPageEnterSource.MarketBanner,
  );
  const basePerpsColumns = usePerpsColumns();
  const { gtMd, md } = useMedia();
  const {
    columns: perpsColumns,
    handleContainerLayout: handleResponsiveContainerLayout,
  } = useMarketDesktopResponsiveColumns({
    columns: basePerpsColumns,
    enabled: !platformEnv.isNative && !md,
    firstColumnCount: 2,
    metricColumnMinimumWidths: PERPS_METRIC_COLUMN_MINIMUM_WIDTHS,
  });
  const tabBarHeight = useTabBarHeight();
  const intl = useIntl();

  const { result: perpsResult, isLoading } = usePromiseResult(
    async () => {
      const [tokenListData, tokenSearchAliases] = await Promise.all([
        backgroundApiProxy.serviceMarketV2.fetchMarketBannerPerpsTokenList({
          tokenListId,
        }),
        backgroundApiProxy.serviceHyperliquid.getTokenSearchAliases(),
      ]);
      return { tokenListData, tokenSearchAliases };
    },
    [tokenListId],
    {
      pollingInterval: timerUtils.getTimeDurationMs({ seconds: 30 }),
      watchLoading: true,
      overrideIsFocused: (isFocused) => isFocused && isActive,
      revalidateOnFocus: platformEnv.isWeb,
    },
  );

  const tokens = useMemo(() => {
    if (!perpsResult?.tokenListData?.tokens) return [];
    return perpsResult.tokenListData.tokens.map((t) =>
      mapServerToken(t, perpsResult.tokenSearchAliases),
    );
  }, [perpsResult]);

  const { sortedData: sortedTokens, handleHeaderRow } =
    useBannerDetailTableSort({
      data: tokens,
      columns: perpsColumns,
      sortableFields: PERPS_SORTABLE_FIELDS,
    });

  const isMobileList = platformEnv.isNative || !gtMd;
  const isListLoading = isMobileList ? isLoading !== false : Boolean(isLoading);
  const showSkeleton = isListLoading && tokens.length === 0;

  const TableEmptyComponent = useMemo(() => {
    if (isListLoading) return null;
    return (
      <Stack flex={1} alignItems="center" justifyContent="center" p="$8">
        <SizableText size="$bodyLg" color="$textSubdued">
          {intl.formatMessage({ id: ETranslations.global_no_data })}
        </SizableText>
      </Stack>
    );
  }, [isListLoading, intl]);

  const handleItemPress = useCallback(
    (item: IMarketPerpsToken) => navigateToPerps(item.name),
    [navigateToPerps],
  );

  if (isMobileList) {
    // A contract opens in the Perps tab, never beside this list. Its row key
    // can be the same as that of a stock that is open here.
    return (
      <SelectedMarketRowContext.Provider value={undefined}>
        <BannerDetailMobileList
          kind={PERPS_LIST}
          items={tokens}
          isLoading={isListLoading}
          changeSortType={changeSortType}
          change24hColumnTitle={change24hColumnTitle}
          onChangeSortPress={onChangeSortPress}
          onItemPress={handleItemPress}
        />
      </SelectedMarketRowContext.Provider>
    );
  }

  return (
    <Stack flex={1} width="100%" onLayout={handleResponsiveContainerLayout}>
      <Stack
        flex={1}
        className="normal-scrollbar"
        style={{
          overflowX: 'auto',
          ...(md ? { marginLeft: 8, marginRight: 8 } : {}),
        }}
      >
        <Stack flex={1} minHeight={platformEnv.isNative ? undefined : 400}>
          {showSkeleton ? (
            <Table.Skeleton
              columns={perpsColumns}
              count={20}
              rowProps={{ height: MARKET_LIST_ROW_HEIGHT }}
            />
          ) : (
            <Table<IMarketPerpsToken>
              stickyHeader
              columns={perpsColumns}
              dataSource={sortedTokens}
              keyExtractor={(item) => item.name}
              rowProps={{ height: MARKET_LIST_ROW_HEIGHT }}
              headerRowProps={{ height: MARKET_LIST_HEADER_ROW_HEIGHT }}
              estimatedItemSize={MARKET_LIST_ROW_HEIGHT}
              extraData={tokens.length}
              onHeaderRow={handleHeaderRow}
              TableEmptyComponent={TableEmptyComponent}
              contentContainerStyle={{
                paddingBottom: tabBarHeight,
              }}
              onRow={(item) => ({
                onPress: () => navigateToPerps(item.name),
              })}
            />
          )}
        </Stack>
      </Stack>
    </Stack>
  );
}
