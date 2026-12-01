import { memo, useCallback, useMemo, useRef } from 'react';

import { NativeList } from '@onekeyfe/react-native-native-list';
import { useIntl } from 'react-intl';

import {
  Button,
  ListEndIndicator,
  SizableText,
  Stack,
  useClipboard,
} from '@onekeyhq/components';
import { AppPagerContent } from '@onekeyhq/kit/src/components/AppPager/AppPagerContent';
import { useAppPagerPage } from '@onekeyhq/kit/src/components/AppPager/useAppPagerPage';
import { useNativeListSnapshot } from '@onekeyhq/kit/src/hooks/useNativeListSnapshot';
import { useNativeListTheme } from '@onekeyhq/kit/src/hooks/useNativeListTheme';
import { openExplorerAddressUrl } from '@onekeyhq/kit/src/utils/explorerUtils';
import { useMarketHolders } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/hooks/useMarketHolders';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { useMarketDetailIsFocusedTab } from '../../layout/MarketDetailScroll';

import { HoldersSkeleton } from './components/HoldersSkeleton';
import { useHoldersWidth } from './HoldersLayoutContext';
import { buildHolderRow, holderLayout, holderRowKey } from './holderTable';

import type {
  NativeListRef,
  NativeListSnapshot,
  RowActionEvent,
} from '@onekeyfe/react-native-native-list';

interface IHoldersProps {
  tokenAddress: string;
  networkId: string;
  scrollEnabled?: boolean;
  webScrollHost?: HTMLElement | null;
}

function HoldersBase({
  tokenAddress,
  networkId,
  scrollEnabled = true,
  webScrollHost,
}: IHoldersProps) {
  const intl = useIntl();
  const theme = useNativeListTheme();
  const { copyText } = useClipboard();
  const isLegacyTabFocused = useMarketDetailIsFocusedTab();
  const pagerPage = useAppPagerPage();
  const isTabFocused = pagerPage.key ? pagerPage.isFocused : isLegacyTabFocused;
  const { holders, isRefreshing, isInitialPending, isInitialError, onRefresh } =
    useMarketHolders({
      tokenAddress,
      networkId,
      isTabFocused,
    });
  const { width, setWidth } = useHoldersWidth();
  const layout = useMemo(() => holderLayout(width), [width]);
  const actions = useMemo(
    () => [
      {
        name: 'Copy3Outline',
        actionKey: 'copy',
        accessibilityLabel: intl.formatMessage({
          id: ETranslations.global_copy_address,
        }),
      },
      {
        name: 'OpenOutline',
        actionKey: 'explorer',
        accessibilityLabel: intl.formatMessage({
          id: ETranslations.global_view_in_blockchain_explorer,
        }),
      },
    ],
    [intl],
  );
  const owner = `${networkId}:${tokenAddress}`;
  const snapshot = useMemo<NativeListSnapshot>(
    () => ({
      schemaVersion: 1,
      generation: 1,
      theme,
      layout: {
        kind: 'linear',
        contentPaddingBottom: platformEnv.isNativeAndroid ? 84 : 16,
      },
      rows: holders.map((holder, i) =>
        buildHolderRow(
          holder,
          i,
          networkId,
          layout,
          actions,
          theme.subduedBackground,
        ),
      ),
    }),
    [holders, networkId, layout, actions, theme],
  );
  const ref = useRef<NativeListRef>(null);
  const base = useNativeListSnapshot({
    snapshot,
    listRef: ref,
    ownerKey: owner,
  });
  const addresses = useMemo(
    () =>
      new Map(
        holders.map(({ accountAddress }) => [
          holderRowKey(networkId, accountAddress),
          accountAddress,
        ]),
      ),
    [holders, networkId],
  );
  const handleAction = useCallback(
    ({ rowKey, actionKey }: RowActionEvent) => {
      const address = rowKey && addresses.get(rowKey);
      if (!address) return;
      if (actionKey === 'copy') copyText(address);
      if (actionKey === 'explorer')
        void openExplorerAddressUrl({
          networkId,
          address,
          openInExternal: true,
        });
    },
    [addresses, copyText, networkId],
  );
  let listEmpty;
  if (isRefreshing || isInitialPending) {
    listEmpty = <HoldersSkeleton layout={layout} />;
  } else if (isInitialError) {
    listEmpty = (
      <Stack
        flex={1}
        alignItems="center"
        justifyContent="center"
        p="$8"
        gap="$2"
      >
        <SizableText color="$textSubdued">
          {intl.formatMessage({
            id: ETranslations.global_unknown_error_retry_message,
          })}
        </SizableText>
        <Button
          testID="market-detail-holders-retry"
          size="small"
          variant="tertiary"
          onPress={() => void onRefresh()}
        >
          {intl.formatMessage({ id: ETranslations.global_retry })}
        </Button>
      </Stack>
    );
  } else {
    listEmpty = (
      <Stack flex={1} alignItems="center" justifyContent="center" p="$8">
        <SizableText size="$bodyLg" color="$textSubdued">
          {intl.formatMessage({
            id: ETranslations.dexmarket_details_nodata,
          })}
        </SizableText>
      </Stack>
    );
  }

  return (
    <AppPagerContent>
      <Stack
        flex={platformEnv.isNative ? 1 : undefined}
        pl={layout.listInsetLeft}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        pointerEvents={scrollEnabled ? 'auto' : 'none'}
      >
        <NativeList
          key={owner}
          ref={ref}
          snapshot={base}
          style={platformEnv.isNative ? { flex: 1 } : { width: '100%' }}
          webScrollHost={
            isTabFocused ? (webScrollHost ?? pagerPage.owner) : null
          }
          onRowAction={handleAction}
          listFooter={
            !isRefreshing && holders.length ? <ListEndIndicator /> : undefined
          }
          listEmpty={listEmpty}
        />
      </Stack>
    </AppPagerContent>
  );
}

export const Holders = memo(HoldersBase);
