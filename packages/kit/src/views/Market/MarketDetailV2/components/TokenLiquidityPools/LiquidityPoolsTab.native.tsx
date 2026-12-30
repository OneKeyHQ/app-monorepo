import { memo, useCallback, useMemo } from 'react';

import { NativeList } from '@onekeyfe/react-native-native-list';
import { useIntl } from 'react-intl';

import { Button, SizableText, YStack, useTheme } from '@onekeyhq/components';
import { useNativeListTheme } from '@onekeyhq/kit/src/hooks/useNativeListTheme';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  EmptyPools,
  TokenLiquidityPoolsMobileHeader,
  TokenLiquidityPoolsSkeleton,
  useOpenPoolDetails,
  useTokenLiquidityPools,
} from './TokenLiquidityPools';

import type {
  IDisplayPool,
  ILiquidityPoolsTabProps,
} from './TokenLiquidityPools';
import type {
  DataColumn,
  DataRow,
  LeadingVisual,
  NativeListSnapshot,
  NativeListTableColumn,
  RowActionEvent,
} from '@onekeyfe/react-native-native-list';

const POOL_ROW_STYLE = {
  horizontalPadding: 20,
  // On narrow Android screens the row height scales down but its padding
  // stays fixed. Let the row center both lines without clipping the DEX name.
  verticalPadding: platformEnv.isNativeAndroid ? 0 : 12,
  columnGap: 12,
  leadingGap: 12,
  lineGap: 0,
  image: { width: 20, height: 20, shape: 'circle' },
  columns: { token: '$bodyMd', tabularNumbers: true, truncate: 'tail' },
  columnSecondary: { token: '$bodyMd', tabularNumbers: true, truncate: 'tail' },
} as const;

function poolRow(
  pool: IDisplayPool,
  key: string,
  leading: LeadingVisual | undefined,
  actions: NativeListTableColumn['actions'],
): DataRow {
  const pair: DataColumn = {
    key: 'pool',
    text: pool.pairName,
    secondaryText: pool.dexName,
  };
  const liquidity: DataColumn = {
    key: 'liquidity',
    text: pool.liquidity,
    alignment: 'end',
  };
  const fee: DataColumn = {
    key: 'fee',
    text: pool.feeRate,
    alignment: 'end',
  };
  return {
    type: 'dataRow',
    key,
    height: 64,
    separator: false,
    style: POOL_ROW_STYLE,
    accessibilityLabel: [
      pool.fullPairName,
      pool.dexName,
      pool.liquidity,
      pool.feeRate,
    ].join(', '),
    // Older hosts read the compact fields instead of the bounded table.
    leading,
    columns: [pair, liquidity, fee],
    trailing: [{ kind: 'chevron' }],
    tableColumns: [{ ...pair, leading }, liquidity, { ...fee, actions }],
  };
}

function LiquidityPoolsTabBase(props: ILiquidityPoolsTabProps) {
  const { pools, requestKey, showLoading, isError, retry } =
    useTokenLiquidityPools(props);
  const openPoolDetails = useOpenPoolDetails();
  const intl = useIntl();
  const theme = useNativeListTheme();
  const fallbackBackground = useTheme().bgDisabled.val;
  const { snapshot, poolsByKey } = useMemo(() => {
    const actions = [
      {
        name: 'ChevronRightSmallOutline',
        actionKey: 'press',
        accessibilityLabel: intl.formatMessage({
          id: ETranslations.dexmarket_pool_details,
        }),
      },
    ];
    const byKey = new Map<string, IDisplayPool>();
    const rows: DataRow[] = [];
    const occurrences = new Map<string, number>();
    if (!showLoading) {
      for (const pool of pools) {
        // Scope addresses by network. Distinguish duplicates and pools without
        // an address independently of their list index.
        const identity = JSON.stringify([
          requestKey,
          pool.networkId,
          pool.poolAddress ?? [
            pool.fullPairName,
            pool.dexName,
            pool.creatorAddress,
          ],
        ]);
        const occurrence = occurrences.get(identity) ?? 0;
        occurrences.set(identity, occurrence + 1);
        const key = `${identity}:${occurrence}`;
        byKey.set(key, pool);
        const leading: LeadingVisual | undefined = pool.dexLogoUrl
          ? {
              kind: 'token',
              image: {
                uri: pool.dexLogoUrl,
                width: 20,
                height: 20,
                loadingStrategy: 'static',
              },
              fallbackIcon: {
                name: 'SwitchHorOutline',
                tintColor: theme.iconSubdued,
                backgroundColor: fallbackBackground,
                size: 14,
              },
            }
          : undefined;
        rows.push(poolRow(pool, key, leading, actions));
      }
    }
    const list: NativeListSnapshot = {
      schemaVersion: 1,
      generation: 1,
      theme,
      layout: { kind: 'linear', contentPaddingBottom: 80 },
      rows,
    };
    return { snapshot: list, poolsByKey: byKey };
  }, [fallbackBackground, intl, pools, requestKey, showLoading, theme]);
  const handlePress = useCallback(
    ({ rowKey, actionKey }: RowActionEvent) => {
      if (!rowKey || actionKey !== 'press') return;
      const pool = poolsByKey.get(rowKey);
      if (pool) openPoolDetails(pool);
    },
    [openPoolDetails, poolsByKey],
  );

  let listEmpty;
  if (showLoading) {
    listEmpty = <TokenLiquidityPoolsSkeleton variant="mobile" />;
  } else if (isError) {
    listEmpty = (
      <YStack minHeight="$40" ai="center" jc="center" p="$8" gap="$2">
        <SizableText color="$textSubdued">
          {intl.formatMessage({
            id: ETranslations.global_unknown_error_retry_message,
          })}
        </SizableText>
        <Button
          testID="market-detail-liquidity-retry"
          size="small"
          variant="tertiary"
          onPress={() => void retry()}
        >
          {intl.formatMessage({ id: ETranslations.global_retry })}
        </Button>
      </YStack>
    );
  } else if (!pools.length) {
    listEmpty = <EmptyPools />;
  }

  return (
    <NativeList
      key={requestKey}
      testID="market-detail-scroll-liquidityPools"
      style={{ flex: 1 }}
      snapshot={snapshot}
      scrollEnabled={props.scrollEnabled}
      onRowAction={handlePress}
      listHeader={
        snapshot.rows.length ? (
          <TokenLiquidityPoolsMobileHeader nativeAction />
        ) : undefined
      }
      listEmpty={listEmpty}
    />
  );
}

export const LiquidityPoolsTab = memo(LiquidityPoolsTabBase);
