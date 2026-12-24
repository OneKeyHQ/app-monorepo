/* eslint-disable import/first */
import { act, renderHook } from '@testing-library/react-native';

import type { IPerpsDepositSending } from '@onekeyhq/kit-bg/src/states/jotai/atoms';

let mockSending: IPerpsDepositSending[] = [];
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  usePerpsDepositSendingAtom: () => [mockSending],
}));

import {
  notePerpsDepositPreparing,
  usePerpsDepositInFlight,
} from './usePerpsDepositInFlight';

const ACCOUNT_1 = '0xAaAa000000000000000000000000000000000001';
const ACCOUNT_2 = '0xBbBb000000000000000000000000000000000002';
const TEN_MINUTES = 10 * 60 * 1000;

const watch = (address?: string | null) =>
  renderHook(() => usePerpsDepositInFlight(address)).result;
const prepare = (address: string) => {
  let end!: () => void;
  act(() => {
    end = notePerpsDepositPreparing(address);
  });
  return () => act(() => end());
};

describe('usePerpsDepositInFlight', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockSending = [];
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('knows a deposit that any form of this window is preparing', () => {
    const own = watch(ACCOUNT_1);
    const other = watch(ACCOUNT_2);
    const none = watch(undefined);
    expect(own.current).toBe(false);

    const end = prepare(ACCOUNT_1);
    expect(own.current).toBe(true);
    expect(watch(ACCOUNT_1.toLowerCase()).current).toBe(true);
    expect(other.current).toBe(false);
    expect(none.current).toBe(false);

    end();
    expect(own.current).toBe(false);
  });

  it('knows a deposit that the background is sending for a window that was closed', () => {
    mockSending = [
      {
        id: '1',
        receiverAddress: ACCOUNT_1.toLowerCase(),
        startedAt: Date.now(),
      },
    ];
    expect(watch(ACCOUNT_1).current).toBe(true);
    expect(watch(ACCOUNT_2).current).toBe(false);
  });

  it('gives up after ten minutes on a request that never ends', () => {
    const end = prepare(ACCOUNT_1);
    const own = watch(ACCOUNT_1);
    act(() => jest.advanceTimersByTime(TEN_MINUTES - 1));
    expect(own.current).toBe(true);
    act(() => jest.advanceTimersByTime(1));
    expect(own.current).toBe(false);

    // The next deposit is known again.
    const endNext = prepare(ACCOUNT_1);
    expect(own.current).toBe(true);
    endNext();
    expect(own.current).toBe(false);
    end();
  });

  it('is not kept by a clock that is set back', () => {
    const end = prepare(ACCOUNT_1);
    jest.setSystemTime(Date.now() - 60 * TEN_MINUTES);
    expect(watch(ACCOUNT_1).current).toBe(false);
    end();
  });
});
