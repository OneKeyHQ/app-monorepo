import { Easing } from 'react-native-reanimated';

import type { IHeightTransitionProps } from '@onekeyhq/components';

import { LIST_FOLD_MS, LIST_OPEN_MS } from './earnListMotion';

// The list's fade as it opens and folds (the "quick" ease's length)
const LIST_FADE_MS = 150;
// The smooth curve for Reanimated, made when a fold first moves
let listSmoothEasing: IHeightTransitionProps['easing'];
const getListSmoothEasing = () => {
  if (!listSmoothEasing) {
    listSmoothEasing = Easing.bezier(0.2, 0, 0, 1);
  }
  return listSmoothEasing;
};

/**
 * A list's fold through the shared HeightTransition, whose height and fade
 * follow the open state: nothing is left to finish when a fold is cut short.
 * Reduced motion: at once.
 *
 * Apart from earnListMotion, whose lengths are also read by parts that
 * animate nothing themselves: this one brings Reanimated with it
 */
export const getListFoldTiming = (
  isOpen: boolean,
  reduceMotion?: boolean,
): Pick<IHeightTransitionProps, 'duration' | 'opacityDuration' | 'easing'> =>
  reduceMotion
    ? { duration: 0 }
    : {
        duration: isOpen ? LIST_OPEN_MS : LIST_FOLD_MS,
        opacityDuration: LIST_FADE_MS,
        easing: getListSmoothEasing(),
      };
