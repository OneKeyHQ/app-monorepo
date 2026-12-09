/** @jest-environment jsdom */
/* eslint-disable import/first */

import type { ReactNode } from 'react';

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

jest.mock('@onekeyhq/shared/src/locale', () => ({
  ETranslations: new Proxy({}, { get: (_target, property) => property }),
}));

jest.mock('@onekeyhq/shared/src/routes', () => ({
  EModalAssetDetailRoutes: { HistoryDetails: 'HistoryDetails' },
}));

// Times by UTC, so they read the same on every machine
jest.mock('@onekeyhq/shared/src/utils/dateUtils', () => ({
  formatTime: (date: Date) => date.toISOString().slice(11, 16),
}));

jest.mock('@onekeyhq/shared/src/utils/accountUtils', () => ({
  __esModule: true,
  default: {
    shortenAddress: ({ address }: { address: string }) => `short(${address})`,
  },
}));

const mockOpenExplorer = jest.fn();
jest.mock('@onekeyhq/kit/src/utils/explorerUtils', () => ({
  openExplorerAddressUrl: (...args: unknown[]): unknown =>
    mockOpenExplorer(...args),
}));

const mockPush = jest.fn();
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ push: mockPush }),
}));

jest.mock('../../../Staking/components/ProtocolDetails/EarnAlert', () => ({
  EarnAlert: ({ alerts }: { alerts?: unknown[] }) => (
    <div data-testid="earn-alert">{alerts?.length}</div>
  ),
}));

const mockLayout = { isDesktopDesign: false };
jest.mock('../../hooks/useEarnLayout', () => ({
  useIsEarnDesktopDesign: () => mockLayout.isDesktopDesign,
}));

const mockHook: { state?: unknown; params: unknown[] } = { params: [] };
jest.mock('./useEarnHistory', () => ({
  useLendingHistory: (params: unknown) => {
    mockHook.params.push(params);
    return mockHook.state;
  },
  useVaultHistory: (params: unknown) => {
    mockHook.params.push(params);
    return mockHook.state;
  },
}));

jest.mock('@onekeyhq/kit/src/components/ListItem', () => ({
  ListItem: ({
    testID,
    minHeight,
    avatarProps,
    title,
    subtitle,
    onPress,
    children,
  }: {
    testID?: string;
    minHeight?: number;
    avatarProps?: {
      src?: string;
      borderRadius?: string;
      cornerImageProps?: { src?: string };
    };
    title?: string;
    subtitle?: ReactNode;
    onPress?: () => void;
    children?: ReactNode;
  }) => (
    <div
      data-testid={testID ?? 'list-item'}
      data-min-height={minHeight}
      data-src={avatarProps?.src}
      data-radius={avatarProps?.borderRadius}
      data-badge={avatarProps?.cornerImageProps?.src}
      role="button"
      tabIndex={0}
      onClick={onPress}
      onKeyDown={onPress}
    >
      <span data-testid="row-title">{title}</span>
      <div data-testid="row-subtitle">{subtitle}</div>
      {children}
    </div>
  ),
}));

jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  type IProps = Record<string, unknown> & { children?: ReactNode };
  const asDom = (tag: string) => {
    function MockElement({ children, testID, onPress, role, ...rest }: IProps) {
      const aria = Object.fromEntries(
        Object.entries(rest).filter(([key]) => key.startsWith('aria-')),
      );
      return React.createElement(
        tag,
        {
          'data-testid': testID,
          'data-color': rest.color,
          'data-h': rest.h,
          'data-name': rest.name,
          role,
          ...aria,
          onClick: onPress,
        },
        children,
      );
    }
    MockElement.displayName = `Mock(${tag})`;
    return MockElement;
  };
  function MockPage({ children }: IProps) {
    return <div>{children}</div>;
  }
  MockPage.Header = function MockPageHeader({ title }: { title?: string }) {
    return <h1>{title}</h1>;
  };
  MockPage.Body = function MockPageBody({ children }: IProps) {
    return <div>{children}</div>;
  };
  type ISection = { title: string; data: unknown[] };
  function MockSectionList({
    sections,
    renderItem,
    renderSectionHeader,
    keyExtractor,
    ListEmptyComponent,
  }: {
    sections: ISection[];
    renderItem: (info: { item: unknown }) => ReactNode;
    renderSectionHeader: (info: { section: ISection }) => ReactNode;
    keyExtractor: (item: unknown) => string;
    ListEmptyComponent?: ReactNode;
  }) {
    return (
      <div data-testid="section-list">
        {sections.length
          ? sections.map((section) => (
              <section key={section.title}>
                {renderSectionHeader({ section })}
                {section.data.map((item) => (
                  <React.Fragment key={keyExtractor(item)}>
                    {renderItem({ item })}
                  </React.Fragment>
                ))}
              </section>
            ))
          : ListEmptyComponent}
      </div>
    );
  }
  MockSectionList.SectionHeader = function MockSectionHeader({
    title,
    titleProps,
  }: {
    title: string;
    titleProps?: { color?: string };
  }) {
    return <h2 data-color={titleProps?.color}>{title}</h2>;
  };
  function MockSelect({
    testID,
    value,
    items,
    onChange,
    title,
    renderTrigger,
  }: {
    testID?: string;
    value?: string;
    items: { label: string; value: string }[];
    onChange: (value: string) => void;
    title: string;
    renderTrigger: (props: { label: string; value?: string }) => ReactNode;
  }) {
    const label = items.find((item) => item.value === value)?.label ?? '';
    return (
      <div data-testid={testID} data-title={title}>
        {renderTrigger({ label, value })}
        {items.map((item) => (
          <button
            type="button"
            key={item.value}
            data-testid={`select-item-${item.value}`}
            onClick={() => onChange(item.value)}
          >
            {item.label}
          </button>
        ))}
      </div>
    );
  }
  function MockEmpty({
    title,
    illustration,
    icon,
    buttonProps,
  }: {
    title?: string;
    illustration?: string;
    icon?: string;
    buttonProps?: { onPress?: () => void; children?: ReactNode };
  }) {
    return (
      <div
        data-testid="empty"
        data-illustration={illustration}
        data-icon={icon}
      >
        {title}
        {buttonProps ? (
          <button type="button" onClick={buttonProps.onPress}>
            {buttonProps.children}
          </button>
        ) : null}
      </div>
    );
  }
  function MockNumberSizeableText({
    children,
    color,
    formatterOptions,
  }: {
    children?: ReactNode;
    color?: string;
    formatterOptions?: { tokenSymbol?: string };
  }) {
    return (
      <span
        data-testid="amount"
        data-color={color}
        data-symbol={formatterOptions?.tokenSymbol}
      >
        {children}
      </span>
    );
  }
  function MockIconButton({
    testID,
    onPress,
    p,
    m,
    'aria-label': ariaLabel,
  }: {
    testID?: string;
    onPress?: () => void;
    p?: string;
    m?: string;
    'aria-label'?: string;
  }) {
    return (
      <button
        type="button"
        data-testid={testID}
        data-p={p}
        data-m={m}
        aria-label={ariaLabel}
        onClick={onPress}
      />
    );
  }
  const Skeleton = Object.assign(asDom('i'), {
    HeadingSm: () => <i data-testid="skeleton-heading" />,
    BodyLg: () => <i />,
    BodyMd: () => <i />,
  });
  return {
    __esModule: true,
    Empty: MockEmpty,
    Icon: asDom('i'),
    IconButton: MockIconButton,
    NumberSizeableText: MockNumberSizeableText,
    Page: MockPage,
    SectionList: MockSectionList,
    Select: MockSelect,
    SizableText: asDom('span'),
    Skeleton,
    Stack: asDom('div'),
    XStack: asDom('div'),
    YStack: asDom('div'),
  };
});

import { fireEvent, render, screen, within } from '@testing-library/react';

import type { IEarnAlert } from '@onekeyhq/shared/types/staking';

import { EarnHistoryPage } from './EarnHistoryPage';

import type { IEarnHistoryRow } from './earnHistoryData';
import type { IEarnHistoryState } from './useEarnHistory';

const at = (iso: string) => new Date(iso).getTime();

const supplyRow: IEarnHistoryRow = {
  key: 'supply',
  networkId: 'evm--1',
  txHash: '0xsupply',
  title: 'Supply',
  timestamp: at('2026-11-17T13:15:00Z'),
  amount: '0.4416',
  direction: 'send',
  tokenSymbol: 'USDS',
  logoURI: 'usds.png',
  networkLogoURI: 'net-eth.png',
};
const withdrawRow: IEarnHistoryRow = {
  ...supplyRow,
  key: 'withdraw',
  txHash: '0xwithdraw',
  title: 'Withdraw',
  amount: '0.4506',
  direction: 'receive',
  tokenSymbol: 'USDe',
};
const pendingRow: IEarnHistoryRow = {
  ...supplyRow,
  key: 'pending',
  txHash: '0xpending',
  title: 'Collateral',
  amount: undefined,
  historyTx: { id: 'local' } as IEarnHistoryRow['historyTx'],
};

const run = jest.fn(async () => undefined);
const onFilterTypeChange = jest.fn();

