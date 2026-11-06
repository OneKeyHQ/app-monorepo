import { useState } from 'react';
import type { ReactNode } from 'react';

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

import type {
  Control,
  FieldValues,
  Path,
  UseControllerProps,
} from 'react-hook-form';

// A line of the confirm page: what it is on the left, its value on the right. A row that opens something ends in ›, or
// in ⇕ when it opens choices (the network fee).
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
  const value = (
    <YStack flexShrink={1} alignItems="flex-end" gap="$1">
      {children}
    </YStack>
  );
  return (
    <XStack
      py="$3"
      gap="$4"
      justifyContent="space-between"
      alignItems={alignTop ? 'flex-start' : 'center'}
      {...(onPress
        ? {
            role: 'button' as const,
            cursor: 'pointer',
            pressStyle: { opacity: 0.6 },
            onPress,
          }
        : null)}
    >
      {typeof label === 'string' ? (
        <SizableText size="$bodyMd" color="$textSubdued" flexShrink={0}>
          {label}
        </SizableText>
      ) : (
        label
      )}
      {onPress ? (
        // The mark sits by the value's first line; what is under it (a reason, a badge) runs on below.
        <XStack flexShrink={1} alignItems="flex-start" gap="$1">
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
      role="button"
      aria-expanded={isOpen}
      alignItems="center"
      gap="$3"
      py="$3"
      {...(onPress ? { cursor: 'pointer', onPress } : null)}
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
  return (
    <XStack py="$4" gap="$4" justifyContent="space-between" alignItems="center">
      <Skeleton width={labelWidth} height="$3" radius={8} />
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
      {...(onPress
        ? {
            role: 'button' as const,
            cursor: 'pointer',
            pressStyle: { opacity: 0.6 },
            onPress,
          }
        : null)}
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
  const [isFocused, setIsFocused] = useState(false);
  const errorMessage = fieldState.error?.message;
  let ringColor: IXStackProps['borderColor'] = '$transparent';
  if (fieldState.error) {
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
      <XStack alignItems="center" justifyContent="space-between" gap="$4">
        <YStack flexShrink={1} gap="$0.5">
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
        <SizableText
          size="$bodySm"
          color={errorMessage ? '$textCritical' : '$textCaution'}
        >
          {errorMessage || alert}
        </SizableText>
      ) : null}
    </YStack>
  );
}
