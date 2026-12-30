/** @jest-environment jsdom */
import { act, renderHook } from '@testing-library/react';

import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';

import { useBindReferralViaExtension } from './useBindReferralViaExtension';

const ADDRESS = '0x0000000000000000000000000000000000000001';

const mockBoundReferralCodeWithSignedMessage = jest.fn<
  Promise<boolean>,
  [unknown]
>(async () => true);

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));

jest.mock('@onekeyhq/components', () => ({
  Toast: { success: jest.fn() },
}));

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceReferralCode: {
      getBoundReferralCodeUnsignedMessage: jest.fn(async () => 'bind message'),
      boundReferralCodeWithSignedMessage: (params: unknown) =>
        mockBoundReferralCodeWithSignedMessage(params),
      setCachedInviteCode: jest.fn(async () => undefined),
    },
  },
}));

const pageWithProvider = globalThis as unknown as {
  $onekey?: {
    ethereum: { request: (args: { method: string }) => Promise<unknown> };
  };
};

describe('useBindReferralViaExtension', () => {
  afterEach(() => {
    delete pageWithProvider.$onekey;
  });

  it('reports the completed bind without the wallet address', async () => {
    const emitLog = jest
      .spyOn(defaultLogger.referral.page, '_emitLog')
      .mockImplementation(() => undefined);
    const responses: Record<string, unknown> = {
      eth_requestAccounts: [ADDRESS],
      personal_sign: '0xsigned',
    };
    pageWithProvider.$onekey = {
      ethereum: { request: async ({ method }) => responses[method] },
    };
    const onSuccess = jest.fn();
    const { result } = renderHook(() =>
      useBindReferralViaExtension({ referralCode: 'R7EKUT', onSuccess }),
    );

    await act(async () => {
      await result.current.bindViaExtension();
    });

    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(mockBoundReferralCodeWithSignedMessage).toHaveBeenCalledWith({
      networkId: 'evm--1',
      address: ADDRESS,
      referralCode: 'R7EKUT',
      signature: '0xsigned',
    });
    expect(emitLog.mock.calls).toEqual([
      [
        'referralBindingCompleted',
        [{ referralCode: 'R7EKUT', networkId: 'evm--1' }],
        expect.anything(),
      ],
    ]);
    emitLog.mockRestore();
  });
});
