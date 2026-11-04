/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import {
  SIGN_GUARD_CHECK_LIMIT_MS,
  SIGN_GUARD_WAIT_AFTER_TAP_MS,
  useSignGuardCheckLimit,
  useSignGuardHardwareCancel,
  useSignGuardWait,
} from './signGuardTiming';

jest.mock('@onekeyhq/components', () => ({
  Toast: { error: jest.fn(), warning: jest.fn() },
}));

let mockStageStep: string | undefined;
const mockEmit = jest.fn();
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useDeviceStageAtom: () => [
    mockStageStep ? { step: mockStageStep } : undefined,
  ],
}));
jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  EAppEventBusNames: { DeviceStageCancelRequest: 'DeviceStageCancelRequest' },
  appEventBus: {
    emit: (...args: unknown[]) => {
      mockEmit(...args);
    },
  },
}));

type IWaitProps = Parameters<typeof useSignGuardWait>[0];

const CHECKING: IWaitProps = {
  isEnabled: true,
  isChecking: true,
  riskKey: 'none',
};

describe('useSignGuardWait', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('sends at once when the check has finished', async () => {
    const { result } = renderHook(() =>
      useSignGuardWait({ ...CHECKING, isChecking: false }),
    );
    await expect(result.current()).resolves.toEqual({ isStopped: false });
  });

  it('sends at once on the old page', async () => {
    const { result } = renderHook(() =>
      useSignGuardWait({ ...CHECKING, isEnabled: false }),
    );
    await expect(result.current()).resolves.toEqual({ isStopped: false });
  });

  it('sends when the check ends without a new risk', async () => {
    const { result, rerender } = renderHook(
      (props: IWaitProps) => useSignGuardWait(props),
      { initialProps: CHECKING },
    );
    let outcome: Promise<unknown> | undefined;
    act(() => {
      outcome = result.current();
    });
    rerender({ ...CHECKING, isChecking: false });
    await expect(outcome).resolves.toEqual({ isStopped: false });
  });

  it('stops when a new risk lands while it waits', async () => {
    const { result, rerender } = renderHook(
      (props: IWaitProps) => useSignGuardWait(props),
      { initialProps: CHECKING },
    );
    let outcome: Promise<unknown> | undefined;
    act(() => {
      outcome = result.current();
    });
    // A risk that lands while another check still runs stops it too.
    rerender({ ...CHECKING, riskKey: 'site', findingKind: 'critical' });
    await expect(outcome).resolves.toEqual({
      isStopped: true,
      findingKind: 'critical',
    });
  });

  it('sends once the wait is over, even if the check still runs', async () => {
    const { result } = renderHook(() => useSignGuardWait(CHECKING));
    let outcome: Promise<unknown> | undefined;
    act(() => {
      outcome = result.current();
    });
    act(() => {
      jest.advanceTimersByTime(SIGN_GUARD_WAIT_AFTER_TAP_MS);
    });
    await expect(outcome).resolves.toEqual({ isStopped: false });
  });
});

describe('useSignGuardCheckLimit', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('passes the limit once per request and stays passed when the check runs again', () => {
    const { result, rerender } = renderHook(
      (props: Parameters<typeof useSignGuardCheckLimit>[0]) =>
        useSignGuardCheckLimit(props),
      { initialProps: { isChecking: true, requestKey: 'a' } },
    );
    expect(result.current).toBe(false);
    act(() => {
      jest.advanceTimersByTime(SIGN_GUARD_CHECK_LIMIT_MS);
    });
    expect(result.current).toBe(true);
    rerender({ isChecking: false, requestKey: 'a' });
    rerender({ isChecking: true, requestKey: 'a' });
    expect(result.current).toBe(true);
    // A new request waits afresh.
    rerender({ isChecking: true, requestKey: 'b' });
    expect(result.current).toBe(false);
  });
});

describe('useSignGuardHardwareCancel', () => {
  type ICancelProps = Parameters<typeof useSignGuardHardwareCancel>[0];
  const SIGNING: ICancelProps = {
    isEnabled: true,
    isSigning: true,
    riskKey: 'none',
  };
  const emit = mockEmit;

  beforeEach(() => {
    mockStageStep = 'confirmOnDevice';
    emit.mockClear();
  });

  it('cancels on the device when a finding lands while it asks', () => {
    const { result, rerender } = renderHook(
      (props: ICancelProps) => useSignGuardHardwareCancel(props),
      { initialProps: SIGNING },
    );
    rerender({ ...SIGNING, riskKey: 'phishing', findingKind: 'critical' });
    expect(emit).toHaveBeenCalledWith('DeviceStageCancelRequest', undefined);
    // The cancel names its finding once, for the failure it causes.
    expect(result.current()).toBe('critical');
    expect(result.current()).toBeUndefined();
  });

  it('leaves the device alone when the check ends with nothing found', () => {
    const { result, rerender } = renderHook(
      (props: ICancelProps) => useSignGuardHardwareCancel(props),
      { initialProps: SIGNING },
    );
    rerender({ ...SIGNING, riskKey: 'checked' });
    expect(emit).not.toHaveBeenCalled();
    expect(result.current()).toBeUndefined();
  });

  it('keeps the risk the request went ahead with', () => {
    const { rerender } = renderHook(
      (props: ICancelProps) => useSignGuardHardwareCancel(props),
      {
        initialProps: {
          ...SIGNING,
          riskKey: 'accepted',
          findingKind: 'warning',
        } as ICancelProps,
      },
    );
    rerender({ ...SIGNING, riskKey: 'accepted', findingKind: 'warning' });
    expect(emit).not.toHaveBeenCalled();
  });

  it('waits for the device to ask, and never runs off it or on the old page', () => {
    mockStageStep = undefined;
    const { rerender } = renderHook(
      (props: ICancelProps) => useSignGuardHardwareCancel(props),
      { initialProps: SIGNING },
    );
    rerender({ ...SIGNING, riskKey: 'phishing', findingKind: 'warning' });
    expect(emit).not.toHaveBeenCalled();
    mockStageStep = 'confirmOnDevice';
    rerender({ ...SIGNING, riskKey: 'phishing', findingKind: 'warning' });
    expect(emit).toHaveBeenCalledTimes(1);

    emit.mockClear();
    const oldPage = renderHook(
      (props: ICancelProps) => useSignGuardHardwareCancel(props),
      { initialProps: { ...SIGNING, isEnabled: false } },
    );
    oldPage.rerender({
      ...SIGNING,
      isEnabled: false,
      riskKey: 'phishing',
      findingKind: 'critical',
    });
    expect(emit).not.toHaveBeenCalled();
  });
});
