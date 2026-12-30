import { useCallback, useMemo, useRef } from 'react';

import { NativeList } from '@onekeyfe/react-native-native-list';
import { useIntl } from 'react-intl';

import { useNativeListSnapshot } from '@onekeyhq/kit/src/hooks/useNativeListSnapshot';
import { useNativeListTheme } from '@onekeyhq/kit/src/hooks/useNativeListTheme';
import {
  useSettingsPersistAtom,
  useSettingsValuePersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { buildPortfolioRows } from './portfolioNativeRows';

import type { IPortfolioListProps } from './Portfolio';
import type {
  NativeListRef,
  NativeListSnapshot,
  RowActionEvent,
} from '@onekeyfe/react-native-native-list';

export function PortfolioList({
  accountAddress,
  data,
  isStock,
  wide,
  currencyMap,
  tokenLogoUrl,
  onItemPress,
  scrollEnabled,
  listEmpty,
  listFooter,
}: IPortfolioListProps) {
  const intl = useIntl();
  const theme = useNativeListTheme();
  const [{ currencyInfo }] = useSettingsPersistAtom();
  const [{ hideValue }] = useSettingsValuePersistAtom();
  const pressable = Boolean(onItemPress);
  const snapshot = useMemo<NativeListSnapshot>(() => {
    const options = {
      currencyMap,
      currency: currencyInfo.id,
      hideValue,
      wide,
      isStock,
      tokenLogoUrl,
      pressable,
      theme,
      labels: {
        balance: intl.formatMessage({ id: ETranslations.global_balance }),
        unrealized: intl.formatMessage({
          id: ETranslations.marketdex_unrealized_pnl,
        }),
        total: intl.formatMessage({ id: ETranslations.marketdex_total_pnl }),
      },
    };
    return {
      schemaVersion: 1,
      generation: 1,
      theme,
      layout: {
        kind: 'linear',
        contentPaddingBottom: platformEnv.isNativeAndroid ? 84 : 32,
      },
      rows: buildPortfolioRows(data, options),
    };
  }, [
    currencyInfo.id,
    currencyMap,
    data,
    hideValue,
    intl,
    isStock,
    pressable,
    theme,
    tokenLogoUrl,
    wide,
  ]);

  const ref = useRef<NativeListRef>(null);
  const base = useNativeListSnapshot({
    listRef: ref,
    snapshot,
    // Replacing the base snapshot also masks the data replayed on a host remount.
    ownerKey: `${hideValue}:${accountAddress ?? ''}`,
  });
  const handlePress = useCallback(
    ({ rowKey, actionKey }: RowActionEvent) => {
      if (actionKey !== 'press') return;
      const item = data[snapshot.rows.findIndex((row) => row.key === rowKey)];
      if (item) onItemPress?.(item);
    },
    [data, onItemPress, snapshot.rows],
  );

  return (
    <NativeList
      key={accountAddress}
      ref={ref}
      testID="market-detail-portfolio-list"
      style={{ flex: 1 }}
      snapshot={base}
      scrollEnabled={scrollEnabled}
      onRowAction={onItemPress ? handlePress : undefined}
      listEmpty={listEmpty}
      listFooter={listFooter}
    />
  );
}
