/** @jest-environment jsdom */

import { Suspense, startTransition, useState } from 'react';

import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
} from '@testing-library/react';

import { useEarnActionGuard } from './useEarnActionGuard';

import type { IEarnActionGuard, IEarnFooterAction } from './useEarnActionGuard';

describe('Earn action guard', () => {
  const onPress = jest.fn();
  const action: IEarnFooterAction = { text: 'Continue', onPress };

  beforeEach(() => jest.clearAllMocks());

  it('keeps an unguarded action synchronous', () => {
    const { result } = renderHook(() =>
      useEarnActionGuard({ action, identity: 'account-a' }),
    );
    act(() => result.current.onPress());
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('does not continue after the action identity changes and changes back', async () => {
    let finish: (result: boolean) => void = () => undefined;
    const guard: IEarnActionGuard = {
      loading: false,
      blocked: false,
      verifyBeforeAction: () =>
        new Promise<boolean>((resolve) => {
          finish = resolve;
        }),
    };
    const { result, rerender } = renderHook(
      ({ identity }) => useEarnActionGuard({ action, guard, identity }),
      { initialProps: { identity: 'account-a' } },
    );

    act(() => result.current.onPress());
    rerender({ identity: 'account-b' });
    rerender({ identity: 'account-a' });
    await act(async () => finish(true));
    expect(onPress).not.toHaveBeenCalled();
  });

  it('continues verification when another identity render is abandoned', async () => {
    let finish: (result: boolean) => void = () => undefined;
    let suspendedRenders = 0;
    const suspended = new Promise<never>(() => undefined);
    const guard: IEarnActionGuard = {
      loading: false,
      blocked: false,
      verifyBeforeAction: () =>
        new Promise<boolean>((resolve) => {
          finish = resolve;
        }),
    };

    function Form({ identity }: { identity: string }) {
      const guarded = useEarnActionGuard({ action, guard, identity });
      if (identity === 'account-b') {
        suspendedRenders += 1;
        throw suspended;
      }
      return (
        <button type="button" onClick={guarded.onPress}>
          Continue
        </button>
      );
    }

    function App() {
      const [identity, setIdentity] = useState('account-a');
      return (
        <>
          <button
            type="button"
            onClick={() => startTransition(() => setIdentity('account-b'))}
          >
            Start transition
          </button>
          <button type="button" onClick={() => setIdentity('account-a')}>
            Abandon transition
          </button>
          <Suspense fallback={<span>Loading</span>}>
            <Form identity={identity} />
          </Suspense>
        </>
      );
    }

    render(<App />);
    fireEvent.click(screen.getByText('Continue'));
    fireEvent.click(screen.getByText('Start transition'));
    expect(suspendedRenders).toBeGreaterThan(0);
    expect(screen.getByText('Continue')).toBeTruthy();
    fireEvent.click(screen.getByText('Abandon transition'));
    await act(async () => finish(true));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('uses the committed disabled state while a same-identity render is abandoned', async () => {
    let finish: (result: boolean) => void = () => undefined;
    let suspendedRenders = 0;
    const suspended = new Promise<never>(() => undefined);
    const guard: IEarnActionGuard = {
      loading: false,
      blocked: false,
      verifyBeforeAction: jest.fn(
        () =>
          new Promise<boolean>((resolve) => {
            finish = resolve;
          }),
      ),
    };

    function Form({
      disabled,
      suspend,
    }: {
      disabled: boolean;
      suspend: boolean;
    }) {
      const guarded = useEarnActionGuard({
        action: { ...action, disabled },
        guard,
        identity: 'account-a',
      });
      if (suspend) {
        suspendedRenders += 1;
        throw suspended;
      }
      return (
        <button
          type="button"
          disabled={guarded.disabled}
          onClick={guarded.onPress}
        >
          Continue
        </button>
      );
    }

    function App() {
      const [view, setView] = useState({ disabled: false, suspend: false });
      return (
        <>
          <button
            type="button"
            onClick={() => setView({ disabled: true, suspend: false })}
          >
            Disable
          </button>
          <button
            type="button"
            onClick={() =>
              startTransition(() => setView({ disabled: false, suspend: true }))
            }
          >
            Start transition
          </button>
          <button
            type="button"
            onClick={() => setView({ disabled: true, suspend: false })}
          >
            Abandon transition
          </button>
          <Suspense fallback={<span>Loading</span>}>
            <Form {...view} />
          </Suspense>
        </>
      );
    }

    render(<App />);
    fireEvent.click(screen.getByText('Continue'));
    expect(guard.verifyBeforeAction).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText('Disable'));
    expect(screen.getByRole('button', { name: 'Continue' })).toHaveProperty(
      'disabled',
      true,
    );
    fireEvent.click(screen.getByText('Start transition'));
    expect(suspendedRenders).toBeGreaterThan(0);
    await act(async () => finish(true));
    expect(onPress).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Abandon transition'));
    expect(screen.getByRole('button', { name: 'Continue' })).toHaveProperty(
      'disabled',
      true,
    );
  });

  it('continues only when the guard succeeds for the current action', async () => {
    const guard: IEarnActionGuard = {
      loading: false,
      blocked: false,
      verifyBeforeAction: jest.fn().mockResolvedValue(true),
    };
    const { result } = renderHook(() =>
      useEarnActionGuard({ action, guard, identity: 'account-a' }),
    );
    await act(async () => result.current.onPress());
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('does not continue when verification fails', async () => {
    const guard: IEarnActionGuard = {
      loading: false,
      blocked: true,
      verifyBeforeAction: jest.fn().mockResolvedValue(false),
    };
    const { result } = renderHook(() =>
      useEarnActionGuard({ action, guard, identity: 'account-a' }),
    );
    await act(async () => result.current.onPress());
    expect(onPress).not.toHaveBeenCalled();
    expect(result.current.disabled).toBe(true);
  });

  it('does not continue if the synchronous guard becomes blocked while verification is pending', async () => {
    let finish: (result: boolean) => void = () => undefined;
    let allowed = true;
    const guard: IEarnActionGuard = {
      loading: false,
      blocked: false,
      verifyBeforeAction: () =>
        new Promise<boolean>((resolve) => {
          finish = resolve;
        }),
      isActionAllowed: () => allowed,
    };
    const { result } = renderHook(() =>
      useEarnActionGuard({ action, guard, identity: 'account-a' }),
    );

    act(() => result.current.onPress());
    allowed = false;
    await act(async () => finish(true));

    expect(onPress).not.toHaveBeenCalled();
  });

  it('runs the latest handler when the form re-renders it during verification', async () => {
    let finish: (result: boolean) => void = () => undefined;
    const verify = () =>
      new Promise<boolean>((resolve) => {
        finish = resolve;
      });
    const first = jest.fn();
    const latest = jest.fn();
    const { result, rerender } = renderHook(
      ({ press, verifyBeforeAction }) =>
        useEarnActionGuard({
          action: { text: 'Continue', onPress: press },
          guard: { loading: false, blocked: false, verifyBeforeAction },
          identity: 'account-a',
        }),
      { initialProps: { press: first, verifyBeforeAction: verify } },
    );
    act(() => result.current.onPress());
    // A refresh hands the form new closures, its guard's among them
    rerender({ press: latest, verifyBeforeAction: async () => true });
    await act(async () => finish(true));
    expect(first).not.toHaveBeenCalled();
    expect(latest).toHaveBeenCalledTimes(1);
  });

  it('takes a press made once the guard turns valid from checking', async () => {
    let status: 'checking' | 'clear' = 'checking';
    const guardFor = (): IEarnActionGuard => ({
      loading: status === 'checking',
      blocked: status !== 'clear',
      verifyBeforeAction: async () => {
        status = 'checking';
        await Promise.resolve();
        status = 'clear';
        return true;
      },
      isActionAllowed: () => status === 'clear',
    });
    const { result, rerender } = renderHook(
      ({ guard }) =>
        useEarnActionGuard({ action, guard, identity: 'account-a' }),
      { initialProps: { guard: guardFor() } },
    );
    expect(result.current.disabled).toBe(true);
    status = 'clear';
    rerender({ guard: guardFor() });
    expect(result.current.disabled).toBe(false);
    await act(async () => {
      result.current.onPress();
      rerender({ guard: guardFor() });
    });
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('does not continue after the form unmounts', async () => {
    let finish: (result: boolean) => void = () => undefined;
    const guard: IEarnActionGuard = {
      loading: false,
      blocked: false,
      verifyBeforeAction: () =>
        new Promise<boolean>((resolve) => {
          finish = resolve;
        }),
    };
    const { result, unmount } = renderHook(() =>
      useEarnActionGuard({ action, guard, identity: 'account-a' }),
    );
    act(() => result.current.onPress());
    unmount();
    await act(async () => finish(true));
    expect(onPress).not.toHaveBeenCalled();
  });

  it('does not continue when the form becomes disabled while verifying', async () => {
    let finish: (result: boolean) => void = () => undefined;
    const guard: IEarnActionGuard = {
      loading: false,
      blocked: false,
      verifyBeforeAction: () =>
        new Promise<boolean>((resolve) => {
          finish = resolve;
        }),
    };
    const { result, rerender } = renderHook(
      ({ disabled }) =>
        useEarnActionGuard({
          action: { ...action, disabled },
          guard,
          identity: 'account-a',
        }),
      { initialProps: { disabled: false } },
    );
    act(() => result.current.onPress());
    rerender({ disabled: true });
    await act(async () => finish(true));
    expect(onPress).not.toHaveBeenCalled();
  });

  it('preserves the existing footer override before the guard', () => {
    const override = { text: 'Retry', onPress: jest.fn() };
    const guard: IEarnActionGuard = {
      loading: true,
      blocked: true,
      verifyBeforeAction: jest.fn().mockResolvedValue(false),
    };
    const { result } = renderHook(() =>
      useEarnActionGuard({ action, override, guard, identity: 'account-a' }),
    );
    act(() => result.current.onPress());
    expect(override.onPress).toHaveBeenCalledTimes(1);
    expect(guard.verifyBeforeAction).not.toHaveBeenCalled();
    expect(result.current.disabled).toBeUndefined();
  });

  it('uses the guard action while a prerequisite needs user action', () => {
    const resolvePrerequisite = jest.fn();
    const guard: IEarnActionGuard = {
      action: { text: 'Resolve', onPress: resolvePrerequisite },
      loading: false,
      blocked: true,
      verifyBeforeAction: jest.fn().mockResolvedValue(false),
    };
    const { result } = renderHook(() =>
      useEarnActionGuard({ action, guard, identity: 'account-a' }),
    );
    expect(result.current.text).toBe('Resolve');
    act(() => result.current.onPress());
    expect(resolvePrerequisite).toHaveBeenCalledTimes(1);
    expect(onPress).not.toHaveBeenCalled();
  });

  // QA 050: the button went grey under a spinner and back with every digit
  describe('while the amount on screen is being checked', () => {
    type IProps = {
      identity: string;
      isChecking: boolean;
      disabled?: boolean;
      loading?: boolean;
    };
    const renderForm = (initialProps: IProps) =>
      renderHook(
        ({ identity, isChecking, disabled, loading }: IProps) =>
          useEarnActionGuard({
            action: { text: 'Withdraw', onPress, disabled, loading },
            identity,
            isChecking,
          }),
        { initialProps },
      );

    it('keeps the look the button had when the form last settled', () => {
      const { result, rerender } = renderForm({
        identity: '1',
        isChecking: false,
      });
      expect(result.current.disabled).toBeFalsy();
      rerender({
        identity: '12',
        isChecking: true,
        disabled: true,
        loading: true,
      });
      expect(result.current.disabled).toBe(false);
      expect(result.current.loading).toBe(false);
      rerender({ identity: '12', isChecking: false });
      expect(result.current.disabled).toBeFalsy();
    });

    it('stays off through the first check after an empty box', () => {
      const { result, rerender } = renderForm({
        identity: '',
        isChecking: false,
        disabled: true,
      });
      rerender({ identity: '1', isChecking: true, disabled: true });
      expect(result.current.disabled).toBe(true);
      act(() => result.current.onPress());
      rerender({ identity: '1', isChecking: false });
      expect(onPress).not.toHaveBeenCalled();
      expect(result.current.disabled).toBeFalsy();
    });

    it('takes a press, shows its spinner, and goes once the answers pass', () => {
      const { result, rerender } = renderForm({
        identity: '1',
        isChecking: false,
      });
      rerender({ identity: '12', isChecking: true, disabled: true });
      act(() => result.current.onPress());
      expect(onPress).not.toHaveBeenCalled();
      expect(result.current.loading).toBe(true);
      rerender({ identity: '12', isChecking: false });
      expect(onPress).toHaveBeenCalledTimes(1);
      expect(result.current.loading).toBeFalsy();
    });

    it('lets the press go when the answers fail', () => {
      const { result, rerender } = renderForm({
        identity: '1',
        isChecking: false,
      });
      rerender({ identity: '12', isChecking: true, disabled: true });
      act(() => result.current.onPress());
      rerender({ identity: '12', isChecking: false, disabled: true });
      expect(onPress).not.toHaveBeenCalled();
      expect(result.current.disabled).toBe(true);
    });

    it('drops the press when the amount changes before the answers land', () => {
      const { result, rerender } = renderForm({
        identity: '1',
        isChecking: false,
      });
      rerender({ identity: '12', isChecking: true, disabled: true });
      act(() => result.current.onPress());
      rerender({ identity: '123', isChecking: true, disabled: true });
      expect(result.current.loading).toBe(false);
      rerender({ identity: '123', isChecking: false });
      expect(onPress).not.toHaveBeenCalled();
    });

    it('sends the waiting press through the guard, as a press made then', async () => {
      const verifyBeforeAction = jest.fn(() => Promise.resolve(true));
      const guard: IEarnActionGuard = {
        loading: false,
        blocked: false,
        verifyBeforeAction,
      };
      const { result, rerender } = renderHook(
        ({
          isChecking,
          disabled,
        }: {
          isChecking: boolean;
          disabled?: boolean;
        }) =>
          useEarnActionGuard({
            action: { text: 'Withdraw', onPress, disabled },
            guard,
            identity: '12',
            isChecking,
          }),
        {
          initialProps: { isChecking: false } as {
            isChecking: boolean;
            disabled?: boolean;
          },
        },
      );
      rerender({ isChecking: true, disabled: true });
      act(() => result.current.onPress());
      expect(verifyBeforeAction).not.toHaveBeenCalled();
      await act(async () => rerender({ isChecking: false }));
      expect(verifyBeforeAction).toHaveBeenCalledTimes(1);
      expect(onPress).toHaveBeenCalledTimes(1);
    });

    it('never holds the spinner of what ran before (an approval, a send)', () => {
      const { result, rerender } = renderForm({
        identity: '1',
        isChecking: false,
      });
      // An approval runs: the real look
      rerender({ identity: '1', isChecking: false, loading: true });
      expect(result.current.loading).toBe(true);
      // It ends while a new amount is checked: the look before it, no spinner
      rerender({
        identity: '1.5',
        isChecking: true,
        disabled: true,
        loading: true,
      });
      expect(result.current.loading).toBe(false);
      expect(result.current.disabled).toBe(false);
    });

    it('holds nothing while an override has the button', () => {
      const override: IEarnFooterAction = {
        text: 'Connect',
        onPress: jest.fn(),
        disabled: true,
      };
      const { result } = renderHook(() =>
        useEarnActionGuard({
          action,
          override,
          identity: '1',
          isChecking: true,
        }),
      );
      expect(result.current).toBe(override);
    });
  });
});
