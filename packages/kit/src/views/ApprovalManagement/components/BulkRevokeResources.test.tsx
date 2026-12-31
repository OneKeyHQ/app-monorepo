/** @jest-environment jsdom */
/*
yarn jest packages/kit/src/views/ApprovalManagement/components/BulkRevokeResources.test.tsx
*/
import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import { ETronResourceRentalPayType } from '@onekeyhq/shared/types/fee';
import type { IBatchResourceFee } from '@onekeyhq/shared/types/fee';

import { ApprovalManagementTestIDs } from '../testIDs';

import BulkRevokeResources from './BulkRevokeResources';

import type { IBulkRevokeResourceGroup } from '../hooks/useBulkRevokeResources';

jest.mock('react-intl', () => {
  const intl = {
    formatMessage: ({ id }: { id: string }, values?: Record<string, unknown>) =>
      values ? `${id} ${JSON.stringify(values)}` : id,
  };
  return { useIntl: () => intl };
});
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsPersistAtom: () => [{ currencyInfo: { symbol: '$' } }],
}));
// The fee line is worked out by the page's own utilities, which also hold
// its background calls.
jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('../../../hooks/useAccountData', () => ({
  useAccountData: ({ accountId }: { accountId: string }) => ({
    account: { name: `Account of ${accountId}` },
  }),
}));
// The dialog that asks before the first switch-off has its own test.
jest.mock(
  '../../SignatureConfirm/components/SignatureConfirmExtraInfo/ExtraInfoTron/ResourceRental',
  () => ({
    useResourceRentalToggle: (apply: (isEnabled: boolean) => void) => apply,
  }),
);
jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
  }: {
    children?: ReactNode;
    testID?: string;
  }) => <div data-testid={testID}>{children}</div>;
  const Text = ({
    children,
    testID,
  }: {
    children?: ReactNode;
    testID?: string;
  }) => <span data-testid={testID}>{children}</span>;
  return {
    DashText: ({
      children,
      tooltip,
    }: {
      children?: ReactNode;
      tooltip?: string;
    }) => <span title={tooltip}>{children}</span>,
    Notice: ({
      title,
      action,
    }: {
      title?: string;
      action?: {
        primary: string;
        primaryTestID?: string;
        isPrimaryLoading?: boolean;
        onPrimaryPress?: () => void;
      };
    }) => (
      <div>
        {title}
        <button
          data-loading={String(Boolean(action?.isPrimaryLoading))}
          data-testid={action?.primaryTestID}
          onClick={() => action?.onPrimaryPress?.()}
          type="button"
        >
          {action?.primary}
        </button>
      </div>
    ),
    // An amount as the page writes it, and whether it is struck through.
    NumberSizeableText: ({
      children,
      formatterOptions,
      textDecorationLine,
    }: {
      children?: ReactNode;
      formatterOptions?: { tokenSymbol?: string; currency?: string };
      textDecorationLine?: string;
    }) => (
      <span data-struck={String(textDecorationLine === 'line-through')}>
        {formatterOptions?.currency}
        {children}
        {formatterOptions?.tokenSymbol
          ? ` ${formatterOptions.tokenSymbol}`
          : ''}
      </span>
    ),
    SizableText: Text,
    Skeleton: { BodyMd: () => <div data-testid="skeleton" /> },
    Switch: ({
      value,
      disabled,
      onChange,
      testID,
    }: {
      value?: boolean;
      disabled?: boolean;
      onChange?: (value: boolean) => void;
      testID?: string;
    }) => (
      <button
        aria-checked={value}
        aria-label="rental switch"
        data-testid={testID}
        disabled={disabled}
        onClick={() => onChange?.(!value)}
        role="switch"
        type="button"
      />
    ),
    XStack: Box,
    YStack: Box,
    useMedia: () => ({ gtMd: true }),
  };
});

const TRON = 'tron--0x2b6653dc';

// An order of 5 TRX, with 0.3 TRX still burning.
const trxRental: IBatchResourceFee['rental'] = {
  rentalInfo: {
    payType: ETronResourceRentalPayType.Native,
    isResourceRentalNeeded: true,
    isResourceRentalEnabled: true,
    isSwapTrxEnabled: false,
    resourcePrice: { price: 80, minutes: 10 },
  },
  payAmount: '5',
  paySymbol: 'TRX',
  payPrice: '0.25',
  feeAfterRental: '0.3',
  paymentReserve: '0.35',
};
// What the revokes of a group take together: they burn 10 TRX.
const resourceFeeOf = (rental?: IBatchResourceFee['rental']) =>
  ({
    nativeSymbol: 'TRX',
    nativeTokenPrice: 0.25,
    requiredEnergy: 90_000,
    requiredBandwidth: 1035,
    selfPaidFee: '10',
    rental,
  }) as IBatchResourceFee;

