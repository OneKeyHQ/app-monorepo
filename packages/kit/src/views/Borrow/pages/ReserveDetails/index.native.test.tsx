/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { EManagePositionType } from '@onekeyhq/shared/types/staking';

import ReserveDetailsNativePage from './index.native';

let mockGtMd = true;
let mockIsModalPage = false;
let mockSheetsPhaseOn = false;
let mockRouteParams: Record<string, unknown> = {
  networkId: 'evm--1',
  provider: 'aave',
  marketAddress: '0xmarket',
  reserveAddress: '0xreserve',
  symbol: 'USDC',
  logoURI: 'https://example.test/usdc.png',
};
let mockSelectedAccount: {
  othersWalletAccountId?: string;
  indexedAccountId?: string;
} = { indexedAccountId: 'idx-1' };
const mockUseBorrowReserveDetailData = jest.fn<unknown, [unknown]>();
const mockPushToBorrowManagePosition = jest.fn();
const mockPageProps = jest.fn();
const mockUseReservePageInProviders = jest.fn();
let insideEarnProvider = false;
let insidePeriodProvider = false;

jest.mock('@react-navigation/elements', () => ({
  useHeaderHeight: () => 44,
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: { children?: ReactNode }) => <>{children}</>;
  const Page = Object.assign(
    ({
      children,
      scrollEnabled,
    }: {
      children?: ReactNode;
      scrollEnabled?: boolean;
    }) => {
      mockPageProps({ scrollEnabled });
      return <div data-testid="native-page">{children}</div>;
    },
    {
      Header: () => null,
      Body: Box,
      Footer: ({
        onConfirmText,
        confirmButtonProps,
        onCancelText,
        cancelButtonProps,
      }: {
        onConfirmText?: string;
        confirmButtonProps?: {
          testID?: string;
          disabled?: boolean;
          onPress?: () => void;
        };
        onCancelText?: string;
        cancelButtonProps?: {
          testID?: string;
          disabled?: boolean;
          onPress?: () => void;
        };
      }) => (
        <div>
          {cancelButtonProps ? (
            <button
              type="button"
              data-testid={cancelButtonProps.testID}
              disabled={cancelButtonProps.disabled}
              onClick={cancelButtonProps.onPress}
            >
              {onCancelText}
            </button>
          ) : null}
          {confirmButtonProps ? (
            <button
              type="button"
              data-testid={confirmButtonProps.testID}
              disabled={confirmButtonProps.disabled}
              onClick={confirmButtonProps.onPress}
            >
              {onConfirmText}
            </button>
          ) : null}
        </div>
      ),
    },
  );
  return {
    IconButton: () => null,
    Page,
    SizableText: Box,
    XStack: Box,
    YStack: Box,
    useIsModalPage: () => mockIsModalPage,
    useMedia: () => ({ gtMd: mockGtMd }),
    useScrollContentTabBarOffset: () => 0,
    useShare: () => ({ shareText: jest.fn() }),
  };
});
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('@onekeyhq/kit/src/components/AccountSelector', () => ({
  AccountSelectorProviderMirror: ({ children }: { children?: ReactNode }) => (
    <>{children}</>
  ),
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({
  Token: () => null,
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppRoute', () => ({
  useAppRoute: () => ({
    params: mockRouteParams,
  }),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({
    activeAccount: { indexedAccount: { id: 'idx-1' } },
  }),
  useSelectedAccount: () => ({
    selectedAccount: mockSelectedAccount,
  }),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  EJotaiContextStoreNames: { earn: 'earn' },
  useDevSettingsPersistAtom: () => [{ enabled: false }],
}));
jest.mock(
  '../../../Discovery/components/DiscoveryBrowserProviderMirror',
  () => ({
    DiscoveryBrowserProviderMirror: ({
      children,
    }: {
      children?: ReactNode;
    }) => <>{children}</>,
  }),
);
jest.mock(
  '../../../Earn/components/EarnTotalEarned/EarnEarningsPeriodContext',
  () => ({
    EarnEarningsPeriodProvider: ({ children }: { children?: ReactNode }) => {
      insidePeriodProvider = true;
      return <>{children}</>;
    },
  }),
);
jest.mock('../../../Earn/EarnProviderMirror', () => ({
  EarnProviderMirror: ({ children }: { children?: ReactNode }) => {
    insideEarnProvider = true;
    return <>{children}</>;
  },
}));
jest.mock('../../../Earn/earnPhoneRollout', () => ({
  useEarnPhonePhase: () => mockSheetsPhaseOn,
}));
jest.mock('../../borrowUtils', () => ({
  BorrowNavigation: {
    generateBorrowShareLink: () => 'https://app.onekey.so/borrow/test',
    pushToBorrowManagePosition: (...args: unknown[]) => {
      mockPushToBorrowManagePosition(...args);
    },
  },
}));
jest.mock('../../hooks/useBorrowMarkets', () => ({
  useBorrowMarkets: () => ({
    markets: [
      {
        provider: 'aave',
        networkId: 'evm--1',
        marketAddress: '0xmarket',
        name: 'Aave V3 Ethereum',
        logoURI: 'https://example.test/aave.png',
      },
    ],
  }),
}));
jest.mock('./components/DetailsPart', () => ({
  DetailsPart: () => <div data-testid="details-part" />,
}));
jest.mock('./hooks/useBorrowReserveDetailData', () => ({
  useReserveAccountScope: (
    scopeParams: Parameters<
      typeof import('./hooks/useBorrowReserveDetailData').useReserveAccountScope
    >[0],
  ) =>
    jest
      .requireActual<typeof import('./hooks/useBorrowReserveDetailData')>(
        './hooks/useBorrowReserveDetailData',
      )
      .useReserveAccountScope(scopeParams),
  useBorrowReserveDetailData: (params: unknown) =>
    mockUseBorrowReserveDetailData(params),
}));
jest.mock('./hooks/useReservePage', () => ({
  useReservePage: () => {
    mockUseReservePageInProviders({
      insideEarnProvider,
      insidePeriodProvider,
    });
    return { isModalPage: false };
  },
}));
jest.mock('./phone/ReserveDetailsPhone', () => ({
  ReserveDetailsPhone: () => <div data-testid="phone-reserve-details" />,
}));

describe('ReserveDetails/index.native', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGtMd = true;
    mockIsModalPage = false;
    mockSheetsPhaseOn = false;
    insideEarnProvider = false;
    insidePeriodProvider = false;
    mockRouteParams = {
      networkId: 'evm--1',
      provider: 'aave',
      marketAddress: '0xmarket',
      reserveAddress: '0xreserve',
      symbol: 'USDC',
      logoURI: 'https://example.test/usdc.png',
    };
    mockSelectedAccount = { indexedAccountId: 'idx-1' };
    mockUseBorrowReserveDetailData.mockImplementation(() => ({
      earnAccount: {
        account: { id: 'acc-1', indexedAccountId: 'idx-1' },
      },
      details: {
        borrow: { canBeBorrowed: true },
      },
      reserveToken: {
        symbol: 'USDC',
        logoURI: 'https://example.test/usdc.png',
      },
      isLoading: false,
      refreshData: jest.fn(),
    }));
  });

  it('enables Page scrolling and renders Supply/Borrow footer actions on wide iPad while sheets are off', () => {
    render(<ReserveDetailsNativePage />);
    expect(mockPageProps).toHaveBeenLastCalledWith({ scrollEnabled: true });

    const supplyBtn = screen.getByTestId('borrow-reserve-footer-supply');
    const borrowBtn = screen.getByTestId('borrow-reserve-footer-borrow');
    fireEvent.click(supplyBtn);
    expect(mockPushToBorrowManagePosition).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({
        accountId: 'acc-1',
        indexedAccountId: 'idx-1',
        provider: 'aave',
        symbol: 'USDC',
        type: EManagePositionType.Supply,
      }),
    );

    fireEvent.click(borrowBtn);
    expect(mockPushToBorrowManagePosition).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({
        accountId: 'acc-1',
        type: EManagePositionType.Borrow,
      }),
    );
  });

  it('disables outer Page scrolling on narrow phone layouts and hides footer inside modal Reserve Info', () => {
    mockGtMd = false;
    mockIsModalPage = true;
    render(<ReserveDetailsNativePage />);
    expect(mockPageProps).toHaveBeenLastCalledWith({ scrollEnabled: false });
    expect(screen.queryByTestId('borrow-reserve-footer-supply')).toBeNull();
    expect(screen.queryByTestId('borrow-reserve-footer-borrow')).toBeNull();
  });

  it('mounts EarnProviderMirror and EarnEarningsPeriodProvider before running useReservePage when sheets are on', () => {
    mockSheetsPhaseOn = true;
    render(<ReserveDetailsNativePage />);
    expect(screen.getByTestId('phone-reserve-details')).toBeTruthy();
    expect(mockUseReservePageInProviders).toHaveBeenCalledWith({
      insideEarnProvider: true,
      insidePeriodProvider: true,
    });
  });

  it('follows live selectedAccount on non-modal native legacy page instead of frozen route account params (OK-70212)', () => {
    mockRouteParams = {
      ...mockRouteParams,
      accountId: 'frozen-acc-1',
      indexedAccountId: 'idx-1',
    };
    mockSelectedAccount = { indexedAccountId: 'idx-2' };
    mockUseBorrowReserveDetailData.mockImplementation(() => ({
      earnAccount: {
        account: { id: 'acc-2', indexedAccountId: 'idx-2' },
      },
      details: {
        borrow: { canBeBorrowed: true },
      },
      reserveToken: {
        symbol: 'USDC',
        logoURI: 'https://example.test/usdc.png',
      },
      isLoading: false,
      refreshData: jest.fn(),
    }));

    render(<ReserveDetailsNativePage />);
    expect(mockUseBorrowReserveDetailData).toHaveBeenLastCalledWith(
      expect.objectContaining({
        accountId: undefined,
        indexedAccountId: 'idx-2',
      }),
    );

    fireEvent.click(screen.getByTestId('borrow-reserve-footer-supply'));
    expect(mockPushToBorrowManagePosition).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({
        accountId: 'acc-2',
        indexedAccountId: 'idx-2',
      }),
    );
  });
});
