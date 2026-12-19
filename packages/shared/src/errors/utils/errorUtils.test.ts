import { HardwareErrorCode } from '@onekeyfe/hd-shared';
import { HardwareErrorCode as ThirdPartyHwErrorCode } from '@onekeyfe/hwk-adapter-core';
import { CanceledError } from 'axios';

import { PasswordPromptDialogCancel } from '../errors/appErrors';
import {
  OneKeyHardwareError,
  UserCancel,
  UserCancelFromOutside,
} from '../errors/hardwareErrors';
import { ThirdPartyUserRejected } from '../errors/thirdPartyHardwareErrors';

import {
  isExternalWalletRejection,
  isLocalSignCancellation,
  isRequestCanceledError,
  isWalletSignRejection,
  markOneKeyIdFailureServerLogged,
  toPlainErrorObject,
  wasOneKeyIdFailureServerLogged,
} from './errorUtils';

describe('OneKey ID failure server log marker', () => {
  it('survives cross-runtime RPC through the existing error data field', () => {
    const error = Object.assign(new Error('login failed'), {
      data: { stage: 'verifyOtp' },
    });

    markOneKeyIdFailureServerLogged(error);
    const plainError = toPlainErrorObject(error);

    expect(wasOneKeyIdFailureServerLogged(error)).toBe(true);
    expect(plainError.data).toEqual({
      stage: 'verifyOtp',
      $$oneKeyIdFailureServerLogged: true,
    });
    expect(wasOneKeyIdFailureServerLogged(plainError)).toBe(true);
  });

  it('does not replace non-object error data', () => {
    const error = Object.assign(new Error('login failed'), { data: 42 });

    markOneKeyIdFailureServerLogged(error);

    expect(error.data).toBe(42);
    expect(wasOneKeyIdFailureServerLogged(error)).toBe(false);
  });
});

describe('isRequestCanceledError', () => {
  it('detects a live axios CanceledError', () => {
    expect(isRequestCanceledError(new CanceledError('canceled'))).toBe(true);
  });

  it('detects a cancel error rebuilt from its serialized RPC form', () => {
    const plain = toPlainErrorObject(new CanceledError('canceled'));
    const rebuilt = Object.assign(new Error(plain.message), {
      name: plain.name,
      code: plain.code,
    });

    expect(rebuilt).not.toBeInstanceOf(CanceledError);
    expect(isRequestCanceledError(rebuilt)).toBe(true);
    expect(isRequestCanceledError({ code: 'ERR_CANCELED' })).toBe(true);
  });

  it('ignores other errors and non-objects', () => {
    expect(isRequestCanceledError(new Error('boom'))).toBe(false);
    expect(isRequestCanceledError(undefined)).toBe(false);
    expect(isRequestCanceledError('canceled')).toBe(false);
  });
});

describe('wallet sign rejection', () => {
  it('reads EIP-1193 and WalletConnect rejections as an external wallet saying no', () => {
    for (const code of [4001, 5000]) {
      const error = Object.assign(new Error('User rejected'), { code });
      expect(isExternalWalletRejection(error)).toBe(true);
      expect(isWalletSignRejection(error)).toBe(true);
      expect(isLocalSignCancellation(error)).toBe(false);
    }
  });

  it('reads a closed password prompt and a device cancel as local cancellations, also after RPC', () => {
    const errors = [
      new PasswordPromptDialogCancel(),
      new UserCancelFromOutside(),
      new UserCancel(),
      new ThirdPartyUserRejected(),
      new OneKeyHardwareError({
        payload: { code: ThirdPartyHwErrorCode.UserRejected },
      }),
      new OneKeyHardwareError({
        payload: { code: HardwareErrorCode.ActionCancelled },
      }),
    ];
    for (const error of errors) {
      expect(isLocalSignCancellation(error)).toBe(true);
      expect(isWalletSignRejection(error)).toBe(true);
      const plain = toPlainErrorObject(error);
      expect(isLocalSignCancellation(plain)).toBe(true);
    }
  });

  it('keeps other failures as errors', () => {
    expect(isWalletSignRejection(new Error('boom'))).toBe(false);
    expect(
      isWalletSignRejection(Object.assign(new Error('rpc'), { code: -32_603 })),
    ).toBe(false);
    // A device error with another code is a real failure
    expect(
      isWalletSignRejection(
        new OneKeyHardwareError({
          payload: { code: HardwareErrorCode.DeviceInterruptedFromOutside },
        }),
      ),
    ).toBe(false);
    // The cancel code alone, without a hardware error, says nothing
    expect(
      isWalletSignRejection({ code: HardwareErrorCode.ActionCancelled }),
    ).toBe(false);
    expect(
      isLocalSignCancellation({ code: ThirdPartyHwErrorCode.UserRejected }),
    ).toBe(false);
    expect(isWalletSignRejection(undefined)).toBe(false);
    expect(isWalletSignRejection('cancelled')).toBe(false);
  });
});
