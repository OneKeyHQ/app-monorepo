/** @jest-environment jsdom */
import { act, renderHook } from '@testing-library/react';

import { dismissKeyboard } from '@onekeyhq/shared/src/keyboard';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { useSendTxMessageComposition } from './useSendTxMessageComposition';

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNativeIOS: true },
}));
jest.mock('@onekeyhq/shared/src/keyboard', () => ({
  dismissKeyboard: jest.fn(),
}));

const env = platformEnv as { isNativeIOS: boolean };
const mockDismissKeyboard = jest.mocked(dismissKeyboard);

function renderFocusedInput() {
  const hook = renderHook(() =>
    useSendTxMessageComposition({ isMessageUsed: true }),
  );
  act(() => hook.result.current.inputProps?.onFocus());
  return hook;
}

describe('useSendTxMessageComposition', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    env.isNativeIOS = true;
    mockDismissKeyboard.mockReset();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('takes the message as composing only while its input is focused', () => {
    const { result } = renderHook(() =>
      useSendTxMessageComposition({ isMessageUsed: true }),
    );
    expect(result.current.isComposing).toBe(false);

    act(() => result.current.inputProps?.onFocus());
    expect(result.current.isComposing).toBe(true);

    act(() => result.current.inputProps?.onEndEditing());
    expect(result.current.isComposing).toBe(false);
  });

  it('never takes the message as composing off iOS', async () => {
    env.isNativeIOS = false;
    const { result } = renderHook(() =>
      useSendTxMessageComposition({ isMessageUsed: true }),
    );
    expect(result.current.inputProps).toBeUndefined();

    // A U+2006 here was pasted, and is sent as it is.
    await expect(
      result.current.commitComposition(() => '0x70a0\u20068231'),
    ).resolves.toBe(true);
    expect(mockDismissKeyboard).not.toHaveBeenCalled();
  });

  it('has the keyboard commit a composing message, then lets it through', async () => {
    const { result } = renderFocusedInput();
    let message = '0x\u20066666';
    mockDismissKeyboard.mockImplementation(() => {
      // The commit reaches JS after a native round trip.
      setTimeout(() => {
        message = '0x6666';
        act(() => result.current.inputProps?.onEndEditing());
      }, 40);
    });

    const committed = result.current.commitComposition(() => message);
    await jest.advanceTimersByTimeAsync(100);

    await expect(committed).resolves.toBe(true);
    expect(mockDismissKeyboard).toHaveBeenCalledTimes(1);
    expect(message).toBe('0x6666');
  });

  it('holds back a message that keeps a U+2006 once committed', async () => {
    const { result } = renderFocusedInput();
    // Pasted into the focused input: no commit removes it.
    const message = '0x70a0\u20068231';
    mockDismissKeyboard.mockImplementation(() => {
      setTimeout(() => {
        act(() => result.current.inputProps?.onEndEditing());
      }, 40);
    });

    const committed = result.current.commitComposition(() => message);
    await jest.advanceTimersByTimeAsync(1000);

    await expect(committed).resolves.toBe(false);
    // The input is blurred now, so the next submit sends it as entered.
    expect(result.current.isComposing).toBe(false);
    await expect(result.current.commitComposition(() => message)).resolves.toBe(
      true,
    );
    expect(mockDismissKeyboard).toHaveBeenCalledTimes(1);
  });

  it('commits what is typed after an earlier check passed', async () => {
    const { result } = renderFocusedInput();
    let message = '0x';
    const getMessage = () => message;
    await expect(result.current.commitComposition(getMessage)).resolves.toBe(
      true,
    );

    // Typed while Preview was still checking the recipient.
    message = '0x\u2006666';
    mockDismissKeyboard.mockImplementation(() => {
      setTimeout(() => {
        message = '0x666';
      }, 40);
    });
    const committed = result.current.commitComposition(getMessage);
    await jest.advanceTimersByTimeAsync(100);

    await expect(committed).resolves.toBe(true);
    expect(message).toBe('0x666');
  });

  it('lets a send through while the message field is hidden', async () => {
    // Private Send hides the field, which stays mounted and can stay focused.
    const { result, rerender } = renderHook(
      (props: { isMessageUsed: boolean }) => useSendTxMessageComposition(props),
      { initialProps: { isMessageUsed: true } },
    );
    act(() => result.current.inputProps?.onFocus());
    rerender({ isMessageUsed: false });

    // No commit removes a pasted U+2006, and this message is not sent.
    const committed = result.current.commitComposition(
      () => '0x70a0\u20068231',
    );
    await jest.advanceTimersByTimeAsync(1000);

    await expect(committed).resolves.toBe(true);
    expect(mockDismissKeyboard).not.toHaveBeenCalled();
  });

  it('leaves the keyboard up when nothing is left to commit', async () => {
    const { result } = renderFocusedInput();

    await expect(
      result.current.commitComposition(() => '0x6666'),
    ).resolves.toBe(true);
    expect(mockDismissKeyboard).not.toHaveBeenCalled();
  });
});
