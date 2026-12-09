/** @jest-environment jsdom */
import { randomUUID } from 'node:crypto';

import { act, renderHook, waitFor } from '@testing-library/react';

import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';

import { OAuthCancelledError } from './oauthCancelledError';
import { PopupBlockedError } from './popupBlockedError';
import {
  CONFIRMATION_VERSION,
  DELETION_SCOPE,
  DeletionError,
  RETAINED_SCOPE,
  WARNING_CODES,
  createDeletionClient,
} from './protocol';
import { useDeletionFlow } from './useDeletionFlow';

import type { ICompleted, IDeletionClient } from './protocol';
import type { IBusinessAuth, IResultHistory } from './useDeletionFlow';

jest.mock('./protocol', () => ({
  ...jest.requireActual<typeof import('./protocol')>('./protocol'),
  createDeletionClient: jest.fn(),
}));

const token = 'fixture-invitation';
const serverTime = '2030-01-01T00:00:00Z';
const expiresAt = '2030-01-01T00:05:00Z';
const receipt = {
  resultId: 'fixture-operation',
  supportReference: 'CASE-FIXTURE',
};

const historicalReceipt: ICompleted = {
  ...receipt,
  status: 'completed',
  completedAt: serverTime,
  deletedScope: [DELETION_SCOPE],
  retainedScope: [...RETAINED_SCOPE],
};

function createClientFixture(
  status: 'ready' | 'used' = 'ready',
): jest.Mocked<IDeletionClient> {
  return {
    getLinkInfo: jest.fn().mockResolvedValue({
      status,
      allowedProvider: 'google',
      expiresAt,
      serverTime,
      confirmationVersion: CONFIRMATION_VERSION,
      deletionScope: [DELETION_SCOPE],
      retainedScope: RETAINED_SCOPE,
      warningCodes: WARNING_CODES,
      recreationPolicy: 'allowed_new_wallet',
    }),
    sendDeletionOtp: jest.fn().mockResolvedValue({
      challengeId: 'fixture-challenge',
      maskedEmail: 'd***@example.invalid',
      expiresAt,
      serverTime,
      resendAfterSeconds: 0,
    }),
    deleteShare: jest.fn(),
    getResult: jest.fn(),
  };
}

const uuidDescriptor = Object.getOwnPropertyDescriptor(
  globalThis.crypto,
  'randomUUID',
);
beforeAll(() => {
  Object.defineProperty(globalThis.crypto, 'randomUUID', {
    value: randomUUID,
    configurable: true,
  });
});
afterAll(() => {
  if (uuidDescriptor) {
    Object.defineProperty(globalThis.crypto, 'randomUUID', uuidDescriptor);
  } else {
    Reflect.deleteProperty(globalThis.crypto, 'randomUUID');
  }
});

it('requires sign-in again when the delete request rejects expired proof', async () => {
  const client = createClientFixture();
  client.deleteShare.mockRejectedValueOnce(
    new DeletionError({ code: 'AUTH_EXPIRED' }),
  );
  const { result, history } = renderFlow(client);
  await waitFor(() => expect(result.current.screen.step).toBe('identity'));
  await act(async () => result.current.signIn('google'));
  await act(async () => result.current.submit('01234567', [...WARNING_CODES]));

  expect(result.current.screen.step).toBe('identity');
  expect(result.current.error?.code).toBe('AUTH_EXPIRED');
  expect(history.has(token)).toBe(false);
  expect(client.getResult).not.toHaveBeenCalled();
});

