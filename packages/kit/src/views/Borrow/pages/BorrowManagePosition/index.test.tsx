/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import BorrowManagePosition from '.';

import { act, fireEvent, render, screen } from '@testing-library/react';

import type { IHeaderRightViewProps } from '@onekeyhq/kit/src/views/Staking/pages/ManagePosition/components/HeaderRight';
import type { IManagePositionContentProps } from '@onekeyhq/kit/src/views/Staking/pages/ManagePosition/components/ManagePositionContent';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type {
  EModalStakingRoutes,
  IModalStakingParamList,
} from '@onekeyhq/shared/src/routes';
import { EManagePositionType } from '@onekeyhq/shared/types/staking';

import type { IBorrowReserveFormScope } from '../../components/ManagePosition/reserveFormScope';

type IHeaderProps = {
  title?: string;
  headerShown?: boolean;
  headerTitle?: () => ReactNode;
  headerRight?: () => ReactNode;
};
type IContentProps = Pick<
  IManagePositionContentProps,
  | 'type'
  | 'depositOnly'
  | 'withdrawOnly'
  | 'isEarnLending'
  | 'payWith'
  | 'onHeaderRightChange'
  | 'onBorrowDone'
>;
type IDoneProps = {
  symbol: string;
  amount: string;
  onDone: () => void;
};

const mockPop = jest.fn();
const mockHeader = jest.fn<void, [IHeaderProps]>();
const mockRepayDone = jest.fn<void, [IDoneProps]>();
const mockWithdrawDone = jest.fn<void, [IDoneProps]>();
const mockHeaderRightView = jest.fn<void, [IHeaderRightViewProps]>();
const mockActionTitle = jest.fn<
  void,
  [{ action: string; symbol: string; tokenImageUri?: string }]
>();
const mockContent = jest.fn<
  void,
  [IContentProps & { formScope?: IBorrowReserveFormScope }]
>();
let mockPageScrollProps: Record<string, unknown> | undefined;
const mockFormTouch = jest.fn();
let mockIsWide = false;
let mockSheetsPhaseOn = false;
let mockAccountLoading = false;

type IRouteParams =
  IModalStakingParamList[EModalStakingRoutes.BorrowManagePosition];
