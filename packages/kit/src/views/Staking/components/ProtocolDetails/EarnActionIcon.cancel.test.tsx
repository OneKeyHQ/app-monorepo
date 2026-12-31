/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, fireEvent, render, waitFor } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { EModalRoutes, EModalStakingRoutes } from '@onekeyhq/shared/src/routes';
import { EOnChainHistoryTxStatus } from '@onekeyhq/shared/types/history';
import {
  EClaimType,
  EStakingActionType,
  type IEarnCancelWithdrawalActionIcon,
  type IEarnPortfolioActionIcon,
  type IEarnTokenInfo,
  type IProtocolInfo,
} from '@onekeyhq/shared/types/staking';

import { EarnSheetPageContext } from '../../../Earn/pages/EarnRouter/phone/earnSheetPageContext';
import { useHandleClaim } from '../../pages/ProtocolDetails/useHandleClaim';

import { EarnActionIcon } from './EarnActionIcon';

import type { useUniversalWithdraw } from '../../hooks/useUniversalHooks';

const mockWithdraw = jest.fn<
  ReturnType<ReturnType<typeof useUniversalWithdraw>>,
  Parameters<ReturnType<typeof useUniversalWithdraw>>
>();
const mockUseUniversalWithdraw = jest.fn<
  ReturnType<typeof useUniversalWithdraw>,
  Parameters<typeof useUniversalWithdraw>
>();
const mockPushModal = jest.fn();
const mockPush = jest.fn();
const mockWaitForTxFinalStatus = jest.fn<
  Promise<EOnChainHistoryTxStatus | undefined>,
  [unknown]
>();

jest.mock('@onekeyhq/kit/src/utils/waitForTxFinalStatus', () => ({
  waitForTxFinalStatus: (params: unknown) => mockWaitForTxFinalStatus(params),
}));

jest.mock('../../hooks/useUniversalHooks', () => ({
  useUniversalWithdraw: (params: Parameters<typeof useUniversalWithdraw>[0]) =>
    mockUseUniversalWithdraw(params),
}));

jest.mock('@onekeyhq/components', () => ({
  Button: ({
    children,
    disabled,
    onPress,
  }: {
    children?: ReactNode;
    disabled?: boolean;
    onPress?: () => void;
  }) => (
    <button type="button" disabled={disabled} onClick={onPress}>
      {children}
    </button>
  ),
  useClipboard: () => ({ copyText: jest.fn() }),
}));

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ pushModal: mockPushModal, push: mockPush }),
}));
jest.mock('./showKYCDialog', () => ({ showClaimWithKycDialog: jest.fn() }));
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openUrlExternal: jest.fn(),
}));
jest.mock('../../hooks/useEarnSignMessage', () => ({
  useEarnSignMessage: jest.fn(),
}));
jest.mock('../../pages/ProtocolDetails/useHandleClaim', () => ({
  useHandleClaim: jest.fn(),
}));
jest.mock('./EarnAmountText', () => ({ EarnAmountText: () => null }));
jest.mock('./EarnIcon', () => ({ EarnIcon: () => null }));
jest.mock('./EarnText', () => ({ EarnText: () => null }));

const networkId = 'evm--1';
const owner = '0xf67b153b536f47a6e04cb8779e689f6a3b89e5c7';
const protocolInfo: IProtocolInfo = {
  provider: 'etherfi',
  networkId,
  symbol: 'eETH',
  vault: '0x08c6f91e2b681faf5e17227f2a44c307b3c1364c',
  stakeTag: '',
  providerDetail: { name: 'ether.fi', logoURI: '' },
  earnAccount: {
    accountId: 'account-1',
    networkId,
    accountAddress: owner,
    account: {
      id: 'account-1',
      name: 'Account 1',
      type: undefined,
      path: '',
      coinType: '60',
      impl: 'evm',
      pub: '',
      address: owner,
      addressDetail: {
        isValid: true,
        networkId,
        address: owner,
        baseAddress: owner,
        normalizedAddress: owner,
        displayAddress: owner,
        allowEmptyAddress: false,
      },
    },
  },
};
const cancelAction: IEarnCancelWithdrawalActionIcon = {
  type: EStakingActionType.CancelWithdrawal,
  text: { text: '取消' },
  disabled: false,
  data: { balance: '1' },
};