it('preserves the server acknowledgement and respects the result cooldown', async () => {
  const client = createClientFixture();
  const authenticate = jest.fn().mockResolvedValue('fixture-proof');
  const business: IBusinessAuth = {
    origin: 'https://prime.example.invalid',
    authenticate,
    transport: jest.fn(),
  };
  const history: IResultHistory = new Map();
  client.deleteShare.mockRejectedValueOnce(
    new DeletionError({
      code: 'OPERATION_IN_PROGRESS',
      supportReference: receipt.supportReference,
    }),
  );
  client.getResult
    .mockRejectedValueOnce(new DeletionError({ code: 'AUTH_EXPIRED' }))
    .mockRejectedValueOnce(
      new DeletionError({ code: 'RATE_LIMITED', retryAfterSeconds: 60 }),
    )
    .mockResolvedValueOnce({
      ...receipt,
      status: 'processing',
      retryAfterSeconds: 0,
    });
  jest.mocked(createDeletionClient).mockReturnValue(client);
  const { result } = renderHook(() =>
    useDeletionFlow(token, business, history),
  );
  await waitFor(() => expect(result.current.screen.step).toBe('identity'));
  act(() => result.current.signIn('google'));
  await waitFor(() => expect(result.current.screen.step).toBe('confirm'));
  act(() => result.current.submit('01234567', [...WARNING_CODES]));
  await waitFor(() => expect(result.current.error?.code).toBe('AUTH_EXPIRED'));
  const original = history.get(token);
  const originalScreen = result.current.screen;
  authenticate.mockRejectedValueOnce(new OAuthCancelledError());
  await act(async () => result.current.reauthenticate());
  expect(result.current.screen).toBe(originalScreen);
  expect(result.current.error).toBeUndefined();
  expect(result.current.busy).toBe(false);
  expect(client.getResult).toHaveBeenCalledTimes(1);
  expect(history.get(token)).toBe(original);

  act(() => result.current.reauthenticate());
  await waitFor(() => expect(result.current.error?.code).toBe('RATE_LIMITED'));

  await act(async () => result.current.reauthenticate());
  expect(authenticate).toHaveBeenCalledTimes(3);
  expect(client.getResult).toHaveBeenCalledTimes(2);
  expect(history.get(token)?.accepted).toEqual(original?.accepted);
  expect(history.get(token)?.proof).toBeUndefined();
  const deadline = history.get(token)?.checkAfter;
  expect(deadline).toBeGreaterThan(globalThis.performance.now());
  const now = jest
    .spyOn(globalThis.performance, 'now')
    .mockReturnValue(result.current.resultCheckAfter);
  try {
    await act(async () => result.current.reauthenticate());
    expect(authenticate).toHaveBeenCalledTimes(4);
    expect(client.getResult).toHaveBeenCalledTimes(3);
    expect(client.deleteShare).toHaveBeenCalledTimes(1);
    expect(history.get(token)?.result).toMatchObject(receipt);
  } finally {
    now.mockRestore();
  }
});

it('blocks the old challenge after the server reports expiry and the resend is limited', async () => {
  const client = createClientFixture();
  const business: IBusinessAuth = {
    origin: 'https://prime.example.invalid',
    authenticate: jest.fn().mockResolvedValue('fixture-proof'),
    transport: jest.fn(),
  };
  const history: IResultHistory = new Map();
  client.deleteShare.mockRejectedValueOnce(
    new DeletionError({ code: 'OTP_EXPIRED' }),
  );
  jest.mocked(createDeletionClient).mockReturnValue(client);
  const { result } = renderHook(() =>
    useDeletionFlow(token, business, history),
  );
  await waitFor(() => expect(result.current.screen.step).toBe('identity'));
  act(() => result.current.signIn('google'));
  await waitFor(() => expect(result.current.screen.step).toBe('confirm'));
  act(() => result.current.submit('01234567', [...WARNING_CODES]));
  await waitFor(() => expect(result.current.error?.code).toBe('OTP_EXPIRED'));

  client.sendDeletionOtp.mockRejectedValueOnce(
    new DeletionError({ code: 'RATE_LIMITED', retryAfterSeconds: 60 }),
  );
  act(() => result.current.sendDeletionOtp());
  await waitFor(() =>
    expect(result.current.error?.code).toBe('OTP_SEND_RATE_LIMITED'),
  );
  await act(async () => result.current.submit('01234567', [...WARNING_CODES]));
  expect(client.deleteShare).toHaveBeenCalledTimes(1);
  expect(result.current.screen.step).toBe('email');
});

