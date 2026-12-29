/** @jest-environment jsdom */

import type { PropsWithChildren } from 'react';

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { ISignatureItemQueryParams } from '@onekeyhq/shared/types/signatureRecord';

import { SignatureContext } from './Context';
import { useGetSignatureSections } from './hooks';
import { SignatureNativeList } from './SignatureNativeList';

import type {
  EndReachedEvent,
  NativeListSnapshot,
  RowModel,
} from '@onekeyfe/react-native-native-list';

const mockPage = {
  isFocused: true,
  owner: null,
  height: 200,
  scrollTop: 0,
  content: { scrollHeight: 120 },
};
const mockRouteFocus = jest.fn(() => true);
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => mockRouteFocus(),
  useRouteIsFocusedWhenEnabled: () => mockRouteFocus(),
}));
jest.mock('@onekeyhq/kit/src/components/AppPager/useAppPagerPage', () => ({
  useAppPagerPage: () => mockPage,
}));
jest.mock('@onekeyhq/kit/src/components/AppPager/AppPagerContent', () => ({
  AppPagerContent: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
jest.mock('@onekeyhq/kit/src/hooks/useNativeListTheme', () => ({
  useNativeListTheme: () => undefined,
}));
jest.mock('react-native', () => ({
  StyleSheet: { hairlineWidth: 1 },
  View: ({ children, testID }: PropsWithChildren<{ testID?: string }>) => (
    <div data-testid={testID}>{children}</div>
  ),
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: () => 'Retry' }),
}));
jest.mock('@onekeyhq/components', () => ({
  Button: ({
    children,
    onPress,
    disabled,
    testID,
  }: PropsWithChildren<{
    onPress: () => void;
    disabled?: boolean;
    testID: string;
  }>) => (
    <button
      type="button"
      onClick={onPress}
      disabled={disabled}
      data-testid={testID}
    >
      {children}
    </button>
  ),
  Skeleton: Object.assign(() => null, { Group: () => null }),
  YStack: () => null,
}));
jest.mock(
  '@onekeyhq/kit/src/views/AssetDetails/pages/TokenDetails/TokenDetailsPager',
  () => {
    const { WebHistoryPaginationObserver } = jest.requireActual<
      typeof import('@onekeyhq/kit/src/views/Home/components/HomeHistoryListView')
    >('@onekeyhq/kit/src/views/Home/components/HomeHistoryListView');
    return { TokenDetailsPaginationObserver: WebHistoryPaginationObserver };
  },
);
jest.mock(
  '@onekeyhq/kit/src/views/Home/components/HomeHistoryListView/NativeHistoryList',
  () => ({
    NativeHistoryList: () => null,
  }),
);
jest.mock('@onekeyhq/kit/src/components/TxHistoryListView', () => ({
  TxHistoryListView: () => null,
}));
jest.mock(
  '@onekeyhq/kit/src/views/Discovery/pages/Browser/WithBrowserProvider',
  () => ({ withBrowserProvider: (component: unknown) => component }),
);
jest.mock('@onekeyfe/react-native-native-list', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    validateSnapshot: (snapshot: NativeListSnapshot) => snapshot,
    NativeList: ({
      snapshot,
      onEndReached,
    }: {
      snapshot: NativeListSnapshot;
      onEndReached?: (event: EndReachedEvent) => void;
    }) => {
      const lastEndGeneration = React.useRef<number | undefined>(undefined);
      React.useEffect(() => {
        if (
          snapshot.capabilities?.loadMore &&
          snapshot.rows.length &&
          snapshot.generation !== lastEndGeneration.current
        ) {
          lastEndGeneration.current = snapshot.generation;
          onEndReached?.({ generation: snapshot.generation });
        }
      }, [onEndReached, snapshot]);
      return (
        <div data-testid="native-list" data-generation={snapshot.generation}>
          {snapshot.rows.map((row) => (
            <span key={row.key}>{row.key}</span>
          ))}
        </div>
      );
    },
  };
});

const allNetworks = { networkId: 'onekeyall--0' };
const rowAction = () => undefined;
function records(start: number, length: number) {
  return Array.from({ length }, (_, index) => ({
    createdAt: 1_700_000_000_000,
    id: start + index,
  }));
}

type IMethod = (
  params: ISignatureItemQueryParams,
) => Promise<ReturnType<typeof records>>;