function setHistoryState(overrides: Partial<IEarnHistoryState> = {}) {
  mockHook.state = {
    result: {
      sections: [
        { title: 'Pending', data: [pendingRow], isPending: true },
        { title: '11/17/2026', data: [supplyRow, withdrawRow] },
      ],
      filterItems: [
        { value: 'all', label: 'All' },
        { value: 'supply', label: 'Supply' },
      ],
    },
    isLoading: false,
    run,
    filterType: 'all',
    onFilterTypeChange,
    hideFilter: false,
    ...overrides,
  } satisfies IEarnHistoryState;
}

const lendingSource = {
  kind: 'lending' as const,
  accountId: 'acc-1',
  networkId: 'evm--1',
  provider: 'aave',
  marketAddress: '0xmarket',
};
const vaultSource = {
  kind: 'vault' as const,
  accountId: 'acc-1',
  networkId: 'evm--1',
  symbol: 'USDC',
  provider: 'spark',
};

beforeEach(() => {
  mockHook.params.length = 0;
  mockLayout.isDesktopDesign = false;
  jest.clearAllMocks();
});

describe('EarnHistoryPage, a lending market (D430, P438)', () => {
  it('is titled History, with a labelled filter at least 44 tall that changes the filter', () => {
    setHistoryState();
    render(<EarnHistoryPage source={lendingSource} />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'global_history',
    );
    expect(mockHook.params[0]).toMatchObject({
      accountId: 'acc-1',
      provider: 'aave',
      marketAddress: '0xmarket',
    });

    const trigger = screen.getByTestId('borrow-history-filter-select-trigger');
    expect(trigger.getAttribute('role')).toBe('button');
    expect(trigger.getAttribute('aria-label')).toBe('global_filter, All');
    // $12: 48, real size on every platform
    expect(trigger.getAttribute('data-h')).toBe('$12');
    expect(trigger.textContent).toBe('All');

    fireEvent.click(screen.getByTestId('select-item-supply'));
    expect(onFilterTypeChange).toHaveBeenCalledWith('supply');
  });

  it('keeps a title it is opened with', () => {
    setHistoryState();
    render(<EarnHistoryPage source={lendingSource} title="Aave history" />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'Aave history',
    );
  });

  it('lists pending first in the caution colour, then each day, one 60-tall row per transaction', () => {
    setHistoryState();
    render(<EarnHistoryPage source={lendingSource} />);
    const headers = screen.getAllByRole('heading', { level: 2 });
    expect(headers.map((header) => header.textContent)).toEqual([
      'Pending',
      '11/17/2026',
    ]);
    expect(headers[0].getAttribute('data-color')).toBe('$textCaution');
    expect(headers[1].getAttribute('data-color')).toBeNull();

    const rows = screen.getAllByTestId('borrow-history-list-item');
    expect(
      rows.map((item) => within(item).getByTestId('row-title').textContent),
    ).toEqual(['Collateral', 'Supply', 'Withdraw']);
    rows.forEach((item) => {
      expect(item.getAttribute('data-min-height')).toBe('60');
    });
    // The token with its network badge
    expect(rows[1].getAttribute('data-src')).toBe('usds.png');
    expect(rows[1].getAttribute('data-badge')).toBe('net-eth.png');
  });

  it('subtitles a row with its time and protocol as two texts, the amount signed and received ones in the success colour', () => {
    setHistoryState();
    render(<EarnHistoryPage source={lendingSource} />);
    const [, supply, withdraw] = screen.getAllByTestId(
      'borrow-history-list-item',
    );
    const subtitle = within(supply).getByTestId('row-subtitle');
    expect(
      Array.from(subtitle.querySelectorAll('span')).map(
        (text) => text.textContent,
      ),
    ).toEqual(['13:15', 'Aave']);

    const sent = within(supply).getByTestId('amount');
    expect(sent.textContent).toBe('-0.4416');
    expect(sent.getAttribute('data-color')).toBeNull();
    expect(sent.getAttribute('data-symbol')).toBe('USDS');
    const received = within(withdraw).getByTestId('amount');
    expect(received.textContent).toBe('0.4506');
    expect(received.getAttribute('data-color')).toBe('$textSuccess');
  });

  it("opens a transaction's details with the wallet's own record", () => {
    setHistoryState();
    render(<EarnHistoryPage source={lendingSource} />);
    const [pending] = screen.getAllByTestId('borrow-history-list-item');
    expect(within(pending).queryByTestId('amount')).toBeNull();
    fireEvent.click(pending);
    expect(mockPush).toHaveBeenCalledWith('HistoryDetails', {
      networkId: 'evm--1',
      accountId: 'acc-1',
      transactionHash: '0xpending',
      historyTx: { id: 'local' },
      isAllNetworks: false,
    });
  });

  it('shows no filter when opened on one kind of transaction', () => {
    setHistoryState({ hideFilter: true });
    render(<EarnHistoryPage source={lendingSource} />);
    expect(
      screen.queryByTestId('borrow-history-filter-select-trigger'),
    ).toBeNull();
  });

  it('keeps its own empty and loading states', () => {
    setHistoryState({ result: { sections: [], filterItems: [] } });
    const { unmount } = render(<EarnHistoryPage source={lendingSource} />);
    const empty = screen.getByTestId('empty');
    expect(empty.getAttribute('data-illustration')).toBe('BookPencil');
    expect(empty.textContent).toBe('global_no_transactions_yet');
    unmount();

    setHistoryState({ result: undefined, isLoading: true });
    render(<EarnHistoryPage source={lendingSource} />);
    expect(screen.queryByTestId('section-list')).toBeNull();
    // The filter's and a row's placeholders, not the spinner list
    expect(screen.getByTestId('list-item')).toBeTruthy();
    expect(screen.queryByTestId('skeleton-heading')).toBeNull();
  });

  it('refreshes from the error state', () => {
    setHistoryState({ result: undefined, isLoading: false });
    render(<EarnHistoryPage source={lendingSource} />);
    fireEvent.click(screen.getByText('global_refresh'));
    expect(run).toHaveBeenCalledWith();
  });
});