describe('EarnActionIcon cancel withdrawal', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockWithdraw.mockResolvedValue(true);
    mockUseUniversalWithdraw.mockReturnValue(mockWithdraw);
  });

  it.each(['button', 'trigger'] as const)(
    'opens the request picker from the %s action using the protocol vault',
    async (entry) => {
      const onActionSuccess = jest.fn();
      const screen = render(
        <EarnActionIcon
          actionIcon={cancelAction}
          protocolInfo={protocolInfo}
          onActionSuccess={onActionSuccess}
          trigger={
            entry === 'trigger'
              ? ({ onPress }) => (
                  <button type="button" onClick={onPress}>
                    取消
                  </button>
                )
              : undefined
          }
        />,
      );

      fireEvent.click(screen.getByRole('button', { name: '取消' }));

      expect(mockPushModal).toHaveBeenCalledWith(EModalRoutes.StakingModal, {
        screen: EModalStakingRoutes.WithdrawOptions,
        params: expect.objectContaining({
          accountId: 'account-1',
          networkId,
          symbol: 'eETH',
          provider: 'etherfi',
          protocolInfo: expect.objectContaining({ vault: protocolInfo.vault }),
          withdrawType: 'cancel',
          onSuccess: onActionSuccess,
        }),
      });
      expect(mockWithdraw).not.toHaveBeenCalled();
      expect(onActionSuccess).not.toHaveBeenCalled();
    },
  );

  it.each(['button', 'trigger'] as const)(
    'preserves direct non-EtherFi cancellation from the %s and refreshes only after success',
    async (entry) => {
      const onActionSuccess = jest.fn();
      const screen = render(
        <EarnActionIcon
          actionIcon={cancelAction}
          protocolInfo={{ ...protocolInfo, provider: 'native' }}
          onActionSuccess={onActionSuccess}
          trigger={
            entry === 'trigger'
              ? ({ onPress, disabled }) => (
                  <button type="button" onClick={onPress} disabled={disabled}>
                    取消
                  </button>
                )
              : undefined
          }
        />,
      );

      fireEvent.click(screen.getByRole('button', { name: '取消' }));

      await waitFor(() => expect(mockWithdraw).toHaveBeenCalledTimes(1));
      expect(mockUseUniversalWithdraw).toHaveBeenCalledWith({
        accountId: 'account-1',
        networkId,
      });
      expect(mockWithdraw).toHaveBeenCalledWith(
        expect.objectContaining({
          amount: '0',
          provider: 'native',
          symbol: 'eETH',
          protocolVault: protocolInfo.vault,
          withdrawType: 'cancel',
          withdrawAll: false,
          onSuccess: onActionSuccess,
        }),
      );
      expect(onActionSuccess).not.toHaveBeenCalled();

      act(() => {
        mockWithdraw.mock.calls[0][0].onSuccess?.([]);
      });
      expect(onActionSuccess).toHaveBeenCalledTimes(1);
    },
  );

  it.each(['native', 'spark'])(
    'keeps %s cancellation without action data using its protocol vault',
    async (provider) => {
      const screen = render(
        <EarnActionIcon
          actionIcon={{ ...cancelAction, data: undefined }}
          protocolInfo={{ ...protocolInfo, provider, symbol: 'USDC' }}
        />,
      );

      fireEvent.click(screen.getByRole('button', { name: '取消' }));

      await waitFor(() => expect(mockWithdraw).toHaveBeenCalledTimes(1));
      expect(mockWithdraw).toHaveBeenCalledWith(
        expect.objectContaining({
          amount: '0',
          provider,
          symbol: 'USDC',
          protocolVault: protocolInfo.vault,
          withdrawType: 'cancel',
          withdrawAll: false,
        }),
      );
      expect(mockWithdraw.mock.calls[0][0]).not.toHaveProperty('identity');
    },
  );

  it('does not build a cancellation without an earn account', async () => {
    const onActionSuccess = jest.fn();
    const screen = render(
      <EarnActionIcon
        actionIcon={cancelAction}
        protocolInfo={{ ...protocolInfo, earnAccount: undefined }}
        onActionSuccess={onActionSuccess}
      />,
    );

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '取消' }));
    });

    expect(mockWithdraw).not.toHaveBeenCalled();
    expect(onActionSuccess).not.toHaveBeenCalled();
  });

  // P490: on the vault page the Earn panel pushes, the picker goes on the
  // panel's own stack rather than in a second modal over the panel
  it("pushes the request picker on the panel's stack inside the Earn panel's sheet", () => {
    const onActionSuccess = jest.fn();
    const screen = render(
      <EarnSheetPageContext.Provider value>
        <EarnActionIcon
          actionIcon={cancelAction}
          protocolInfo={protocolInfo}
          onActionSuccess={onActionSuccess}
        />
      </EarnSheetPageContext.Provider>,
    );

    fireEvent.click(screen.getByRole('button', { name: '取消' }));

    expect(mockPushModal).not.toHaveBeenCalled();
    expect(mockPush).toHaveBeenCalledWith(
      EModalStakingRoutes.WithdrawOptions,
      expect.objectContaining({
        accountId: 'account-1',
        provider: 'etherfi',
        withdrawType: 'cancel',
        onSuccess: onActionSuccess,
      }),
    );
  });
});

