import { memo, useCallback, useMemo, useState } from 'react';
import type { ReactNode, Ref } from 'react';

import { useIntl } from 'react-intl';
import { InputAccessoryView, Keyboard } from 'react-native';

import {
  Button,
  DashText,
  Icon,
  Input,
  SizableText,
  XStack,
  YStack,
  useIsKeyboardShown,
} from '@onekeyhq/components';
import type { IInputRef } from '@onekeyhq/components';
import { getAmountInputProps } from '@onekeyhq/components/src/forms/AutoSizeInput/amountEditor';
import { BRAND_FONT_NATIVE_FAMILY } from '@onekeyhq/components/src/hocs/Provider/fonts/brandFont';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';

import {
  type ITradingKeypadShortcut,
  useTradingKeypadField,
} from './tradingKeypad';

import type { TextInputFocusEvent } from 'react-native';

export const InputAccessoryDoneButton = ({
  leftContent,
}: {
  leftContent?: ReactNode;
}) => {
  const intl = useIntl();
  const isKeyboardShown = useIsKeyboardShown();
  if (!platformEnv.isNativeIOS && !isKeyboardShown) return null;
  return (
    <YStack bg="$bgApp">
      <XStack
        p="$2.5"
        px="$3.5"
        justifyContent={leftContent ? 'space-between' : 'flex-end'}
        bg="$bgSubdued"
        borderTopWidth="$px"
        borderTopColor="$borderSubduedLight"
      >
        {leftContent}
        <Button
          variant="tertiary"
          childrenAsText={false}
          onPress={() => Keyboard.dismiss()}
          testID="perp-is-keyboard-shown-btn"
        >
          <SizableText size="$bodyMdMedium" color="$text">
            {intl.formatMessage({ id: ETranslations.global_done })}
          </SizableText>
        </Button>
      </XStack>
    </YStack>
  );
};

interface IInputAction {
  labelColor: string;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  icon?: string;
}

interface IInputHelper {
  text: string;
  align?: 'left' | 'right';
}

interface ITradingFormInputProps {
  testID?: string;
  value: string;
  onChange: (value: string) => boolean | void;
  label: string;
  placeholder?: string;
  labelTooltip?: string;
  labelSuffix?: string;
  disabled?: boolean;
  onFocus?: () => void;
  error?: string;
  suffix?: string;
  customSuffix?: ReactNode;
  actions?: IInputAction[];
  helper?: IInputHelper;
  validator?: (value: string) => boolean;
  keyboardType?: 'default' | 'numeric' | 'decimal-pad';
  readonly?: boolean;
  ifOnDialog?: boolean;
  isMobile?: boolean;
  showAddOnsWhenDisabled?: boolean;
  inputAccessoryAction?: ITradingKeypadShortcut;
  keypadShortcuts?: ITradingKeypadShortcut[];
  replaceOnKeyPress?: boolean;
  inputRef?: Ref<IInputRef>;
}