const baseRouteParams: IRouteParams = {
  accountId: 'account-1',
  networkId: 'evm--1',
  symbol: 'USDC',
  provider: 'aave',
  marketAddress: 'market',
  reserveAddress: 'reserve',
  logoURI: 'https://example.test/usdc.png',
  providerDisplayName: 'Aave V3 Ethereum',
  providerLogoURI: 'https://example.test/aave.png',
};
let mockRouteParams: IRouteParams = baseRouteParams;
// What a loaded form lifts to a one-side window's header
const liftedControls: IHeaderRightViewProps = {
  pendingCount: 1,
  showHistory: true,
  showPendleControls: false,
  hasRefreshQuote: false,
  onHistory: () => undefined,
  onOpenSlippage: () => undefined,
  onRefreshQuote: () => undefined,
};

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
  }: {
    children?: ReactNode;
    testID?: string;
  }) => <div data-testid={testID}>{children}</div>;
  return {
    Button: Box,
    Skeleton: () => null,
    YStack: Box,
    useMedia: () => ({ gtMd: false }),
    useIsWebHorizontalLayout: () => mockIsWide,
    Page: Object.assign(
      ({
        children,
        scrollProps,
      }: {
        children?: ReactNode;
        scrollProps?: Record<string, unknown>;
      }) => {
        mockPageScrollProps = scrollProps;
        return <div>{children}</div>;
      },
      {
        Header: (props: IHeaderProps) => {
          mockHeader(props);
          return null;
        },
        Body: Box,
      },
    ),
  };
});
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: { serviceNetwork: {} },
}));
jest.mock('@onekeyhq/kit/src/components/AccountSelector', () => ({
  AccountSelectorProviderMirror: ({ children }: { children?: ReactNode }) =>
    children,
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ pop: mockPop }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppRoute', () => ({
  useAppRoute: () => ({ params: mockRouteParams }),
}));
// The network the withdrawal reaches
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({
    result: { name: 'Ethereum', logoURI: 'https://example.test/eth.png' },
  }),
}));
jest.mock('@onekeyhq/kit/src/views/Borrow/borrowUtils', () => ({
  BorrowNavigation: { pushToBorrowReserveDetails: () => undefined },
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  EJotaiContextStoreNames: { earn: 'earn' },
}));
jest.mock(
  '../../../Discovery/components/DiscoveryBrowserProviderMirror',
  () => ({
    DiscoveryBrowserProviderMirror: ({ children }: { children?: ReactNode }) =>
      children,
  }),
);
jest.mock('../../../Earn/EarnProviderMirror', () => ({
  EarnProviderMirror: ({ children }: { children?: ReactNode }) => children,
}));
// Phase 2 of the phone design (the loan sheets), as dev settings may turn it on
jest.mock('../../../Earn/earnPhoneRollout', () => ({
  useEarnPhonePhase: (phase: string) => phase === 'sheets' && mockSheetsPhaseOn,
}));
jest.mock('../../../Staking/hooks/useEarnAccount', () => ({
  useEarnAccount: () => ({
    earnAccount: undefined,
    isLoading: mockAccountLoading,
  }),
}));
jest.mock(
  '../../../Staking/pages/ManagePosition/components/HeaderRight',
  () => ({
    HeaderRightView: (props: IHeaderRightViewProps) => {
      mockHeaderRightView(props);
      return null;
    },
    LOADING_HEADER_CONTROLS: {
      pendingCount: 0,
      showHistory: true,
      historyInactive: true,
      showPendleControls: false,
      hasRefreshQuote: false,
      onHistory: () => undefined,
      onOpenSlippage: () => undefined,
      onRefreshQuote: () => undefined,
    },
  }),
);
jest.mock(
  '../../../Staking/pages/ManagePosition/components/ManageActionTitle',
  () => ({
    ManageActionTitle: (props: {
      action: string;
      symbol: string;
      tokenImageUri?: string;
    }) => {
      mockActionTitle(props);
      return null;
    },
  }),
);
// The form hands up what the Repay or Withdraw collateral took, and its
// History for a one-side window's header
jest.mock(
  '../../../Staking/pages/ManagePosition/components/ManagePositionContent',
  () => {
    const { useBorrowReserveFormScope } = jest.requireActual<
      typeof import('../../components/ManagePosition/reserveFormScope')
    >('../../components/ManagePosition/reserveFormScope');
    const { useContext, useEffect } =
      jest.requireActual<typeof import('react')>('react');
    const { EarnFormPageTouchContext } = jest.requireActual<
      typeof import('@onekeyhq/kit/src/components/AmountKeypad/useAmountKeypadRaise')
    >('@onekeyhq/kit/src/components/AmountKeypad/useAmountKeypadRaise');
    return {
      ManagePositionContent: (props: IContentProps) => {
        const { onBorrowDone, onHeaderRightChange } = props;
        mockContent({ ...props, formScope: useBorrowReserveFormScope() });
        // As the lending form does while its keys are up
        const pageTouchTarget = useContext(EarnFormPageTouchContext);
        useEffect(() => {
          if (pageTouchTarget) pageTouchTarget.current = mockFormTouch;
        }, [pageTouchTarget]);
        // As HeaderRight does, the form takes its controls back as it goes
        useEffect(
          () => () => onHeaderRightChange?.(null),
          [onHeaderRightChange],
        );
        return (
          <div>
            <button
              type="button"
              onClick={() => onHeaderRightChange?.(liftedControls)}
            >
              lift history
            </button>
            <button type="button" onClick={() => onHeaderRightChange?.(null)}>
              drop history
            </button>
            <button
              type="button"
              onClick={() =>
                onBorrowDone?.({
                  action: 'repay',
                  amount: '25',
                  symbol: 'USDC',
                })
              }
            >
              repay
            </button>
            <button
              type="button"
              onClick={() =>
                onBorrowDone?.({
                  action: 'withdraw',
                  amount: '0.5',
                  symbol: 'WETH',
                  logoURI: 'https://example.test/weth.png',
                })
              }
            >
              withdraw collateral
            </button>
          </div>
        );
      },
    };
  },
);
jest.mock('../../../Earn/pages/EarnRouter/EarnRepayDone', () => ({
  EarnRepayDone: (props: IDoneProps) => {
    mockRepayDone(props);
    return (
      <button type="button" onClick={props.onDone}>
        repay done
      </button>
    );
  },
}));
jest.mock('../../../Earn/pages/EarnRouter/EarnWithdrawDone', () => ({
  EarnWithdrawDone: (props: IDoneProps) => {
    mockWithdrawDone(props);
    return (
      <button type="button" onClick={props.onDone}>
        withdraw done
      </button>
    );
  },
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockIsWide = false;
  mockSheetsPhaseOn = false;
  mockAccountLoading = false;
  mockRouteParams = baseRouteParams;
  platformEnv.isNative = false;
});

const lastHeader = () => mockHeader.mock.lastCall?.[0];
const renderHeaderSlot = (slot?: () => ReactNode) => render(<>{slot?.()}</>);

// GLOBAL-15: Repay and Withdraw collateral end on their done views once the
// wide window or phone sheets phase is active; Done goes back to where the
// modal was opened
// OK-69465: a touch anywhere on the scrolling page, the empty room under the
// form included, goes to the form, to put its raised keys away; so does a drag
it('hands every touch and drag on the page to the form', () => {
  render(<BorrowManagePosition />);
  expect(mockPageScrollProps?.showsVerticalScrollIndicator).toBe(false);
  const event = { nativeEvent: { timestamp: 1 } };
  (mockPageScrollProps?.onTouchStart as (e: unknown) => void)(event);
  expect(mockFormTouch).toHaveBeenCalledWith(event);
  (mockPageScrollProps?.onScrollBeginDrag as () => void)();
  expect(mockFormTouch).toHaveBeenLastCalledWith();
});

// OK-70031: a press on the form's own controls isn't spent on ending the typing
it('lets a press through to the form while the amount is typed', () => {
  render(<BorrowManagePosition />);
  expect(mockPageScrollProps?.keyboardShouldPersistTaps).toBe('handled');
});

it('ends a repayment on the repay done view and leaves with Done', () => {
  mockSheetsPhaseOn = true;
  render(<BorrowManagePosition />);
  expect(mockHeader.mock.lastCall?.[0].headerRight).toBeDefined();
  fireEvent.click(screen.getByText('repay'));

  expect(mockRepayDone).toHaveBeenLastCalledWith(
    expect.objectContaining({
      symbol: 'USDC',
      amount: '25',
      target: 'Aave V3 Ethereum',
      targetLogoURI: 'https://example.test/aave.png',
    }),
  );
  expect(screen.queryByText('repay')).toBeNull();
  // Below 768 px and on native the title bar stays, with nothing on its right
  expect(mockHeader.mock.lastCall?.[0]).toEqual(
    expect.objectContaining({ title: 'USDC', headerShown: undefined }),
  );
  expect(mockHeader.mock.lastCall?.[0].headerRight).toBeUndefined();

  fireEvent.click(screen.getByText('repay done'));
  expect(mockPop).toHaveBeenCalledTimes(1);
});

it('ends a collateral withdrawal on the withdraw done view with its network', () => {
  mockSheetsPhaseOn = true;
  render(<BorrowManagePosition />);
  fireEvent.click(screen.getByText('withdraw collateral'));

  expect(mockWithdrawDone).toHaveBeenLastCalledWith(
    expect.objectContaining({
      symbol: 'WETH',
      amount: '0.5',
      fromName: 'Aave V3 Ethereum',
      fromLogoURI: 'https://example.test/aave.png',
      networkId: 'evm--1',
      networkName: 'Ethereum',
      networkLogoURI: 'https://example.test/eth.png',
      logoURI: 'https://example.test/weth.png',
    }),
  );
  // No better offer here: the done view has Done alone
  expect(mockWithdrawDone.mock.lastCall?.[0]).not.toHaveProperty('onDeposit');

  fireEvent.click(screen.getByText('withdraw done'));
  expect(mockPop).toHaveBeenCalledTimes(1);
});

it('drops the title bar for the done view in the window (D206)', () => {
  mockIsWide = true;
  render(<BorrowManagePosition />);
  expect(mockHeader.mock.lastCall?.[0].headerShown).toBeUndefined();
  fireEvent.click(screen.getByText('repay'));
  expect(mockHeader.mock.lastCall?.[0].headerShown).toBe(false);
});

it('keeps legacy modal dismissal (no done receipt) on native and narrow web (< 768 px) while sheets are off', () => {
  mockIsWide = false;
  platformEnv.isNative = false;
  const narrowWeb = render(<BorrowManagePosition />);
  expect(mockContent).toHaveBeenLastCalledWith(
    expect.objectContaining({ onBorrowDone: undefined }),
  );
  narrowWeb.unmount();

  platformEnv.isNative = true;
  render(<BorrowManagePosition />);
  expect(mockContent).toHaveBeenLastCalledWith(
    expect.objectContaining({ onBorrowDone: undefined }),
  );
});

// MANAGE-04: a window for one action names the action over the token in
// the window, and History is a clock in its header
it.each([
  [
    'Withdraw collateral (D473)',
    { type: EManagePositionType.Withdraw, withdrawOnly: true },
    ETranslations.global_withdraw,
  ],
  [
    'Repay (D470)',
    { type: EManagePositionType.Repay, withdrawOnly: true },
    ETranslations.defi_repay,
  ],
  [
    'Supply (D341)',
    { type: EManagePositionType.Supply, depositOnly: true },
    ETranslations.defi_supply,
  ],
] as const)('titles %s by its action in the window', (_, side, action) => {
  mockIsWide = true;
  mockRouteParams = { ...baseRouteParams, ...side };
  render(<BorrowManagePosition />);
  expect(lastHeader()?.title).toBe(action);
  renderHeaderSlot(lastHeader()?.headerTitle);
  expect(mockActionTitle).toHaveBeenLastCalledWith({
    action,
    symbol: 'USDC',
    tokenImageUri: 'https://example.test/usdc.png',
  });

  // Nothing on the right until the form lifts its History, then a clock
  expect(lastHeader()?.headerRight?.()).toBeNull();
  act(() => {
    fireEvent.click(screen.getByText('lift history'));
  });
  renderHeaderSlot(lastHeader()?.headerRight);
  expect(mockHeaderRightView).toHaveBeenLastCalledWith({
    ...liftedControls,
    historyIconOnly: true,
  });
});

it('keeps the token title on the phone, History still a clock (P271, P273)', () => {
  mockRouteParams = {
    ...baseRouteParams,
    type: EManagePositionType.Repay,
    withdrawOnly: true,
  };
  render(<BorrowManagePosition />);
  expect(lastHeader()?.title).toBe('USDC');
  expect(lastHeader()?.headerTitle).toBeUndefined();
  act(() => {
    fireEvent.click(screen.getByText('lift history'));
  });
  renderHeaderSlot(lastHeader()?.headerRight);
  expect(mockHeaderRightView).toHaveBeenLastCalledWith(
    expect.objectContaining({ historyIconOnly: true }),
  );
});

it('opens Supply alone with Pay with, kept to the reserve (D341)', () => {
  mockRouteParams = {
    ...baseRouteParams,
    type: EManagePositionType.Supply,
    depositOnly: true,
  };
  render(<BorrowManagePosition />);
  expect(mockContent).toHaveBeenLastCalledWith(
    expect.objectContaining({
      type: EManagePositionType.Supply,
      depositOnly: true,
      isEarnLending: true,
      payWith: {},
      onHeaderRightChange: expect.any(Function),
      formScope: {},
    }),
  );
});

it('leaves Pay with and the reserve lock to Supply alone', () => {
  mockRouteParams = {
    ...baseRouteParams,
    type: EManagePositionType.Withdraw,
    withdrawOnly: true,
  };
  render(<BorrowManagePosition />);
  const props = mockContent.mock.lastCall?.[0];
  expect(props?.withdrawOnly).toBe(true);
  expect(props?.payWith).toBeUndefined();
  expect(props?.formScope).toBeUndefined();
});

it('keeps the full manage window as it was: token title, nothing lifted', () => {
  mockIsWide = true;
  mockRouteParams = { ...baseRouteParams, type: EManagePositionType.Borrow };
  render(<BorrowManagePosition />);
  expect(lastHeader()?.title).toBe('USDC');
  expect(lastHeader()?.headerTitle).toBeUndefined();
  const props = mockContent.mock.lastCall?.[0];
  expect(props?.onHeaderRightChange).toBeUndefined();
  expect(props?.isEarnLending).toBe(false);
  expect(props?.payWith).toBeUndefined();
});

// P268, P269: the phone's done view keeps History on the right, though the
// form that lifted it is gone
it('keeps the History clock on the phone done view once the sheets phase is on', () => {
  mockSheetsPhaseOn = true;
  mockRouteParams = {
    ...baseRouteParams,
    type: EManagePositionType.Repay,
    withdrawOnly: true,
  };
  render(<BorrowManagePosition />);
  act(() => {
    fireEvent.click(screen.getByText('lift history'));
  });
  fireEvent.click(screen.getByText('repay'));

  expect(mockRepayDone).toHaveBeenCalled();
  expect(lastHeader()?.headerShown).toBeUndefined();
  mockHeaderRightView.mockClear();
  renderHeaderSlot(lastHeader()?.headerRight);
  expect(mockHeaderRightView).toHaveBeenLastCalledWith({
    ...liftedControls,
    historyIconOnly: true,
  });
});

it('skips the done receipt on narrow web withdraw-only modals until the sheets phase is on', () => {
  mockRouteParams = {
    ...baseRouteParams,
    type: EManagePositionType.Withdraw,
    withdrawOnly: true,
  };
  render(<BorrowManagePosition />);
  expect(mockContent).toHaveBeenLastCalledWith(
    expect.objectContaining({ onBorrowDone: undefined }),
  );
});

it('drops the clock when the form takes it back before anything went out', () => {
  mockSheetsPhaseOn = true;
  mockRouteParams = {
    ...baseRouteParams,
    type: EManagePositionType.Withdraw,
    withdrawOnly: true,
  };
  render(<BorrowManagePosition />);
  act(() => {
    fireEvent.click(screen.getByText('lift history'));
  });
  act(() => {
    fireEvent.click(screen.getByText('drop history'));
  });
  expect(lastHeader()?.headerRight?.()).toBeNull();
});

// D207, P276: while the account loads, the clock holds its place and, in
// the phone's sheet, the amount, the market and the figures theirs
it('holds the clock in place while the account loads', () => {
  mockAccountLoading = true;
  mockRouteParams = {
    ...baseRouteParams,
    type: EManagePositionType.Withdraw,
    withdrawOnly: true,
  };
  render(<BorrowManagePosition />);
  expect(screen.queryByText('lift history')).toBeNull();
  renderHeaderSlot(lastHeader()?.headerRight);
  expect(mockHeaderRightView).toHaveBeenLastCalledWith(
    expect.objectContaining({
      historyInactive: true,
      historyIconOnly: true,
    }),
  );
  expect(
    screen.queryByTestId('borrow-manage-position-sheet-skeleton'),
  ).toBeNull();
});

it('draws the sheet skeleton while the account loads once the sheets phase is on', () => {
  mockAccountLoading = true;
  mockSheetsPhaseOn = true;
  mockRouteParams = {
    ...baseRouteParams,
    type: EManagePositionType.Repay,
    withdrawOnly: true,
  };
  render(<BorrowManagePosition />);
  expect(
    screen.getByTestId('borrow-manage-position-sheet-skeleton'),
  ).toBeTruthy();
});

it('keeps the full manage window without a clock while the account loads', () => {
  mockAccountLoading = true;
  mockSheetsPhaseOn = true;
  mockRouteParams = { ...baseRouteParams, type: EManagePositionType.Borrow };
  render(<BorrowManagePosition />);
  expect(
    screen.queryByTestId('borrow-manage-position-sheet-skeleton'),
  ).toBeNull();
  renderHeaderSlot(lastHeader()?.headerRight);
  expect(mockHeaderRightView).not.toHaveBeenCalled();
});
