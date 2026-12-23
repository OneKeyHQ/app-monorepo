/* eslint-disable import/first */

jest.mock('@onekeyhq/components', () => ({
  __esModule: true,
  Toast: {
    error: jest.fn(),
    loading: jest.fn(() => ({ close: jest.fn(), settle: jest.fn(() => true) })),
    success: jest.fn(),
  },
}));

const mockCheckStatus = jest.fn<Promise<void>, [unknown]>();
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceHyperliquid: {
      checkPerpsAccountStatus: (params: unknown) => mockCheckStatus(params),
    },
  },
}));

jest.mock('@onekeyhq/shared/src/locale/appLocale', () => ({
  __esModule: true,
  appLocale: {
    intl: {
      formatMessage: ({ id }: { id: string }) => id,
    },
  },
}));

import { waitFor } from '@testing-library/react-native';

import { Toast } from '@onekeyhq/components';
import { OneKeyLocalError, UserCancel } from '@onekeyhq/shared/src/errors';
import { ThirdPartyUserRejected } from '@onekeyhq/shared/src/errors/errors/thirdPartyHardwareErrors';
import { toPlainErrorObject } from '@onekeyhq/shared/src/errors/utils/errorUtils';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { hyperLiquidErrorResolver } from '@onekeyhq/shared/src/utils/hyperLiquidErrorResolver';

import { getPerpsTradingNotEnabledMessage } from './config';
import { EActionType } from './types';
import { withToast } from './withToast';

const toastErrorSpy = jest.spyOn(Toast, 'error').mockImplementation(jest.fn());

