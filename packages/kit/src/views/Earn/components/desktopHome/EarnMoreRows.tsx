import type { ReactElement } from 'react';

import { useReducedMotion } from 'react-native-reanimated';

import { XStack, YStack } from '@onekeyhq/components';
import { EarnFormFold } from '@onekeyhq/kit/src/components/EarnFormFold';

import { getListFoldTiming } from '../../utils/earnListFoldTiming';
import { getListRowMotion } from '../../utils/earnListMotion';

import { EarnMoreToggle } from './EarnMoreToggle';

/**
 * The rows of a list past its first ones, behind "Show N more": they unfold
 * under the first rows, and fade as they fold. The holdings list and Your
 * loans share it
 */
export function EarnMoreRows({
  rows,
  isExpanded,
  onToggle,
  testID,
}: {
  /** Each with its key */
  rows: ReactElement[];
  isExpanded: boolean;
  onToggle: () => void;
  /** The toggle's */
  testID: string;
}) {
  const reduceMotion = useReducedMotion();
  return (
    <>
      <EarnFormFold
        shows={isExpanded}
        {...getListFoldTiming(isExpanded, reduceMotion)}
      >
        <YStack gap="$2" pt="$2">
          {rows.map((row, index) => (
            <YStack key={row.key} {...getListRowMotion(index, reduceMotion)}>
              {row}
            </YStack>
          ))}
        </YStack>
      </EarnFormFold>
      {/* On the tiles' content edge, under their logos */}
      <XStack pl="$4">
        <EarnMoreToggle
          testID={testID}
          count={rows.length}
          isExpanded={isExpanded}
          onPress={onToggle}
        />
      </XStack>
    </>
  );
}
