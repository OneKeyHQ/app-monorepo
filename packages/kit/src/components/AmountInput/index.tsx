import type { ComponentType, ReactElement, Ref } from 'react';
import { useCallback, useMemo, useState } from 'react';

import { useIntl } from 'react-intl';

import {
  AutoSizeInput,
  Icon,
  Image,
  Input,
  NumberSizeableText,
  Popover,
  SizableText,
  Skeleton,
  Stack,
  XStack,
  getFontSize,
} from '@onekeyhq/components';
import type {
  IAmountEditor,
  IAutoSizeInputProps,
  IImageProps,
  IInputProps,
  IInputRef,
  IKeyOfIcons,
  IStackProps,
  IXStackProps,
} from '@onekeyhq/components';
import { getSharedInputStyles } from '@onekeyhq/components/src/forms/Input/sharedStyles';
import type { IFormFieldProps } from '@onekeyhq/components/src/forms/types';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { NUMBER_FORMATTER } from '@onekeyhq/shared/src/utils/numberUtils';

import { LetterAvatar } from '../LetterAvatar';
import { SpinningIcon } from '../SpinningIcon';

export type IFixedAmountKeypad = Pick<
  IAutoSizeInputProps,
  'onTouchStart' | 'onKeypadFocus' | 'onExternalInput'
> & {
  editor: IAmountEditor;
  maxDecimals?: number;
  onFocus?: () => void;
  onBlur?: () => void;
};

export type ITokenSelectorPopoverProps = {
  title: string;
  content:
    | ReactElement
    | ComponentType<{ isOpen?: boolean; closePopover: () => void }>
    | null;
};

export type IAmountInputFormItemProps = IFormFieldProps<
  string,
  {
    keypad?: IFixedAmountKeypad;
    // Leave selection to the native field when the form handles Max and blur.
    useNativeSelection?: boolean;
    inputProps?: Omit<
      IInputProps,
      'value' | 'onChangeText' | 'onChange' | 'ref'
    > & {
      loading?: boolean;
      ref?: Ref<IInputRef>;
    };
    enableMaxAmount?: boolean;
    maxAmountText?: string;
    // The balance still fills the maximum, without the Max word: for a page
    // whose keypad has its own 100%
    hideMaxLabel?: boolean;
    valueProps?: {
      value?: string;
      color?: string;
      onPress?: () => void;
      loading?: boolean;
      currency?: string;
      tokenSymbol?: string;
      formatter?: keyof typeof NUMBER_FORMATTER;
      moreComponent?: React.ReactNode;
    };
    balanceProps?: {
      value?: string;
      popoverContent?: React.ReactNode;
      popoverTitle?: string;
      onPress?: () => void;
      loading?: boolean;
      iconText?: string;
      hideIcon?: boolean;
      tokenSymbol?: string;
      testID?: string;
      // Replaces the Max label with an icon, e.g. a refresh action while the
      // balance is empty and there is nothing to max out.
      actionIconName?: IKeyOfIcons;
      // Spins the action icon in place while its request runs.
      actionLoading?: boolean;
      // Web: Tab reaches the balance's action and Enter or Space press it
      isKeyboardPressable?: boolean;
      // Words in place of the figure and its icon, where a 0 would say too
      // little (Earn's Pay with: nothing on the network at all)
      valueText?: string;
    };
    balanceHelperProps?: {
      onPress?: () => void;
      testID?: string;
    };
    tokenSelectorTriggerProps?: {
      selectedTokenImageUri?: string;
      selectedTokenFallbackImageSource?: IImageProps['source'];
      selectedTokenImageRecyclingKey?: string;
      /**
       * Skeleton just the token image while its URI is still being resolved,
       * keeping the symbol readable. `loading` above blanks the whole trigger;
       * this is for callers that already know the symbol but not the logo
       * (e.g. Earn entered from a deep link without a tokenImageUri param) and
       * would otherwise flash Image.Fallback's placeholder coin (OK-59961).
       */
      selectedTokenImageLoading?: boolean;
      selectedNetworkImageUri?: string;
      selectedTokenSymbol?: string;
      selectedNetworkName?: string;
      isCustomNetwork?: boolean;
      showNetworkIconBorder?: boolean;
      loading?: boolean;
      disabled?: boolean;
      showDisabledChevron?: boolean;
      popover?: ITokenSelectorPopoverProps;
    } & IXStackProps;
    reversible?: boolean;
    // The text size of the row under the amount (value, balance, Max).
    footerSize?: 'small' | 'medium';
    // Placed before the balance
    balanceLeading?: React.ReactNode;
  } & Omit<IStackProps, 'onChange'>
