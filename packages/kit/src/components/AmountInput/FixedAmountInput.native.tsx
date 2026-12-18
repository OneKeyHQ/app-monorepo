import { useLayoutEffect, useRef } from 'react';
import type { ComponentProps } from 'react';

import { AutoSizeInputView } from '@onekeyfe/react-native-auto-size-input';
import { callback as nitroCallback } from 'react-native-nitro-modules';

import { Haptics, useTheme } from '@onekeyhq/components';
import { BRAND_FONT_NATIVE_FAMILY } from '@onekeyhq/components/src/hocs/Provider/fonts/brandFont';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { useAutoSizeKeypad } from '../AmountKeypad/useAutoSizeKeypad';

import type { IFixedAmountInputProps } from './FixedAmountInput';

const wrapCallback = nitroCallback;
// Nitro and RN ViewProps both declare onFocus/onBlur. The host receives
// the Nitro wrapper for these events, just like the Send amount field.
type INativeProps = ComponentProps<typeof AutoSizeInputView>;

function nativeColor(color: string) {
  return platformEnv.isNativeAndroid
    ? color.replace(/^#([\da-f]{6})([\da-f]{2})$/i, '#$2$1')
    : color;
}

export function FixedAmountInput({
  keypad: { editor, maxDecimals, onFocus, onBlur },
  value,
  onChange,
  editable,
  autoFocus,
  fontSize,
  height,
  placeholder,
  testID,
  accessibilityLabel,
}: IFixedAmountInputProps) {
  const theme = useTheme();
  const { fieldRef } = editor;
  const latest = useRef(value);
  latest.current = value;
  useLayoutEffect(
    () => () => {
      fieldRef.current = null;
    },
    [fieldRef],
  );

  const keypad = useAutoSizeKeypad({
    editor,
    value,
    animation: 'instant',
    onExternalInput(input) {
      if (!editable || !onChange) return;
      const accept = (next: string) => onChange(next) !== false;
      const result =
        input.type === 'paste'
          ? editor.applyPaste(latest.current, input.text, maxDecimals, accept)
          : editor.applyKey(latest.current, input.key, { maxDecimals, accept });
      if (result.status === 'accepted') latest.current = result.value;
      else if (result.status === 'rejected') Haptics.warning();
    },
  });

  return (
    <AutoSizeInputView
      testID={testID}
      accessibilityLabel={accessibilityLabel}
      style={{ width: '100%', height }}
      keypadAutoFocus={autoFocus}
      {...keypad}
      hybridRef={wrapCallback((field) => {
        fieldRef.current = field;
      })}
      onFocus={(onFocus && wrapCallback(onFocus)) as INativeProps['onFocus']}
      onBlur={(onBlur && wrapCallback(onBlur)) as INativeProps['onBlur']}
      editable={editable}
      placeholder={placeholder}
      fontSize={fontSize}
      minFontSize={fontSize}
      contentAutoWidth={false}
      contentCentered={false}
      textAlign="left"
      fontFamily={BRAND_FONT_NATIVE_FAMILY.semibold}
      fontWeight="600"
      textColor={nativeColor(theme.text.val)}
      placeholderColor={nativeColor(theme.textPlaceholder.val)}
      selectionColor={nativeColor(theme.bgPrimaryActive.val)}
      showBorder={false}
      keyboardType="decimalPad"
      autoCorrect={false}
    />
  );
}