it('refreshes OTP expiry on a successful resend using server time, separately from the cooldown', async () => {
  const client = createClientFixture();
  const challenge = {
    challengeId: 'fixture-challenge',
    maskedEmail: 'd***@example.invalid',
    serverTime,
    expiresAt: '2030-01-01T00:09:58Z',
    resendAfterSeconds: 60,
  };
  client.sendDeletionOtp
    .mockResolvedValueOnce(challenge)
    .mockResolvedValueOnce({
      ...challenge,
      challengeId: 'fixture-resend',
      serverTime: '2030-01-01T00:01:00Z',
      expiresAt: '2030-01-01T00:10:57Z',
    });
  const { result } = renderFlow(client);
  await waitFor(() => expect(result.current.screen.step).toBe('identity'));
  const now = jest.spyOn(globalThis.performance, 'now').mockReturnValue(1000);
  try {
    await act(async () => result.current.signIn('google'));
    expect(result.current.screen).toMatchObject({
      step: 'confirm',
      challengeExpiresAt: 599_000,
      resendAt: 61_000,
    });
    now.mockReturnValue(61_000);
    await act(async () => result.current.sendDeletionOtp());
    expect(result.current.screen).toMatchObject({
      step: 'confirm',
      challenge: { challengeId: 'fixture-resend' },
      challengeExpiresAt: 658_000,
      resendAt: 121_000,
    });
  } finally {
    now.mockRestore();
  }
});

it('reports a delete error directly and respects the server cooldown', async () => {
  const client = createClientFixture();
  client.deleteShare
    .mockRejectedValueOnce(
      new DeletionError({ code: 'SERVICE_UNAVAILABLE', retryAfterSeconds: 60 }),
    )
    .mockResolvedValueOnce(historicalReceipt);
  client.getResult.mockResolvedValueOnce({
    ...historicalReceipt,
    currentShareStatus: 'absent',
  });
  const { result, history } = renderFlow(client);
  await waitFor(() => expect(result.current.screen.step).toBe('identity'));
  await act(async () => result.current.signIn('google'));
  await act(async () => result.current.submit('01234567', [...WARNING_CODES]));

  expect(result.current.error?.code).toBe('SERVICE_UNAVAILABLE');
  expect(result.current.screen.step).toBe('confirm');
  expect(history.has(token)).toBe(false);
  expect(client.getResult).not.toHaveBeenCalled();
  const original = client.deleteShare.mock.calls[0];

  await act(async () => result.current.submit('01234567', [...WARNING_CODES]));
  expect(client.deleteShare).toHaveBeenCalledTimes(1);

  const now = jest
    .spyOn(globalThis.performance, 'now')
    .mockReturnValue(result.current.error?.retryAt ?? 0);
  try {
    await act(async () =>
      result.current.submit('01234567', [...WARNING_CODES]),
    );
    expect(client.deleteShare).toHaveBeenCalledTimes(2);
    expect(client.deleteShare.mock.calls[1]).toEqual(original);
    expect(result.current.screen.step).toBe('result');
  } finally {
    now.mockRestore();
  }
});

it.each([
  new TypeError('Network unavailable'),
  new DOMException('Request timed out', 'TimeoutError'),
  new SyntaxError('Unexpected delete response'),
])(
  'stays on confirmation and uses the shared error path for %s',
  async (error) => {
    const client = createClientFixture();
    client.deleteShare.mockRejectedValueOnce(error);
    const { result, history } = renderFlow(client);
    await waitFor(() => expect(result.current.screen.step).toBe('identity'));
    await act(async () => result.current.signIn('google'));
    await act(async () =>
      result.current.submit('01234567', [...WARNING_CODES]),
    );

    expect(result.current.screen.step).toBe('confirm');
    expect(result.current.error).toMatchObject({ usesSharedToast: true });
    expect(history.has(token)).toBe(false);
    expect(client.getResult).not.toHaveBeenCalled();
  },
);

function renderFlow(client: jest.Mocked<IDeletionClient>) {
  const authenticate = jest
    .fn<
      ReturnType<IBusinessAuth['authenticate']>,
      Parameters<IBusinessAuth['authenticate']>
    >()
    .mockResolvedValue('fixture-proof');
  const business: IBusinessAuth = {
    origin: 'https://prime.example.invalid',
    authenticate,
    transport: jest.fn(),
  };
  const history: IResultHistory = new Map();
  jest.mocked(createDeletionClient).mockReturnValue(client);
  return {
    ...renderHook(() => useDeletionFlow(token, business, history)),
    authenticate,
    history,
  };
}