describe('EarnHistoryPage, a vault (D315, P438)', () => {
  it("shows the vault's alerts, its filter and rows with the time and the protocol", () => {
    setHistoryState();
    render(
      <EarnHistoryPage
        source={vaultSource}
        alerts={[{ alert: 'Paid weekly', badge: 'info' }] as IEarnAlert[]}
      />,
    );
    expect(mockHook.params[0]).toMatchObject({
      symbol: 'USDC',
      provider: 'spark',
    });
    expect(screen.getByTestId('earn-alert').textContent).toBe('1');
    expect(
      screen
        .getByTestId('staking-handle-select-change-select-trigger')
        .getAttribute('aria-label'),
    ).toBe('global_filter, All');
    const rows = screen.getAllByTestId('list-item');
    // Round token logos, as the lending rows
    expect(rows[1].getAttribute('data-radius')).toBe('$full');
    const subtitle = within(rows[1]).getByTestId('row-subtitle');
    expect(
      Array.from(subtitle.querySelectorAll('span')).map(
        (text) => text.textContent,
      ),
    ).toEqual(['13:15', 'Spark']);
  });

  it("names the account's address on rebate rows, with a labelled explorer link", () => {
    setHistoryState({ rebate: { address: '0xabc', networkId: 'evm--1' } });
    render(<EarnHistoryPage source={vaultSource} />);
    const [first] = screen.getAllByTestId('list-item');
    expect(within(first).getByTestId('row-subtitle').textContent).toBe(
      'short(0xabc)',
    );
    const link = within(first).getByTestId('staking-subtitle-icon-btn');
    expect(link.getAttribute('aria-label')).toBe(
      'global_view_in_blockchain_explorer',
    );
    // Phone design on the web, where hitSlop does nothing: 44 pt, the line's
    // height kept
    expect([link.getAttribute('data-p'), link.getAttribute('data-m')]).toEqual([
      '$3',
      '-13',
    ]);
    fireEvent.click(link);
    expect(mockOpenExplorer).toHaveBeenCalledWith({
      networkId: 'evm--1',
      address: '0xabc',
      openInExternal: true,
    });
  });

  it('keeps the small explorer link under the desktop design', () => {
    mockLayout.isDesktopDesign = true;
    setHistoryState({ rebate: { address: '0xabc', networkId: 'evm--1' } });
    render(<EarnHistoryPage source={vaultSource} />);
    const [link] = screen.getAllByTestId('staking-subtitle-icon-btn');
    expect([link.getAttribute('data-p'), link.getAttribute('data-m')]).toEqual([
      null,
      null,
    ]);
  });

  it('keeps its own empty and loading states', () => {
    setHistoryState({ result: { sections: [], filterItems: [] } });
    const { unmount } = render(<EarnHistoryPage source={vaultSource} />);
    expect(screen.getByTestId('empty').getAttribute('data-icon')).toBe(
      'ClockTimeHistoryOutline',
    );
    unmount();

    setHistoryState({ result: undefined, isLoading: true });
    render(<EarnHistoryPage source={vaultSource} />);
    expect(screen.getByTestId('skeleton-heading')).toBeTruthy();
  });
});
