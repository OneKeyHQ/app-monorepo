import type { ReactNode } from 'react';
import { useId } from 'react';

import {
  Accordion,
  Icon,
  SizableText,
  Stack,
  useMedia,
} from '@onekeyhq/components';
import {
  ANIMATE_ONLY_OPACITY,
  ANIMATE_ONLY_TRANSFORM,
} from '@onekeyhq/components/src/utils/animationConstants';
import {
  isEarnDesktopDesignPlatform,
  useIsEarnDesktopDesign,
} from '@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout';

const ROW_HIGHLIGHT = {
  hoverStyle: { bg: '$bgHover' },
  pressStyle: { bg: '$bgActive' },
  borderRadius: '$2',
} as const;
// The desktop's lists all have it, as the home's rows do: the questions stay
// on the page's edge and the fill reaches past it
const DESKTOP_ROW_HIGHLIGHT = {
  ...ROW_HIGHLIGHT,
  mx: '$-3',
  px: '$3',
  borderRadius: '$3',
} as const;

type IFAQAccordionProps<T> = {
  items?: T[];
  defaultValue?: string[];
  getItemKey?: (item: T, index: number) => string;
  getQuestion: (item: T) => string;
  renderContent: (item: T) => ReactNode;
  // On a phone, a question's row takes the hover and press fills too (the
  // reserve page's)
  highlightsRows?: boolean;
};

/**
 * The questions and answers of every DeFi page: the home's, a vault page's
 * and a reserve page's. One list, so an answer opens the same way on each.
 * The space between a question and its answer is the row's own padding and
 * the answer's: nothing in the answer reaches back up over the row, where
 * the opening edge would cut it (QA 070: a vault page's copy pulled its
 * answer up 20 px, and every answer lost its first line). On the desktop
 * design a question is 16 px in a 56 px row, under its section's 20 px title
 */
export function FAQAccordion<T>({
  items,
  defaultValue,
  getItemKey,
  getQuestion,
  renderContent,
  highlightsRows = false,
}: IFAQAccordionProps<T>) {
  const faqContentId = useId();
  const media = useMedia();
  const isEarnDesktopDesign = useIsEarnDesktopDesign();
  const phoneQuestionSize = media.gtMd ? '$headingLg' : '$headingMd';
  const phoneHighlight = highlightsRows ? ROW_HIGHLIGHT : undefined;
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
              py={isEarnDesktopDesign ? '$4' : '$5'}
              m={0}
              cursor="pointer"
              {...(isEarnDesktopDesign
                ? DESKTOP_ROW_HIGHLIGHT
                : phoneHighlight)}
            >
              {({ open }: { open: boolean }) => (
                <>
                  <SizableText
                    textAlign="left"
                    flex={1}
                    size={
                      isEarnDesktopDesign ? '$bodyLgMedium' : phoneQuestionSize
                    }
                    color="$text"
                    pr="$2"
                  >
                    {getQuestion(item)}
                  </SizableText>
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