it('keeps a used invitation on sign-in after a mismatch and retries read-only with the correct account', async () => {
  const client = createClientFixture('used');
  client.getResult
    .mockRejectedValueOnce(new DeletionError({ code: 'IDENTITY_MISMATCH' }))
    .mockResolvedValueOnce({
      ...historicalReceipt,
      currentShareStatus: 'absent',
    });
  const { authenticate, result, history } = renderFlow(client);
  authenticate
    .mockResolvedValueOnce('wrong-account-proof')
    .mockResolvedValueOnce('correct-account-proof');
  await waitFor(() => expect(result.current.screen.step).toBe('identity'));
  await act(async () => result.current.signIn('google'));
  expect(result.current).toMatchObject({
    screen: { step: 'identity', info: { status: 'used' } },
    error: { code: 'IDENTITY_MISMATCH' },
    busy: false,
  });
  expect(history.has(token)).toBe(false);

  await act(async () => result.current.signIn('google'));
  expect(result.current).toMatchObject({
    screen: { step: 'result', result: { currentShareStatus: 'absent' } },
  });
  expect(result.current.error).toBeUndefined();
  expect(
    client.getResult.mock.calls.map(([proof]) => proof.supabaseAccessToken),
  ).toEqual(['wrong-account-proof', 'correct-account-proof']);
  expect(history.get(token)?.proof?.supabaseAccessToken).toBe(
    'correct-account-proof',
  );
  expect(client.sendDeletionOtp).not.toHaveBeenCalled();
  expect(client.deleteShare).not.toHaveBeenCalled();
});

it.each(['ready', 'used'] as const)(
  'stops an expired %s invitation before OAuth or any downstream endpoint',
  async (status) => {
    const client = createClientFixture(status);
    const info = await client.getLinkInfo(token);
    client.getLinkInfo.mockResolvedValue({ ...info, expiresAt: serverTime });
    const { result, authenticate } = renderFlow(client);
    await waitFor(() => expect(result.current.screen.step).toBe('unavailable'));
    await act(async () => {
      result.current.signIn('google');
      result.current.reauthenticate();
      result.current.checkStatus();
    });
    expect(authenticate).not.toHaveBeenCalled();
    expect(client.getResult).not.toHaveBeenCalled();
    expect(client.sendDeletionOtp).not.toHaveBeenCalled();
    expect(client.deleteShare).not.toHaveBeenCalled();
  },
);

it('does not allow OAuth after a displayed used invitation expires', async () => {
  const client = createClientFixture('used');
  const { result, authenticate } = renderFlow(client);
  await waitFor(() => expect(result.current.screen.step).toBe('identity'));
  const now = jest
    .spyOn(globalThis.performance, 'now')
    .mockReturnValue(globalThis.performance.now() + 300_001);
  try {
    await act(async () => result.current.signIn('google'));
    expect(result.current.screen.step).toBe('unavailable');
    expect(authenticate).not.toHaveBeenCalled();
    expect(client.getResult).not.toHaveBeenCalled();
  } finally {
    now.mockRestore();
  }
});

it('stops permanently if a previously valid invitation is rejected by /result', async () => {
  const client = createClientFixture('used');
  client.getResult.mockRejectedValueOnce(
    new DeletionError({ code: 'INVITATION_UNAVAILABLE' }),
  );
  const { result, authenticate, history } = renderFlow(client);
  await waitFor(() => expect(result.current.screen.step).toBe('identity'));
  await act(async () => result.current.signIn('google'));
  expect(result.current.screen.step).toBe('unavailable');
  expect(history.has(token)).toBe(false);
  await act(async () => {
    result.current.reauthenticate();
    result.current.checkStatus();
  });
  expect(authenticate).toHaveBeenCalledTimes(1);
  expect(client.getResult).toHaveBeenCalledTimes(1);
  expect(client.sendDeletionOtp).not.toHaveBeenCalled();
  expect(client.deleteShare).not.toHaveBeenCalled();
});

