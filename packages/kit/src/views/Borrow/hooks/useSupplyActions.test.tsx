/** @jest-environment jsdom */

import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
} from '@testing-library/react';

import { EModalReceiveRoutes } from '@onekeyhq/shared/src/routes';
import { EKeylessSunsetPhase } from '@onekeyhq/shared/types/setting';

import { BorrowAlerts } from '../components/BorrowAlerts';

import { useSupplyActions } from './useSupplyActions';

const { Active, RecoveryOnly, Retired } = EKeylessSunsetPhase;
const networkId = 'evm--1';
const token = {
  networkId,
  name: 'Ether',
  address: '',
  symbol: 'ETH',
  logoURI: '',
  decimals: 18,
};
const keyless = { accountId: 'hd-keyless-a--evm', walletId: 'hd-keyless-a' };
const ordinary = { accountId: 'hd-1--evm', walletId: 'hd-1' };
let mockPhase = Active;
const mockPushModal = jest.fn();
const mockToast = jest.fn<void, unknown[]>();
const mockCreateAccount = jest.fn(
  async ({ accountId }: { accountId: string }) => ({ id: accountId }),
);

jest.mock('react-intl', () => ({ useIntl: () => ({}) }));
jest.mock('@onekeyhq/components', () => ({
  YStack: 'div',
  Alert: ({ action }: { action: { onPrimaryPress: () => void } }) => (
    <button type="button" onClick={action.onPrimaryPress}>
      Receive
    </button>
  ),
}));
jest.mock('../../Staking/components/ProtocolDetails/EarnText', () => ({}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => () => ({
  pushModal: mockPushModal,
}));
jest.mock(
  '@onekeyhq/kit/src/components/LocalSecretEnvelopeRecovery/walletLocalSecretEnvelopeGuard',
  () => ({
    blockIfWalletLocalSecretEnvelopeUnavailable: async () => false,
  }),
);
jest.mock('@onekeyhq/kit/src/utils/botWalletDisabledToast', () => ({
  showBotWalletDisabledToast: (...args: unknown[]) => mockToast(...args),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSetting: {
      getEffectiveKeylessSunsetConfig: async () => ({ phase: mockPhase }),
    },
    serviceAccount: {
      createAddressIfNotExists: (params: { accountId: string }) =>
        mockCreateAccount(params),
    },
  },
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockPhase = Active;
});

async function pressBoth(account: typeof keyless) {
  const { result } = renderHook(() =>
    useSupplyActions({ networkId, ...account }),
  );
  await act(async () => result.current.handleReceive({ token }));
  render(
    <BorrowAlerts
      {...account}
      marketNetworkId={networkId}
      alerts={[
        {
          title: { text: 'Low balance' },
          badge: 'warning',
          buttons: [{ type: 'receive', text: { text: 'Receive' } }],
        },
      ]}
    />,
  );
  await act(async () => {
    fireEvent.click(screen.getByRole('button'));
  });
}

it.each([RecoveryOnly, Retired])(
  'blocks supply and alert receive actions before address creation in %s',
  async (phase) => {
    mockPhase = phase;
    await pressBoth(keyless);
    expect(mockToast.mock.calls).toEqual([
      ['receive', 'keylessSunset'],
      ['receive', 'keylessSunset'],
    ]);
    expect(mockCreateAccount).not.toHaveBeenCalled();
    expect(mockPushModal).not.toHaveBeenCalled();
  },
);

it.each([
  [Active, keyless],
  [Retired, ordinary],
] as const)(
  'opens both receive routes in %s for %j',
  async (phase, account) => {
    mockPhase = phase;
    await pressBoth(account);
    expect(mockToast).not.toHaveBeenCalled();
    expect(mockPushModal).toHaveBeenCalledTimes(2);
    expect(mockPushModal).toHaveBeenCalledWith(expect.anything(), {
      screen: EModalReceiveRoutes.ReceiveToken,
      params: expect.objectContaining(account),
    });
  },
);

it('rejects a Keyless destination resolved during the address lookup', async () => {
  mockPhase = RecoveryOnly;
  mockCreateAccount
    .mockResolvedValueOnce({ id: keyless.accountId })
    .mockResolvedValueOnce({ id: keyless.accountId });
  await pressBoth(ordinary);
  expect(mockCreateAccount).toHaveBeenCalledTimes(2);
  expect(mockToast).toHaveBeenCalledTimes(2);
  expect(mockPushModal).not.toHaveBeenCalled();
});
