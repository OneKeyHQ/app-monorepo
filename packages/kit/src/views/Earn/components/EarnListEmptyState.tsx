import { Children } from 'react';
import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  SizableText,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

/** A bar or a circle in an empty list's ghost rows */
export function EarnEmptyPlaceholder({
  width,
  height = 12,
}: {
  width: number;
  height?: number;
}) {
  return <Stack w={width} h={height} borderRadius="$full" bg="$bgActive" />;
}

const GHOST_MASK = {
  WebkitMaskImage: 'linear-gradient(180deg, #000 10%, transparent 100%)',
  maskImage: 'linear-gradient(180deg, #000 10%, transparent 100%)',
};
// Native has no CSS mask: the rows fade in steps instead
const NATIVE_GHOST_OPACITY = [0.8, 0.45, 0.15];

/**
 * A list with nothing to show, in its own frame: faded rows in the list's
 * row shape where its rows would be, one line saying why, and an action only
 * where one can change it. The list's filters and header stay above it.
 */
export function EarnEmptyFrame({
  ghost,
  title,
  action,
  testID,
}: {
  /** The list's own rows, as outlines */
  ghost: ReactNode;
  title: string;
  action?: ReactNode;
  testID?: string;
}) {
  const rows = Children.toArray(ghost);
  return (
    <YStack testID={testID}>
      <YStack
        testID="earn-empty-ghost"
        pointerEvents="none"
        aria-hidden
        style={platformEnv.isNative ? undefined : GHOST_MASK}
      >
        {platformEnv.isNative
          ? rows.map((row, index) => (
              <YStack
                key={index}
                opacity={
                  NATIVE_GHOST_OPACITY[
                    Math.min(index, NATIVE_GHOST_OPACITY.length - 1)
                  ]
                }
              >
                {row}
              </YStack>
            ))
          : rows}
      </YStack>
      <YStack ai="center" px="$pagePadding" pt="$1" pb="$8" gap="$3">
        <SizableText size="$headingMd" textAlign="center">
          {title}
        </SizableText>
        {action}
      </YStack>
    </YStack>
  );
}

// A token row's outline, as the Earn lists draw their rows: the logo, the
// name, the figure at the end
const GHOST_ROW_WIDTHS = [1, 0.78, 0.9];
function GhostTokenRow({ factor }: { factor: number }) {
  return (
    // The ListItem rows' frame, drawn here: the kit's ListItem would bring
    // avatars and the background API to every list that imports this
    <XStack ai="center" minHeight={56} gap="$3" py="$2" px="$3" mx="$2">
      <EarnEmptyPlaceholder width={32} height={32} />
      <YStack flex={1}>
        <EarnEmptyPlaceholder width={Math.round(60 * factor)} />
      </YStack>
      <EarnEmptyPlaceholder width={Math.round(92 * factor)} />
    </XStack>
  );
}

/**
 * An Earn list with no rows, under the list's header rather than in place of
 * it.
 *
 * The two empty states are deliberately different. A filtered miss is the
 * user's own query coming back empty. An unfiltered miss means the data itself
 * is absent — telling the user "no search results" there would misread an
 * outage or an empty category as something they typed.
 */
export function EarnListEmptyState({
  isFiltered,
  onReset,
  resetTestID,
  ghost,
  title,
}: {
  isFiltered: boolean;
  /** Clears the filters a miss came from, where a list sets some itself */
  onReset?: () => void;
  resetTestID?: string;
  /** The list's own row shape; token rows by default */
  ghost?: ReactNode;
  /** What the list is missing, where "No data" says too little */
  title?: string;
}) {
  const intl = useIntl();
  return (
    <EarnEmptyFrame
      testID="earn-list-empty"
      ghost={
        ghost ??
        GHOST_ROW_WIDTHS.map((factor) => (
          <GhostTokenRow key={factor} factor={factor} />
        ))
      }
      title={
        title ??
        intl.formatMessage({
          id: isFiltered
            ? ETranslations.global_search_no_results_title
            : ETranslations.global_no_data,
        })
      }
      action={
        isFiltered && onReset ? (
          <Button
            testID={resetTestID}
            size="small"
            variant="secondary"
            onPress={onReset}
          >
            {intl.formatMessage({ id: ETranslations.global_reset })}
          </Button>
        ) : undefined
      }
    />
  );
}
