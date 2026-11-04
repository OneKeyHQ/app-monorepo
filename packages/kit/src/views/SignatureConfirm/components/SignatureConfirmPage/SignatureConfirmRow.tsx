import type { ReactNode } from 'react';

import {
  Icon,
  SizableText,
  Skeleton,
  XStack,
  YStack,
} from '@onekeyhq/components';

// A line of the confirm page: what it is on the left, its value on the right. A row that opens something ends in ›.
export function SignatureConfirmRow({
  label,
  alignTop,
  onPress,
  children,
}: {
  label: ReactNode;
  alignTop?: boolean;
  onPress?: () => void;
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
        <XStack flexShrink={1} alignItems="center" gap="$1">
          {value}
          <Icon
            name="ChevronRightSmallOutline"
            size="$5"
            color="$iconSubdued"
            mr="$-1"
          />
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
