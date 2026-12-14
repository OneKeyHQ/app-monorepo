/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import WithdrawPage from '.';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { ArbitrumSUSDai } from '@onekeyhq/shared/src/consts/addresses';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type { IModalStakingParamList } from '@onekeyhq/shared/src/routes';
import { EModalStakingRoutes } from '@onekeyhq/shared/src/routes';
import type { IEarnToken } from '@onekeyhq/shared/types/staking';

import {
  getWithdrawSendKey,
  withdrawSendRegistry,
} from '../../earnWithdrawTask/withdrawSendRegistry';

type IRemoveAction = { type: string };
type IPreventRemoveCallback = (options: {
  data: { action: IRemoveAction };
}) => void;
type IDoneProps = {
  symbol: string;
  amount: string;
  fromName?: string;
  isQueued?: boolean;
  networkId: string;
  onDone: () => void;
};
type IConfirm = (params: {
  amount: string;
  withdrawAll: boolean;
}) => Promise<boolean>;
type IWithdrawRequest = {
  amount: string;
  withdrawType?: string;
  onSuccess?: (txs?: unknown[], result?: { claimableAt?: number }) => void;
};

const mockPop = jest.fn();
const mockDispatch = jest.fn();
const mockOnSuccess = jest.fn();
const mockDoneProps = jest.fn<void, [IDoneProps]>();
const mockHandleWithdraw = jest.fn<Promise<boolean>, [IWithdrawRequest]>();
const mockFormDisabled = jest.fn<void, [boolean | undefined]>();
const mockPhoneWithdraw = { current: true };
const mockPreventRemove: {
  enabled: boolean;
  callback?: IPreventRemoveCallback;
} = { enabled: false };

const sol: IEarnToken = {
  uniqueKey: 'sol--101_native',
  address: '',
  decimals: 9,
  isNative: true,
  logoURI: 'https://example.test/sol.png',
  name: 'Solana',
  symbol: 'SOL',
  totalSupply: '0',
  riskLevel: 0,
  coingeckoId: 'solana',
  networkId: 'sol--101',
};

function orderParams(
  overrides: Partial<IModalStakingParamList[EModalStakingRoutes.Withdraw]> = {},
): IModalStakingParamList[EModalStakingRoutes.Withdraw] {
  return {
    accountId: 'account-a',
    networkId: 'sol--101',
    symbol: 'SOL',
    provider: 'everstake',
    identity: 'order-1',
    amount: '2.5',
    fromPage: EModalStakingRoutes.WithdrawOptions,
    protocolInfo: {
      provider: 'everstake',
      networkId: 'sol--101',
      symbol: 'SOL',
      vault: 'vault',
      stakeTag: 'everstake',
      providerDetail: {
        name: 'Everstake',
        logoURI: 'https://example.test/everstake.png',
      },
    },
    tokenInfo: {
      accountId: 'account-a',
      networkId: 'sol--101',
      provider: 'everstake',
      vault: 'vault',
      balanceParsed: '2.5',
      price: '150',
      token: sol,
    },
    onSuccess: mockOnSuccess,
    ...overrides,
  };
}

let mockRouteParams = orderParams();

