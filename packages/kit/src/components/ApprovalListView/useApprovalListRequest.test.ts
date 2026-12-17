import { act, renderHook } from '@testing-library/react-native';

import { POLLING_INTERVAL_FOR_APPROVAL } from '@onekeyhq/shared/src/consts/walletConsts';
import type { IEip7702Delegation } from '@onekeyhq/shared/types/approval';

import { usePollPendingDelegations } from './useApprovalListRequest';

const buildDelegation = (isPending: boolean): IEip7702Delegation => ({
  networkId: 'evm--1',
  accountId: "hd-1--m/44'/60'/0'/0/0",
  owner: '0x0000000000000000000000000000000000000001',
  delegateAddress: '0x0000000000000000000000000000000000000002',
  isPending,
});

const advance = async (ms: number) => {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
};

describe('usePollPendingDelegations', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('does not poll a list without pending rows', async () => {
    const refresh = jest.fn().mockResolvedValue(undefined);
    renderHook(() =>
      usePollPendingDelegations({
        delegations: [buildDelegation(false)],
        refresh,
      }),
    );

    await advance(POLLING_INTERVAL_FOR_APPROVAL * 3);

    expect(refresh).not.toHaveBeenCalled();
  });

  it('polls while a row is pending and stops once it settles', async () => {
    const refresh = jest.fn().mockResolvedValue(undefined);
    const { rerender } = renderHook(
      ({ delegations }: { delegations: IEip7702Delegation[] }) =>
        usePollPendingDelegations({ delegations, refresh }),
      { initialProps: { delegations: [buildDelegation(true)] } },
    );

    await advance(POLLING_INTERVAL_FOR_APPROVAL - 1);
    expect(refresh).not.toHaveBeenCalled();

    await advance(1);
    expect(refresh).toHaveBeenCalledTimes(1);

    await advance(POLLING_INTERVAL_FOR_APPROVAL);
    expect(refresh).toHaveBeenCalledTimes(2);

    rerender({ delegations: [] });
    await advance(POLLING_INTERVAL_FOR_APPROVAL * 3);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('keeps polling after a failed refresh', async () => {
    const refresh = jest
      .fn()
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValue(undefined);
    renderHook(() =>
      usePollPendingDelegations({
        delegations: [buildDelegation(true)],
        refresh,
      }),
    );

    await advance(POLLING_INTERVAL_FOR_APPROVAL * 2);

    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('waits for a slow refresh before scheduling the next one', async () => {
    let resolve: (() => void) | undefined;
    const refresh = jest.fn().mockImplementation(
      () =>
        new Promise<void>((done) => {
          resolve = done;
        }),
    );
    renderHook(() =>
      usePollPendingDelegations({
        delegations: [buildDelegation(true)],
        refresh,
      }),
    );

    await advance(POLLING_INTERVAL_FOR_APPROVAL * 3);
    expect(refresh).toHaveBeenCalledTimes(1);

    resolve?.();
    await advance(POLLING_INTERVAL_FOR_APPROVAL);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('does not poll while disabled', async () => {
    const refresh = jest.fn().mockResolvedValue(undefined);
    renderHook(() =>
      usePollPendingDelegations({
        delegations: [buildDelegation(true)],
        enabled: false,
        refresh,
      }),
    );

    await advance(POLLING_INTERVAL_FOR_APPROVAL * 3);

    expect(refresh).not.toHaveBeenCalled();
  });
});