const groupOf = (
  overrides: Partial<IBulkRevokeResourceGroup> = {},
): IBulkRevokeResourceGroup => ({
  key: 'account-1__tron',
  accountId: 'account-1',
  networkId: TRON,
  isLoading: false,
  isRentalEnabled: true,
  resourceFee: resourceFeeOf(trxRental),
  ...overrides,
});

const onRentalEnabledChange = jest.fn();
function renderResources(
  groups: IBulkRevokeResourceGroup[],
  props: {
    isEditable?: boolean;
    signIn?: () => void;
    isSigningIn?: boolean;
  } = {},
) {
  return render(
    <BulkRevokeResources
      groups={groups}
      isEditable={props.isEditable ?? true}
      onRentalEnabledChange={onRentalEnabledChange}
      signIn={props.signIn}
      isSigningIn={props.isSigningIn ?? false}
    />,
  );
}

const rentalSwitch = () =>
  screen.queryByTestId(ApprovalManagementTestIDs.bulkRevokeRentalSwitch);
// The amounts of the fee line, in the order they are written.
const feeAmounts = () =>
  Array.from(document.querySelectorAll('[data-struck]')).map((node) => [
    node.textContent,
    node.getAttribute('data-struck') === 'true',
  ]);

beforeEach(() => {
  jest.clearAllMocks();
});

