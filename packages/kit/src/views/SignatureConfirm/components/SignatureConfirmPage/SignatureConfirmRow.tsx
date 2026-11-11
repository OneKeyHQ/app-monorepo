import { useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';

import { useController } from 'react-hook-form';
import { useIntl } from 'react-intl';
import { StyleSheet } from 'react-native';

import {
  Icon,
  Input,
  SizableText,
  Skeleton,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type {
  IIconProps,
  IKeyOfIcons,
  IXStackProps,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { useIsConfirmWide } from '../ConfirmSheet/ConfirmModalSize';

import type {
  Control,
  FieldValues,
  Path,
  UseControllerProps,
} from 'react-hook-form';

// With a keyboard, a focused button acts as a real one does: Enter when it goes down, Space when it comes up. A key held
// down never repeats the press, so holding Enter can't wait out a fill and confirm.
export function getSignGuardKeyProps(onPress: (() => void) | undefined) {
  return {
    tabIndex: 0,
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      if (event.key !== 'Enter' && event.key !== ' ') {
        return;
      }
      event.preventDefault();
      if (event.key === 'Enter' && !event.repeat) {
        onPress?.();
      }
    },
    onKeyUp: (event: KeyboardEvent<HTMLElement>) => {
      if (event.key !== ' ') {
        return;
      }
      event.preventDefault();
      onPress?.();
    },
  };
}

// On the web, keeps what can't be used right now out of Tab and the screen reader: a page covered by the one pushed over
// it, or what is only a picture of a control (the switch drawn in a line that is the switch). Native has no tab order.
export function setInertOnWeb(element: unknown, isInert: boolean) {
  if (platformEnv.isNative || !element) {
    return;
  }
  if (isInert) {
    (element as HTMLElement).setAttribute('inert', '');
  } else {
    (element as HTMLElement).removeAttribute('inert');
  }
}

export function markInertOnWeb(element: unknown) {
  setInertOnWeb(element, true);
}

// Keyboard focus on a row: a 2 px ring just inside it, as the app's list items.
const ROW_FOCUS_RING = {
  outlineWidth: 2,
  outlineOffset: -2,
  outlineStyle: 'solid',
  outlineColor: '$focusRing',
} as const;

// With a keyboard, a trigger is reached with Tab, and Enter or Space clicks it, so one whose press its owner wires (a
// popover's, a menu's) opens the same way.
export const SIGNATURE_CONFIRM_TRIGGER_KEYS = platformEnv.isNative
  ? undefined
  : {
      tabIndex: 0 as const,
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
        if (event.key !== 'Enter' && event.key !== ' ') {
          return;
        }
        event.preventDefault();
        if (event.key === 'Enter' && !event.repeat) {
          event.currentTarget.click();
        }
      },
      onKeyUp: (event: KeyboardEvent<HTMLElement>) => {
        if (event.key !== ' ') {
          return;
        }
        event.preventDefault();
        event.currentTarget.click();
      },
    };

// A small trigger (an ⓘ) pressed in place: dims when pressed, a step lighter under a mouse pointer, ringed with keyboard
// focus.
export const SIGNATURE_CONFIRM_TRIGGER_PROPS = {
  role: 'button' as const,
  cursor: 'pointer',
  borderRadius: '$1',
  pressStyle: { opacity: 0.6 },
  hoverStyle: { opacity: 0.8 },
  focusVisibleStyle: {
    outlineWidth: 2,
    outlineOffset: 2,
    outlineStyle: 'solid',
    outlineColor: '$focusRing',
  } as const,
  ...SIGNATURE_CONFIRM_TRIGGER_KEYS,
};

// What makes a line of the page open something: pressed it dims; with a mouse it lights up under the pointer; with a
// keyboard Tab reaches it, Enter or Space opens it, and it is ringed while focused.
export function getSignatureConfirmPressProps(onPress: () => void) {
  return {
    role: 'button' as const,
    cursor: 'pointer',
    pressStyle: { opacity: 0.6 },
    hoverStyle: { bg: '$bgHover' },
    focusVisibleStyle: ROW_FOCUS_RING,
    ...(platformEnv.isNative ? undefined : getSignGuardKeyProps(onPress)),
    onPress,
  };
}

// In a window already open, the labels are a column and every value starts on one line, 16 after it.
export const SIGNATURE_CONFIRM_LABEL_COLUMN = 132;

// A line of the confirm page: what it is on the left, its value on the right. A row that opens something ends in ›, or
// in ⇕ when it opens choices (the network fee). In a window already open, the value follows the label's column, and the
// › moves to the row's end; the ⇕ stays by its value.
export function SignatureConfirmRow({
  label,
  alignTop,
  onPress,
  trailingIcon = 'ChevronRightSmallOutline',
  children,
}: {
  label: ReactNode;
  alignTop?: boolean;
  onPress?: () => void;
  trailingIcon?: IKeyOfIcons;
  children: ReactNode;
}) {
  const isWide = useIsConfirmWide();
  const isMarkAtEnd = isWide && trailingIcon === 'ChevronRightSmallOutline';
  const value = (
    <YStack
      flexShrink={1}
      alignItems={isWide ? 'flex-start' : 'flex-end'}
      gap="$1"
      {...(isMarkAtEnd ? { flex: 1, minWidth: 0 } : null)}
    >
      {children}
    </YStack>
  );
  const labelNode =
    typeof label === 'string' ? (
      <SizableText size="$bodyMd" color="$textSubdued" flexShrink={0}>
        {label}
      </SizableText>
    ) : (
      label
    );
  return (
    <XStack
      py="$3"
      gap="$4"
      justifyContent={isWide ? 'flex-start' : 'space-between'}
      alignItems={alignTop ? 'flex-start' : 'center'}
      {...(onPress
        ? {
            ...getSignatureConfirmPressProps(onPress),
            // Its hover reaches a little past the words.
            mx: '$-2',
            px: '$2',
            borderRadius: '$2',
            borderCurve: 'continuous' as const,
            // One element for a screen reader, its label and value read together; a label with controls of its own
            // keeps them reachable.
            ...(platformEnv.isNative && typeof label === 'string'
              ? { tabIndex: 0 as const }
              : undefined),
          }
        : null)}
    >
      {isWide ? (
        <YStack width={SIGNATURE_CONFIRM_LABEL_COLUMN} flexShrink={0}>
          {labelNode}
        </YStack>
      ) : (
        labelNode
      )}
      {onPress ? (
        // The mark sits by the value's first line; what is under it (a reason, a badge) runs on below.
        <XStack
          flexShrink={1}
          alignItems="flex-start"
          gap="$1"
          {...(isMarkAtEnd ? { flex: 1 } : null)}
        >
          {value}
          <Icon name={trailingIcon} size="$5" color="$iconSubdued" mr="$-1" />
        </XStack>
      ) : (
        value
      )}
    </XStack>
  );
}

// Show more: the word between two lines that folds the rows under it away, on the confirm page and in history (S8.1).
export function SignatureConfirmMoreToggle({
  isOpen,
  onPress,
}: {
  isOpen: boolean;
  onPress?: () => void;
}) {
  const intl = useIntl();
  return (
    <XStack
      aria-expanded={isOpen}
      alignItems="center"
      gap="$3"
      py="$3"
      {...(onPress
        ? {
            ...getSignatureConfirmPressProps(onPress),
            hoverStyle: { opacity: 0.8 },
            borderRadius: '$2',
          }
        : null)}
    >
      <YStack flex={1} height={StyleSheet.hairlineWidth} bg="$borderSubdued" />
      <XStack alignItems="center" gap="$0.5">
        <SizableText size="$bodyMd" color="$textSubdued">
          {intl.formatMessage({
            id: isOpen
              ? ETranslations.global_show_less
              : ETranslations.global_show_more,
          })}
        </SizableText>
        <Icon
          name={isOpen ? 'ChevronTopSmallOutline' : 'ChevronDownSmallOutline'}
          size="$5"
          color="$iconSubdued"
        />
      </XStack>
      <YStack flex={1} height={StyleSheet.hairlineWidth} bg="$borderSubdued" />
    </XStack>
  );
}

// While the request is read, a row is two bars as tall as its words (S1.1).
export function SignatureConfirmSkeletonRow({
  labelWidth,
  valueWidth,
}: {
  labelWidth: number;
  valueWidth: number;
}) {
  const isWide = useIsConfirmWide();
  const labelBar = <Skeleton width={labelWidth} height="$3" radius={8} />;
  return (
    <XStack
      py="$4"
      gap="$4"
      justifyContent={isWide ? 'flex-start' : 'space-between'}
      alignItems="center"
    >
      {isWide ? (
        <YStack width={SIGNATURE_CONFIRM_LABEL_COLUMN}>{labelBar}</YStack>
      ) : (
        labelBar
      )}
      <Skeleton width={valueWidth} height="$3" radius={8} />
    </XStack>
  );
}

// What stands in the way of a row, in a card under it: a balance short of the fee, a fee that couldn't be estimated.
// The whole card opens what fixes it (›), or it carries its own action.
export function SignatureConfirmRowNote({
  icon,
  iconColor = '$iconCritical',
  title,
  description,
  action,
  onPress,
}: {
  icon: IKeyOfIcons;
  iconColor?: IIconProps['color'];
  title: string;
  description?: string;
  action?: ReactNode;
  onPress?: () => void;
}) {
  return (
    <XStack
      gap="$2"
      px="$4"
      py="$3.5"
      borderRadius="$3"
      borderCurve="continuous"
      borderWidth="$px"
      borderColor="$borderSubdued"
      bg="$bgSubdued"
      alignItems={description ? 'flex-start' : 'center'}
      {...(onPress ? getSignatureConfirmPressProps(onPress) : null)}
    >
      <Icon name={icon} size="$5" color={iconColor} />
      <YStack flex={1} minWidth={0} gap="$1">
        <SizableText size="$bodyMdMedium">{title}</SizableText>
        {description ? (
          <SizableText size="$bodyMd" color="$textSubdued">
            {description}
          </SizableText>
        ) : null}
      </YStack>
      {action}
      {onPress && !action ? (
        <Icon
          name="ChevronRightSmallOutline"
          size="$5"
          color="$iconSubdued"
          alignSelf="center"
        />
      ) : null}
    </XStack>
  );
}

// A field of the confirm page (the custom fee's, the nonce): what it is at the left, its value in a small field at the
// right. The field in use is ringed (T3.4); what stands in its way runs under the row.
export function SignatureConfirmFieldRow<T extends FieldValues>({
  control,
  name,
  rules,
  label,
  labelAddon,
  description,
  unit,
  isInteger,
  fieldWidth,
  placeholder,
  alert,
  testID,
  onFocus,
}: {
  control: Control<T>;
  name: Path<T>;
  rules: UseControllerProps<T>['rules'];
  label: string;
  // Beside the label: a way to learn what the field is.
  labelAddon?: ReactNode;
  description?: string;
  unit?: string;
  isInteger?: boolean;
  fieldWidth?: number;
  placeholder?: string;
  alert?: string;
  testID?: string;
  onFocus?: () => void;
}) {
  const { field, fieldState } = useController({ control, name, rules });
  const isWide = useIsConfirmWide();
  const [isFocused, setIsFocused] = useState(false);
  const errorMessage = fieldState.error?.message;
  let ringColor: IXStackProps['borderColor'] = '$transparent';
  // Red only with words saying what the field takes; a field left empty just keeps Save off.
  if (errorMessage) {
    ringColor = '$borderCritical';
  } else if (isFocused) {
    ringColor = '$borderActive';
  }
  // Room for a base fee to nine places with its unit; a long unit (micro-lamports) takes more.
  let width = (unit?.length ?? 0) > 6 ? 200 : 160;
  if (fieldWidth) {
    width = fieldWidth;
  }
  return (
    <YStack py="$3" gap="$1.5">
      <XStack
        alignItems="center"
        justifyContent={isWide ? 'flex-start' : 'space-between'}
        gap="$4"
      >
        <YStack
          flexShrink={1}
          gap="$0.5"
          {...(isWide
            ? { width: SIGNATURE_CONFIRM_LABEL_COLUMN, flexShrink: 0 }
            : null)}
        >
          <XStack alignItems="center" gap="$1">
            <SizableText size="$bodyMd" color="$textSubdued">
              {label}
            </SizableText>
            {labelAddon}
          </XStack>
          {description ? (
            <SizableText size="$bodySm" color="$textSubdued">
              {description}
            </SizableText>
          ) : null}
        </YStack>
        <Input
          ref={field.ref}
          testID={testID}
          aria-label={label}
          value={String(field.value ?? '')}
          placeholder={placeholder}
          onChangeText={field.onChange}
          onFocus={() => {
            setIsFocused(true);
            onFocus?.();
          }}
          onBlur={() => {
            setIsFocused(false);
            field.onBlur();
          }}
          keyboardType={isInteger ? 'number-pad' : 'decimal-pad'}
          size="small"
          h={32}
          pl="$2.5"
          pr={unit ? '$1' : '$2.5'}
          textAlign="right"
          containerProps={{
            width,
            bg: '$bgStrong',
            borderWidth: 2,
            borderColor: ringColor,
          }}
          addOns={
            unit
              ? [
                  {
                    renderContent: (
                      <XStack h="100%" alignItems="center" pr="$2.5">
                        <SizableText size="$bodyMd" color="$textSubdued">
                          {unit}
                        </SizableText>
                      </XStack>
                    ),
                  },
                ]
              : undefined
          }
        />
      </XStack>
      {errorMessage || alert ? (
        // An error says what the field can take behind a mark, so it isn't told by color alone.
        <XStack gap="$1" alignItems="flex-start">
          {errorMessage ? (
            <Icon
              name="ErrorOutline"
              size="$4"
              color="$iconCritical"
              mt="$0.5"
            />
          ) : null}
          <SizableText
            flexShrink={1}
            size="$bodySm"
            color={errorMessage ? '$textCritical' : '$textCaution'}
          >
            {errorMessage || alert}
          </SizableText>
        </XStack>
      ) : null}
    </YStack>
  );
}
