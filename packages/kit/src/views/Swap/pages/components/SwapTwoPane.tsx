import type { ComponentProps } from 'react';

import { YStack } from '@onekeyhq/components';

import type { ISwapFormPane } from '../../utils/swapTradePaneLayout';

// Width the form keeps beside the pane on a foldable iPhone. The page on the
// folded screen is this wide, so on unfold the form neither moves nor resizes
// and nothing inside it shifts.
const FORM_WIDTH = 342;
// The $5 gap between the form and the pane, in points.
export const SWAP_TWO_PANE_GAP = 20;
// Narrowest width the pane is shown at. A row without room for it beside the
// form hides it.
const MIN_PANE_WIDTH = 340;
// Narrowest row the form and the pane fit side by side in.
export const SWAP_TWO_PANE_MIN_ROW_WIDTH =
  FORM_WIDTH + SWAP_TWO_PANE_GAP + MIN_PANE_WIDTH;
// Share of a row's free space the form and the pane take. Beside the pane
// the form's share rounds to nothing, so it keeps its width; alone on its
// line it takes the whole line, as it does on a phone.
const FORM_GROW = 1;
const PANE_GROW = 100_000;
// Width of a hidden pane: wider than any row, so it wraps onto a line of its
// own under the form and leaves the form the whole row.
const HIDDEN_PANE_WIDTH = 100_000;

type IColumnProps = ComponentProps<typeof YStack>;

// The two columns of a wrapping row: a trade form, and the pane beside it.
export function SwapTwoPaneForm(props: IColumnProps) {
  return (
    <YStack
      flexGrow={FORM_GROW}
      flexShrink={1}
      flexBasis={FORM_WIDTH}
      minWidth={0}
      {...props}
    />
  );
}

export function SwapTwoPaneSide({
  pane,
  ...props
}: IColumnProps & { pane: ISwapFormPane }) {
  return (
    <YStack
      flexGrow={pane.isEven ? FORM_GROW : PANE_GROW}
      flexShrink={1}
      // A pane that hides and shows on rotation sets its size with `width`, not
      // `flexBasis`: Yoga keeps the flex basis it computed for a laid out node
      // and Fabric does not clear it when only the flexBasis value changes, so
      // the pane would keep its old place after the window rotates. A `width`
      // is read again on every layout.
      width={pane.isHidden ? HIDDEN_PANE_WIDTH : MIN_PANE_WIDTH}
      minWidth={0}
      {...props}
    />
  );
}
