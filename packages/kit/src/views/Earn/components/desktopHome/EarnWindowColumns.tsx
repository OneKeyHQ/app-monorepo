import type { ReactNode } from 'react';
import { useMemo, useRef, useState } from 'react';

import { GradientMask, ScrollView, YStack } from '@onekeyhq/components';
import type { IScrollViewProps, IScrollViewRef } from '@onekeyhq/components';
import {
  PageContext,
  usePageContext,
} from '@onekeyhq/components/src/layouts/Page/PageContext';
import type { IPageFooterRef } from '@onekeyhq/components/src/layouts/Page/PageContext';
import { BasicPageFooter } from '@onekeyhq/components/src/layouts/Page/PageFooter';

import {
  EarnFormActionPlacementContext,
  EarnFormFootStripContext,
} from '../../../Staking/components/EarnFormFooter';
import { EARN_DESKTOP_OFFER_ROUTES_COLUMN_WIDTH } from '../../pages/EarnRouter/earnRouterModalSize';

import { useListOpensOnPick } from './useListOpensOnPick';

const PICKED_ROW = '[role="radio"][aria-checked="true"]';
// A row the keyboard moves to stops clear of the 20 px masks
const CLEAR_OF_MASKS = { scrollPaddingBlock: 24 } as object;

/**
 * A side's scroller. An edge with more past it fades into the window by the
 * app's own mask, so it reads as going on rather than as cut short
 */
function EarnWindowScroller({
  opensOn,
  children,
  ...props
}: IScrollViewProps & {
  /** Opens with this row in view */
  opensOn?: string;
}) {
  const scrollRef = useRef<IScrollViewRef>(null);
  useListOpensOnPick(scrollRef, opensOn);
  const [more, setMore] = useState({ above: false, below: false });
  const update = () => {
    const node: unknown = scrollRef.current?.getScrollableNode();
    if (!(node instanceof HTMLElement)) return;
    const { scrollTop, clientHeight, scrollHeight } = node;
    const above = scrollTop > 1;
    const below = scrollTop + clientHeight < scrollHeight - 1;
    setMore((last) =>
      last.above === above && last.below === below ? last : { above, below },
    );
  };
  return (
    // A layer of its own: the guide's card at the button goes over the masks
    <YStack flex={1} zIndex={0}>
      <ScrollView
        {...props}
        ref={scrollRef}
        flex={1}
        style={CLEAR_OF_MASKS}
        scrollEventThrottle={16}
        onLayout={update}
        onContentSizeChange={update}
        onScroll={update}
      >
        {children}
      </ScrollView>
      <GradientMask position="top" opacity={more.above ? 1 : 0} />
      <GradientMask position="bottom" opacity={more.below ? 1 : 0} />
    </YStack>
  );
}

/**
 * The form's side of the Earn and Loans windows, a list beside it. The form
 * scrolls over a footer of its own, so its button keeps one place whatever
 * the form shows (OK-70465) and the list has the window's height to itself
 * (OK-70240). Any Page.Footer in the form lands in it, and what the form has
 * no room for scrolls under it. `strip` is what stands over the button at all
 * times: the way to the pages behind the form
 */
export function EarnWindowFormColumn({
  strip,
  children,
}: {
  strip?: ReactNode;
  children: ReactNode;
}) {
  const page = usePageContext();
  const footerRef = useRef<IPageFooterRef>({});
  const value = useMemo(() => ({ ...page, footerRef }), [page]);
  return (
    <PageContext.Provider value={value}>
      <EarnFormActionPlacementContext.Provider value="column">
        <EarnFormFootStripContext.Provider value={strip}>
          {/* Over the list: the guide's card at the button reaches across */}
          <YStack flex={1} minWidth={0} zIndex={1}>
            <EarnWindowScroller
              keyboardShouldPersistTaps="handled"
              // The form can keep a part of it at the bottom, over the foot
              contentContainerStyle={{ flexGrow: 1 }}
            >
              {children}
            </EarnWindowScroller>
            <BasicPageFooter />
          </YStack>
        </EarnFormFootStripContext.Provider>
      </EarnFormActionPlacementContext.Provider>
    </PageContext.Provider>
  );
}

/**
 * The list's side: it scrolls by itself, level with the form at both ends.
 * It starts at the amount box and stops where the button does, 12 px over the
 * window's edge. It opens on the row picked (OK-70240)
 */
export function EarnWindowListColumn({
  testID,
  children,
}: {
  testID: string;
  children: ReactNode;
}) {
  return (
    <YStack w={EARN_DESKTOP_OFFER_ROUTES_COLUMN_WIDTH} flexShrink={0} mb="$3">
      <EarnWindowScroller opensOn={PICKED_ROW} testID={testID}>
        {/* The form's own 10 px top under the header */}
        <YStack pt="$2.5" pr="$2">
          {children}
        </YStack>
      </EarnWindowScroller>
    </YStack>
  );
}
