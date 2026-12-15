import { memo, useCallback, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';

import { withStaticProperties } from '@onekeyhq/components/src/shared/tamagui';
import type {
  CheckedState,
  TMCheckboxProps,
} from '@onekeyhq/components/src/shared/tamagui';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { Divider } from '../../content';
import { ListView } from '../../layouts';
import { Icon, Label, SizableText, XStack, YStack } from '../../primitives';
import { NATIVE_HIT_SLOP } from '../../utils/getFontSize';

import type { ILabelProps, IXStackProps, IYStackProps } from '../../primitives';
import type { IFormFieldProps } from '../types';
import type { GestureResponderEvent, ViewStyle } from 'react-native';

export type ICheckedState = CheckedState;

const focusVisibleStyle = {
  outlineOffset: 2,
  outlineWidth: 2,
  outlineStyle: 'solid',
  outlineColor: '$focusRing',
} as any;

export type ICheckboxProps = IFormFieldProps<
  ICheckedState,
  Omit<
    TMCheckboxProps,
    'size' | 'onChange' | 'onCheckedChange' | 'checked' | 'value'
  > & {
    label?: string;
    description?: string;
    labelProps?: ILabelProps;
    containerProps?: IXStackProps;
    labelContainerProps?: IYStackProps;
  }
> & {
  isUncontrolled?: boolean;
  shouldStopPropagation?: boolean;
};

function RawCheckbox({
  label,
  description,
  labelProps,
  onChange,
  onChangeForDisabled,
  onFocus,
  onBlur,
  value,
  containerProps,
  labelContainerProps,
  defaultChecked,
  isUncontrolled,
  shouldStopPropagation,
  testID,
  ...checkboxProps
}: ICheckboxProps) {
  const [innerValue, setInnerValue] = useState(defaultChecked);
  const usedValue = isUncontrolled ? innerValue : value;
  const { disabled } = checkboxProps;
  const toggle = useCallback(() => {
    if (disabled) {
      onChangeForDisabled?.(!usedValue);
      return;
    }
    if (isUncontrolled) {
      setInnerValue(!usedValue);
    }
    onChange?.(!usedValue);
  }, [disabled, isUncontrolled, onChange, usedValue, onChangeForDisabled]);
  const onPress = useCallback(
    (event: GestureResponderEvent) => {
      if (shouldStopPropagation) {
        event.stopPropagation();
        event.preventDefault();
      }
      toggle();
    },
    [shouldStopPropagation, toggle],
  );
  // Space toggles it without scrolling the page or reaching a row around it, which would toggle it back.
  const onKeyDown = useCallback(
    (event: KeyboardEvent<HTMLElement>) => {
      if (event.key !== ' ') {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) {
        toggle();
      }
    },
    [toggle],
  );
  // Not a control of its own where it only shows its row's state, or where the caller made the container the control.
  const isControl =
    Boolean(onChange || onChangeForDisabled || isUncontrolled) &&
    !containerProps?.role &&
    containerProps?.pointerEvents !== 'none';
  const checkedState =
    usedValue === 'indeterminate' ? ('mixed' as const) : Boolean(usedValue);
  return (
    <XStack
      py="$2"
      opacity={disabled ? 0.5 : 1}
      userSelect="none"
      onPress={onPress}
      ai="flex-start"
      flexShrink={1}
      testID={testID}
      {...(isControl && platformEnv.isNative
        ? {
            accessible: true,
            accessibilityRole: 'checkbox' as const,
            // Not `disabled`: Tamagui would take it as the container's own and drop its press, so a disabled box would
            // no longer answer onChangeForDisabled, and the tap would fall through to what is under it.
            accessibilityState: { checked: checkedState },
          }
        : undefined)}
      {...containerProps}
    >
      <YStack
        // Warning: Received `true` for a non-boolean attribute `unstyled`.
        // @ts-ignore
        unstyled="true"
        p="$0"
        my="$0.5"
        bg={usedValue ? '$bgPrimary' : '$iconInverse'}
        borderWidth="$0.5"
        // The border colors stay under the 3:1 a control's edge needs.
        borderColor={usedValue ? '$transparent' : '$iconSubdued'}
        borderRadius="$1"
        alignItems="center"
        justifyContent="center"
        focusVisibleStyle={focusVisibleStyle}
        hitSlop={NATIVE_HIT_SLOP}
        maxHeight="$5"
        {...(isControl && !platformEnv.isNative
          ? {
              role: 'checkbox' as const,
              'aria-checked': checkedState,
              'aria-disabled': disabled ? true : undefined,
              'aria-label':
                label ?? description ?? checkboxProps.accessibilityLabel,
              tabIndex: disabled && !onChangeForDisabled ? -1 : 0,
              onKeyDown,
            }
          : undefined)}
        {...(checkboxProps as IYStackProps)}
        // Form.Field injects focus events. On native they make this decorative
        // square claim the responder and swallow the outer toggle press.
        {...(!platformEnv.isNative ? { onFocus, onBlur } : {})}
      >
        <Icon
          name={
            usedValue === 'indeterminate'
              ? 'CheckboxIndeterminateCustom'
              : 'CheckboxCheckedCustom'
          }
          color="$iconInverse"
          size="$4"
        />
      </YStack>

      {label || description ? (
        <YStack
          pl="$2"
          py="$2"
          my="$-2"
          flex={platformEnv.isNative ? undefined : 1}
          {...labelContainerProps}
        >
          {label ? (
            <Label
              pointerEvents="none"
              variant="$bodyLgMedium"
              onPress={platformEnv.isNativeAndroid ? onPress : undefined}
              color={disabled ? '$textDisabled' : '$text'}
              userSelect="none"
              {...labelProps}
            >
              {label}
            </Label>
          ) : null}
          {description ? (
            <SizableText
              size="$bodyMd"
              color={disabled ? '$textDisabled' : '$textSubdued'}
              pt="$0.5"
            >
              {description}
            </SizableText>
          ) : null}
        </YStack>
      ) : null}
    </XStack>
  );
}

const MemoRawCheckbox = memo(
  RawCheckbox,
  (prev, next) =>
    prev.value === next.value &&
    prev.disabled === next.disabled &&
    prev.label === next.label,
);

interface ICheckboxGroupProps {
  label?: string;
  value: ICheckedState[];
  disabled?: boolean;
  onChange: (value: ICheckedState[]) => void;
  listStyle?: ViewStyle;
  options: {
    disabled?: boolean;
    label: string;
  }[];
}

function CheckboxGroupItem({
  disabled,
  label,
  value,
  index,
  onChange,
}: {
  disabled: boolean;
  label: string;
  value: ICheckedState;
  index: number;
  onChange: (index: number, value: ICheckedState) => void;
}) {
  const handleOnChange = useCallback(
    (v: ICheckedState) => {
      onChange(index, v);
    },
    [index, onChange],
  );
  return (
    <MemoRawCheckbox
      label={label}
      value={value}
      disabled={disabled}
      onChange={handleOnChange}
    />
  );
}

function CheckboxGroup({
  label,
  options,
  onChange,
  disabled,
  value,
  listStyle,
}: ICheckboxGroupProps) {
  const innerValueRef = useRef(value);
  innerValueRef.current = value;

  const isAll = useMemo(
    () => value.length === options.length && value.findIndex((v) => !v) === -1,
    [value, options],
  );
  const handleSelectAll = useCallback(() => {
    onChange(options.map(() => !isAll));
  }, [onChange, isAll, options]);

  const onChangeHandler = useCallback(
    (index: number, v: ICheckedState) => {
      innerValueRef.current[index] = v;
      onChange([...innerValueRef.current]);
    },
    [onChange],
  );

  const renderItem = useCallback(
    ({
      item: { label: labelText, disabled: disabledElement },
      index,
    }: {
      item: { label: string; disabled?: boolean };
      index: number;
    }) => (
      <CheckboxGroupItem
        key={label}
        label={labelText}
        value={value[index]}
        index={index}
        disabled={disabled || !!disabledElement}
        onChange={onChangeHandler}
      />
    ),
    [value, disabled, label, onChangeHandler],
  );
  return (
    <YStack>
      <MemoRawCheckbox
        disabled={disabled}
        label={label}
        value={isAll}
        onChange={handleSelectAll}
      />
      <Divider />
      <ListView
        removeClippedSubviews
        style={listStyle}
        data={options}
        estimatedItemSize="$10"
        renderItem={renderItem}
      />
    </YStack>
  );
}

export const Checkbox = withStaticProperties(RawCheckbox, {
  Group: CheckboxGroup,
});