export const TradingFormInput = memo(
  ({
    testID,
    value,
    onChange,
    label,
    labelTooltip,
    labelSuffix,
    placeholder,
    disabled = false,
    onFocus,
    error,
    suffix,
    customSuffix,
    actions,
    helper,
    validator,
    keyboardType = 'decimal-pad',
    ifOnDialog = false,
    isMobile = false,
    showAddOnsWhenDisabled = false,
    inputAccessoryAction,
    keypadShortcuts,
    replaceOnKeyPress,
    inputRef,
  }: ITradingFormInputProps) => {
    const [isFocused, setIsFocused] = useState(false);
    const accessoryId = useMemo(() => `trading-input-${generateUUID()}`, []);

    const handleInputChange = useCallback(
      (text: string) => {
        if (validator && !validator(text)) return;
        onChange(text);
      },
      [validator, onChange],
    );
    const textProps =
      keyboardType === 'decimal-pad'
        ? getAmountInputProps(value, handleInputChange)
        : { value, onChangeText: handleInputChange };
    const numeric =
      keyboardType === 'decimal-pad' || keyboardType === 'numeric';
    const keypad = useTradingKeypadField({
      id: accessoryId,
      enabled: numeric && !disabled,
      value,
      onChange,
      validator,
      showDecimal: keyboardType === 'decimal-pad',
      shortcuts:
        keypadShortcuts ??
        (inputAccessoryAction ? [inputAccessoryAction] : undefined),
      replaceOnKeyPress,
    });
    const shouldShowAccessory = !keypad && platformEnv.isNativeIOS && numeric;
    const handleFocus = (event: TextInputFocusEvent) => {
      if (ifOnDialog) setIsFocused(true);
      keypad?.onFocus(event);
      onFocus?.();
    };
    const handleBlur = () => {
      keypad?.onBlur();
      setIsFocused(false);
    };
    const inputAccessoryLeftContent = inputAccessoryAction ? (
      <SizableText
        size="$bodyMdMedium"
        color="$text"
        role="button"
        testID={inputAccessoryAction.testID}
        userSelect="none"
        onPress={inputAccessoryAction.onPress}
      >
        {inputAccessoryAction.label}
      </SizableText>
    ) : undefined;
    const renderAddOns = () => {
      const addOns = [];

      if (customSuffix) {
        addOns.push({
          renderContent: <XStack alignItems="center">{customSuffix}</XStack>,
        });
      } else if (suffix) {
        addOns.push({
          renderContent: (
            <XStack alignItems="center">
              <SizableText size="$bodyMdMedium" color="$textSubdued">
                {suffix}
              </SizableText>
            </XStack>
          ),
        });
      }

      if (actions && actions.length > 0) {
        actions.forEach((action) => {
          addOns.push({
            renderContent: (
              <XStack
                alignItems="center"
                onPress={action.onPress}
                opacity={action.disabled ? 0.5 : 1}
                gap="$1"
                cursor="default"
              >
                <SizableText size="$bodyMdMedium" color={action.labelColor}>
                  {action.label}
                </SizableText>
                {action.icon ? (
                  <Icon name={action.icon as any} size="$3" />
                ) : null}
              </XStack>
            ),
          });
        });
      }

      return addOns.length > 0 ? addOns : undefined;
    };
    const tooltipLabel = labelTooltip ? (
      <XStack alignItems="center" gap="$1">
        <DashText
          size={isMobile ? '$bodySm' : '$bodyMd'}
          color="$textSubdued"
          dashColor="$textDisabled"
          dashOverlay
          tooltip={labelTooltip}
          tooltipTitle={label}
          tooltipDisplayMode={isMobile ? 'popover' : 'tooltip'}
          tooltipPlacement="bottom-start"
        >
          {label}
        </DashText>
        {labelSuffix ? (
          <SizableText
            size={isMobile ? '$bodySm' : '$bodyMd'}
            color="$textSubdued"
          >
            {labelSuffix}
          </SizableText>
        ) : null}
      </XStack>
    ) : null;

    if (isMobile) {
      const input = (
        <YStack
          gap="$3"
          bg={ifOnDialog ? '$bgStrong' : '$bgSubdued'}
          borderRadius={ifOnDialog ? '$3' : '$2'}
          borderWidth="$px"
          borderColor={
            ifOnDialog && isFocused && !disabled ? '$border' : '$transparent'
          }
          px="$3"
          focusStyle={
            ifOnDialog || disabled
              ? undefined
              : {
                  borderColor: '$border',
                }
          }
        >
          <Input
            ref={inputRef}
            testID={testID ?? 'perp-input'}
            flex={1}
            h={platformEnv.isNativeAndroid ? 40 : 36}
            size="small"
            {...textProps}
            {...keypad}
            onFocus={handleFocus}
            onBlur={handleBlur}
            placeholder={placeholder}
            keyboardType={keyboardType}
            disabled={disabled}
            bg="$bgSubdued"
            allowFontScaling={false}
            containerProps={{
              flex: 1,
              borderWidth: 0,
              bg: 'transparent',
              p: 0,
            }}
            InputComponentStyle={{
              p: 0,
              bg: 'transparent',
              ...(!ifOnDialog
                ? {
                    fontFamily: platformEnv.isNative
                      ? BRAND_FONT_NATIVE_FAMILY.regular
                      : undefined,
                    fontSize: 14,
                    fontWeight: '500' as const,
                  }
                : {}),
            }}
            addOns={
              disabled && !showAddOnsWhenDisabled ? undefined : renderAddOns()
            }
            inputAccessoryViewID={shouldShowAccessory ? accessoryId : undefined}
          />
          {error ? (
            <SizableText size="$bodySm" color="$red10" mt="$1">
              {error}
            </SizableText>
          ) : null}
          {helper ? (
            <XStack
              alignItems="center"
              alignSelf={helper.align === 'left' ? 'flex-start' : 'flex-end'}
              mt="$1"
              gap="$1"
            >
              <SizableText size="$bodySm" color="$textSubdued">
                {helper.text}
              </SizableText>
            </XStack>
          ) : null}
          {shouldShowAccessory ? (
            <InputAccessoryView nativeID={accessoryId}>
              <InputAccessoryDoneButton
                leftContent={inputAccessoryLeftContent}
              />
            </InputAccessoryView>
          ) : null}
        </YStack>
      );
      return tooltipLabel ? (
        <YStack gap="$1.5">
          {tooltipLabel}
          {input}
        </YStack>
      ) : (
        input
      );
    }
    return (
      <YStack
        bg="$bgStrong"
        borderRadius={ifOnDialog ? '$3' : '$2'}
        py="$1"
        pl="$1"
        pr="$2.5"
        hoverStyle={
          ifOnDialog
            ? undefined
            : {
                borderColor: '$borderHover',
              }
        }
        borderWidth="$px"
        borderColor={
          ifOnDialog && isFocused && !disabled ? '$border' : '$transparent'
        }
      >
        <YStack>
          <Input
            ref={inputRef}
            testID={testID ?? 'perp-input'}
            h={32}
            placeholder={placeholder}
            textAlign="right"
            leftAddOnProps={{
              renderContent: (
                <XStack alignItems="center" justifyContent="center" mr="$2">
                  {tooltipLabel ?? (
                    <SizableText size="$bodyMd" color="$textSubdued">
                      {label}
                      {labelSuffix ? ` ${labelSuffix}` : null}
                    </SizableText>
                  )}
                </XStack>
              ),
            }}
            {...textProps}
            {...keypad}
            onFocus={handleFocus}
            onBlur={handleBlur}
            disabled={disabled}
            keyboardType={keyboardType}
            size="small"
            containerProps={{
              bg: 'transparent',
              borderRadius: ifOnDialog ? '$3' : '$2',
              borderWidth: '$0',
            }}
            addOns={renderAddOns()}
            inputAccessoryViewID={shouldShowAccessory ? accessoryId : undefined}
          />

          {error ? (
            <SizableText size="$bodySm" color="$red10" mt="$1">
              {error}
            </SizableText>
          ) : null}
          {helper ? (
            <XStack
              alignItems="center"
              alignSelf={helper.align === 'left' ? 'flex-start' : 'flex-end'}
              mt="$1"
              gap="$1"
            >
              <SizableText size="$bodySm" color="$textSubdued">
                {helper.text}
              </SizableText>
            </XStack>
          ) : null}
        </YStack>
        {shouldShowAccessory ? (
          <InputAccessoryView nativeID={accessoryId}>
            <InputAccessoryDoneButton leftContent={inputAccessoryLeftContent} />
          </InputAccessoryView>
        ) : null}
      </YStack>
    );
  },
);

TradingFormInput.displayName = 'TradingFormInput';
