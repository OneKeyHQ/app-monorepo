/** @jest-environment jsdom */

import { HardwareErrorCode } from '@onekeyfe/hd-shared';
import { renderHook } from '@testing-library/react';

import { HYPER_LIQUID_ORIGIN } from '@onekeyhq/shared/src/consts/perp';

import { useHyperliquidReferralPromotion } from './useHyperliquidReferralPromotion';

const userAddress = `0x${'a'.repeat(40)}`;
const signature = `0x${'b'.repeat(130)}`;
const mockSignMessage = jest.fn();
const mockReferral = {
  buildSetReferrerTypedData: jest.fn().mockResolvedValue({
    typedData: { message: { test: 'typed-data' } },
    action: { type: 'setReferrer' },
    nonce: 1,
  }),
  submitSetReferrerWithSignature: jest.fn(),
  logReferralBindingStep: jest.fn(),
  logReferralBindingResult: jest.fn(),
  invalidateBannerCache: jest.fn(),
  snoozeReferralBanner: jest.fn(),
};

jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    get serviceHyperliquidReferral() {
      return mockReferral;
    },
    get serviceSend() {
      return { signMessage: mockSignMessage };
    },
  },
}));

describe('referral binding diagnostics', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSignMessage.mockResolvedValue(signature);
    mockReferral.submitSetReferrerWithSignature.mockResolvedValue({
      status: 'ok',
      response: { userAddress },
    });
  });

  it.each([
    ['success', undefined],
    ['already bound', undefined],
    ['invalid signature', 'invalid_signature'],
    ['cancelled', 'action_cancelled'],
    ['API rejection', 'binding_failed'],
    ['unexpected non-ok return', 'api_non_ok'],
    ['network failure', 'binding_failed'],
  ] as const)('limits UI log arguments for %s', async (scenario, errorCode) => {
    const submit = mockReferral.submitSetReferrerWithSignature;
    if (scenario === 'already bound') {
      submit.mockRejectedValueOnce({ data: { referralAlreadySet: true } });
    } else if (scenario === 'invalid signature') {
      mockSignMessage.mockResolvedValueOnce('');
    } else if (scenario === 'cancelled') {
      mockSignMessage.mockRejectedValueOnce({
        code: HardwareErrorCode.ActionCancelled,
        message: userAddress,
      });
    } else if (scenario === 'API rejection') {
      submit.mockRejectedValueOnce({
        message: userAddress,
        data: { referralAlreadySet: false },
      });
    } else if (scenario === 'unexpected non-ok return') {
      submit.mockResolvedValueOnce({
        status: 'error',
        response: { userAddress },
      });
    } else if (scenario === 'network failure') {
      submit.mockRejectedValueOnce(new Error(userAddress));
    }
    const { result } = renderHook(() =>
      useHyperliquidReferralPromotion({
        userAddress,
        accountId: 'test-account',
        origin: HYPER_LIQUID_ORIGIN,
        unsignedMessage: '',
      }),
    );
    await result.current.bindReferralCodeAfterSign();

    const signed = scenario !== 'cancelled' && scenario !== 'invalid signature';
    expect(submit).toHaveBeenCalledTimes(signed ? 1 : 0);
    if (signed) {
      expect(submit).toHaveBeenCalledWith(
        expect.objectContaining({ signatureHex: signature }),
      );
    }
    expect(mockReferral.invalidateBannerCache).toHaveBeenCalledTimes(
      errorCode ? 0 : 1,
    );
    expect(mockReferral.snoozeReferralBanner).toHaveBeenCalledTimes(
      scenario === 'cancelled' ? 1 : 0,
    );
    expect(mockReferral.logReferralBindingStep.mock.calls).toEqual([
      [{ step: 'start' }],
      [{ step: 'build_typed_data' }],
      [{ step: 'sign_message' }],
      ...(signed ? [[{ step: 'submit_request' }]] : []),
      [errorCode ? { step: 'error', errorCode } : { step: 'complete' }],
    ]);
    expect(mockReferral.logReferralBindingResult.mock.calls).toEqual([
      [errorCode ? { success: false, errorCode } : { success: true }],
    ]);
  });
});
