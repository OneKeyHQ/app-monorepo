import type { ReactNode } from 'react';
import { useId } from 'react';

import { Accordion, Icon, Stack } from '@onekeyhq/components';
import {
  ANIMATE_ONLY_OPACITY,
  ANIMATE_ONLY_TRANSFORM,
} from '@onekeyhq/components/src/utils/animationConstants';
import { isEarnDesktopDesignPlatform } from '@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout';

const ROW_HIGHLIGHT = {
  hoverStyle: { bg: '$bgHover' },
  pressStyle: { bg: '$bgActive' },
  borderRadius: '$2',
} as const;

type IFAQAccordionProps<T> = {
  items?: T[];
  defaultValue?: string[];
  getItemKey?: (item: T, index: number) => string;
  renderTitle: (item: T, options: { open: boolean }) => ReactNode;
  renderContent: (item: T) => ReactNode;
  // A question's row takes the hover and press fills (the reserve page's)
  highlightsRows?: boolean;
};

/**
 * The questions and answers of every DeFi page: the home's, a vault page's
 * and a reserve page's. One list, so an answer opens the same way on each.
 * The space between a question and its answer is the row's own padding and
 * the answer's: nothing in the answer reaches back up over the row, where
 * the opening edge would cut it (QA 070: a vault page's copy pulled its
 * answer up 20 px, and every answer lost its first line)
 */
export function FAQAccordion<T>({
  items,
  defaultValue,
  getItemKey,
  renderTitle,
  renderContent,
  highlightsRows = false,
}: IFAQAccordionProps<T>) {
  const faqContentId = useId();
  if (!items?.length) {
    return null;
  }

  return (
    <Accordion type="multiple" defaultValue={defaultValue}>
      {items.map((item, index) => {
        const itemKey = getItemKey?.(item, index) ?? String(index);
        return (
          <Accordion.Item value={itemKey} key={itemKey}>
            <Accordion.Trigger
              unstyled
              {...(isEarnDesktopDesignPlatform()
                ? { 'aria-controls': `${faqContentId}-${index}` }
                : undefined)}
              flexDirection="row"
              alignItems="center"
              justifyContent="space-between"
              borderWidth={0}
              bg="$transparent"
              p={0}
              py="$5"
              m={0}
              cursor="pointer"
              {...(highlightsRows ? ROW_HIGHLIGHT : undefined)}
            >
              {({ open }: { open: boolean }) => (
                <>
                  {renderTitle(item, { open })}
                  <Stack
                    transition="quick"
                    animateOnly={ANIMATE_ONLY_TRANSFORM}
                    rotate={open ? '180deg' : '0deg'}
                  >
                    <Icon
                      name="ChevronDownSmallOutline"
                      color="$iconSubdued"
                      size="$6"
                    />
                  </Stack>
                </>
              )}
            </Accordion.Trigger>
            <Accordion.HeightAnimator
              transition="quick"
              overflow="hidden"
              {...(isEarnDesktopDesignPlatform()
                ? { id: `${faqContentId}-${index}` }
                : undefined)}
            >
              <Accordion.Content
                unstyled
                p={0}
                pt="$1"
                pb="$5"
                pr="$8"
                transition="100ms"
                animateOnly={ANIMATE_ONLY_OPACITY}
                enterStyle={{ opacity: 0 }}
                exitStyle={{ opacity: 0 }}
              >
                {renderContent(item)}
              </Accordion.Content>
            </Accordion.HeightAnimator>
          </Accordion.Item>
        );
      })}
    </Accordion>
  );
}
