/** @jest-environment jsdom */
/* eslint-disable import/first */

const mockDialogShow = jest.fn<void, [{ onConfirm: () => Promise<void> }]>();
const mockToastError = jest.fn<void, [unknown]>();

jest.mock('@onekeyhq/components', () => ({
  Toast: { error: (params: unknown) => mockToastError(params) },
  Dialog: {
    show: (params: { onConfirm: () => Promise<void> }) =>
      mockDialogShow(params),
  },
  YStack: ({
    children,
    testID,
  }: {
    children?: import('react').ReactNode;
    testID?: string;
  }) => <div data-testid={testID}>{children}</div>,
  XStack: ({ children }: { children?: import('react').ReactNode }) => (
    <div>{children}</div>
  ),
  SizableText: ({ children }: { children?: import('react').ReactNode }) => (
    <span>{children}</span>
  ),
  Button: ({
    children,
    onPress,
    testID,
    disabled,
    loading,
  }: {
    children?: import('react').ReactNode;
    onPress?: () => void;
    testID?: string;
    disabled?: boolean;
    loading?: boolean;
  }) => (
    <button
      type="button"
      data-testid={testID}
      data-loading={loading ? 'true' : 'false'}
      disabled={disabled}
      onClick={onPress}
    >
      {children}
    </button>
  ),
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

import {
  EarnFundingUnknownNotice,
  useEarnFundingUnknownRecovery,
  useEarnUnknownSendRecovery,
} from '.';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';

function Harness({
  scope,
  recheck,
  testID,
}: {
  scope: string;
  recheck: () => Promise<unknown>;
  testID?: string;
}) {
  const recovery = useEarnFundingUnknownRecovery({ scope, recheck });
  return (
    <EarnFundingUnknownNotice
      testID={testID}
      onRecheck={() => {
        void recovery.recheck();
      }}
      isRechecking={recovery.isRechecking}
    />
  );
}

const SCOPE = 'earn-funding-scope';
const RECHECK = 'earn-funding-unknown-recheck';
const DISMISS = 'earn-funding-unknown-dismiss';

async function pressRecheck() {
  await act(async () => {
    fireEvent.click(screen.getByTestId(RECHECK));
  });
}

beforeEach(() => {
  jest.clearAllMocks();
});

it('states why the funding send is blocked and leaves Recheck available without Dismiss', async () => {
  const recheck = jest.fn(async () => undefined);
  render(<Harness scope={SCOPE} recheck={recheck} />);
  expect(screen.getByTestId('earn-funding-unknown').textContent).toContain(
    ETranslations.privacy_error_broadcast_unknown__msg,
  );
  expect(screen.getByTestId(RECHECK).textContent).toBe(
    ETranslations.global_refresh,
  );
  expect(screen.queryByTestId(DISMISS)).toBeNull();

  await pressRecheck();
  expect(screen.queryByTestId(DISMISS)).toBeNull();
  expect(screen.getByTestId<HTMLButtonElement>(RECHECK).disabled).toBe(false);
  await pressRecheck();
  expect(recheck).toHaveBeenCalledTimes(2);
});

it('reports a failed recheck and keeps Recheck available without Dismiss', async () => {
  render(
    <Harness
      scope={SCOPE}
      recheck={jest.fn(async () => {
        throw new OneKeyLocalError('offline');
      })}
    />,
  );
  await pressRecheck();
  expect(mockToastError).toHaveBeenCalledWith({
    title: ETranslations.global_failed,
  });
  expect(screen.getByTestId<HTMLButtonElement>(RECHECK).disabled).toBe(false);
  expect(screen.queryByTestId(DISMISS)).toBeNull();
});

it('runs one recheck at a time', async () => {
  let finish: (() => void) | undefined;
  const recheck = jest.fn(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  render(<Harness scope={SCOPE} recheck={recheck} />);
  await pressRecheck();
  await pressRecheck();
  expect(recheck).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId(RECHECK).getAttribute('data-loading')).toBe('true');
  await act(async () => {
    finish?.();
  });
  expect(screen.getByTestId(RECHECK).getAttribute('data-loading')).toBe(
    'false',
  );
  expect(screen.queryByTestId(DISMISS)).toBeNull();
});

it("does not clear another scope's in-flight recheck when the previous recheck finishes", async () => {
  let finishPrevious: (() => void) | undefined;
  let finishCurrent: (() => void) | undefined;
  const previous = () =>
    new Promise<void>((resolve) => {
      finishPrevious = resolve;
    });
  const current = () =>
    new Promise<void>((resolve) => {
      finishCurrent = resolve;
    });
  const view = render(<Harness scope={SCOPE} recheck={previous} />);
  await pressRecheck();

  view.rerender(<Harness scope="other-funding-scope" recheck={current} />);
  await pressRecheck();
  await act(async () => {
    finishPrevious?.();
  });
  expect(screen.getByTestId(RECHECK).getAttribute('data-loading')).toBe('true');

  await act(async () => {
    finishCurrent?.();
  });
  expect(screen.getByTestId(RECHECK).getAttribute('data-loading')).toBe(
    'false',
  );
});

it('uses the supplied test ID for the notice and Recheck button', () => {
  render(
    <Harness
      scope={SCOPE}
      testID="loan-blocked"
      recheck={async () => undefined}
    />,
  );
  expect(screen.getByTestId('loan-blocked')).toBeTruthy();
  expect(screen.getByTestId('loan-blocked-recheck')).toBeTruthy();
});

it('confirms Dismiss once when a caller explicitly enables the action', async () => {
  const dismiss = jest.fn(async () => undefined);
  render(
    <EarnFundingUnknownNotice
      canDismiss
      onDismiss={dismiss}
      onRecheck={jest.fn()}
    />,
  );
  fireEvent.click(screen.getByTestId(DISMISS));
  fireEvent.click(screen.getByTestId(DISMISS));
  expect(mockDialogShow).toHaveBeenCalledTimes(1);
  expect(dismiss).not.toHaveBeenCalled();
  await act(async () => {
    await mockDialogShow.mock.calls[0][0].onConfirm();
  });
  expect(dismiss).toHaveBeenCalledTimes(1);
});

it('records workflowDiagnostic warnings when recheck or dismiss fails', async () => {
  const spy = jest.spyOn(defaultLogger.staking.page, 'workflowDiagnostic');
  const recheckError = new OneKeyLocalError('rpc offline');
  const dismissError = new OneKeyLocalError('db write failed');
  let failRecheck = true;
  const candidate = { attemptId: 'attempt-1' };

  function DismissHarness() {
    const recovery = useEarnUnknownSendRecovery({
      scope: SCOPE,
      recheck: async () => {
        if (failRecheck) {
          throw recheckError;
        }
      },
      readCandidate: async () => candidate,
      isSendLive: async () => false,
      abandon: async () => {
        throw dismissError;
      },
    });
    return (
      <EarnFundingUnknownNotice
        onRecheck={() => {
          void recovery.recheck();
        }}
        isRechecking={recovery.isRechecking}
        canDismiss={recovery.canDismiss}
        onDismiss={recovery.dismiss}
      />
    );
  }

  render(<DismissHarness />);
  await pressRecheck();
  expect(spy).toHaveBeenCalledWith(
    { flow: 'funding', step: 'recheckUnknown', reason: 'failed' },
    recheckError,
  );

  failRecheck = false;
  await pressRecheck();
  act(() => {
    fireEvent.click(screen.getByTestId(DISMISS));
  });
  await act(async () => {
    await mockDialogShow.mock.calls[0][0].onConfirm();
  });
  expect(spy).toHaveBeenCalledWith(
    { flow: 'funding', step: 'dismissUnknown', reason: 'failed' },
    dismissError,
  );
  spy.mockRestore();
});
