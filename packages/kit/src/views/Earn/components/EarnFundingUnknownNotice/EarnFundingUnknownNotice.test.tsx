/** @jest-environment jsdom */
/* eslint-disable import/first */

const mockDialogShow = jest.fn<void, [unknown]>();
const mockToastError = jest.fn<void, [unknown]>();
const mockCandidate = jest.fn<
  Promise<{ attemptId: string } | undefined>,
  [string]
>();
const mockAbandon = jest.fn<
  Promise<{ applied: boolean; funding: unknown }>,
  [string, string]
>();
const mockSendLive = jest.fn<Promise<boolean>, [string]>();

type IMockDialog = {
  title?: string;
  description?: string;
  onConfirmText?: string;
  onConfirm?: () => Promise<void>;
  onClose?: () => void;
};

jest.mock('@onekeyhq/components', () => ({
  Toast: { error: (params: unknown) => mockToastError(params) },
  Dialog: { show: (params: unknown) => mockDialogShow(params) },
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
jest.mock('../../pages/EarnRouter/earnFundingRegistry', () => ({
  getEarnFundingAbandonCandidate: (scope: string) => mockCandidate(scope),
  abandonEarnFunding: (scope: string, attemptId: string) =>
    mockAbandon(scope, attemptId),
  isEarnFundingSendLive: (scope: string) => mockSendLive(scope),
}));

import { EarnFundingUnknownNotice, useEarnFundingUnknownRecovery } from '.';

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';

function Harness({
  scope,
  recheck,
  isSendLive,
  capture,
  testID,
}: {
  scope: string | undefined;
  recheck: () => Promise<unknown>;
  isSendLive?: (scope: string) => Promise<boolean>;
  capture?: () => () => boolean;
  testID?: string;
}) {
  const recovery = useEarnFundingUnknownRecovery({
    scope,
    recheck,
    isSendLive,
    capture,
  });
  return scope ? (
    <EarnFundingUnknownNotice
      testID={testID}
      onRecheck={() => {
        void recovery.recheck();
      }}
      isRechecking={recovery.isRechecking}
      canDismiss={recovery.canDismiss}
      onDismiss={recovery.dismiss}
      isDismissing={recovery.isDismissing}
    />
  ) : null;
}

const SCOPE = 'earn-funding-scope';
const shownDialog = (index = 0) =>
  mockDialogShow.mock.calls[index][0] as IMockDialog;
const RECHECK = 'earn-funding-unknown-recheck';
const DISMISS = 'earn-funding-unknown-dismiss';

async function pressRecheck() {
  await act(async () => {
    fireEvent.click(screen.getByTestId(RECHECK));
  });
}

beforeEach(() => {
  jest.resetAllMocks();
  mockSendLive.mockResolvedValue(false);
});

it('states the reason and offers Recheck before any Dismiss', () => {
  render(<Harness scope={SCOPE} recheck={jest.fn(async () => undefined)} />);
  expect(screen.getByTestId('earn-funding-unknown').textContent).toContain(
    ETranslations.privacy_error_broadcast_unknown__msg,
  );
  expect(screen.getByTestId(RECHECK).textContent).toBe(
    ETranslations.global_refresh,
  );
  expect(screen.queryByTestId(DISMISS)).toBeNull();
  // Nothing is read until the user rechecks here
  expect(mockCandidate).not.toHaveBeenCalled();
});

it('offers Dismiss once a recheck here leaves the record unknown, and abandons that attempt after one confirmation', async () => {
  const recheck = jest.fn(async () => undefined);
  mockCandidate.mockResolvedValue({ attemptId: 'attempt-1' });
  mockAbandon.mockResolvedValue({ applied: true, funding: null });
  render(<Harness scope={SCOPE} recheck={recheck} />);
  await pressRecheck();
  expect(recheck).toHaveBeenCalledTimes(1);
  expect(mockCandidate).toHaveBeenCalledWith(SCOPE);
  const dismiss = await screen.findByTestId(DISMISS);
  expect(dismiss.textContent).toBe(ETranslations.explore_dismiss);

  fireEvent.click(dismiss);
  fireEvent.click(dismiss);
  expect(mockDialogShow).toHaveBeenCalledTimes(1);
  const dialog = shownDialog();
  expect(dialog).toEqual(
    expect.objectContaining({
      title: ETranslations.explore_dismiss,
      description: ETranslations.privacy_error_broadcast_unknown__msg,
      onConfirmText: ETranslations.explore_dismiss,
    }),
  );
  expect(mockAbandon).not.toHaveBeenCalled();
  await act(async () => {
    await dialog.onConfirm?.();
  });
  expect(mockAbandon).toHaveBeenCalledWith(SCOPE, 'attempt-1');
  expect(screen.queryByTestId(DISMISS)).toBeNull();
  act(() => dialog.onClose?.());
});

it.each([
  ['an external send that crashed before reporting a hash', {}, true],
  [
    'an external send with a reported hash',
    { externalAcceptedTxId: '0xreported' },
    false,
  ],
  ['a submitted send', { status: 'submitted', txId: '0xsent' }, false],
] as const)(
  'offers Dismiss after a recheck only when the background allows it: %s',
  async (_label, record, canDismiss) => {
    // The background's rule: only an unknown send without a checkable hash
    const stored = { status: 'unknown', ...record };
    mockCandidate.mockImplementation(async () =>
      stored.status === 'unknown' && !('externalAcceptedTxId' in stored)
        ? { attemptId: 'attempt-1' }
        : undefined,
    );
    render(<Harness scope={SCOPE} recheck={jest.fn(async () => undefined)} />);
    await pressRecheck();
    await waitFor(() =>
      expect(screen.getByTestId(RECHECK).getAttribute('data-loading')).toBe(
        'false',
      ),
    );
    expect(Boolean(screen.queryByTestId(DISMISS))).toBe(canDismiss);
    // Recheck stays available either way
    expect(screen.getByTestId(RECHECK)).not.toHaveProperty('disabled', true);
  },
);

it.each(['funding registry', 'surface'] as const)(
  'does not offer Dismiss while the send is live according to the %s',
  async (source) => {
    mockCandidate.mockResolvedValue({ attemptId: 'attempt-1' });
    const isSendLive = jest.fn(async () => source === 'surface');
    mockSendLive.mockResolvedValue(source === 'funding registry');
    render(
      <Harness
        scope={SCOPE}
        recheck={jest.fn(async () => undefined)}
        isSendLive={isSendLive}
      />,
    );
    await pressRecheck();
    await waitFor(() => expect(mockSendLive).toHaveBeenCalledWith(SCOPE));
    await waitFor(() =>
      expect(screen.getByTestId(RECHECK).getAttribute('data-loading')).toBe(
        'false',
      ),
    );
    expect(screen.queryByTestId(DISMISS)).toBeNull();
  },
);

it('keeps the claim when a send starts between the recheck and the confirmation', async () => {
  mockCandidate.mockResolvedValue({ attemptId: 'attempt-1' });
  render(<Harness scope={SCOPE} recheck={jest.fn(async () => undefined)} />);
  await pressRecheck();
  fireEvent.click(await screen.findByTestId(DISMISS));
  mockSendLive.mockResolvedValue(true);
  await act(async () => {
    await shownDialog().onConfirm?.();
  });
  expect(mockAbandon).not.toHaveBeenCalled();
  expect(screen.queryByTestId(DISMISS)).toBeNull();
});

it('says the dismiss failed and keeps Recheck when it cannot be written', async () => {
  mockCandidate.mockResolvedValue({ attemptId: 'attempt-1' });
  mockAbandon.mockRejectedValue(new Error('storage unavailable'));
  render(<Harness scope={SCOPE} recheck={jest.fn(async () => undefined)} />);
  await pressRecheck();
  fireEvent.click(await screen.findByTestId(DISMISS));
  await act(async () => {
    await shownDialog().onConfirm?.();
  });
  expect(mockToastError).toHaveBeenCalledWith({
    title: ETranslations.global_failed,
  });
  expect(screen.getByTestId(RECHECK)).toBeTruthy();
});

it('says the recheck failed without offering Dismiss', async () => {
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
  expect(mockCandidate).not.toHaveBeenCalled();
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
  mockCandidate.mockResolvedValue({ attemptId: 'attempt-1' });
  render(<Harness scope={SCOPE} recheck={recheck} />);
  await pressRecheck();
  await pressRecheck();
  expect(recheck).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId(RECHECK).getAttribute('data-loading')).toBe('true');
  await act(async () => {
    finish?.();
  });
  expect(await screen.findByTestId(DISMISS)).toBeTruthy();
});

it('forgets an offer read for another record or surface', async () => {
  mockCandidate.mockResolvedValue({ attemptId: 'attempt-1' });
  let isSurfaceCurrent = true;
  const capture = () => () => isSurfaceCurrent;
  const recheck = jest.fn(async () => undefined);
  const view = render(
    <Harness scope={SCOPE} recheck={recheck} capture={capture} />,
  );
  await pressRecheck();
  expect(await screen.findByTestId(DISMISS)).toBeTruthy();
  view.rerender(<Harness scope={undefined} recheck={recheck} />);
  view.rerender(<Harness scope={SCOPE} recheck={recheck} capture={capture} />);
  expect(screen.queryByTestId(DISMISS)).toBeNull();

  // The surface moved on while the recheck ran
  let finish: (() => void) | undefined;
  recheck.mockImplementationOnce(
    () =>
      new Promise<undefined>((resolve) => {
        finish = () => resolve(undefined);
      }),
  );
  await pressRecheck();
  isSurfaceCurrent = false;
  await act(async () => {
    finish?.();
  });
  expect(screen.queryByTestId(DISMISS)).toBeNull();
  // The line itself is not left loading
  expect(screen.getByTestId(RECHECK).getAttribute('data-loading')).toBe(
    'false',
  );
});

it('names its buttons after the surface', () => {
  render(
    <Harness
      scope={SCOPE}
      testID="loan-blocked"
      recheck={jest.fn(async () => undefined)}
    />,
  );
  expect(screen.getByTestId('loan-blocked')).toBeTruthy();
  expect(screen.getByTestId('loan-blocked-recheck')).toBeTruthy();
});
