import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';

import { NativeList } from '@onekeyfe/react-native-native-list';
import { isEqual } from 'lodash';
import { StyleSheet, View } from 'react-native';

import { Skeleton, YStack, useTheme } from '@onekeyhq/components';
import { AppPagerContent } from '@onekeyhq/kit/src/components/AppPager/AppPagerContent';
import { useAppPagerPage } from '@onekeyhq/kit/src/components/AppPager/useAppPagerPage';
import { useNativeListTheme } from '@onekeyhq/kit/src/hooks/useNativeListTheme';
import { useRouteIsFocused } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import { prepareNativeListSnapshot } from '@onekeyhq/kit/src/utils/nativeListSnapshot';
import { TokenDetailsPaginationObserver } from '@onekeyhq/kit/src/views/AssetDetails/pages/TokenDetails/TokenDetailsPager';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import type { ISignatureRowColors } from './signatureRecordRows';
import type {
  NativeListSnapshot,
  RowActionEvent,
  RowModel,
} from '@onekeyfe/react-native-native-list';

const CONTENT_PADDING_X = platformEnv.isNative ? 20 : 24;
const CONTENT_PADDING_BOTTOM = 40;
const WEB_PADDING = { top: 0, bottom: CONTENT_PADDING_BOTTOM };
// The original cards: a hairline `$borderSubdued` outline with radius `$3`.
const LIST_STYLE = {
  groupCornerRadius: 12,
  groupBorderWidth: StyleSheet.hairlineWidth,
} as const;

export function useSignatureRowColors(): ISignatureRowColors {
  const theme = useTheme();
  return useMemo(
    () => ({
      text: theme.text.val,
      textSubdued: theme.textSubdued.val,
      iconSubdued: theme.iconSubdued.val,
      iconBackground: theme.gray5.val,
      footerBackground: theme.bgSubdued.val,
      badgeInfoText: theme.textInfo.val,
      badgeInfoBackground: theme.bgInfo.val,
    }),
    [theme],
  );
}

function LoadingView() {
  return (
    <Skeleton.Group show>
      <YStack pt="$3" gap="$3">
        <Skeleton w="100%" h="$24" />
        <Skeleton w="100%" h="$24" />
      </YStack>
    </Skeleton.Group>
  );
}

type ISignatureNativeListProps = {
  testID: string;
  rows: RowModel[];
  isLoading: boolean;
  hasMore: boolean;
  empty: ReactNode;
  onEndReached: () => void;
  onRowAction: (event: RowActionEvent) => void;
};

function SignatureNativeListContent({
  testID,
  rows,
  isLoading,
  hasMore,
  empty,
  onEndReached,
  onRowAction,
  focused,
  webScrollHost,
}: ISignatureNativeListProps & {
  focused: boolean;
  webScrollHost?: HTMLElement | null;
}) {
  const theme = useNativeListTheme();
  const rowStructure = useMemo(
    () => JSON.stringify(rows.map((row) => row.key)),
    [rows],
  );
  // NativeList emits end-reached once per generation, so every appended page
  // or filter reset needs a new one for the next page to load.
  const [listGeneration, setListGeneration] = useState({
    structure: rowStructure,
    generation: 1,
  });
  if (listGeneration.structure !== rowStructure) {
    // Commit structure and generation together, including interrupted renders.
    setListGeneration({
      structure: rowStructure,
      generation: listGeneration.generation + 1,
    });
  }
  const { generation } = listGeneration;
  const isLoadingMore = isLoading && rows.length > 0;
  const snapshot = useMemo<NativeListSnapshot>(
    () =>
      prepareNativeListSnapshot({
        schemaVersion: 1,
        generation,
        layout: {
          kind: 'sectioned',
          stickyHeaders: false,
          contentPaddingHorizontal: CONTENT_PADDING_X,
          contentPaddingTop: 0,
          contentPaddingBottom: CONTENT_PADDING_BOTTOM,
        },
        rows,
        theme,
        listStyle: LIST_STYLE,
        capabilities: {
          loadMore:
            webScrollHost === undefined && focused && hasMore && !isLoading,
          endReachedThreshold: 0.3,
        },
      }),
    [generation, rows, theme, webScrollHost, focused, hasMore, isLoading],
  );
  const [webSnapshot, setWebSnapshot] = useState(snapshot);
  if (!platformEnv.isNative && !isEqual(webSnapshot, snapshot)) {
    setWebSnapshot(snapshot);
  }
  const isWebHosted = webScrollHost !== undefined;
  return (
    <>
      <View
        testID={`${testID}-container`}
        style={isWebHosted ? { flexGrow: 0, flexShrink: 0 } : { flex: 1 }}
      >
        <NativeList
          testID={testID}
          style={isWebHosted ? { flexGrow: 0, flexShrink: 0 } : { flex: 1 }}
          snapshot={platformEnv.isNative ? snapshot : webSnapshot}
          webScrollHost={webScrollHost}
          listEmpty={isLoading ? <LoadingView /> : empty}
          onEndReached={isWebHosted ? undefined : onEndReached}
          onRowAction={onRowAction}
        />
      </View>
      {isWebHosted ? (
        <TokenDetailsPaginationObserver
          enabled={focused && rows.length > 0}
          hasMore={hasMore}
          isLoadingMore={isLoadingMore}
          progressKey={`${rows.length}:${rows.at(-1)?.key ?? ''}`}
          onEndReached={onEndReached}
          onEndReachedThreshold={0.3}
          padding={WEB_PADDING}
        />
      ) : null}
    </>
  );
}

/**
 * One signature-record tab: a sectioned NativeList hosted by an AppPager page.
 * Native lists own their scroll inside the pager; on Web the pager page's
 * scroll element drives virtualization and pagination.
 */
export function SignatureNativeList(props: ISignatureNativeListProps) {
  const pager = useAppPagerPage();
  const routeFocused = useRouteIsFocused();
  const focused = pager.isFocused && routeFocused;
  const webScrollHost = platformEnv.isNative
    ? undefined
    : (focused && pager.owner) || null;
  return (
    <AppPagerContent>
      <SignatureNativeListContent
        {...props}
        focused={focused}
        webScrollHost={webScrollHost}
      />
    </AppPagerContent>
  );
}
