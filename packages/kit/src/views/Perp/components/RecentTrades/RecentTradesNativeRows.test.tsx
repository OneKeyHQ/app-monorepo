import type { PropsWithChildren } from 'react';

import path from 'node:path';

import { act, render } from '@testing-library/react-native';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';
import type { IRecentTrade } from '@onekeyhq/shared/types/hyperliquid/sdk';

import { RecentTradesNativeRows } from './RecentTradesNativeRows.native';

import type {
  NativeListSnapshot,
  RowActionEvent,
} from '@onekeyfe/react-native-native-list';
import type { LayoutChangeEvent } from 'react-native';

let mockSnapshot: NativeListSnapshot;
let mockRowAction: (event: RowActionEvent) => void;
let mockLayout: (event: LayoutChangeEvent) => void;
let mockColors = { buy: '#111111', sell: '#222222' };

const mockIntl = {
  formatMessage: ({ id }: { id: string }) => id,
};
let mockCurrentIntl = mockIntl;

jest.mock('react-intl', () => ({ useIntl: () => mockCurrentIntl }));
jest.mock('react-native', () => ({
  ...jest.requireActual<typeof import('react-native')>('react-native'),
  useWindowDimensions: () => ({ width: 400, height: 800 }),
}));
jest.mock('@onekeyfe/react-native-native-list', () => ({
  NativeList: ({
    snapshot,
    onRowAction,
  }: {
    snapshot: NativeListSnapshot;
    onRowAction: (event: RowActionEvent) => void;
  }) => {
    mockSnapshot = snapshot;
    mockRowAction = onRowAction;
    return null;
  },
}));
jest.mock('@onekeyhq/components', () => ({
  // The Jest mapper also routes components/src/utils/scale here.
  s: (value: number) => value * 0.9,
  Stack: ({
    children,
    onLayout,
  }: PropsWithChildren<{
    onLayout: (event: LayoutChangeEvent) => void;
  }>) => {
    mockLayout = onLayout;
    return children;
  },
  useTheme: () => ({
    bgAccent: { val: mockColors.buy },
    bgCriticalStrong: { val: mockColors.sell },
  }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useNativeListSnapshot', () => ({
  useNativeListSnapshot: ({ snapshot }: { snapshot: NativeListSnapshot }) =>
    snapshot,
}));
jest.mock('@onekeyhq/kit/src/hooks/useNativeListTheme', () => {
  const theme = { positive: 'green', negative: 'red' };
  return { useNativeListTheme: () => theme };
});
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openUrlExternal: jest.fn(),
}));

const hash = `0x${'11'.repeat(32)}` as IRecentTrade['hash'];
const buy: IRecentTrade = {
  coin: 'BTC',
  time: 1000,
  tid: 1,
  side: 'B',
  px: '120',
  sz: '2',
  hash,
  users: [`0x${'00'.repeat(20)}`, `0x${'ff'.repeat(20)}`],
};

it('aligns native trade columns with the scaled header on a 360dp Android screen', () => {
  render(<RecentTradesNativeRows trades={[buy]} priceDecimals={2} />);
  // Use the window until the pager reports its narrower viewport.
  expect(mockSnapshot.rows[0]).toMatchObject({
    tableColumns: [{ width: 145 }, { width: 87 }, { width: 132 }],
  });
  act(() =>
    mockLayout({
      nativeEvent: { layout: { width: 360 } },
    } as LayoutChangeEvent),
  );
  expect(mockSnapshot.rows[0]).toMatchObject({
    style: { horizontalPadding: 18 },
    tableColumns: [
      { key: 'time', width: 129 },
      { key: 'price', width: 77 },
      { key: 'size', width: 118 },
    ],
  });
});

it('keeps the tapped action and row labels independent of later trades and theme updates', () => {
  const view = render(
    <RecentTradesNativeRows trades={[buy]} priceDecimals={2} />,
  );
  act(() =>
    mockLayout({
      nativeEvent: { layout: { width: 400 } },
    } as LayoutChangeEvent),
  );

  const firstSnapshot = mockSnapshot;
  const firstTheme = firstSnapshot.theme;
  const firstRow = mockSnapshot.rows[0];
  const action =
    firstRow.type === 'dataRow'
      ? firstRow.tableColumns?.[0].actions?.[0]
      : undefined;
  expect(action?.actionKey).toBe(`explorer:${hash}`);
  expect(firstTheme).toMatchObject({
    positive: '#111111',
    negative: '#222222',
  });

  const sell: IRecentTrade = {
    ...buy,
    tid: 2,
    side: 'A',
    hash: `0x${'22'.repeat(32)}`,
  };
  view.rerender(<RecentTradesNativeRows trades={[sell]} priceDecimals={2} />);
  expect(mockSnapshot.theme).toBe(firstTheme);
  expect(mockSnapshot.rows[0].key).toBe(firstRow.key);
  expect(mockSnapshot.rows[0]).toMatchObject({
    accessibilityLabel: expect.stringContaining(ETranslations.global_sell),
  });

  // A changing hash and spoken direction must remain value-only patches.
  const { planNativeListPatches } = jest.requireActual<
    Pick<
      typeof import('@onekeyfe/react-native-native-list'),
      'planNativeListPatches'
    >
  >(
    path.join(
      path.dirname(
        require.resolve('@onekeyfe/react-native-native-list/package.json'),
      ),
      'lib/module/transform.js',
    ),
  );
  expect(planNativeListPatches(firstSnapshot, mockSnapshot)).toMatchObject([
    {
      key: firstRow.key,
      changes: { accessibilityLabel: mockSnapshot.rows[0].accessibilityLabel },
    },
  ]);

  mockCurrentIntl = { formatMessage: () => 'Localized' };
  mockColors = { buy: '#aaaaaa', sell: '#bbbbbb' };
  view.rerender(<RecentTradesNativeRows trades={[sell]} priceDecimals={2} />);
  expect(mockSnapshot.theme).toMatchObject({
    positive: '#aaaaaa',
    negative: '#bbbbbb',
  });
  expect(mockSnapshot.rows[0]).toMatchObject({
    accessibilityLabel: expect.stringContaining('Localized'),
  });

  mockRowAction({ rowKey: firstRow.key, actionKey: action?.actionKey ?? '' });
  mockRowAction({ rowKey: firstRow.key, actionKey: 'press' });
  expect(openUrlExternal).toHaveBeenCalledTimes(1);
  expect(openUrlExternal).toHaveBeenCalledWith(
    expect.stringContaining(`/explorer/tx/${hash}`),
  );
});
