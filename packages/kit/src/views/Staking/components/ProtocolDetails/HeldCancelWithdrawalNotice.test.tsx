/** @jest-environment jsdom */
/* eslint-disable import/first */

const mockResolveFact = jest.fn<Promise<{ status: 'unknown' }>, [unknown]>();

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSend: {
      resolveBroadcastAcceptanceFactByUuid: (params: unknown) =>
        mockResolveFact(params),
    },
  },
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    staking: { page: { workflowDiagnostic: jest.fn() } },
  },
}));
jest.mock('@onekeyhq/components', () => ({
  Toast: { error: jest.fn() },
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('../../../Earn/components/EarnFundingUnknownNotice', () => ({
  EarnFundingUnknownNotice: ({
    testID,
    onRecheck,
  }: {
    testID?: string;
    onRecheck: () => void;
  }) => (
    <button type="button" data-testid={testID} onClick={onRecheck}>
      recheck
    </button>
  ),
}));

import { act, fireEvent, render, screen } from '@testing-library/react';

import {
  EClaimType,
  EStakingActionType,
  type IEarnCancelWithdrawalActionIcon,
  type IEarnClaimActionIcon,
  type IEarnTokenInfo,
  type IProtocolInfo,
} from '@onekeyhq/shared/types/staking';

import {
  getWithdrawSendKey,
  withdrawSendRegistry,
} from '../../earnWithdrawTask/withdrawSendRegistry';

import {
  findDirectCancelWithdrawalPosition,
  getDirectCancelWithdrawalPosition,
} from './directCancelWithdrawal';
import { HeldCancelWithdrawalNotice } from './HeldCancelWithdrawalNotice';

const networkId = 'evm--1';
const owner = '0xf67b153b536f47a6e04cb8779e689f6a3b89e5c7';
const nativeInfo: IProtocolInfo = {
  provider: 'native',
  networkId,
  symbol: 'ETH',
  vault: '0xVault',
  stakeTag: '',
  providerDetail: { name: 'Native', logoURI: '' },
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
const cancel: IEarnCancelWithdrawalActionIcon = {
  type: EStakingActionType.CancelWithdrawal,
  text: { text: 'Cancel' },
  disabled: false,
};
const claim: IEarnClaimActionIcon = {
  type: EClaimType.Claim,
  text: { text: 'Claim' },
  disabled: false,
};
const position = {
  accountId: 'account-1',
  networkId,
  provider: 'native',
  vault: '0xVault',
};
const key = getWithdrawSendKey(position);
const send = { accountId: 'account-1', networkId, uuids: ['u1'] };

afterEach(() => {
  const blocked = withdrawSendRegistry.findBlocked(key);
  if (blocked) withdrawSendRegistry.settle(key, blocked.attemptId);
});

// FUNDS-CR-HELD-CANCEL: the row's notice reads the hold its Cancel greys on
describe('a direct Cancel withdrawal', () => {
  it("names the position its Cancel answers to, as EarnActionIcon's hold reads it", () => {
    expect(
      getDirectCancelWithdrawalPosition({
        actionIcon: cancel,
        protocolInfo: nativeInfo,
      }),
    ).toEqual(position);
  });

  it('falls back to the token info for the provider and the network', () => {
    expect(
      getDirectCancelWithdrawalPosition({
        actionIcon: cancel,
        protocolInfo: { ...nativeInfo, provider: '', networkId: '', vault: '' },
        tokenInfo: {
          provider: 'spark',
          networkId: 'evm--8453',
        } as IEarnTokenInfo,
      }),
    ).toEqual({
      accountId: 'account-1',
      networkId: 'evm--8453',
      provider: 'spark',
      vault: '',
    });
  });

  it('has none for a Cancel that opens the request picker, another button or no earn account', () => {
    expect(
      getDirectCancelWithdrawalPosition({
        actionIcon: cancel,
        protocolInfo: { ...nativeInfo, provider: 'etherfi' },
      }),
    ).toBeUndefined();
    expect(
      getDirectCancelWithdrawalPosition({
        actionIcon: claim,
        protocolInfo: nativeInfo,
      }),
    ).toBeUndefined();
    expect(
      getDirectCancelWithdrawalPosition({
        actionIcon: cancel,
        protocolInfo: { ...nativeInfo, earnAccount: undefined },
      }),
    ).toBeUndefined();
  });

  it("finds a row's Cancel among its buttons", () => {
    expect(
      findDirectCancelWithdrawalPosition({
        buttons: [claim, cancel],
        protocolInfo: nativeInfo,
      }),
    ).toEqual(position);
    expect(
      findDirectCancelWithdrawalPosition({
        buttons: [claim],
        protocolInfo: nativeInfo,
      }),
    ).toBeUndefined();
    expect(
      findDirectCancelWithdrawalPosition({ protocolInfo: nativeInfo }),
    ).toBeUndefined();
  });
});

describe('HeldCancelWithdrawalNotice', () => {
  it('shows only while a withdrawal of the position holds its Cancel, and rechecks it', async () => {
    mockResolveFact.mockResolvedValue({ status: 'unknown' });
    const onRecheck = jest.fn();
    render(
      <HeldCancelWithdrawalNotice position={position} onRecheck={onRecheck} />,
    );
    expect(screen.queryByTestId('withdraw-unknown')).toBeNull();

    act(() => withdrawSendRegistry.block(key, 'a1', send));
    await act(async () => {
      fireEvent.click(screen.getByTestId('withdraw-unknown'));
    });
    expect(onRecheck).toHaveBeenCalledTimes(1);
    expect(mockResolveFact).toHaveBeenCalledWith({
      uuid: 'u1',
      accountId: 'account-1',
      networkId,
    });

    act(() => {
      withdrawSendRegistry.settle(key, 'a1');
    });
    expect(screen.queryByTestId('withdraw-unknown')).toBeNull();
  });

  it("leaves another position's hold to that position", () => {
    act(() => withdrawSendRegistry.block(key, 'a1', send));
    render(
      <HeldCancelWithdrawalNotice
        position={{ ...position, accountId: 'account-2' }}
      />,
    );
    expect(screen.queryByTestId('withdraw-unknown')).toBeNull();
  });
});
