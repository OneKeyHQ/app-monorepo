import { memo, useCallback, useMemo } from 'react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { SizableText, Stack, YStack } from '../../primitives';

import type { IDateRange, IDateRangePreset } from './type';

function isSameDay(a: Date | null, b: Date | null): boolean {
  if (!a || !b) return false;
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

// The preset the value matches. A value with no start matches an open-ended
// preset (such as "All time") that has no start either.
export function getActivePresetIndex(
  presets: IDateRangePreset[],
  value: IDateRange | undefined,
): number {
  if (!value?.start) {
    return presets.findIndex((preset) => !preset.getRange().start);
  }
  if (!value.end) return -1;
  return presets.findIndex((preset) => {
    const range = preset.getRange();
    return (
      isSameDay(range.start, value.start) && isSameDay(range.end, value.end)
    );
  });
}

export const PRESETS_SIDEBAR_WIDTH = 156;

// Menu-item styling shared with the app's sidebars: one text style for every
// item, the active one marked by its background only.
const hoverStyleConst = { backgroundColor: '$bgHover' } as const;
const pressStyleConst = { backgroundColor: '$bgActive' } as const;
const focusVisibleStyleConst = {
  outlineWidth: 2,
  outlineStyle: 'solid',
  // The theme's focusRing gray is about 1.6:1 against the menu, under the 3:1
  // a focus indicator needs.
  outlineColor: '$iconSubdued',
  outlineOffset: -2,
} as const;

function PresetItem({
  label,
  isActive,
  preset,
  onPress,
}: {
  label: string;
  isActive: boolean;
  preset: IDateRangePreset;
  onPress: (preset: IDateRangePreset) => void;
}) {
  const handlePress = useCallback(() => {
    onPress(preset);
  }, [onPress, preset]);
  // Tamagui leaves a pressable Stack out of the tab order on web and doesn't
  // press it with Enter or Space, so the item takes the button role there.
  const handleKeyDown = useCallback(
    (event: { key: string; repeat?: boolean; preventDefault: () => void }) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      // A held key repeats; one press picks once.
      if (!event.repeat) onPress(preset);
    },
    [onPress, preset],
  );

  return (
    <Stack
      paddingHorizontal="$3"
      paddingVertical="$2"
      borderRadius="$2"
      cursor="default"
      backgroundColor={isActive ? '$bgActive' : 'transparent'}
      hoverStyle={isActive ? undefined : hoverStyleConst}
      pressStyle={pressStyleConst}
      focusVisibleStyle={focusVisibleStyleConst}
      onPress={handlePress}
      {...(platformEnv.isRuntimeBrowser
        ? {
            role: 'button' as const,
            tabIndex: 0,
            'aria-pressed': isActive,
            onKeyDown: handleKeyDown,
          }
        : null)}
    >
      <SizableText size="$bodyMdMedium" color="$text" userSelect="none">
        {label}
      </SizableText>
    </Stack>
  );
}

export const PresetsSidebar = memo(
  ({
    presets,
    value,
    onSelect,
  }: {
    presets: IDateRangePreset[];
    value?: IDateRange;
    onSelect: (range: IDateRange) => void;
  }) => {
    const activeIndex = useMemo(
      () => getActivePresetIndex(presets, value),
      [presets, value],
    );

    const handlePress = useCallback(
      (preset: IDateRangePreset) => {
        onSelect(preset.getRange());
      },
      [onSelect],
    );

    return (
      // Vertical padding centers the first item on the calendar header row
      // ($4 panel padding + half the 24px nav row - half the 36px item).
      <YStack
        width={PRESETS_SIDEBAR_WIDTH}
        borderRightWidth={1}
        borderRightColor="$borderSubdued"
        paddingVertical="$2.5"
        paddingHorizontal="$2"
        gap="$0.5"
      >
        {presets.map((preset, index) => (
          <PresetItem
            key={preset.label}
            label={preset.label}
            isActive={index === activeIndex}
            preset={preset}
            onPress={handlePress}
          />
        ))}
      </YStack>
    );
  },
);

PresetsSidebar.displayName = 'PresetsSidebar';
