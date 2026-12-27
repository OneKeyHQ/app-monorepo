import type { ReactNode } from 'react';
import { useMemo, useRef } from 'react';

import { ScrollView, YStack } from '@onekeyhq/components';
import type { IScrollViewRef } from '@onekeyhq/components';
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
import { useScrollEdgeFade } from './useScrollEdgeFade';

const PICKED_ROW = '[role="radio"][aria-checked="true"]';

/**
 * The form's side of the Earn and Loans windows, a list beside it. The form
 * scrolls over a footer of its own, so its button keeps one place whatever
 * the form shows (OK-70465) and the list has the window's height to itself
 * (OK-70240). Any Page.Footer in the form lands in it, and what the form has
 * no room for fades out over it. `strip` is what stands over the button at all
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
  const { fadeStyle, scrollProps } = useScrollEdgeFade('vertical');
  return (
    <PageContext.Provider value={value}>
      <EarnFormActionPlacementContext.Provider value="column">
        <EarnFormFootStripContext.Provider value={strip}>
          {/* Over the list: the guide's card at the button reaches across */}
          <YStack flex={1} minWidth={0} zIndex={1}>
            <YStack flex={1} style={fadeStyle}>
              <ScrollView
                flex={1}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                // The form can keep a part of it at the bottom, over the foot
                contentContainerStyle={{ flexGrow: 1 }}
                {...scrollProps}
              >
                {children}
              </ScrollView>
            </YStack>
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
 * window's edge, and the rows past that line fade out. It opens on the row
 * picked (OK-70240)
 */
export function EarnWindowListColumn({
  testID,
  children,
}: {
  testID: string;
  children: ReactNode;
}) {
  const scrollRef = useRef<IScrollViewRef>(null);
  const { fadeStyle, scrollProps } = useScrollEdgeFade('vertical');
  useListOpensOnPick(scrollRef, PICKED_ROW);
  return (
    <YStack
      w={EARN_DESKTOP_OFFER_ROUTES_COLUMN_WIDTH}
      flexShrink={0}
      mb="$3"
      style={fadeStyle}
    >
      <ScrollView ref={scrollRef} testID={testID} flex={1} {...scrollProps}>
        {/* The form's own 10 px top under the header */}
        <YStack pt="$2.5" pr="$2">
          {children}
        </YStack>
      </ScrollView>
    </YStack>
  );
}
