/** @jest-environment jsdom */

import type { ComponentProps, ReactNode } from 'react';

import { render } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EManagePositionType } from '@onekeyhq/shared/types/staking';

import { EarnFormActionPlacementContext } from '../../../components/EarnFormFooter';
import { EarnAmountBoxCarryContext } from '../../../components/StakingAmountInput';

import { LOADING_HEADER_CONTROLS } from './HeaderRight';
import {
  ManagePositionContent,
  ManageSectionShell,
} from './ManagePositionContent';

import type { IEarnAmountBoxCarry } from '../../../components/StakingAmountInput';

const mockAmountBox = jest.fn();

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => {
  function Box({
    children,
    testID,
  }: {
    children?: ReactNode;
    testID?: string;
  }) {
    return <div data-testid={testID}>{children}</div>;
  }
  const Skeleton = Object.assign(() => <i data-testid="skeleton" />, {
    HeadingMd: () => null,
    BodyLg: () => null,
    BodyMd: () => null,
  });
  return {
    Page: { Footer: Box },
    SizableText: Box,
    Skeleton,
    Spinner: () => null,
    XStack: Box,
    YStack: Box,
  };
});
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false, isNativeIOSPhone: false },
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
jest.mock(
  '@onekeyhq/kit/src/components/AccountSelector/hooks/useAccountSelectorTrigger',
  () => ({ useAccountSelectorTrigger: () => ({}) }),
);
jest.mock('@onekeyhq/kit/src/components/PercentageStageOnKeyboard', () => ({
  PercentageStageOnKeyboard: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({
  Token: () => <i data-testid="token" />,
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: jest.fn(),
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/views/Borrow/borrowUtils', () => ({
  BorrowNavigation: {},
}));
jest.mock(
  '@onekeyhq/kit/src/views/Borrow/components/ManagePosition/modules/InfoDisplaySection/BorrowInfoSectionSkeleton',
  () => ({ BorrowInfoSectionSkeleton: () => null }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Earn/components/desktopHome/EarnAccountMarketsError',
  () => ({ EarnAccountMarketsError: () => null }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Earn/components/desktopHome/earnDesktopHomeCopy',
  () => ({
    useEarnDesktopHomeCopy: () => ({
      estAnnualRewards: 'Est. annual rewards',
      atMaturityYouGet: 'At maturity you get',
      pendleRowTitles: [],
      swapAnd: (action: string) => `Swap and ${action}`,
      bridgeAnd: (action: string) => `Bridge and ${action}`,
    }),
  }),
);
jest.mock('@onekeyhq/kit/src/views/Earn/hooks/earnOwnerGuard', () => ({
  isEarnOwnerGuardedAccount: jest.fn(),
}));
jest.mock(
  '@onekeyhq/kit/src/views/Earn/hooks/useVerifiedExternalWalletOwner',
  () => ({ useVerifiedExternalWalletOwner: jest.fn() }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/earnBorrowDone',
  () => ({ getBorrowDoneInfo: jest.fn() }),
);
jest.mock('@onekeyhq/kit/src/views/Earn/protocols', () => ({
  getEarnProtocol: (provider?: string) => ({
    getStakePresentation: () =>
      provider?.toLowerCase() === 'pendle'
        ? { transactionLayout: 'market' }
        : {},
  }),
}));
jest.mock('../../../components/EarnFormFooter', () => ({
  EarnFormActionPlacementContext: jest
    .requireActual<typeof import('react')>('react')
    .createContext('footer'),
  EarnFormFooter: ({
    confirmText,
    confirmButtonProps,
  }: {
    confirmText?: string;
    confirmButtonProps?: { testID?: string; disabled?: boolean };
  }) => (
    <button
      type="button"
      data-testid={confirmButtonProps?.testID ?? 'earn-form-footer'}
      disabled={confirmButtonProps?.disabled}
    >
      {confirmText}
    </button>
  ),
  useIsEarnActionInline: () => false,
}));
jest.mock('../../../components/ProtocolDetails/EarnAlert', () => ({
  EarnAlert: () => null,
}));
jest.mock(
  '../../../components/ProtocolDetails/NetworkUnsupportedWarning',
  () => ({ NetworkUnsupportedWarning: () => null }),
);
jest.mock('../../../components/ProtocolDetails/NoAddressWarning', () => ({
  NoAddressWarning: () => null,
}));
jest.mock('../../../components/StakingAmountInput', () => {
  const { createContext } = jest.requireActual<typeof import('react')>('react');
  return {
    EarnAmountBoxCarryContext: createContext(null),
    StakingAmountInput: (props: unknown) => {
      mockAmountBox(props);
      return <i data-testid="amount-box" />;
    },
  };
});
jest.mock('../../../components/StakingAmountResultLine', () => ({
  StakingAmountResultLine: () => null,
}));
jest.mock('../../../components/UniversalStake/EarnFormSummary', () => ({
  EarnFormRow: () => null,
  EarnFormSummary: () => null,
}));
jest.mock('../hooks/useManagePage', () => {
  const staking = jest.requireActual<
    typeof import('@onekeyhq/shared/types/staking')
  >('@onekeyhq/shared/types/staking');
  return {
    EManagePositionType: staking.EManagePositionType,
    useManagePage: () => ({ isStaleData: true, isLoading: false }),
  };
});
jest.mock('../hooks/useManagePage.utils', () => ({
  shouldBlockManagePageAction: jest.fn(),
}));
jest.mock('./AdaManageContent', () => ({ AdaManageContent: () => null }));
jest.mock('./HeaderRight', () => ({ LOADING_HEADER_CONTROLS: {} }));
jest.mock('./ManagePageV2Content', () => ({
  ManagePageV2Content: () => null,
}));
jest.mock('./NormalManageContent', () => ({
  NormalManageContent: () => null,
}));
jest.mock('./USDEManageContent', () => ({ USDEManageContent: () => null }));

const LAST_BOX: IEarnAmountBoxCarry = {
  title: 'Pay',
  tokenSymbol: 'USDT',
  tokenImageUri: 'https://logo/usdt.png',
  networkImageUri: 'https://logo/bsc.png',
  hasTokenPicker: true,
  fiatValue: '12.49',
  currency: '$',
  balance: '49.4256',
};

const SWITCH_CARRY = { box: { current: LAST_BOX }, keepsToken: true };
const NO_BOX_SWITCH_CARRY = {
  box: {},
  keepsToken: false,
  hasSwitchedOffer: true,
};

function shell(
  carry: {
    box: { current?: IEarnAmountBoxCarry };
    keepsToken: boolean;
    payRoute?: 'swap' | 'bridge';
  } | null,
  props: Partial<ComponentProps<typeof ManageSectionShell>> = {},
) {
  return (
    <EarnAmountBoxCarryContext.Provider value={carry}>
      <ManageSectionShell
        type={EManagePositionType.Staking}
        isPendleProvider={false}
        isInModalContext
        depositOnly
        hasPayWith
        initialAmount="12.5"
        {...props}
      />
    </EarnAmountBoxCarryContext.Provider>
  );
}

beforeEach(() => {
  mockAmountBox.mockClear();
});

// QA 054: each switch of protocol in the Earn window turned the amount box
// into grey bars until the next form had loaded
describe('the loading form’s amount box', () => {
  it('keeps the token and replaces pending figures and the action only in columns', () => {
    const form = shell({ box: { current: LAST_BOX }, keepsToken: true });
    const view = render(
      <EarnFormActionPlacementContext.Provider value={400}>
        {form}
      </EarnFormActionPlacementContext.Provider>,
    );
    expect(view.getByTestId('amount-box')).toBeTruthy();
    expect(view.getByTestId('earn-loading-summary')).toBeTruthy();
    expect(view.getByTestId('earn-loading-action')).toBeTruthy();
    view.rerender(form);
    expect(view.queryByTestId('earn-loading-summary')).toBeNull();
    expect(view.queryByTestId('earn-loading-action')).toBeNull();
  });

  it.each(['', '0', undefined])(
    'skips quote and action skeletons when switching offers in columns without a positive amount (%p, OK-70844)',
    (initialAmount) => {
      const view = render(
        <EarnFormActionPlacementContext.Provider value={400}>
          {shell(
            {
              box: { current: LAST_BOX },
              keepsToken: true,
              payRoute: 'swap',
            },
            { initialAmount },
          )}
        </EarnFormActionPlacementContext.Provider>,
      );
      expect(view.getByTestId('amount-box')).toBeTruthy();
      expect(view.queryByTestId('earn-loading-summary')).toBeNull();
      expect(view.queryByTestId('earn-loading-action')).toBeNull();
      const button = view.getByTestId('earn-manage-shell-confirm');
      expect(button.hasAttribute('disabled')).toBe(true);
      expect(button.textContent).toBe(`Swap and ${ETranslations.earn_deposit}`);
    },
  );

  it.each(['', '0', undefined])(
    'skips quote and action skeletons and shows disabled Buy button when switching to Pendle in columns without a positive amount (%p, OK-70844, P2-R14-02)',
    (initialAmount) => {
      const view = render(
        <EarnFormActionPlacementContext.Provider value={400}>
          {shell(
            {
              box: { current: LAST_BOX },
              keepsToken: false,
            },
            { initialAmount, isPendleProvider: true },
          )}
        </EarnFormActionPlacementContext.Provider>,
      );
      expect(view.queryByTestId('earn-loading-summary')).toBeNull();
      expect(view.queryByTestId('earn-loading-action')).toBeNull();
      const button = view.getByTestId('earn-manage-shell-confirm');
      expect(button.hasAttribute('disabled')).toBe(true);
      expect(button.textContent).toBe(ETranslations.global_buy);
    },
  );

  it.each(['', '0', undefined])(
    'uses ManageSectionShell with disabled Buy button instead of SpecialManageSectionShell when switching to Pendle USDe in columns without a positive amount (%p, OK-70844, P2-R14-02)',
    (initialAmount) => {
      const view = render(
        <EarnFormActionPlacementContext.Provider value={400}>
          <EarnAmountBoxCarryContext.Provider value={SWITCH_CARRY}>
            <ManagePositionContent
              networkId="evm--1"
              symbol="USDe"
              provider="Pendle"
              accountId="account-1"
              isInModalContext
              depositOnly
              initialAmount={initialAmount}
              payWith={{ preferSymbol: 'USDT' }}
              offerSwitch={<div />}
            />
          </EarnAmountBoxCarryContext.Provider>
        </EarnFormActionPlacementContext.Provider>,
      );
      expect(view.queryByTestId('earn-loading-summary')).toBeNull();
      expect(view.queryByTestId('earn-loading-action')).toBeNull();
      expect(view.queryByText(ETranslations.earn_holdings)).toBeNull();
      const button = view.getByTestId('earn-manage-shell-confirm');
      expect(button.hasAttribute('disabled')).toBe(true);
      expect(button.textContent).toBe(ETranslations.global_buy);
    },
  );

  it.each(['', '0', undefined])(
    'skips quote and action skeletons and shows disabled Buy button when switching from Ethena USDe (no carried box snapshot) to Pendle USDe (%p, OK-70844, P2-R14-02)',
    (initialAmount) => {
      const view = render(
        <EarnFormActionPlacementContext.Provider value={400}>
          <EarnAmountBoxCarryContext.Provider value={NO_BOX_SWITCH_CARRY}>
            <ManagePositionContent
              networkId="evm--1"
              symbol="USDe"
              provider="Pendle"
              accountId="account-1"
              isInModalContext
              depositOnly
              initialAmount={initialAmount}
              payWith={{ preferSymbol: 'USDT' }}
              offerSwitch={<div />}
            />
          </EarnAmountBoxCarryContext.Provider>
        </EarnFormActionPlacementContext.Provider>,
      );
      expect(view.queryByTestId('earn-loading-summary')).toBeNull();
      expect(view.queryByTestId('earn-loading-action')).toBeNull();
      expect(view.queryByText(ETranslations.earn_holdings)).toBeNull();
      const button = view.getByTestId('earn-manage-shell-confirm');
      expect(button.hasAttribute('disabled')).toBe(true);
      expect(button.textContent).toBe(ETranslations.global_buy);
    },
  );

  it('is grey bars the first time, with no box to keep', () => {
    const view = render(shell(null));
    expect(view.queryByTestId('amount-box')).toBeNull();
    expect(view.getAllByTestId('skeleton').length).toBeGreaterThan(0);

    view.rerender(shell({ box: {}, keepsToken: true }));
    expect(view.queryByTestId('amount-box')).toBeNull();
  });

  it('stays as the last form left it when the next pays with the same token', () => {
    const view = render(
      shell({ box: { current: LAST_BOX }, keepsToken: true }),
    );
    expect(view.getByTestId('amount-box')).toBeTruthy();
    expect(view.queryByTestId('skeleton')).toBeNull();
    expect(mockAmountBox).toHaveBeenLastCalledWith(
      expect.objectContaining({
        title: 'Pay',
        value: '12.5',
        disabled: true,
        holdsLook: true,
        tokenSelectorTriggerProps: expect.objectContaining({
          selectedTokenSymbol: 'USDT',
          selectedTokenImageUri: 'https://logo/usdt.png',
          selectedNetworkImageUri: 'https://logo/bsc.png',
          disabled: true,
          showDisabledChevron: true,
        }),
        balanceProps: { value: '49.4256', loading: false },
        valueProps: { value: '12.49', currency: '$', loading: false },
      }),
    );
  });

  it('keeps its frame and amount while another token and its balance load', () => {
    render(shell({ box: { current: LAST_BOX }, keepsToken: false }));
    expect(mockAmountBox).toHaveBeenLastCalledWith(
      expect.objectContaining({
        title: ETranslations.earn_deposit,
        value: '12.5',
        disabled: true,
        holdsLook: true,
        tokenSelectorTriggerProps: { loading: true },
        balanceProps: { value: undefined, loading: true },
        valueProps: { value: undefined, currency: '$', loading: true },
      }),
    );
  });

  it('is not kept for a withdrawal or a form without Pay with', () => {
    const carry = { box: { current: LAST_BOX }, keepsToken: true };
    const view = render(shell(carry, { hasPayWith: false }));
    expect(view.queryByTestId('amount-box')).toBeNull();
    view.rerender(shell(carry, { depositOnly: false, defaultTab: 'withdraw' }));
    expect(view.queryByTestId('amount-box')).toBeNull();
  });
});

it('keeps the desktop clock in place before the new offer starts loading', () => {
  const onHeaderRightChange = jest.fn();
  const view = render(
    <EarnAmountBoxCarryContext.Provider value={SWITCH_CARRY}>
      <ManagePositionContent
        networkId="evm--1"
        symbol="ETH"
        provider="Stakefish"
        accountId="account-1"
        isInModalContext
        depositOnly
        payWith={{ preferSymbol: 'USDT' }}
        offerSwitch={<div />}
        onHeaderRightChange={onHeaderRightChange}
      />
    </EarnAmountBoxCarryContext.Provider>,
  );
  expect(onHeaderRightChange).toHaveBeenLastCalledWith(LOADING_HEADER_CONTROLS);
  expect(view.getByTestId('amount-box')).toBeTruthy();
  view.unmount();
  expect(onHeaderRightChange).toHaveBeenLastCalledWith(null);
});
