/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';

import { EarnPhoneHoldingSection } from './EarnPhoneHoldingSection';

import type {
  IEarnDesktopHoldRow,
  IEarnDesktopOfferRow,
} from '../desktopHome/earnDesktopHome.utils';
import type { IEarnGuideHome } from '../desktopHome/useEarnGuideHome';

const mockHoldCard: { props?: Record<string, unknown> } = {};
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('../desktopHome/renderEarnBonusMark', () => ({
  renderEarnBonusMark: () => null,
}));
jest.mock('../EarnPhoneSectionTitle', () => ({
  EarnPhoneSectionTitle: ({
    title,
    testID,
  }: {
    title: string;
    testID?: string;
  }) => <span data-testid={testID}>{title}</span>,
}));
jest.mock('../desktopHome/EarnDesktopHoldCard', () => ({
  EarnDesktopHoldCard: (props: Record<string, unknown>) => {
    mockHoldCard.props = props;
    return <div data-testid="hold-card" />;
  },
  EarnDesktopHoldCardSkeleton: () => <div data-testid="hold-card-skeleton" />,
  OfferRate: () => <span data-testid="offer-rate" />,
}));
jest.mock('../phoneGuide/EarnGuidePulse', () => ({
  EarnGuidePulse: ({
    children,
    testID,
  }: {
    children?: ReactNode;
    testID?: string;
  }) => <div data-testid={testID}>{children}</div>,
}));
jest.mock('../phoneGuide/EarnPhoneGuideCard', () => ({
  EarnGuideEntryCard: ({
    hasWallet,
    arrow,
    onConnectWallet,
  }: {
    hasWallet: boolean;
    arrow?: string;
    onConnectWallet: () => void;
  }) => (
    <div
      data-testid="guide-entry"
      data-arrow={arrow ?? 'none'}
      data-wallet={String(hasWallet)}
    >
      <button type="button" onClick={onConnectWallet}>
        connect
      </button>
    </div>
  ),
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
    role,
    onPress,
  }: {
    children?: ReactNode;
    testID?: string;
    role?: string;
    onPress?: () => void;
  }) => (
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions, jsx-a11y/click-events-have-key-events
    <div data-testid={testID} role={role} onClick={onPress}>
      {children}
    </div>
  );
  return {
    XStack: Box,
    YStack: Box,
    SizableText: ({ children }: { children?: ReactNode }) => (
      <span>{children}</span>
    ),
    Skeleton: () => <span data-testid="skeleton" />,
  };
});

const holdRows = [0, 1, 2, 3, 4].map(
  (index) => ({ key: `hold:${index}` }) as unknown as IEarnDesktopHoldRow,
);
const trendRow = {
  key: 'trend:evm--8453:USDC',
  networkId: 'evm--8453',
  asset: { symbol: 'USDC', logoURI: 'usdc.png' },
  offers: [{ kind: 'protocol', item: { provider: { badges: [] } } }],
} as unknown as IEarnDesktopOfferRow;

const baseProps = {
  isHoldLoading: false,
  holdRows,
  onOpenHoldRow: jest.fn(),
  trendingRows: [trendRow],
  isTrendingLoading: false,
  onOpenTrendingRow: jest.fn(),
};

afterEach(() => {
  mockHoldCard.props = undefined;
});

it('lists the holdings with no way to a page of them all, which the phone design does not draw', () => {
  render(<EarnPhoneHoldingSection {...baseProps} mode="holdings" />);
  expect(screen.getByTestId('hold-card')).toBeTruthy();
  expect(mockHoldCard.props).toMatchObject({
    variant: 'phone',
    rows: holdRows,
    onOpenRow: baseProps.onOpenHoldRow,
  });
  expect(mockHoldCard.props?.onOpenAll).toBeUndefined();
});

it('omits the holdings card skeleton while holdings load so the phone home does not stall on balance queries (OK-69908)', () => {
  render(
    <EarnPhoneHoldingSection {...baseProps} mode="holdings" isHoldLoading />,
  );
  expect(screen.queryByTestId('hold-card-skeleton')).toBeNull();
  expect(screen.queryByTestId('hold-card')).toBeNull();
});

it('shows Trending tokens without a position, each opening the Earn panel (P467)', () => {
  const onOpenTrendingRow = jest.fn();
  render(
    <EarnPhoneHoldingSection
      {...baseProps}
      mode="trending"
      onOpenTrendingRow={onOpenTrendingRow}
    />,
  );
  expect(screen.getByText(ETranslations.trending_tokens__title)).toBeTruthy();
  expect(screen.getByTestId('offer-rate')).toBeTruthy();
  fireEvent.click(screen.getByTestId('earn-phone-trending-evm--8453-USDC'));
  expect(onOpenTrendingRow).toHaveBeenCalledWith(trendRow);
});