jest.mock('react-intl', () => {
  const intl = { formatMessage: ({ id }: { id: string }) => id };
  return { useIntl: () => intl };
});
jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    useIsWebHorizontalLayout: () => false,
    useMedia: () => ({}),
    usePreventRemove: (enabled: boolean, callback: IPreventRemoveCallback) => {
      mockPreventRemove.enabled = enabled;
      mockPreventRemove.callback = callback;
    },
    Page: Object.assign(Box, {
      Header: ({ title }: { title?: string }) => <h1>{title}</h1>,
      Body: Box,
    }),
    YStack: Box,
  };
});
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: { serviceStaking: {} },
}));
jest.mock('@onekeyhq/kit/src/components/AccountSelector', () => ({
  AccountSelectorProviderMirror: ({ children }: { children?: ReactNode }) =>
    children,
}));
jest.mock(
  '../../../Discovery/components/DiscoveryBrowserProviderMirror',
  () => ({
    DiscoveryBrowserProviderMirror: ({ children }: { children?: ReactNode }) =>
      children,
  }),
);
jest.mock('@onekeyhq/kit/src/hooks/useAppRoute', () => ({
  useAppRoute: () => ({ params: mockRouteParams }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({
    pop: mockPop,
    dispatch: mockDispatch,
    push: () => undefined,
    pushModal: () => undefined,
  }),
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({ result: undefined }),
}));
jest.mock(
  '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/EarnWithdrawDone',
  () => ({
    EarnWithdrawDone: (props: IDoneProps) => {
      mockDoneProps(props);
      return (
        <button
          type="button"
          data-testid="earn-withdraw-done"
          onClick={props.onDone}
        >
          done
        </button>
      );
    },
  }),
);
jest.mock(
  '../../components/UniversalWithdraw/phone/useIsEarnPhoneWithdraw',
  () => ({
    useIsEarnPhoneWithdraw: () => mockPhoneWithdraw.current,
  }),
);
jest.mock('../../components/EarnProtocolForms/Withdraw', () => ({
  EarnWithdrawForm: ({
    onConfirm,
    isDisabled,
    beforeFooter,
  }: {
    onConfirm: IConfirm;
    isDisabled?: boolean;
    beforeFooter?: ReactNode;
  }) => {
    mockFormDisabled(isDisabled);
    return (
      <>
        {beforeFooter}
        <button
          type="button"
          data-testid="withdraw-confirm"
          onClick={() => {
            void onConfirm({ amount: '2.5', withdrawAll: false });
          }}
        >
          confirm
        </button>
      </>
    );
  },
}));
jest.mock(
  '@onekeyhq/kit/src/views/Earn/components/EarnFundingUnknownNotice',
  () => ({
    EarnFundingUnknownNotice: ({ testID }: { testID?: string }) => (
      <p>{testID}</p>
    ),
  }),
);
jest.mock('../../hooks/useEarnWithdrawAssets', () => ({
  useEarnWithdrawAssets: () => ({
    assets: [],
    selectedAsset: undefined,
    selectAsset: () => undefined,
    status: 'idle',
    retry: () => Promise.resolve(),
  }),
}));
jest.mock('../../hooks/useUniversalHooks', () => ({
  useUniversalWithdraw: () => mockHandleWithdraw,
}));

const unstaking = jest
  .spyOn(defaultLogger.staking.page, 'unstaking')
  .mockImplementation(({ stakingProtocol, layout }) => ({
    tokenSymbol: undefined,
    tokenAddress: undefined,
    stakingProtocol,
    layout,
  }));

async function confirmWithdrawal() {
  await act(async () => {
    fireEvent.click(screen.getByTestId('withdraw-confirm'));
  });
}

beforeEach(() => {
  mockPop.mockReset();
  mockDispatch.mockReset();
  mockOnSuccess.mockReset();
  mockDoneProps.mockReset();
  unstaking.mockClear();
  mockPreventRemove.enabled = false;
  mockPreventRemove.callback = undefined;
  mockPhoneWithdraw.current = true;
  mockHandleWithdraw.mockReset().mockImplementation(async ({ onSuccess }) => {
    onSuccess?.();
    return true;
  });
  mockRouteParams = orderParams();
});

// STAKE-04: an order's withdrawal (Everstake, Stakefish) ends on the withdraw
// done view, its tokens waiting to be claimed, instead of closing at once
it('ends an order withdrawal on the done view and leaves with Done', async () => {
  render(<WithdrawPage />);
  await confirmWithdrawal();

  expect(mockHandleWithdraw).toHaveBeenCalledWith(
    expect.objectContaining({ amount: '2.5' }),
  );
  expect(mockPop).not.toHaveBeenCalled();
  expect(mockOnSuccess).not.toHaveBeenCalled();
  expect(mockDoneProps).toHaveBeenLastCalledWith(
    expect.objectContaining({
      symbol: 'SOL',
      amount: '2.5',
      fromName: 'Everstake',
      isQueued: true,
      networkId: 'sol--101',
    }),
  );
  expect(unstaking).toHaveBeenCalledWith(
    expect.objectContaining({ stakingProtocol: 'everstake', layout: 'P' }),
  );

  // Done goes back past the order list, then the caller refreshes
  fireEvent.click(screen.getByTestId('earn-withdraw-done'));
  expect(mockPop).toHaveBeenCalledTimes(1);
  expect(mockOnSuccess).toHaveBeenCalledTimes(1);
  // A second press while it leaves does nothing more
  fireEvent.click(screen.getByTestId('earn-withdraw-done'));
  expect(mockPop).toHaveBeenCalledTimes(1);
  expect(mockOnSuccess).toHaveBeenCalledTimes(1);
});

// WD-FOREIGN-3: a withdrawal of this position whose send is unknown holds the
// page, so the same withdrawal cannot be sent twice
it('holds the withdrawal while a send from this position is unknown', () => {
  const key = getWithdrawSendKey({
    accountId: 'account-a',
    networkId: 'sol--101',
    provider: 'everstake',
    vault: 'vault',
  });
  render(<WithdrawPage />);
  expect(screen.queryByText('withdraw-unknown')).toBeNull();
  act(() =>
    withdrawSendRegistry.block(key, 'unknown-send', {
      accountId: 'account-a',
      networkId: 'sol--101',
      uuids: ['u1'],
    }),
  );
  try {
    expect(screen.getByText('withdraw-unknown')).toBeTruthy();
    expect(mockFormDisabled).toHaveBeenLastCalledWith(true);
  } finally {
    act(() => {
      withdrawSendRegistry.settle(key, 'unknown-send');
    });
  }
  expect(screen.queryByText('withdraw-unknown')).toBeNull();
});

// G1.9 (B7): the done view names the claim day the build reported, as is
it('passes the claim day its build reported to the done view', async () => {
  mockHandleWithdraw.mockImplementation(async ({ onSuccess }) => {
    onSuccess?.([], { claimableAt: 1_800_000_000_000 });
    return true;
  });
  render(<WithdrawPage />);
  await confirmWithdrawal();
  expect(mockDoneProps).toHaveBeenLastCalledWith(
    expect.objectContaining({
      isQueued: true,
      claimableAt: 1_800_000_000_000,
    }),
  );
});

it('runs Done for a back from the done view, and lets other removals through', async () => {
  render(<WithdrawPage />);
  expect(mockPreventRemove.enabled).toBe(false);
  await confirmWithdrawal();
  expect(mockPreventRemove.enabled).toBe(true);

  // Leaving for another screen is not a back: it goes on as it was
  const navigate = { type: 'NAVIGATE' };
  act(() => mockPreventRemove.callback?.({ data: { action: navigate } }));
  expect(mockDispatch).toHaveBeenCalledWith(navigate);
  expect(mockPop).not.toHaveBeenCalled();

  // A back gesture or hardware back: Done, so the caller refreshes
  act(() =>
    mockPreventRemove.callback?.({ data: { action: { type: 'GO_BACK' } } }),
  );
  expect(mockPop).toHaveBeenCalledTimes(1);
  expect(mockOnSuccess).toHaveBeenCalledTimes(1);

  // Done's own pop comes back through here and goes on
  const pop = { type: 'POP' };
  act(() => mockPreventRemove.callback?.({ data: { action: pop } }));
  expect(mockDispatch).toHaveBeenLastCalledWith(pop);
  expect(mockPop).toHaveBeenCalledTimes(1);
  expect(mockOnSuccess).toHaveBeenCalledTimes(1);
});

it.each([
  [
    'a cancellation',
    () => orderParams({ withdrawType: 'cancel', amount: '0' }),
  ],
  [
    "Babylon's early withdrawal",
    () =>
      orderParams({
        provider: 'babylon',
        networkId: 'btc--0',
        protocolInfo: {
          provider: 'babylon',
          networkId: 'btc--0',
          symbol: 'BTC',
          vault: 'vault',
          stakeTag: 'babylon',
          providerDetail: { name: 'Babylon', logoURI: '' },
        },
      }),
  ],
  [
    'a withdrawal not picked from the order list',
    () => orderParams({ fromPage: undefined }),
  ],
])('closes at once after %s', async (_name, params) => {
  mockRouteParams = params();
  render(<WithdrawPage />);
  await confirmWithdrawal();

  expect(mockPop).toHaveBeenCalledTimes(1);
  expect(mockOnSuccess).toHaveBeenCalledTimes(1);
  expect(mockDoneProps).not.toHaveBeenCalled();
  expect(mockPreventRemove.enabled).toBe(false);
});

it('closes at once on native and narrow screens while the phone withdraw sheet phase is off', async () => {
  mockPhoneWithdraw.current = false;
  render(<WithdrawPage />);
  await confirmWithdrawal();

  expect(mockPop).toHaveBeenCalledTimes(1);
  expect(mockOnSuccess).toHaveBeenCalledTimes(1);
  expect(mockDoneProps).not.toHaveBeenCalled();
  expect(mockPreventRemove.enabled).toBe(false);
});

it('submits sUSDai shares without requiring an approval or a receive asset selection', async () => {
  const networkId = 'evm--42161';
  const provider = 'usdai';
  const vault = ArbitrumSUSDai;
  mockRouteParams = orderParams({
    networkId,
    provider,
    symbol: 'USDai',
    identity: undefined,
    protocolInfo: {
      provider,
      networkId,
      symbol: 'USDai',
      vault,
      stakeTag: 'usdai',
      providerDetail: { name: 'USD.AI', logoURI: '' },
      maxUnstakeAmount: '25',
    },
    tokenInfo: {
      networkId,
      provider,
      vault,
      accountId: 'account-a',
      balanceParsed: '25',
      price: '1.1',
      token: {
        ...sol,
        networkId,
        address: vault,
        isNative: false,
        symbol: 'sUSDai',
        name: 'Staked USDai',
        decimals: 18,
      },
    },
  });
  render(<WithdrawPage />);
  expect(mockFormDisabled).toHaveBeenLastCalledWith(false);
  await confirmWithdrawal();
  expect(mockHandleWithdraw).toHaveBeenCalledWith(
    expect.objectContaining({
      amount: '2.5',
      symbol: 'USDai',
      protocolVault: vault,
      inputTokenAddress: vault,
    }),
  );
});
