import type { ReactNode } from 'react';

import {
  Icon,
  SizableText,
  Skeleton,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IIconProps, IKeyOfIcons } from '@onekeyhq/components';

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