it('outlines Trending tokens while they load, and leaves no section when there are none', () => {
  const view = render(
    <EarnPhoneHoldingSection
      {...baseProps}
      mode="trending"
      trendingRows={[]}
      isTrendingLoading
    />,
  );
  expect(screen.getAllByTestId('skeleton').length).toBeGreaterThan(0);
  view.rerender(
    <EarnPhoneHoldingSection
      {...baseProps}
      mode="trending"
      trendingRows={[]}
    />,
  );
  expect(screen.queryByTestId('earn-phone-trending')).toBeNull();
  view.rerender(<EarnPhoneHoldingSection {...baseProps} mode="none" />);
  expect(screen.queryByTestId('hold-card')).toBeNull();
  expect(screen.queryByTestId('earn-phone-trending')).toBeNull();
});

describe("the guide's entry card (P456, P463)", () => {
  const guideHome = (entry: IEarnGuideHome['entry']): IEarnGuideHome => ({
    entry,
    onEarn: jest.fn(),
    onConnectWallet: jest.fn(),
    onFold: jest.fn(),
    onOpenStep: jest.fn(),
    onHide: jest.fn(),
  });
  const usdcRow = () =>
    screen.getByTestId('earn-phone-trending-evm--8453-USDC');

  it('stands over the USDC on Base row, ringing it, the row opening the guide', () => {
    const guide = guideHome('wallet');
    const onOpenTrendingRow = jest.fn();
    render(
      <EarnPhoneHoldingSection
        {...baseProps}
        mode="trending"
        onOpenTrendingRow={onOpenTrendingRow}
        guide={guide}
      />,
    );
    const card = screen.getByTestId('guide-entry');
    expect(card.getAttribute('data-arrow')).toBe('down');
    expect(card.getAttribute('data-wallet')).toBe('true');
    expect(
      card.compareDocumentPosition(usdcRow()) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      screen.getByTestId('earn-guide-entry-ring').contains(usdcRow()),
    ).toBe(true);
    fireEvent.click(usdcRow());
    expect(guide.onEarn).toHaveBeenCalledTimes(1);
    expect(onOpenTrendingRow).not.toHaveBeenCalled();
  });

  it('connects a wallet without one, the row opening as it does', () => {
    const guide = guideHome('noWallet');
    const onOpenTrendingRow = jest.fn();
    render(
      <EarnPhoneHoldingSection
        {...baseProps}
        mode="trending"
        onOpenTrendingRow={onOpenTrendingRow}
        guide={guide}
      />,
    );
    expect(screen.getByTestId('guide-entry').getAttribute('data-wallet')).toBe(
      'false',
    );
    fireEvent.click(screen.getByText('connect'));
    expect(guide.onConnectWallet).toHaveBeenCalledTimes(1);
    fireEvent.click(usdcRow());
    expect(onOpenTrendingRow).toHaveBeenCalledWith(trendRow);
    expect(guide.onEarn).not.toHaveBeenCalled();
  });

  it('stands on its own without a USDC row, or with no list to stand over', () => {
    const ethRow = {
      ...trendRow,
      key: 'trend:evm--1:ETH',
      networkId: 'evm--1',
      asset: { symbol: 'ETH', logoURI: 'eth.png' },
    } as unknown as IEarnDesktopOfferRow;
    const view = render(
      <EarnPhoneHoldingSection
        {...baseProps}
        mode="trending"
        trendingRows={[ethRow]}
        guide={guideHome('wallet')}
      />,
    );
    expect(screen.getByTestId('guide-entry').getAttribute('data-arrow')).toBe(
      'none',
    );
    expect(screen.queryByTestId('earn-guide-entry-ring')).toBeNull();
    view.unmount();
    render(
      <EarnPhoneHoldingSection
        {...baseProps}
        mode="none"
        guide={guideHome('wallet')}
      />,
    );
    expect(screen.getByTestId('guide-entry').getAttribute('data-arrow')).toBe(
      'none',
    );
  });

  it('shows nothing of the guide without its entry', () => {
    render(
      <EarnPhoneHoldingSection
        {...baseProps}
        mode="trending"
        guide={guideHome(undefined)}
      />,
    );
    expect(screen.queryByTestId('guide-entry')).toBeNull();
    expect(screen.queryByTestId('earn-guide-entry-ring')).toBeNull();
  });
});