function List({ method }: { method: IMethod }) {
  const {
    sections,
    isLoading,
    hasMore,
    pageFailures,
    paginationKey,
    onEndReached,
  } = useGetSignatureSections(method);
  const rows: RowModel[] = sections.flatMap(({ data, title }) =>
    data.map(({ id }) => ({
      type: 'sectionHeader',
      key: `row-${id}`,
      sectionKey: title,
      title: String(id),
    })),
  );
  return (
    <SignatureNativeList
      testID="signature"
      rows={rows}
      isLoading={isLoading}
      hasMore={hasMore}
      pageFailures={pageFailures}
      paginationKey={paginationKey}
      onEndReached={onEndReached}
      onRowAction={rowAction}
      empty={null}
    />
  );
}

function renderList(method: IMethod) {
  return render(
    <SignatureContext.Provider value={allNetworks}>
      <List method={method} />
    </SignatureContext.Provider>,
  );
}

afterEach(() => {
  jest.restoreAllMocks();
  mockRouteFocus.mockReturnValue(true);
});

it('re-arms native end reached for unchanged rows once, then waits for manual retry', async () => {
  jest.replaceProperty(platformEnv, 'isNative', true);
  let reject: (error: Error) => void = () => undefined;
  const firstPageMore = new Promise<ReturnType<typeof records>>(
    (_resolve, onReject) => {
      reject = onReject;
    },
  );
  const method = jest
    .fn<ReturnType<IMethod>, Parameters<IMethod>>()
    .mockResolvedValueOnce(records(0, 10))
    .mockReturnValueOnce(firstPageMore)
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(records(10, 1));
  renderList(method);

  await waitFor(() => expect(method).toHaveBeenCalledTimes(2));
  const generation = Number(
    screen.getByTestId('native-list').dataset.generation,
  );
  await act(async () => reject(new Error('offline')));
  const retry = await screen.findByTestId('signature-pagination-retry');
  expect(Number(screen.getByTestId('native-list').dataset.generation)).toBe(
    generation + 1,
  );
  expect(screen.getByText('row-0')).toBeTruthy();
  expect(method.mock.calls.map(([params]) => params.offset)).toEqual([
    0, 10, 10,
  ]);

  fireEvent.click(retry);
  expect(await screen.findByText('row-10')).toBeTruthy();
  expect(screen.queryByTestId('signature-pagination-retry')).toBeNull();
  expect(method.mock.calls.map(([params]) => params.offset)).toEqual([
    0, 10, 10, 10,
  ]);
});

it('waits for the Web page request and retries the same offset through the shared observer', async () => {
  jest.replaceProperty(platformEnv, 'isNative', false);
  let reject: (error: Error) => void = () => undefined;
  const pending = new Promise<ReturnType<typeof records>>(
    (_resolve, onReject) => {
      reject = onReject;
    },
  );
  const method = jest
    .fn<ReturnType<IMethod>, Parameters<IMethod>>()
    .mockResolvedValueOnce(records(0, 10))
    .mockReturnValueOnce(pending)
    .mockResolvedValueOnce(records(10, 1));
  renderList(method);

  await waitFor(() => expect(method).toHaveBeenCalledTimes(2));
  expect(screen.getByText('row-9')).toBeTruthy();
  expect(screen.queryByTestId('history-pagination-retry')).toBeNull();
  await act(async () => reject(new Error('offline')));
  expect(await screen.findByText('row-10')).toBeTruthy();
  expect(method.mock.calls.map(([params]) => params.offset)).toEqual([
    0, 10, 10,
  ]);
});

it('retries a failed scrollable Web page once while stationary and then offers one manual retry', async () => {
  jest.replaceProperty(platformEnv, 'isNative', false);
  jest.replaceProperty(mockPage, 'content', { scrollHeight: 1000 });
  const method = jest
    .fn<ReturnType<IMethod>, Parameters<IMethod>>()
    .mockResolvedValueOnce(records(0, 10))
    .mockRejectedValueOnce(new Error('offline'))
    .mockRejectedValueOnce(new Error('still offline'))
    .mockResolvedValueOnce(records(10, 1));
  const { rerender } = renderList(method);
  expect(await screen.findByText('row-9')).toBeTruthy();
  expect(method).toHaveBeenCalledTimes(1);

  jest.replaceProperty(mockPage, 'scrollTop', 740);
  rerender(
    <SignatureContext.Provider value={allNetworks}>
      <List method={method} />
    </SignatureContext.Provider>,
  );

  const retry = await screen.findByTestId('history-pagination-retry');
  expect(screen.getAllByRole('button', { name: 'Retry' })).toHaveLength(1);
  expect(screen.getByText('row-9')).toBeTruthy();
  expect(method.mock.calls.map(([params]) => params.offset)).toEqual([
    0, 10, 10,
  ]);
  fireEvent.click(retry);
  expect(await screen.findByText('row-10')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  expect(method.mock.calls.map(([params]) => params.offset)).toEqual([
    0, 10, 10, 10,
  ]);
});