it('keeps a valid used invitation read-only when the share goes from present to absent', async () => {
  const client = createClientFixture('used');
  client.getResult
    .mockResolvedValueOnce({
      ...historicalReceipt,
      currentShareStatus: 'present',
    })
    .mockResolvedValueOnce({
      ...historicalReceipt,
      currentShareStatus: 'absent',
    });
  const { result, history } = renderFlow(client);
  await waitFor(() => expect(result.current.screen.step).toBe('identity'));
  await act(async () => result.current.signIn('google'));
  expect(history.get(token)?.result).toMatchObject({
    currentShareStatus: 'present',
  });
  await act(async () => result.current.checkStatus());
  expect(history.get(token)?.result).toEqual({
    ...historicalReceipt,
    currentShareStatus: 'absent',
  });
  await act(async () => result.current.submit('01234567', [...WARNING_CODES]));
  expect(client.getResult).toHaveBeenCalledTimes(2);
  expect(client.sendDeletionOtp).not.toHaveBeenCalled();
  expect(client.deleteShare).not.toHaveBeenCalled();
});

it('keeps confirmation loading until delete and automatic status lookup finish', async () => {
  const client = createClientFixture();
  let resolveDelete: ((value: ICompleted) => void) | undefined;
  client.deleteShare.mockReturnValueOnce(
    new Promise((resolve) => {
      resolveDelete = resolve;
    }),
  );
  let resolveResult:
    | ((value: Awaited<ReturnType<IDeletionClient['getResult']>>) => void)
    | undefined;
  client.getResult.mockReturnValueOnce(
    new Promise((resolve) => {
      resolveResult = resolve;
    }),
  );
  const { result, history } = renderFlow(client);
  await waitFor(() => expect(result.current.screen.step).toBe('identity'));
  await act(async () => result.current.signIn('google'));
  await act(async () => result.current.submit('01234567', [...WARNING_CODES]));
  expect(result.current).toMatchObject({
    screen: { step: 'confirm' },
    busy: true,
    submittingDelete: true,
  });
  expect(client.getResult).not.toHaveBeenCalled();
  await act(async () => resolveDelete?.(historicalReceipt));
  expect(result.current).toMatchObject({
    screen: { step: 'confirm' },
    busy: true,
    submittingDelete: true,
  });
  expect(history.get(token)?.result).toBeUndefined();
  expect(client.getResult).toHaveBeenCalledWith({
    invitationToken: token,
    provider: 'google',
    supabaseAccessToken: 'fixture-proof',
  });
  await act(async () =>
    resolveResult?.({ ...historicalReceipt, currentShareStatus: 'absent' }),
  );
  expect(history.get(token)?.result).toMatchObject({
    currentShareStatus: 'absent',
  });
  expect(result.current).toMatchObject({
    screen: { step: 'result' },
    busy: false,
    submittingDelete: false,
  });
  expect(client.deleteShare).toHaveBeenCalledTimes(1);
});

it('keeps the delete receipt without showing success when automatic status lookup fails', async () => {
  const client = createClientFixture();
  client.deleteShare.mockResolvedValueOnce(historicalReceipt);
  client.getResult.mockRejectedValueOnce(new TypeError('Network unavailable'));
  const { result, history } = renderFlow(client);
  await waitFor(() => expect(result.current.screen.step).toBe('identity'));
  await act(async () => result.current.signIn('google'));
  await act(async () => result.current.submit('01234567', [...WARNING_CODES]));
  expect(result.current).toMatchObject({
    screen: {
      step: 'result',
      result: { ...historicalReceipt, currentShareStatus: 'unknown' },
      resultCheckFailed: true,
    },
    busy: false,
    submittingDelete: false,
  });
  expect(history.get(token)?.result).toEqual({
    ...historicalReceipt,
    currentShareStatus: 'unknown',
  });
});

it('clears stale current share certainty on a failed read and keeps the original result', async () => {
  const client = createClientFixture('used');
  client.getResult
    .mockResolvedValueOnce({
      ...historicalReceipt,
      currentShareStatus: 'present',
    })
    .mockRejectedValueOnce(
      new DeletionError({ code: 'RATE_LIMITED', retryAfterSeconds: 60 }),
    );
  const { result, history } = renderFlow(client);
  await waitFor(() => expect(result.current.screen.step).toBe('identity'));
  await act(async () => result.current.signIn('google'));
  await act(async () => result.current.checkStatus());
  expect(history.get(token)).toMatchObject({
    result: { ...historicalReceipt, currentShareStatus: 'unknown' },
    resultCheckFailed: true,
  });
  await act(async () => result.current.checkStatus());
  expect(client.getResult).toHaveBeenCalledTimes(2);
  expect(client.deleteShare).not.toHaveBeenCalled();
});