describe('withToast', () => {
  afterEach(() => {
    hyperLiquidErrorResolver.updateLocales(undefined);
    toastErrorSpy.mockClear();
    jest.clearAllTimers();
  });

  it.each([
    [UserCancel, false],
    [UserCancel, true],
    [ThirdPartyUserRejected, false],
    [ThirdPartyUserRejected, true],
  ] as const)(
    'closes TP/SL loading without another toast on %p (RPC=%s)',
    async (Cancellation, rpc) => {
      jest.useFakeTimers();
      try {
        const close = jest.fn();
        const settle = jest.fn();
        jest.mocked(Toast.loading).mockReturnValueOnce({ close, settle });
        const operation = Promise.withResolvers<void>();
        const cancel = new Cancellation();
        const error = rpc ? toPlainErrorObject(cancel) : cancel;
        const result = withToast({
          actionType: EActionType.SET_POSITION_TPSL,
          asyncFn: () => operation.promise,
        });
        await jest.advanceTimersByTimeAsync(350);
        operation.reject(error);
        await expect(result).rejects.toBe(error);
        await jest.advanceTimersByTimeAsync(350);
        expect(close).toHaveBeenCalledTimes(1);
        expect(settle).not.toHaveBeenCalled();
        expect(toastErrorSpy).not.toHaveBeenCalled();
      } finally {
        jest.useRealTimers();
      }
    },
  );

  it('still shows an unrelated failure with the same numeric code', async () => {
    const error = Object.assign(new Error('Request failed'), { code: 803 });
    await expect(
      withToast({
        actionType: EActionType.SET_POSITION_TPSL,
        asyncFn: async () => {
          throw error;
        },
      }),
    ).rejects.toBe(error);
    await waitFor(() =>
      expect(toastErrorSpy).toHaveBeenCalledWith({ title: error.message }),
    );
  });

  it('localizes the trading-not-enabled guard message', () => {
    expect(getPerpsTradingNotEnabledMessage()).toBe('perp.error_enable');
  });

  it('requests a read-only refresh without retrying a rejected order', async () => {
    mockCheckStatus.mockResolvedValueOnce(undefined);
    const error = new Error('User or API Wallet does not exist');
    const submit = jest.fn().mockRejectedValue(error);
    await expect(
      withToast({ actionType: EActionType.PLACE_ORDER, asyncFn: submit }),
    ).rejects.toBe(error);
    expect(mockCheckStatus).toHaveBeenCalledWith({ refreshAgentOnly: true });
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it('logs only reason codes when an invalid agent and its refresh both fail', async () => {
    const diagnostic = jest
      .spyOn(defaultLogger.perp.agentLifeCycle, 'trackReason')
      .mockImplementation((params) => params);
    try {
      const error = new Error(
        'User or API Wallet fixture_address does not exist',
      );
      mockCheckStatus.mockRejectedValueOnce(
        new Error('fixture_body fixture_signature'),
      );
      await expect(
        withToast({
          actionType: EActionType.PLACE_ORDER,
          asyncFn: async () => {
            throw error;
          },
        }),
      ).rejects.toBe(error);
      await waitFor(() => expect(diagnostic).toHaveBeenCalledTimes(2));
      expect(diagnostic.mock.calls).toEqual([
        [{ reason: 'runtime_invalid_agent_error' }],
        [{ reason: 'runtime_invalid_agent_recovery_failed' }],
      ]);
    } finally {
      diagnostic.mockRestore();
    }
  });

  it.each([true, false])(
    'shows an order result after a loading card (in place=%s)',
    async (canSettle) => {
      jest.useFakeTimers();
      try {
        const close = jest.fn();
        const settle = jest.fn(() => canSettle);
        jest.mocked(Toast.loading).mockReturnValueOnce({ close, settle });
        const success = jest.spyOn(Toast, 'success');
        const task = withToast({
          actionType: EActionType.PLACE_ORDER,
          asyncFn: async () =>
            new Promise<void>((resolve) => {
              setTimeout(resolve, 500);
            }),
        });

        await jest.advanceTimersByTimeAsync(500);
        await task;
        if (!canSettle) {
          expect(close).toHaveBeenCalledTimes(1);
          expect(success).toHaveBeenCalledWith(
            expect.objectContaining({ title: expect.any(String) }),
          );
        } else {
          expect(close).not.toHaveBeenCalled();
          expect(success).not.toHaveBeenCalled();
        }
        expect(settle).toHaveBeenCalledWith(
          'success',
          expect.objectContaining({ title: expect.any(String) }),
          { showAtFront: true },
        );
        success.mockRestore();
      } finally {
        jest.useRealTimers();
      }
    },
  );

  it.each([EActionType.SET_ACCOUNT_MODE, EActionType.WITHDRAW])(
    'settles a wallet error once without a second automatic toast for %s',
    async (actionType) => {
      jest.useFakeTimers();
      try {
        const settle = jest.fn(() => true);
        jest
          .mocked(Toast.loading)
          .mockReturnValueOnce({ close: jest.fn(), settle });
        const operation = Promise.withResolvers<void>();
        const error = {
          code: 117,
          message: 'Wallet disconnected',
          autoToast: true,
        };
        const result = withToast({
          actionType,
          asyncFn: () => operation.promise,
          args: ['10'],
        });
        await jest.advanceTimersByTimeAsync(300);
        operation.reject(error);
        await expect(result).rejects.toBe(error);
        expect(error.autoToast).toBe(false);
        await jest.advanceTimersByTimeAsync(301);
        expect(settle).toHaveBeenCalledTimes(1);
        expect(settle).toHaveBeenCalledWith(
          'error',
          { title: error.message },
          { showAtFront: true },
        );
        expect(Toast.error).not.toHaveBeenCalled();
      } finally {
        jest.useRealTimers();
      }
    },
  );

  it('settles an order error while the locale lookup is pending', async () => {
    jest.useFakeTimers();
    const locale = Promise.withResolvers<{
      localizedMessage: string;
      rawMessage: string;
    }>();
    const lookup = jest
      .spyOn(hyperLiquidErrorResolver, 'resolveAsync')
      .mockReturnValue(locale.promise);
    try {
      const settle = jest.fn(() => true);
      jest
        .mocked(Toast.loading)
        .mockReturnValueOnce({ close: jest.fn(), settle });
      const operation = Promise.withResolvers<void>();
      const error = new Error('Price too far from oracle');
      const result = withToast({
        actionType: EActionType.PLACE_ORDER,
        asyncFn: () => operation.promise,
      });

      await jest.advanceTimersByTimeAsync(300);
      operation.reject(error);
      await expect(result).rejects.toBe(error);
      await jest.advanceTimersByTimeAsync(300);
      expect(settle).toHaveBeenCalledWith(
        'error',
        { title: error.message },
        { showAtFront: true },
      );

      locale.resolve({
        rawMessage: error.message,
        localizedMessage: 'Too far',
      });
      await jest.advanceTimersByTimeAsync(0);
      expect(settle).toHaveBeenCalledTimes(1);
    } finally {
      lookup.mockRestore();
      jest.useRealTimers();
    }
  });

  it.each([false, true])(
    'closes the loading toast and preserves the rejection if error extraction throws (getter throws=%s)',
    async (getterThrows) => {
      jest.useFakeTimers();
      const diagnostic = jest
        .spyOn(defaultLogger.perp.agentLifeCycle, 'trackReason')
        .mockImplementation((params) => params);
      try {
        const close = jest.fn();
        const settle = jest.fn(() => true);
        jest.mocked(Toast.loading).mockReturnValueOnce({ close, settle });
        const operation = Promise.withResolvers<void>();
        const unprintable = Object.create(null) as object;
        const error = getterThrows
          ? {
              get response(): never {
                throw unprintable;
              },
            }
          : { message: unprintable };
        const result = withToast({
          actionType: EActionType.PLACE_ORDER,
          asyncFn: () => operation.promise,
        });

        await jest.advanceTimersByTimeAsync(300);
        operation.reject(error);
        await expect(result).rejects.toBe(error);
        await jest.advanceTimersByTimeAsync(0);
        expect(close).toHaveBeenCalledTimes(1);
        expect(settle).not.toHaveBeenCalled();
        expect(diagnostic).toHaveBeenCalledWith({
          reason: 'runtime_handle_error_failed',
        });
      } finally {
        diagnostic.mockRestore();
        jest.useRealTimers();
      }
    },
  );

  it('localizes wrapped HyperLiquid order errors from server config', async () => {
    const wrappedMessage =
      'Failed to place market order open: ApiRequestError: Order 0: Insufficient margin to place order. asset=0';

    hyperLiquidErrorResolver.updateLocales([
      {
        i18nKey: 'perps_error__no_insufficient_margin',
        rawMessage: wrappedMessage,
        localizedMessage:
          'Insufficient margin. Please deposit funds to continue.',
        variables: [],
        matcher: {
          type: 'exact',
          value: wrappedMessage,
        },
      },
    ]);

    await expect(
      withToast({
        actionType: EActionType.PLACE_ORDER,
        asyncFn: async () => {
          throw new OneKeyLocalError(wrappedMessage);
        },
      }),
    ).rejects.toThrow(wrappedMessage);

    await waitFor(() => {
      expect(toastErrorSpy).toHaveBeenCalledWith({
        title: 'Insufficient margin. Please deposit funds to continue.',
      });
    });
  });

  it('falls back to extracted business messages for unconfigured order errors', async () => {
    const wrappedMessage =
      'Failed to place market order open: ApiRequestError: Order 0: Price too far from oracle asset=110029';

    await expect(
      withToast({
        actionType: EActionType.PLACE_ORDER,
        asyncFn: async () => {
          throw new OneKeyLocalError(wrappedMessage);
        },
      }),
    ).rejects.toThrow(wrappedMessage);

    await waitFor(() => {
      expect(toastErrorSpy).toHaveBeenCalledWith({
        title: 'Price too far from oracle',
      });
    });
  });

  it('localizes extracted HyperLiquid response errors', async () => {
    hyperLiquidErrorResolver.updateLocales([
      {
        i18nKey: 'perp_price_too_far',
        rawMessage: 'Price too far from oracle',
        localizedMessage: 'Price is too far from oracle.',
        variables: [],
        matcher: {
          type: 'exact',
          value: 'Price too far from oracle',
        },
      },
    ]);

    await expect(
      withToast({
        actionType: EActionType.PLACE_ORDER,
        asyncFn: async () => {
          const error = new OneKeyLocalError('Request failed');
          Object.assign(error, {
            response: {
              status: 'err',
              response: 'Price too far from oracle',
            },
          });
          throw error;
        },
      }),
    ).rejects.toThrow('Request failed');

    await waitFor(() => {
      expect(toastErrorSpy).toHaveBeenCalledWith({
        title: 'Price is too far from oracle.',
      });
    });
  });
});
