/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { render, screen } from '@testing-library/react';

import { ReserveDetailsPhone } from './ReserveDetailsPhone';

import type { IReservePageModel } from '../hooks/useReservePage';

const mockBody = jest.fn<void, [{ pt?: number }]>();
const mockFooter = jest.fn<void, [{ buttons: unknown }]>();
const mockPositionSection = jest.fn<void, [Record<string, unknown>]>();

jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    IconButton: () => null,
    SizableText: Box,
    XStack: Box,
    YStack: Box,
    Page: Object.assign(Box, {
      Header: () => null,
      Body: ({ children, pt }: { children?: ReactNode; pt?: number }) => {
        mockBody({ pt });
        return <div>{children}</div>;
      },
    }),
  };
});
jest.mock('@onekeyhq/kit/src/components/Token', () => ({
  Token: () => null,
}));
jest.mock('../components/DetailsPart', () => ({
  DetailsPart: ({ position }: { position?: ReactNode }) => (
    <div data-testid="details">{position}</div>
  ),
}));
jest.mock('../components/ReservePositionSection', () => ({
  ReservePositionSection: (props: Record<string, unknown>) => {
    mockPositionSection(props);
    return <div data-testid="your-position" />;
  },
}));
jest.mock('../components/ReserveTabFooter', () => ({
  ReserveTabFooter: (props: { buttons: unknown }) => {
    mockFooter(props);
    return <div data-testid="reserve-foot" />;
  },
}));

const footButtons = {
  side: 'supply',
  main: { action: 'supply', isPrimary: true, isDisabled: false },
  exit: { action: 'withdraw', isPrimary: false, isDisabled: false },
};
const totalEarned = { value: '0.0214', syncing: false };
const basePage = {
  networkId: 'evm--1',
  provider: 'aave',
  marketAddress: '0xMarket',
  reserveAddress: '0xReserve',
  symbol: 'USDC',
  logoURI: 'usdc.png',
  details: {},
  isLoading: false,
  refreshData: jest.fn(),
  isShareMetadataReady: true,
  shareUrl: 'https://example.test/share',
  handleShare: jest.fn(),
  position: { supplied: { token: { symbol: 'USDC' } }, borrowed: undefined },
  hasPosition: true,
  health: undefined,
  totalEarned,
  initialTab: 'supply',
  handleTabChange: jest.fn(),
  footButtons,
  showsFoot: true,
  handleAction: jest.fn(),
  handleOpenPortfolio: jest.fn(),
};
const pageOf = (overrides: Partial<typeof basePage> = {}) =>
  ({ ...basePage, ...overrides }) as unknown as IReservePageModel;

beforeEach(() => {
  jest.clearAllMocks();
});

// P295: opened on its own, the foot holds the open tab's buttons, and Your
// position carries the supply's Total earned
it('gives the page on its own its foot and Your position', () => {
  render(<ReserveDetailsPhone page={pageOf()} />);
  expect(screen.getByTestId('reserve-foot')).toBeTruthy();
  expect(mockFooter).toHaveBeenLastCalledWith(
    expect.objectContaining({ buttons: footButtons }),
  );
  expect(mockPositionSection).toHaveBeenLastCalledWith(
    expect.objectContaining({ isWide: false, totalEarned }),
  );
});

// P290-P292: pushed inside a sheet, the page only reads
it('draws no foot inside a sheet', () => {
  render(<ReserveDetailsPhone page={pageOf({ showsFoot: false })} />);
  expect(screen.queryByTestId('reserve-foot')).toBeNull();
  expect(screen.getByTestId('your-position')).toBeTruthy();
});

it('leaves Your position out where the account holds nothing here', () => {
  render(<ReserveDetailsPhone page={pageOf({ hasPosition: false })} />);
  expect(screen.queryByTestId('your-position')).toBeNull();
});

it('pads the body under a see-through header when asked', () => {
  render(<ReserveDetailsPhone page={pageOf()} bodyPaddingTop={96} />);
  expect(mockBody).toHaveBeenLastCalledWith({ pt: 96 });
});