// Babylon's stakes: the vault page on the Earn tab is outside the staking
// modal, where a push would land nowhere
describe('EarnActionIcon portfolio details', () => {
  const portfolioAction: IEarnPortfolioActionIcon = {
    type: 'portfolio',
    disabled: false,
    text: { text: 'Portfolio' },
  };
  const expectedParams = {
    accountId: 'account-1',
    networkId,
    symbol: 'eETH',
    provider: 'etherfi',
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('opens the staking modal from a page outside it', () => {
    const screen = render(
      <EarnActionIcon
        actionIcon={portfolioAction}
        protocolInfo={protocolInfo}
        tokenInfo={{ networkId } as IEarnTokenInfo}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Portfolio' }));

    expect(mockPush).not.toHaveBeenCalled();
    expect(mockPushModal).toHaveBeenCalledWith(EModalRoutes.StakingModal, {
      screen: EModalStakingRoutes.PortfolioDetails,
      params: expectedParams,
    });
  });

  it("pushes on the panel's stack inside the Earn panel's sheet", () => {
    const screen = render(
      <EarnSheetPageContext.Provider value>
        <EarnActionIcon
          actionIcon={portfolioAction}
          protocolInfo={protocolInfo}
          tokenInfo={{ networkId } as IEarnTokenInfo}
        />
      </EarnSheetPageContext.Provider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Portfolio' }));

    expect(mockPushModal).not.toHaveBeenCalled();
    expect(mockPush).toHaveBeenCalledWith(
      EModalStakingRoutes.PortfolioDetails,
      expectedParams,
    );
  });
});

it('releases claim loading after ten seconds while preparation is pending', async () => {
  jest.useFakeTimers();
  try {
    let finish: () => void = () => undefined;
    const claim = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    jest.mocked(useHandleClaim).mockReturnValue(claim);
    const screen = render(
      <EarnActionIcon
        actionIcon={{
          type: EClaimType.Claim,
          text: { text: 'Claim' },
          disabled: false,
        }}
        protocolInfo={protocolInfo}
      />,
    );
    const button = screen.getByRole('button', { name: 'Claim' });
    fireEvent.click(button);
    act(() => {
      jest.advanceTimersByTime(11_000);
    });
    expect(button.hasAttribute('disabled')).toBe(false);
    expect(claim).toHaveBeenCalledTimes(1);
    await act(async () => {
      finish();
    });
    expect(button.hasAttribute('disabled')).toBe(false);
  } finally {
    jest.useRealTimers();
  }
});

it('keeps the new account claim locked when an old account request finishes', async () => {
  const finish: Array<() => void> = [];
  const claim = jest.fn(
    () =>
      new Promise<void>((resolve) => {
        finish.push(resolve);
      }),
  );
  jest.mocked(useHandleClaim).mockReturnValue(claim);
  const earnAccount = protocolInfo.earnAccount;
  if (!earnAccount) throw new OneKeyLocalError('Test account is missing');
  const action = {
    type: EClaimType.Claim,
    text: { text: 'Claim' },
    disabled: false,
  };
  const screen = render(
    <EarnActionIcon actionIcon={action} protocolInfo={protocolInfo} />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Claim' }));
  screen.rerender(
    <EarnActionIcon
      actionIcon={action}
      protocolInfo={{
        ...protocolInfo,
        earnAccount: { ...earnAccount, accountId: 'account-2' },
      }}
    />,
  );
  const button = screen.getByRole('button', { name: 'Claim' });
  expect(button.hasAttribute('disabled')).toBe(false);
  fireEvent.click(button);
  await act(async () => {
    finish[0]?.();
  });
  expect(button.hasAttribute('disabled')).toBe(true);
  await act(async () => {
    finish[1]?.();
  });
  expect(button.hasAttribute('disabled')).toBe(false);
});

it('keeps Claim disabled after broadcast until on-chain confirmation settles and then triggers onActionSuccess (OK-69221)', async () => {
  mockWaitForTxFinalStatus.mockClear();
  let resolveFinality: (status: EOnChainHistoryTxStatus) => void = () => {};
  mockWaitForTxFinalStatus.mockImplementationOnce(
    () =>
      new Promise<EOnChainHistoryTxStatus>((resolve) => {
        resolveFinality = resolve;
      }),
  );
  jest.mocked(useHandleClaim).mockReturnValue(
    jest.fn(async ({ onSubmitted, onSuccess }) => {
      await onSubmitted?.('0xclaimtx', owner);
      await onSuccess?.([
        {
          signedTx: { txid: '0xclaimtx', rawTx: '0x' },
          decodedTx: { txid: '0xclaimtx' },
        } as never,
      ]);
    }),
  );
  const onActionSuccess = jest.fn();
  const action = {
    type: EClaimType.Claim,
    text: { text: 'Claim' },
    disabled: false,
  };
  const screen = render(
    <EarnActionIcon
      actionIcon={action}
      protocolInfo={protocolInfo}
      onActionSuccess={onActionSuccess}
    />,
  );
  const button = screen.getByRole('button', { name: 'Claim' });
  await act(async () => {
    fireEvent.click(button);
  });
  // Broadcast alone does not unlock Claim (even past 10s) or refetch pre-confirmation on-chain balance
  expect(button.hasAttribute('disabled')).toBe(true);
  expect(onActionSuccess).not.toHaveBeenCalled();

  await act(async () => {
    resolveFinality(EOnChainHistoryTxStatus.Success);
  });
  await waitFor(() => expect(onActionSuccess).toHaveBeenCalledTimes(1));
  expect(mockWaitForTxFinalStatus).toHaveBeenCalledTimes(1);
  expect(button.hasAttribute('disabled')).toBe(false);
});

it('does not trigger onActionSuccess when waitForTxFinalStatus times out as undefined (OK-69221)', async () => {
  mockWaitForTxFinalStatus.mockClear();
  mockWaitForTxFinalStatus.mockResolvedValueOnce(undefined);
  jest.mocked(useHandleClaim).mockReturnValue(
    jest.fn(async ({ onSubmitted, onSuccess }) => {
      await onSubmitted?.('0xpendingtx', owner);
      await onSuccess?.([
        {
          signedTx: { txid: '0xpendingtx', rawTx: '0x' },
          decodedTx: { txid: '0xpendingtx' },
        } as never,
      ]);
    }),
  );
  const onActionSuccess = jest.fn();
  const screen = render(
    <EarnActionIcon
      actionIcon={{
        type: EClaimType.Claim,
        text: { text: 'Claim' },
        disabled: false,
      }}
      protocolInfo={protocolInfo}
      onActionSuccess={onActionSuccess}
    />,
  );
  const button = screen.getByRole('button', { name: 'Claim' });
  await act(async () => {
    fireEvent.click(button);
  });
  expect(mockWaitForTxFinalStatus).toHaveBeenCalledTimes(1);
  expect(onActionSuccess).not.toHaveBeenCalled();
  expect(button.hasAttribute('disabled')).toBe(false);
});
