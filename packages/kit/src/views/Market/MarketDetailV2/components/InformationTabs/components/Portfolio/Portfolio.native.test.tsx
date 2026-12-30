/** @jest-environment jsdom */

import type { PropsWithChildren } from 'react';

import { TextEncoder } from 'util';

import { fireEvent, render } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';
import type { ICurrencyItem } from '@onekeyhq/shared/types';
import type { IMarketAccountPortfolioDisplayItem } from '@onekeyhq/shared/types/marketV2';

import { Portfolio } from './Portfolio';

import type {
  NativeListProps,
  NativeListRef,
  NativeListSnapshot,
} from '@onekeyfe/react-native-native-list';

const mockCurrencyMap: Record<string, ICurrencyItem> = {
  usd: { id: 'usd', name: 'USD', unit: '$', type: ['fiat'], value: '1' },
  eur: { id: 'eur', name: 'EUR', unit: '€', type: ['fiat'], value: '2' },
};
let mockCurrency = 'usd';
let mockWide = false;
let mockHideValue = false;
let mockSnapshot: NativeListSnapshot;
let mockList: NativeListProps;

jest.mock('./PortfolioList', () =>
  jest.requireActual<typeof import('./PortfolioList.native')>(
    './PortfolioList.native',
  ),
);
jest.mock('@onekeyfe/react-native-native-list', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { validateSnapshot, planNativeListPatches, applyRowPatches } =
    jest.requireActual<typeof import('@onekeyfe/react-native-native-list')>(
      require
        .resolve('@onekeyfe/react-native-native-list/package.json')
        .replace(/package\.json$/, 'src/transform.ts'),
    );
  return {
    planNativeListPatches,
    NativeList: React.forwardRef<
      Pick<NativeListRef, 'applyPatches'>,
      NativeListProps
    >(function MockNativeList(props, ref) {
      mockList = props;
      React.useLayoutEffect(() => {
        mockSnapshot = validateSnapshot(props.snapshot);
      }, [props.snapshot]);
      React.useImperativeHandle(ref, () => ({
        applyPatches: (patches) => {
          mockSnapshot = applyRowPatches(mockSnapshot, patches);
        },
      }));
      return (
        <div data-testid={props.testID}>
          {props.snapshot.rows.length ? props.listFooter : props.listEmpty}
        </div>
      );
    }),
  };
});
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  isJest: true,
  isNative: true,
  isNativeAndroid: true,
}));
jest.mock('react-intl', () => ({
  ...jest.requireActual<typeof import('react-intl')>('react-intl'),
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    onPress,
  }: PropsWithChildren<{ onPress?: () => void }>) =>
    onPress ? (
      <button type="button" onClick={onPress}>
        {children}
      </button>
    ) : (
      <div>{children}</div>
    );
  return {
    fs: (value: number) => value,
    s: (value: number) => value,
    YStack: Box,
    XStack: Box,
    Stack: Box,
    SizableText: Box,
    NumberSizeableText: Box,
    Icon: () => null,
    Skeleton: () => <div>pending</div>,
    Empty: ({
      title,
      description,
    }: {
      title?: string;
      description?: string;
    }) => <div>{title ?? description}</div>,
    useMedia: () => ({ gtLg: mockWide }),
  };
});
jest.mock('@onekeyhq/kit/src/hooks/useNativeListTheme', () => ({
  useNativeListTheme: () => ({
    positive: '#008800',
    negative: '#cc3333',
    secondaryText: '#808080',
  }),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useCurrencyPersistAtom: () => [{ currencyMap: mockCurrencyMap }],
  useSettingsPersistAtom: () => [{ currencyInfo: { id: mockCurrency } }],
  useSettingsValuePersistAtom: () => [{ hideValue: mockHideValue }],
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('@onekeyhq/kit/src/components/Currency', () => ({
  Currency: () => null,
}));

const pnl = {
  isPnlSupported: true,
  unrealizedPnlUsd: '-2.35',
  unrealizedPnlPercent: '-2.1',
  totalPnlUsd: '10.53',
  totalPnlPercent: '12.3456',
};
const item: IMarketAccountPortfolioDisplayItem = {
  networkId: 'evm--1',
  tokenAddress: 'token-a',
  accountAddress: 'account-a',
  symbol: 'TEST',
  tokenPrice: '1',
  amount: '123.45',
  totalPrice: '1000',
  pnl,
};

function position(
  data: IMarketAccountPortfolioDisplayItem[],
  props: Partial<React.ComponentProps<typeof Portfolio>> = {},
) {
  return (
    <Portfolio isMarketDetail hasAccount portfolioData={data} {...props} />
  );
}

afterEach(() => {
  mockCurrency = 'usd';
  mockWide = false;
  mockHideValue = false;
  appLocale.setLocale('en-US', appLocale.intl.messages);
});

it('uses a single native list, sorts visible positions and keeps footer and scroll state', () => {
  const dust = { ...item, totalPrice: '0.009', tokenAddress: 'dust' };
  const unsupported = {
    ...item,
    tokenAddress: 'other',
    totalPrice: '0.01',
    pnl: { ...pnl, isPnlSupported: false },
  };
  const view = render(
    position([dust, unsupported, item], { scrollEnabled: false }),
  );
  expect(view.getAllByTestId('market-detail-portfolio-list')).toHaveLength(1);
  expect(mockList.scrollEnabled).toBe(false);
  expect(mockSnapshot.layout.contentPaddingBottom).toBe(84);
  expect(mockSnapshot.rows).toHaveLength(2);
  expect(mockSnapshot.rows[0]).toMatchObject({
    type: 'dataRow',
    pressDisabled: true,
    height: 52,
    tableColumns: [
      { key: 'balance', width: 100, text: '$1K', secondaryText: '123.45' },
      {
        key: 'unrealized',
        text: '-$2.35',
        secondaryText: '-2.1%',
        tone: 'negative',
        secondaryTone: 'negative',
      },
      {
        key: 'total',
        width: 110,
        text: '+$10.53',
        secondaryText: '12.3456%',
        tone: 'positive',
      },
    ],
  });
  const last = mockSnapshot.rows[1];
  expect(last.type === 'dataRow' && last.columns[1]).toMatchObject({
    text: '--',
    secondaryText: '--',
  });
  expect(
    view.getByText(ETranslations.market_pnl_not_supported_for_token),
  ).toBeTruthy();
  view.rerender(position([{ ...item, pnl: undefined }]));
  expect(mockList.scrollEnabled).toBe(true);
  expect(
    view.queryByText(ETranslations.market_pnl_not_supported_for_token),
  ).toBeNull();
});

it('preserves subscript runs, spoken zeros and signs through value patches and masking', () => {
  const tiny = {
    ...item,
    amount: '0.00000003164',
    pnl: {
      ...pnl,
      unrealizedPnlUsd: '-0.00000003164',
      totalPnlUsd: '0',
      totalPnlPercent: '0',
    },
  };
  const view = render(position([item]));
  const key = mockSnapshot.rows[0].key;
  view.rerender(position([tiny]));
  const row = mockSnapshot.rows[0];
  expect(row.key).toBe(key);
  expect(row.type === 'dataRow' && row.tableColumns?.[1]).toMatchObject({
    text: '-$0.00000003164',
    textSegments: expect.arrayContaining([{ style: 'subscript', text: '7' }]),
  });
  expect(row.type === 'dataRow' && row.tableColumns?.[2]).toMatchObject({
    text: '$0.00',
    secondaryText: '0%',
    tone: 'secondary',
  });
  expect(row.accessibilityLabel).toContain('-$0.00000003164');
  mockHideValue = true;
  view.rerender(position([tiny]));
  const hidden = mockSnapshot.rows[0];
  expect(hidden.accessibilityLabel).toContain('****');
  expect(mockList.snapshot.rows[0]).toEqual(hidden);
  expect(JSON.stringify(hidden)).not.toMatch(
    /3164|2\.1%|negative|positive|subscript/,
  );
});

it('carries the same values and privacy state for hosts that only read columns', () => {
  const view = render(position([item]));
  const first = mockSnapshot.rows[0];
  expect(first).toMatchObject({
    type: 'dataRow',
    columns: [
      { text: '$1K', secondaryText: '123.45' },
      { text: '-$2.35', secondaryText: '-2.1%' },
      { text: '+$10.53', secondaryText: '12.3456%' },
    ],
  });
  mockHideValue = true;
  view.rerender(position([item]));
  const masked = mockSnapshot.rows[0];
  const hidden = { text: '****', secondaryText: '****' };
  expect(masked).toMatchObject({ columns: [hidden, hidden, hidden] });
});

it('keeps long and repeated identities distinct when a price update reorders the list', () => {
  // jsdom lacks the encoder used by toMarketRowKey for long identities.
  Object.assign(globalThis, { TextEncoder });
  const other = {
    ...item,
    accountAddress: 'account-b'.repeat(64),
    totalPrice: '1200',
  };
  const view = render(position([other, item, item]));
  const keys = mockSnapshot.rows.map((row) => row.key);
  expect(new Set(keys).size).toBe(3);
  expect(keys[0].length).toBeLessThanOrEqual(256);
  view.rerender(position([{ ...other, totalPrice: '1' }, item, item]));
  expect(mockSnapshot.rows.map((row) => row.key)).toEqual([
    keys[1],
    keys[2],
    keys[0],
  ]);
});

it('handles extreme values and switches between token and stock templates before rates load', () => {
  mockCurrency = 'gbp';
  const extreme = {
    ...item,
    totalPrice: '98765432109876543210987.5234',
    amount: '0.0000000000000003456',
    pnl: {
      ...pnl,
      unrealizedPnlUsd: '0.00000000000000071234',
      unrealizedPnlPercent: '0.01',
    },
  };
  const view = render(position([extreme]));
  const token = mockSnapshot.rows[0];
  expect(token.type === 'dataRow' && token.columns[0]).toMatchObject({
    text: '$98,765,432,109.88T',
    secondaryText: '0.0000000000000003456',
  });
  expect(token).toMatchObject({
    style: { columns: { lines: 2, truncate: 'tail' } },
  });
  expect(token.accessibilityLabel).toContain('$98,765,432,109.88T');
  view.rerender(position([extreme], { isStock: true }));
  expect(mockSnapshot.rows[0]).toMatchObject({
    type: 'identity',
    trailing: [
      { kind: 'value' },
      { kind: 'value', text: '+0.01%', secondary: true },
    ],
    style: { valueSecondary: { color: '#008800' } },
  });
  view.rerender(position([item]));
  expect(mockSnapshot.rows[0]).toMatchObject({
    type: 'dataRow',
    key: token.key,
  });
});

it('converts the tagged balance separately from USD PnL and refreshes locale and width', () => {
  const tagged = { ...item, totalPrice: '1500', currency: 'eur' };
  const view = render(position([tagged]));
  const row = mockSnapshot.rows[0];
  expect(row.type === 'dataRow' && row.columns[0].text).toBe('$750.00');
  appLocale.setLocale('de', appLocale.intl.messages);
  mockCurrency = 'eur';
  mockWide = true;
  view.rerender(
    position([tagged], { tokenLogoUrl: 'https://example.org/token.png' }),
  );
  const wide = mockSnapshot.rows[0];
  expect(wide).toMatchObject({
    leading: { image: { uri: 'https://example.org/token.png' } },
    columns: [
      { text: 'TEST' },
      { text: '€1,5K' },
      { text: '-€4,70' },
      { text: '+€21,06' },
    ],
  });
  expect(wide.type === 'dataRow' && wide.tableColumns).toMatchObject([
    {
      width: 140,
      text: 'TEST',
      leading: { image: { uri: 'https://example.org/token.png' } },
    },
    { text: '€1,5K', alignment: 'end' },
    { text: '-€4,70' },
    { text: '+€21,06' },
  ]);
});

it('keeps stock identities and two lines, and clears a stale action across accounts', () => {
  mockWide = true;
  const onItemPress = jest.fn();
  const stock = {
    ...item,
    amount: '0.0000000243',
    tokenLogoUrl: 'https://example.org/stock.png',
    networkLogoUrl: 'https://example.org/chain.png',
  };
  const view = render(position([stock], { isStock: true, onItemPress }));
  const first = mockSnapshot.rows[0];
  expect(first).toMatchObject({
    type: 'identity',
    title: 'TEST',
    subtitle: '0.0000000243',
    leading: {
      image: { uri: stock.tokenLogoUrl },
      networkImage: { uri: stock.networkLogoUrl },
    },
    trailing: [
      { kind: 'value', text: '$1,000.00' },
      { kind: 'value', text: '-2.10%', secondary: true },
    ],
    style: {
      trailingDirection: 'vertical',
      value: { fontSize: 16 },
      valueSecondary: { fontSize: 12, color: '#cc3333' },
    },
  });
  mockList.onRowAction?.({ actionKey: 'press', rowKey: first.key });
  expect(onItemPress).toHaveBeenCalledWith(stock);
  const next = {
    ...stock,
    accountAddress: 'account-b',
    totalPrice: '',
    pnl: undefined,
  };
  view.rerender(
    position([next], {
      isStock: true,
      onItemPress,
      accountAddress: next.accountAddress,
    }),
  );
  expect(mockSnapshot.rows[0].key).not.toBe(first.key);
  expect(mockSnapshot.rows[0]).toMatchObject({
    trailing: [{ kind: 'value', text: '--' }],
  });
  mockList.onRowAction?.({ actionKey: 'press', rowKey: first.key });
  expect(onItemPress).toHaveBeenCalledTimes(1);
  mockHideValue = true;
  view.rerender(position([stock], { isStock: true }));
  expect(mockSnapshot.rows[0]).toMatchObject({
    style: { valueSecondary: { color: '#808080' } },
  });
  expect(JSON.stringify(mockSnapshot.rows)).not.toMatch(
    /2\.10%|1,000|0243|subscript/,
  );
});

it('keeps standalone Swap stock rows inline and selectable even on a wide device', () => {
  mockWide = true;
  const onItemPress = jest.fn();
  const view = render(
    <Portfolio
      standalone
      isStock
      hasAccount
      portfolioData={[item]}
      onItemPress={onItemPress}
    />,
  );
  expect(view.queryByTestId('market-detail-portfolio-list')).toBeNull();
  expect(view.getByText(ETranslations.dexmarket_token_name)).toBeTruthy();
  fireEvent.click(view.getByText(item.symbol));
  expect(onItemPress).toHaveBeenCalledWith(item);
});

it('keeps a positive local XMR balance without a quote, then clears stale rows on logout, failure and recovery', () => {
  const xmr = {
    ...item,
    networkId: 'xmr--0',
    totalPrice: '',
    tokenAddress: '',
    pnl: undefined,
  };
  const view = render(position([xmr, { ...xmr, amount: '0' }]));
  expect(mockSnapshot.rows).toHaveLength(1);
  expect(mockSnapshot.rows[0]).toMatchObject({
    columns: expect.arrayContaining([
      expect.objectContaining({ text: '--', secondaryText: '123.45' }),
    ]),
  });
  view.rerender(
    position([xmr], { hasAccount: false, accountAddress: 'stale' }),
  );
  expect(mockSnapshot.rows).toHaveLength(0);
  view.rerender(position([], { isPending: true }));
  expect(view.getAllByText('pending').length).toBeGreaterThan(0);
  view.rerender(position([], { isFailed: true }));
  expect(view.getByText(ETranslations.dexmarket_details_nodata)).toBeTruthy();
  expect(view.queryByText(ETranslations.market_no_positions)).toBeNull();
  view.rerender(position([]));
  expect(view.getByText(ETranslations.market_no_positions)).toBeTruthy();
  view.rerender(position([item], { isRefreshing: true, isFailed: true }));
  expect(mockSnapshot.rows).toHaveLength(1);
  expect(view.queryByText(ETranslations.market_no_positions)).toBeNull();
});
