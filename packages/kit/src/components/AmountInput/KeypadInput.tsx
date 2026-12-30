import { forwardRef } from 'react';

import {
  AutoSizeInput,
  Icon,
  Input,
  SizableText,
  Stack,
  XStack,
  getFontSize,
} from '@onekeyhq/components';
import type { IInputProps, IInputRef } from '@onekeyhq/components';
import { InputAddOnItem } from '@onekeyhq/components/src/forms/Input/InputAddOnItem';
import { getSharedInputStyles } from '@onekeyhq/components/src/forms/Input/sharedStyles';

import type { IFixedAmountKeypad } from '.';

// Keep the form's labels and actions outside the editable text. Only fields
// registered with an in-app keypad opt in to the native editor.
export const KeypadInput = forwardRef<
  IInputRef,
  IInputProps & {
    keypad?: IFixedAmountKeypad;
  }
>(({ keypad, ...props }, ref) => {
  if (!keypad) return <Input ref={ref} {...props} testID={props.testID} />;
  const {
    size = 'medium',
    value,
    placeholder,
    testID,
    addOns,
    leftAddOnProps,
    leftIconName,
    textAlign,
    fontSize,
    InputComponentStyle: style,
  } = props;
  const shared = getSharedInputStyles({ size, error: props.error });
  const height = props.h ?? style?.h ?? (size === 'large' ? 44 : 36);
  const weight =
    props.fontWeight ??
    (style && 'fontWeight' in style ? style.fontWeight : undefined);
  const padding = props.px ?? style?.px ?? style?.p ?? shared.px;
  return (
    <XStack
      alignItems="center"
      borderRadius={shared.borderRadius}
      borderWidth={shared.borderWidth}
      borderColor={shared.borderColor}
      {...props.containerProps}
    >
      {leftAddOnProps ? (
        <InputAddOnItem {...leftAddOnProps} size={size} error={props.error} />
      ) : null}
      {leftIconName ? (
        <Icon name={leftIconName} size="$5" ml="$1" color="$iconSubdued" />
      ) : null}
      <Stack flex={1} minWidth={0} px={padding}>
        <AutoSizeInput
          {...keypad}
          ref={ref}
          value={value ?? ''}
          autoSize={false}
          animated={false}
          autoFocus={Boolean(props.autoFocus)}
          testID={testID}
          accessibilityLabel={props.accessibilityLabel}
          height={typeof height === 'number' ? height : 36}
          fontSize={
            typeof fontSize === 'number'
              ? fontSize
              : getFontSize(size === 'small' ? '$bodyMd' : '$bodyLg')
          }
          fontWeight={weight === '600' || weight === '500' ? weight : '400'}
          textAlign={
            textAlign === 'center' || textAlign === 'right' ? textAlign : 'left'
          }
          placeholder={placeholder ?? ''}
          onFocus={props.onFocus}
          onBlur={(event) => {
            keypad.onBlur?.();
            props.onBlur?.(event);
          }}
          onChangeText={(next) => {
            props.onChangeText?.(next);
          }}
        />
      </Stack>
      {addOns?.map(({ renderContent, label }, index) => (
        <XStack key={index} alignItems="center">
          {renderContent ?? (
            <SizableText pr="$2" size="$bodyMd" color="$textSubdued">
              {label}
            </SizableText>
          )}
        </XStack>
      ))}
    </XStack>
  );
});
KeypadInput.displayName = 'KeypadInput';