describe('BulkRevokeResources', () => {
  it('draws nothing when no revoke shares resources', () => {
    const { container } = renderResources([]);
    expect(container.innerHTML).toBe('');
  });

  it('says what the group takes, offers the rental, and what comes of it', () => {
    renderResources([groupOf()]);

    expect(screen.getByText(ETranslations.global_resources).title).toBe(
      ETranslations.global_energy_bandwidth_desc,
    );
    expect(
      screen.getByText(
        `${ETranslations.global_energy_bandwidth_num} ${JSON.stringify({
          num_1: 90_000,
          num_2: 1035,
        })}`,
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(ETranslations.wallet_energy_rental_title).title,
    ).toBe(
      `${ETranslations.wallet_energy_rental_description} ${JSON.stringify({
        price: 80,
        min: 10,
      })}`,
    );
    expect(rentalSwitch()?.getAttribute('aria-checked')).toBe('true');
    expect(screen.getByText(ETranslations.global_est_network_fee)).toBeTruthy();
    // The burn the rental stands in for, the rental with what still burns,
    // and its worth.
    expect(feeAmounts()).toEqual([
      ['10 TRX', true],
      ['5.3 TRX', false],
      ['$1.325', false],
    ]);
    // One account: no need to say whose.
    expect(screen.queryByText('Account of account-1')).toBeNull();
  });

  it('shows the burn again with the rental switched off', () => {
    renderResources([groupOf({ isRentalEnabled: false })]);

    expect(rentalSwitch()?.getAttribute('aria-checked')).toBe('false');
    expect(feeAmounts()).toEqual([
      ['10 TRX', false],
      ['$2.5', false],
    ]);
  });

  it('hands the switch to the page, for the group it belongs to', () => {
    renderResources([groupOf()]);
    fireEvent.click(rentalSwitch() as HTMLElement);
    expect(onRentalEnabledChange).toHaveBeenCalledWith(
      'account-1__tron',
      false,
    );
  });

  it('keeps the switch as it was set once the signing has started', () => {
    renderResources([groupOf()], { isEditable: false });
    expect((rentalSwitch() as HTMLButtonElement).disabled).toBe(true);
  });

  it('has no switch when no rental is on offer', () => {
    renderResources([groupOf({ resourceFee: resourceFeeOf() })]);
    expect(rentalSwitch()).toBeNull();
    expect(feeAmounts()).toEqual([
      ['10 TRX', false],
      ['$2.5', false],
    ]);
  });

  it('strikes what the group would have burnt before free energy was delivered', () => {
    renderResources([
      groupOf({ resourceFee: resourceFeeOf(), claimedOriginalFee: '13.5' }),
    ]);
    expect(feeAmounts()).toEqual([
      ['13.5 TRX', true],
      ['10 TRX', false],
      ['$2.5', false],
    ]);
  });

  it('names the token a rental is paid with next to what still burns', () => {
    renderResources([
      groupOf({
        resourceFee: resourceFeeOf({
          ...trxRental,
          payAmount: '1.5',
          paySymbol: 'USDT',
          payPrice: '1',
          payTokenBalance: '9',
        } as IBatchResourceFee['rental']),
      }),
    ]);
    expect(feeAmounts()).toEqual([
      ['10 TRX', true],
      ['1.5 USDT', false],
      ['0.3 TRX', false],
      ['$1.575', false],
    ]);
  });

  it('holds the place of the values until the first estimate has answered', () => {
    renderResources([groupOf({ isLoading: true, resourceFee: undefined })]);
    expect(screen.getAllByTestId('skeleton')).toHaveLength(2);
    expect(feeAmounts()).toEqual([]);
    expect(rentalSwitch()).toBeNull();
  });

  it('draws nothing for a group that could not be estimated as a whole', () => {
    const { container } = renderResources([
      groupOf({ resourceFee: undefined }),
    ]);
    expect(container.innerHTML).toBe('');
  });

  it('still offers the sign-in when no group could be estimated', () => {
    renderResources([groupOf({ resourceFee: undefined })], {
      signIn: jest.fn(),
    });
    expect(
      screen.getByTestId(ApprovalManagementTestIDs.bulkRevokeSignInBtn),
    ).toBeTruthy();
    expect(
      screen.queryByTestId(ApprovalManagementTestIDs.bulkRevokeResources),
    ).toBeNull();
  });

  it('leaves out only the group that could not be estimated', () => {
    renderResources([
      groupOf(),
      groupOf({
        key: 'account-2__tron',
        accountId: 'account-2',
        resourceFee: undefined,
      }),
    ]);
    expect(
      screen.getAllByTestId(ApprovalManagementTestIDs.bulkRevokeResources),
    ).toHaveLength(1);
    // Two accounts take part: the block says which one it is about.
    expect(screen.getByText('Account of account-1')).toBeTruthy();
    expect(screen.queryByText('Account of account-2')).toBeNull();
  });

  it('says whose resources they are when more than one account takes some', () => {
    renderResources([
      groupOf(),
      groupOf({ key: 'account-2__tron', accountId: 'account-2' }),
    ]);
    expect(screen.getByText('Account of account-1')).toBeTruthy();
    expect(screen.getByText('Account of account-2')).toBeTruthy();
    expect(
      screen.getAllByTestId(ApprovalManagementTestIDs.bulkRevokeResources),
    ).toHaveLength(2);
  });

  it('offers the sign-in for free energy when the page has one to offer', () => {
    const signIn = jest.fn();
    const { rerender } = renderResources([groupOf()], { signIn });

    expect(
      screen.getByText(ETranslations.subsidy_signin_free_energy__title),
    ).toBeTruthy();
    const button = screen.getByTestId(
      ApprovalManagementTestIDs.bulkRevokeSignInBtn,
    );
    expect(button.textContent).toBe(ETranslations.global_sign_in);
    expect(button.getAttribute('data-loading')).toBe('false');
    fireEvent.click(button);
    expect(signIn).toHaveBeenCalledTimes(1);

    rerender(
      <BulkRevokeResources
        groups={[groupOf()]}
        isEditable
        onRentalEnabledChange={onRentalEnabledChange}
        isSigningIn={false}
      />,
    );
    expect(
      screen.queryByTestId(ApprovalManagementTestIDs.bulkRevokeSignInBtn),
    ).toBeNull();
  });

  it('shows the sign-in as busy while it is under way', () => {
    renderResources([groupOf()], { signIn: jest.fn(), isSigningIn: true });
    expect(
      screen
        .getByTestId(ApprovalManagementTestIDs.bulkRevokeSignInBtn)
        .getAttribute('data-loading'),
    ).toBe('true');
  });

  it('says what a group is short of, with what to top up', () => {
    renderResources([
      groupOf({ shortfall: { fillUpAmount: '7.76', symbol: 'TRX' } }),
    ]);
    expect(
      screen.getByTestId(ApprovalManagementTestIDs.bulkRevokeShortfall)
        .textContent,
    ).toBe(
      `${ETranslations.msg__str_is_required_for_network_fees_top_up_str_to_make_tx} ${JSON.stringify(
        { symbol: 'TRX', amount: '7.76' },
      )}`,
    );
  });

  it('says nothing of a top-up for a group that can pay', () => {
    renderResources([groupOf()]);
    expect(
      screen.queryByTestId(ApprovalManagementTestIDs.bulkRevokeShortfall),
    ).toBeNull();
  });
});