it('distinguishes a failed result request from a successful unknown result', async () => {
  const client = createClientFixture('used');
  client.getResult
    .mockRejectedValueOnce(new TypeError('Network unavailable'))
    .mockResolvedValueOnce({
      ...historicalReceipt,
      currentShareStatus: 'unknown',
    })
    .mockResolvedValueOnce({
      ...historicalReceipt,
      currentShareStatus: 'absent',
    });
  const { result, history } = renderFlow(client);
  await waitFor(() => expect(result.current.screen.step).toBe('identity'));
  await act(async () => result.current.signIn('google'));
  expect(history.get(token)).toMatchObject({ resultCheckFailed: true });
  expect(result.current.error).toMatchObject({ usesSharedToast: true });

  await act(async () => result.current.checkStatus());
  expect(history.get(token)).toMatchObject({
    resultCheckFailed: false,
    result: { ...historicalReceipt, currentShareStatus: 'unknown' },
  });
  expect(result.current.error).toBeUndefined();

  await act(async () => result.current.checkStatus());
  expect(history.get(token)).toMatchObject({
    resultCheckFailed: false,
    result: { ...historicalReceipt, currentShareStatus: 'absent' },
  });
  expect(client.deleteShare).not.toHaveBeenCalled();
});

it.each([
  new TypeError('Failed to fetch'),
  new SyntaxError('Unknown deletion success response.'),
  new DeletionError({ code: 'SERVICE_UNAVAILABLE' }),
])(
  'reports an unconfirmed delete and preserves the key for an explicit retry: %p',
  async (failure) => {
    const client = createClientFixture();
    const timeout = new DOMException('Request timed out', 'TimeoutError');
    client.deleteShare
      .mockRejectedValueOnce(failure)
      .mockRejectedValueOnce(timeout);
    const onNotSubmitted = jest.fn();
    const onUnconfirmed = jest.fn();
    client.getResult
      .mockResolvedValueOnce({ status: 'not_submitted' })
      .mockResolvedValueOnce({
        ...historicalReceipt,
        currentShareStatus: 'absent',
      });
    const { result, history } = renderFlow(client);
    await waitFor(() => expect(result.current.screen.step).toBe('identity'));
    await act(async () => result.current.signIn('google'));
    await act(async () =>
      result.current.submit('01234567', [...WARNING_CODES], onUnconfirmed),
    );
    const key = client.deleteShare.mock.calls[0]?.[1];

    expect(onUnconfirmed).toHaveBeenCalledTimes(1);
    expect(client.getResult).not.toHaveBeenCalled();
    expect(history.has(token)).toBe(false);
    expect(result.current.screen).toMatchObject({
      step: 'confirm',
      key,
      uncertainDeletion: 'unconfirmed',
    });

    await act(async () => result.current.checkDeleteOutcome(onNotSubmitted));
    expect(result.current.screen).toMatchObject({
      step: 'confirm',
      key,
      uncertainDeletion: undefined,
    });

    expect(onNotSubmitted).toHaveBeenCalledTimes(1);
    expect(client.deleteShare).toHaveBeenCalledTimes(1);

    await act(async () => result.current.checkDeleteOutcome(onNotSubmitted));
    expect(client.getResult).toHaveBeenCalledTimes(1);

    await act(async () =>
      result.current.submit('01234567', [...WARNING_CODES], onUnconfirmed),
    );
    expect(onUnconfirmed).toHaveBeenCalledTimes(2);
    expect(client.deleteShare.mock.calls[1]?.[1]).toBe(key);
    await act(async () => result.current.checkDeleteOutcome(onNotSubmitted));
    expect(onNotSubmitted).toHaveBeenCalledTimes(1);
    expect(result.current.screen.step).toBe('result');
    expect(history.get(token)?.result).toMatchObject({
      currentShareStatus: 'absent',
    });
    expect(client.getResult).toHaveBeenCalledTimes(2);
    expect(client.deleteShare).toHaveBeenCalledTimes(2);
  },
);

