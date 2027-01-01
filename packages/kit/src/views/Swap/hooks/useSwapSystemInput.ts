import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { Keyboard } from 'react-native';

import type { IInputRef } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { useSwapAmountKeypadStore } from '../pages/components/SwapAmountKeypadContext';

import type { ISwapMaxAmountSnapshot } from '../utils/swapAmountUtils';

// Replacing a native input (Limit direction or keyboard type) can skip
// onBlur. A replacement must not inherit focus or consume Back.
export function useSwapInputFocus(inputKey: string) {
  const [focusedKey, setFocusedKey] = useState<string>();
  const focused = focusedKey === inputKey;
  if (focusedKey !== undefined && !focused) setFocusedKey(undefined);
  return [
    focused,
    (next: boolean) => setFocusedKey(next ? inputKey : undefined),
  ] as const;
}

// Limit and TWAP rate protection use the system keyboard. Android
// Back can hide that keyboard without blurring its input.
export function useSwapSystemInput({
  enabled,
  focused,
  value,
  maxAmountSnapshot,
}: {
  enabled: boolean;
  focused: boolean;
  value?: string;
  maxAmountSnapshot?: ISwapMaxAmountSnapshot;
}) {
  const ref = useRef<IInputRef>(null);
  const store = useSwapAmountKeypadStore();
  const android = enabled && platformEnv.isNativeAndroid;
  useEffect(() => {
    if (!android || !focused) return;
    // A hardware keyboard never sends keyboardDidHide. Let the page end
    // the active edit on outside touches, drags and Back in either mode.
    const blur = () => ref.current?.blur();
    store?.setRaised(true, blur);
    const subscription = Keyboard.addListener('keyboardDidHide', blur);
    return () => {
      store?.setRaised(false);
      subscription.remove();
    };
  }, [android, focused, store]);

  useLayoutEffect(() => {
    if (!android || !value) return;
    // Only a confirmed Max fill may override the user's live selection.
    if (focused && maxAmountSnapshot?.displayAmount !== value) return;
    const caret = focused ? value.length : 0;
    ref.current?.setSelection?.(caret, caret);
  }, [android, focused, maxAmountSnapshot, value]);
  return {
    ref,
    onTouchStart: android ? store?.markPayCardTouch : undefined,
  };
}