>;

export function AmountInput({
  keypad,
  useNativeSelection,
  inputProps,
  enableMaxAmount,
  maxAmountText,
  hideMaxLabel,
  tokenSelectorTriggerProps,
  reversible,
  onChange,
  value,
  hasError,
  valueProps,
  balanceProps,
  balanceHelperProps,
  footerSize = 'small',
  balanceLeading,
  ...rest
}: IAmountInputFormItemProps) {
  const intl = useIntl();
  const footerText = footerSize === 'medium' ? '$bodyMd' : '$bodySm';
  const footerTextMedium =
    footerSize === 'medium' ? '$bodyMdMedium' : '$bodySmMedium';
  // Loading placeholders keep the row as tall as the text they stand in for.
  const footerSkeletonPy = footerSize === 'medium' ? '$1' : '$0.5';

  const sharedStyles = getSharedInputStyles({
    error: hasError,
  });
  // Android: the caret is held here with the amount it was placed in (none
  // once the field lets go, when it goes back to the start).
  const [selection, setSelection] = useState<{
    start: number;
    end: number;
    amount?: string;
  }>({ start: 0, end: 0 });
  // An in-app keypad (no system keyboard comes up) sets the amount from code
  // and types at its end. A caret held for an earlier amount would stay put,
  // at the start while the digits go in after it (OK-69770): it follows the
  // amount to its end instead.
  const trackSelection = platformEnv.isNativeAndroid && !useNativeSelection;
  const caretAtEnd =
    inputProps?.showSoftInputOnFocus === false &&
    selection.amount !== undefined &&
    selection.amount !== value;

  const handleChangeText = useCallback(
    (text: string) => {
      // Keep compatibility with Chinese keyboard input
      // Replace the Chinese full-width period with the standard period
      const sanitizedText = text.replace('。', '.');
      onChange?.(sanitizedText);
    },
    [onChange],
  );

  const InputElement = useMemo(() => {
    if (inputProps?.loading)
      return (
        <Stack py="$4" pb="$2.5" px="$3.5" flex={1}>
          <Skeleton h="$6" w="$24" />
        </Stack>
      );

    if (platformEnv.isNative && keypad) {
      return (
        <Stack flex={1} minWidth={0} mt="$1.5" px="$3.5">
          <AutoSizeInput
            autoSize={false}
            animated={false}
            {...keypad}
            value={value ?? ''}
            onChangeText={onChange}
            autoFocus={Boolean(inputProps?.autoFocus)}
            editable={
              !inputProps?.readonly &&
              !inputProps?.disabled &&
              inputProps?.editable !== false
            }
            fontSize={
              typeof inputProps?.fontSize === 'number'
                ? inputProps.fontSize
                : getFontSize('$heading3xl')
            }
            height={
              typeof inputProps?.height === 'number' ? inputProps.height : 44
            }
            placeholder={inputProps?.placeholder ?? '0'}
            testID={inputProps?.testID}
            accessibilityLabel={
              inputProps?.['aria-label'] ?? inputProps?.accessibilityLabel
            }
          />
        </Stack>
      );
    }

    return (
      <Input
        testID="amount-input-input-element-input"
        autoCorrect={false}
        spellCheck={false}
        autoComplete="off"
        textContentType="none"
        keyboardType="decimal-pad"
        height="$11"
        fontSize={getFontSize('$heading3xl')}
        fontWeight="600"
        size={platformEnv.isNativeAndroid ? undefined : 'large'}
        focusVisibleStyle={undefined}
        containerProps={{
          flex: 1,
          mt: '$1.5',
          borderWidth: 0,
        }}
        value={value}
        onChangeText={platformEnv.isNative ? onChange : handleChangeText}
        {...inputProps}
        {...(trackSelection && {
          selection: caretAtEnd
            ? { start: value?.length ?? 0, end: value?.length ?? 0 }
            : { start: selection.start, end: selection.end },
          onSelectionChange: (event) => {
            setSelection({ ...event.nativeEvent.selection, amount: value });
            inputProps?.onSelectionChange?.(event);
          },
          onFocus: (event) => {
            setSelection({
              start: value?.length ?? 0,
              end: value?.length ?? 0,
              amount: value,
            });
            inputProps?.onFocus?.(event);
          },
          onBlur: (event) => {
            setSelection({ start: 0, end: 0 });
            inputProps?.onBlur?.(event);
          },
        })}
      />
    );
  }, [
    inputProps,
    keypad,
    trackSelection,
    value,
    onChange,
    handleChangeText,
    selection,
    caretAtEnd,
  ]);

  const AmountElement = useMemo(() => {
    if (!valueProps) {
      return null;
    }

    if (valueProps.loading)
      return (
        <Stack py={footerSkeletonPy}>
          <Skeleton h="$3" w="$16" />
        </Stack>
      );

    return (
      <>
        <NumberSizeableText
          formatter={valueProps.formatter ?? 'value'}
          formatterOptions={{
            currency: valueProps.currency,
            tokenSymbol: valueProps.tokenSymbol,
          }}
          size={footerText}
          color={valueProps.color ?? '$textSubdued'}
          pr="$0.5"
          numberOfLines={1}
          flexShrink={1}
        >
          {valueProps.value || '0.00'}
        </NumberSizeableText>
        {valueProps.moreComponent}
        {reversible ? (
          <Icon name="SwitchVerOutline" size="$4" color="$iconSubdued" />
        ) : null}
      </>
    );
  }, [valueProps, reversible, footerSkeletonPy, footerText]);

  // A token list in a popover opens from the keyboard too (web): the
  // trigger takes focus, and Enter or Space opens the list
  const [isTokenPopoverOpen, setIsTokenPopoverOpen] = useState(false);
  const TokenSelectorTrigger = useMemo(() => {
    const {
      popover: popoverProps,
      selectedTokenImageUri,
      selectedTokenFallbackImageSource,
      selectedTokenImageRecyclingKey,
      selectedTokenImageLoading,
      selectedNetworkImageUri,
      selectedTokenSymbol,
      selectedNetworkName,
      isCustomNetwork,
      showNetworkIconBorder = true,
      loading,
      disabled,
      showDisabledChevron,
      onPress,
      ...triggerStackProps
    } = tokenSelectorTriggerProps ?? {};

    if (loading) {
      return (
        <XStack p="$3.5" pb="$2" alignItems="center" {...triggerStackProps}>
          <Skeleton w="$7" h="$7" radius="round" />
          <Stack pl="$2" py="$1.5">
            <Skeleton h="$4" w="$10" />
          </Stack>
        </XStack>
      );
    }

    const hasPopover = !!popoverProps?.content;
    const hasOnPress = !!onPress || hasPopover;
    const popoverKeyboardProps =
      hasPopover && !disabled && platformEnv.isRuntimeBrowser
        ? {
            tabIndex: 0,
            focusVisibleStyle: {
              outlineColor: '$focusRing',
              outlineWidth: 2,
              outlineStyle: 'solid',
            },
            onKeyDown: (event: {
              key: string;
              target?: unknown;
              currentTarget?: unknown;
              preventDefault: () => void;
            }) => {
              if (event.target !== event.currentTarget) {
                return;
              }
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                setIsTokenPopoverOpen(true);
              }
            },
          }
        : undefined;

    const triggerContent = (
      <XStack
        alignItems="center"
        m="$1.5"
        mb="$0"
        p="$2"
        borderRadius="$2"
        userSelect="none"
        {...(selectedTokenSymbol && {
          maxWidth: '$44',
        })}
        {...triggerStackProps}
        {...(hasOnPress && {
          role: 'button',
          hoverStyle: {
            bg: '$bgHover',
          },
          pressStyle: {
            bg: '$bgActive',
          },
        })}
        disabled={disabled}
        onPress={hasPopover ? undefined : onPress}
        {...popoverKeyboardProps}
      >
        <Stack mr="$2">
          {selectedTokenImageLoading ? (
            <Skeleton w="$7" h="$7" radius="round" />
          ) : (
            <Image
              size="$7"
              borderRadius="$full"
              src={selectedTokenImageUri}
              recyclingKey={selectedTokenImageRecyclingKey}
              placeholder={<Stack width="100%" height="100%" />}
              fallback={
                selectedTokenFallbackImageSource ? (
                  <Image
                    size="$7"
                    borderRadius="$full"
                    source={selectedTokenFallbackImageSource}
                  />
                ) : (
                  <Image.Fallback
                    borderRadius="$full"
                    alignItems="center"
                    justifyContent="center"
                    bg="$gray5"
                  >
                    <Icon
                      size="$6"
                      m="$1"
                      name="CryptoCoinOutline"
                      color="$iconSubdued"
                    />
                  </Image.Fallback>
                )
              }
            />
          )}
          {selectedNetworkImageUri ? (
            <Stack
              position="absolute"
              right="$-1"
              bottom="$-1"
              p={showNetworkIconBorder ? '$0.5' : '$0'}
              borderRadius="$full"
              flexShrink={1}
              bg={showNetworkIconBorder ? '$bgApp' : '$transparent'}
            >
              <Image
                size="$3"
                borderRadius="$full"
                src={selectedNetworkImageUri}
                placeholder={<Stack width="100%" height="100%" />}
                fallback={
                  <Image.Fallback bg="$gray5" delayMs={1000}>
                    <Icon
                      size="$3"
                      name="QuestionmarkSolid"
                      color="$iconSubdued"
                    />
                  </Image.Fallback>
                }
              />
            </Stack>
          ) : null}
          {isCustomNetwork && selectedNetworkName ? (
            <Stack
              position="absolute"
              right="$-1"
              bottom="$-1"
              p={showNetworkIconBorder ? '$0.5' : '$0'}
              borderRadius="$full"
              flexShrink={1}
              bg={showNetworkIconBorder ? '$bgApp' : '$transparent'}
            >
              <LetterAvatar size="$3" letter={selectedNetworkName[0]} />
            </Stack>
          ) : null}
        </Stack>
        <SizableText size="$headingXl" numberOfLines={1} flexShrink={1}>
          {selectedTokenSymbol ||
            intl.formatMessage({ id: ETranslations.token_selector_title })}
        </SizableText>
        {hasOnPress && (!disabled || showDisabledChevron) ? (
          <Icon
            flexShrink={0}
            name="ChevronDownSmallOutline"
            size="$5"
            mr="$-1"
            color="$iconSubdued"
          />
        ) : null}
      </XStack>
    );

    // Wrap with Popover if popover prop is provided
    if (hasPopover && !disabled) {
      return (
        <Popover
          title={popoverProps.title}
          open={isTokenPopoverOpen}
          onOpenChange={setIsTokenPopoverOpen}
          renderTrigger={triggerContent}
          renderContent={popoverProps.content}
          floatingPanelProps={{
            w: '$72',
          }}
        />
      );
    }

    return triggerContent;
  }, [intl, isTokenPopoverOpen, tokenSelectorTriggerProps]);

  const BalanceElement = useMemo(() => {
    if (!balanceProps) {
      return null;
    }
    if (balanceProps.loading) {
      return (
        <XStack m="$1" px="$2.5" py="$1" alignItems="center">
          <Stack py={footerSize === 'medium' ? '$0.5' : '$0'}>
            <Skeleton h="$4" w="$16" />
          </Stack>
          {enableMaxAmount && !hideMaxLabel ? (
            <SizableText
              pl="$1"
              size={footerTextMedium}
              color="$textPlaceholder"
            >
              {maxAmountText ??
                intl.formatMessage({ id: ETranslations.send_max })}
            </SizableText>
          ) : null}
        </XStack>
      );
    }
    if (balanceProps.value) {
      let balanceLeadingElement: ReactElement | null = null;
      if (balanceProps.iconText) {
        balanceLeadingElement = (
          <SizableText color="$textSubdued" size={footerText} mr="$1">
            {balanceProps.iconText}
          </SizableText>
        );
      } else if (!balanceProps.hideIcon && !balanceProps.valueText) {
        balanceLeadingElement = (
          <Icon name="WalletOutline" size="$4" color="$iconSubdued" mr="$1" />
        );
      }
      // Presses are ignored while the action's request is in flight, so a
      // refresh cannot be queued twice; the tint still reads as actionable.
      const balanceActionPress = balanceProps.actionLoading
        ? undefined
        : balanceProps.onPress;
      const balanceActionColor = balanceProps.onPress
        ? '$textInteractive'
        : '$textPlaceholder';
      const balanceKeyboardProps =
        balanceProps.isKeyboardPressable &&
        balanceActionPress &&
        platformEnv.isRuntimeBrowser
          ? {
              tabIndex: 0,
              focusVisibleStyle: {
                outlineColor: '$focusRing',
                outlineWidth: 2,
                outlineStyle: 'solid',
              },
              onKeyDown: (event: {
                key: string;
                target?: unknown;
                currentTarget?: unknown;
                preventDefault: () => void;
              }) => {
                if (event.target !== event.currentTarget) {
                  return;
                }
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  balanceActionPress();
                }
              },
            }
          : undefined;
      const contentComponent = (
        <XStack
          alignItems="center"
          m="$1"
          px="$2.5"
          py="$1"
          borderRadius={6}
          // RN 0.88.0, 2026-12-30. Restoring the balance action during Android
          // dismissal moved both labels independently of the outer amount box.
          collapsable={platformEnv.isNativeAndroid ? false : undefined}
          onPress={balanceActionPress}
          {...balanceKeyboardProps}
          // A button while it has an action, so a surrounding press target
          // leaves the press to it.
          role={balanceActionPress ? 'button' : undefined}
          testID={balanceProps.testID}
          {...(enableMaxAmount && balanceActionPress
            ? {
                userSelect: 'none',
                hoverStyle: {
                  bg: '$bgHover',
                },
                pressStyle: {
                  bg: '$bgActive',
                },
              }
            : undefined)}
          {...(balanceHelperProps && {
            px: '$1.5',
            mr: '$-2',
          })}
        >
          {balanceLeadingElement}
          {balanceProps.valueText ? (
            <SizableText size={footerText} color="$textSubdued">
              {balanceProps.valueText}
            </SizableText>
          ) : (
            <NumberSizeableText
              size={footerText}
              color="$textSubdued"
              formatter="balance"
            >
              {balanceProps.value ?? 0}
            </NumberSizeableText>
          )}
          {balanceProps.tokenSymbol ? (
            <SizableText pl="$1" size={footerText} color="$textSubdued">
              {balanceProps.tokenSymbol}
            </SizableText>
          ) : null}
          {enableMaxAmount && balanceProps.actionIconName ? (
            <Stack ml="$1">
              <SpinningIcon
                name={balanceProps.actionIconName}
                spinning={!!balanceProps.actionLoading}
                color={balanceActionColor}
              />
            </Stack>
          ) : null}
          {enableMaxAmount && !balanceProps.actionIconName && !hideMaxLabel ? (
            <SizableText
              pl="$1"
              size={footerTextMedium}
              color={balanceActionColor}
            >
              {maxAmountText ??
                intl.formatMessage({ id: ETranslations.send_max })}
            </SizableText>
          ) : null}
        </XStack>
      );
      if (balanceProps.popoverContent) {
        return (
          <Popover
            title=""
            showHeader={false}
            renderContent={() => balanceProps.popoverContent}
            renderTrigger={contentComponent}
          />
        );
      }
      return contentComponent;
    }
    return null;
  }, [
    balanceHelperProps,
    balanceProps,
    enableMaxAmount,
    footerSize,
    footerText,
    footerTextMedium,
    hideMaxLabel,
    intl,
    maxAmountText,
  ]);

  const balanceHelper = useMemo(() => {
    if (!balanceHelperProps) {
      return null;
    }

    return (
      <Stack
        // The glyph sits 8pt after the balance action and ends on the 14pt
        // inset the balance text keeps without a helper (the 16pt icon box
        // has a 1.33pt inset of its own).
        ml="$1"
        mr={9}
        p="$1"
        borderRadius={6}
        {...(balanceHelperProps?.onPress && {
          cursor: platformEnv.isNativeAndroid ? undefined : 'pointer',
          hoverStyle: {
            bg: '$bgHover',
          },
          pressStyle: {
            bg: '$bgActive',
          },
        })}
        onPress={balanceHelperProps?.onPress}
        testID={balanceHelperProps?.testID}
        aria-label={intl.formatMessage({
          id: ETranslations.balance_detail_button_balance,
        })}
        // A button while it has an action, so a surrounding press target
        // leaves the press to it.
        role={balanceHelperProps?.onPress ? 'button' : undefined}
      >
        <Icon name="InfoCircleOutline" color="$iconSubdued" size="$4" />
      </Stack>
    );
  }, [balanceHelperProps, intl]);

  return (
    <Stack
      borderRadius="$3"
      position="relative"
      borderWidth={sharedStyles.borderWidth}
      borderColor={sharedStyles.borderColor}
      overflow="hidden"
      borderCurve="continuous"
      {...rest}
    >
      <XStack alignItems="center">
        {InputElement}
        {TokenSelectorTrigger}
      </XStack>
      {/* A long value gives way, so the balance and Max keep their place */}
      <XStack alignItems="center" justifyContent="space-between">
        <XStack
          alignItems="center"
          flexShrink={1}
          minWidth={0}
          m="$1"
          px="$2.5"
          py="$1"
          borderRadius={6}
          disabled={balanceProps?.loading}
          onPress={valueProps?.onPress}
          {...(reversible && {
            userSelect: 'none',
            hoverStyle: {
              bg: '$bgHover',
            },
            pressStyle: {
              bg: '$bgActive',
            },
          })}
        >
          {AmountElement}
        </XStack>
        <XStack alignItems="center" flexShrink={0}>
          {balanceLeading}
          {BalanceElement}
          {balanceHelper}
        </XStack>
      </XStack>
    </Stack>
  );
}