it.each(['delete', 'resend'] as const)(
  'preserves the delete key and retry deadline when %s requires sign-in after not_submitted',
  async (source) => {
    const now = jest.spyOn(globalThis.performance, 'now').mockReturnValue(1000);
    try {
      const client = createClientFixture();
      const authExpired = new DeletionError({ code: 'AUTH_EXPIRED' });
      client.deleteShare.mockRejectedValueOnce(
        source === 'delete'
          ? new TypeError('Failed to fetch')
          : new DeletionError({
              code: 'SERVICE_UNAVAILABLE',
              retryAfterSeconds: 120,
            }),
      );
      if (source === 'delete') {
        client.deleteShare.mockRejectedValueOnce(
          new DeletionError({ code: 'AUTH_EXPIRED', retryAfterSeconds: 60 }),
        );
      }
      client.getResult.mockResolvedValueOnce({ status: 'not_submitted' });
      const { result } = renderFlow(client);
      const submit = async () =>
        act(async () => result.current.submit('01234567', [...WARNING_CODES]));
      await waitFor(() => expect(result.current.screen.step).toBe('identity'));
      await act(async () => result.current.signIn('google'));
      await submit();
      const key = client.deleteShare.mock.calls[0]?.[1];

      await act(async () => result.current.checkDeleteOutcome());
      expect(result.current.screen).toMatchObject({
        step: 'confirm',
        uncertainDeletion: undefined,
      });
      if (source === 'delete') {
        await submit();
      } else {
        now.mockReturnValue(61_000);
        client.sendDeletionOtp.mockRejectedValueOnce(authExpired);
        await act(async () => result.current.sendDeletionOtp());
      }

      expect(result.current.screen.step).toBe('identity');
      await act(async () => result.current.signIn('google'));
      const deadline = source === 'delete' ? 61_000 : 121_000;
      expect(result.current.screen).toMatchObject({
        step: 'confirm',
        key,
        deleteRetryAt: deadline,
      });

      const attempts = client.deleteShare.mock.calls.length;
      now.mockReturnValue(deadline - 1);
      await submit();
      expect(client.deleteShare).toHaveBeenCalledTimes(attempts);
      now.mockReturnValue(deadline);
      await submit();
      expect(client.deleteShare).toHaveBeenCalledTimes(attempts + 1);
      expect(client.deleteShare.mock.lastCall?.[1]).toBe(key);
    } finally {
      now.mockRestore();
    }
  },
);

it('ends an uncertain deletion when a manual result check rejects the link', async () => {
  const client = createClientFixture();
  client.deleteShare.mockRejectedValueOnce(
    new TypeError('Network unavailable'),
  );
  client.getResult.mockRejectedValueOnce(
    new DeletionError({ code: 'INVITATION_UNAVAILABLE' }),
  );
  const { result, history } = renderFlow(client);
  await waitFor(() => expect(result.current.screen.step).toBe('identity'));
  await act(async () => result.current.signIn('google'));
  await act(async () => result.current.submit('01234567', [...WARNING_CODES]));

  await act(async () => result.current.checkDeleteOutcome());

  expect(result.current.screen.step).toBe('unavailable');
  expect(history.has(token)).toBe(false);
  expect(client.deleteShare).toHaveBeenCalledTimes(1);
});

it('renews expired proof for an outcome check without requesting another code', async () => {
  const client = createClientFixture();
  client.deleteShare.mockRejectedValueOnce(
    new TypeError('Network unavailable'),
  );
  client.getResult
    .mockRejectedValueOnce(new DeletionError({ code: 'AUTH_EXPIRED' }))
    .mockResolvedValueOnce({
      ...historicalReceipt,
      currentShareStatus: 'unknown',
    });
  const { result, authenticate, history } = renderFlow(client);
  await waitFor(() => expect(result.current.screen.step).toBe('identity'));
  await act(async () => result.current.signIn('google'));
  await act(async () => result.current.submit('01234567', [...WARNING_CODES]));
  await act(async () => result.current.checkDeleteOutcome());
  expect(result.current.screen).toMatchObject({
    step: 'confirm',
    outcomeNeedsSignIn: true,
  });
  await act(async () => result.current.submit('01234567', [...WARNING_CODES]));
  expect(client.deleteShare).toHaveBeenCalledTimes(1);

  const beforeCancel = result.current.screen;
  authenticate.mockRejectedValueOnce(new OAuthCancelledError());
  await act(async () => result.current.checkDeleteOutcome());
  expect(result.current.screen).toBe(beforeCancel);
  expect(result.current.error).toBeUndefined();
  expect(result.current.busy).toBe(false);
  expect(client.getResult).toHaveBeenCalledTimes(1);
  expect(client.deleteShare).toHaveBeenCalledTimes(1);

  authenticate.mockResolvedValueOnce('fixture-renewed-proof');
  await act(async () => result.current.checkDeleteOutcome());
  expect(client.getResult).toHaveBeenLastCalledWith({
    invitationToken: token,
    provider: 'google',
    supabaseAccessToken: 'fixture-renewed-proof',
  });
  expect(client.sendDeletionOtp).toHaveBeenCalledTimes(1);
  expect(history.get(token)?.result).toMatchObject({
    currentShareStatus: 'unknown',
  });
});

