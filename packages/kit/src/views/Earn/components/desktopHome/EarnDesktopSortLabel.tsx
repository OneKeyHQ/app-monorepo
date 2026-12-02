import { useState } from 'react';

import { useIntl } from 'react-intl';

import { Icon, SizableText, Tooltip, XStack } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { buildKeyboardPressProps } from './earnDesktopPressable';

export type IEarnDesktopSortDirection = 'asc' | 'desc';

export type IEarnDesktopSortState<TKey extends string> = {
  key: TKey;
  direction: IEarnDesktopSortDirection;
};

// A column's label that sorts the list by it, as the Market list's labels
// do. The Earn and Loans tables share it, so a header reads and answers the
// same on both tabs. No current sort: the list keeps its own order
export function EarnDesktopSortLabel<TKey extends string>({
  children,
  sort,
  current,
  onPress,
  testID,
  hint,
}: {
  children: string;
  sort: TKey;
  current: IEarnDesktopSortState<TKey> | undefined;
  onPress: (sort: TKey) => void;
  testID?: string;
  hint?: string;
}) {
  const intl = useIntl();
  const [hintOpen, setHintOpen] = useState(false);
  const isActive = current?.key === sort;
  const directionLabel =
    platformEnv.isDesktop && isActive
      ? intl.formatMessage({
          id:
            current.direction === 'desc'
              ? ETranslations.high_to_low__action
              : ETranslations.low_to_high__action,
        })
      : undefined;
  const accessibleLabel =
    hint || directionLabel
      ? [children, directionLabel, hint].filter(Boolean).join('. ')
      : undefined;
  let iconName:
    | 'ChevronGrabberVerOutline'
    | 'ChevronDownSmallOutline'
    | 'ChevronTopSmallOutline' = 'ChevronGrabberVerOutline';
  if (isActive) {
    iconName =
      current.direction === 'desc'
        ? 'ChevronDownSmallOutline'
        : 'ChevronTopSmallOutline';
  }
  const handlePress = () => onPress(sort);
  const trigger = (
    <XStack
      testID={testID}
      role="button"
      aria-pressed={isActive}
      aria-label={accessibleLabel}
      ai="center"
      gap="$0.5"
      cursor="pointer"
      userSelect="none"
      hitSlop={8}
      onPress={handlePress}
      {...buildKeyboardPressProps(handlePress, 2)}
    >
      <SizableText
        size="$bodySmMedium"
        color={isActive ? '$text' : '$textSubdued'}
        numberOfLines={1}
        textDecorationLine={hint ? 'underline' : undefined}
        textDecorationStyle={hint ? 'dotted' : undefined}
      >
        {children}
      </SizableText>
      <Icon
        name={iconName}
        size="$4"
        color={isActive ? '$icon' : '$iconSubdued'}
      />
    </XStack>
  );
  if (!hint) return trigger;
  return (
    <Tooltip
      placement="bottom-end"
      open={hintOpen}
      onOpenChange={setHintOpen}
      renderTrigger={
        <XStack
          onFocus={() => setHintOpen(true)}
          onBlur={() => setHintOpen(false)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') setHintOpen(false);
          }}
        >
          {trigger}
        </XStack>
      }
      contentProps={{ maxWidth: 258, px: '$4', py: '$4' }}
      renderContent={<SizableText size="$bodyMd">{hint}</SizableText>}
    />
  );
}