it.each([
  ['ready', 'google'],
  ['used', 'apple'],
] as const)(
  'keeps a %s invitation on the same identity step after %s closes and allows retry',
  async (status, provider) => {
    const client = createClientFixture(status);
    const info = await client.getLinkInfo(token);
    client.getLinkInfo.mockResolvedValue({
      ...info,
      allowedProvider: provider,
    });
    client.getLinkInfo.mockClear();
    client.getResult.mockResolvedValue(historicalReceipt);
    const { result, authenticate, history } = renderFlow(client);
    const toast = jest.spyOn(errorToastUtils, 'showToastOfError');
    try {
      await waitFor(() => expect(result.current.screen.step).toBe('identity'));
      const before = result.current.screen;
      authenticate.mockRejectedValueOnce(new OAuthCancelledError());
      await act(async () => result.current.signIn(provider));

      expect(result.current.screen).toBe(before);
      expect(result.current.error).toBeUndefined();
      expect(result.current.busy).toBe(false);
      expect(toast).not.toHaveBeenCalled();
      expect(client.getLinkInfo).toHaveBeenCalledTimes(1);
      expect(client.sendDeletionOtp).not.toHaveBeenCalled();
      expect(client.getResult).not.toHaveBeenCalled();
      expect(client.deleteShare).not.toHaveBeenCalled();
      expect(history.has(token)).toBe(false);

      await act(async () => result.current.signIn(provider));
      expect(authenticate).toHaveBeenCalledTimes(2);
      expect(result.current.screen.step).toBe(
        status === 'ready' ? 'confirm' : 'result',
      );
    } finally {
      toast.mockRestore();
    }
  },
);

it.each([
  new DOMException('auth service error', 'OperationError'),
  new TypeError('Network unavailable'),
  new DOMException('request aborted', 'AbortError'),
])('keeps unexpected authentication failures visible: %p', async (error) => {
  const client = createClientFixture();
  const { result, authenticate } = renderFlow(client);
  const toast = jest.spyOn(errorToastUtils, 'showToastOfError');
  try {
    await waitFor(() => expect(result.current.screen.step).toBe('identity'));
    authenticate.mockRejectedValueOnce(error);
    await act(async () => result.current.signIn('google'));
    expect(result.current.screen.step).toBe('identity');
    expect(result.current.error?.code).toBe('UNKNOWN');
    expect(result.current.busy).toBe(false);
    expect(toast).toHaveBeenCalledTimes(1);
    expect(client.sendDeletionOtp).not.toHaveBeenCalled();
  } finally {
    toast.mockRestore();
  }
});

it('reports a blocked sign-in popup without sending a code', async () => {
  const client = createClientFixture();
  jest.mocked(createDeletionClient).mockReturnValue(client);
  const business: IBusinessAuth = {
    origin: 'https://prime.example.invalid',
    authenticate: jest.fn().mockRejectedValue(new PopupBlockedError()),
    transport: jest.fn(),
  };
  const history: IResultHistory = new Map();
  const { result } = renderHook(() =>
    useDeletionFlow(token, business, history),
  );
  await waitFor(() => expect(result.current.screen.step).toBe('identity'));
  act(() => result.current.signIn('google'));
  await waitFor(() => expect(result.current.error?.code).toBe('POPUP_BLOCKED'));
  expect(result.current.error?.usesSharedToast).toBe(false);
  expect(result.current.screen.step).toBe('identity');
  expect(client.sendDeletionOtp).not.toHaveBeenCalled();
});
