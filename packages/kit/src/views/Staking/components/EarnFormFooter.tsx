import type { ReactNode } from 'react';
import { createContext, useContext, useRef, useState } from 'react';

import {
  Button,
  HeightTransition,
  Page,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IButtonProps, IXStackProps } from '@onekeyhq/components';

import { EarnWaysRow } from '../../Earn/components/EarnWaysRow';
import { EarnGuideFooterSlotContext } from '../../Earn/components/phoneGuide/earnGuideFooterSlot';
import { EarnPhoneGuideCard } from '../../Earn/components/phoneGuide/EarnPhoneGuideCard';
import { EarnPhoneContentWidthContext } from '../../Earn/pages/EarnRouter/phone/earnSheetPageContext';

import { EarnFooterFade } from './EarnFooterFade';
import { EARN_BUTTON_LOOK_TRANSITION } from './UniversalStake/EarnFormSummary';

import type { GestureResponderEvent } from 'react-native';

/**
 * A number reserves the side column's width in the modal footer.
 */
export const EarnFormActionPlacementContext = createContext<
  'footer' | 'inline' | 'fixed' | number
>('footer');

// The page's body hands its form the touches that land anywhere on it, the
// empty room under the form included, so a form whose in-app keypad comes up
// only for the amount puts it away on a touch off the amount (OK-69465)
export type IEarnFormPageTouchTarget = {
  current: ((event: GestureResponderEvent) => void) | undefined;
};
export const EarnFormPageTouchContext = createContext<
  IEarnFormPageTouchTarget | undefined
>(undefined);

export function useIsEarnActionInline(isInModalContext: boolean) {
  const placement = useContext(EarnFormActionPlacementContext);
  return !isInModalContext || placement === 'inline';
}

// The buttons take the form's full width, as Swap's: one button whole, two
// in equal halves
export const EARN_FULL_WIDTH_BUTTONS: IXStackProps = {
  $gtMd: { ml: '0' },
  w: '100%',
};
export const EARN_HALF_BUTTON: IButtonProps = {
  size: 'large',
  flexGrow: 1,
  flexBasis: 0,
};
// The details page keeps its footer's own button size, large only on a
// narrow screen: the second button beside it takes the same. A Button reads
// its size from a media query too, as the page footer's own buttons do
type IMediaSizedButtonProps = IButtonProps & {
  $md?: IButtonProps['$md'] & Pick<IButtonProps, 'size'>;
};
const PAGE_SECOND_BUTTON: IMediaSizedButtonProps = {
  size: 'medium',
  $md: { size: 'large' },
};

// The guide's pointer at the wide window's button: the card stands 12 px
// over the footer's edge, the 50 px button's middle 37 px over it
const GUIDE_ARROW_BOTTOM = 19;

// The steps above the button come and go as its words change (an amount
// that needs an approval, a token picked in Pay with), as the form's rows do
const PATH_EASE_MS = 200;
// In the column of the rows' text above it (the summary's inset: the
// amount box's own 14 px), close over the button it explains
const PATH_INSET = '$3.5';
// A row over the button where the footer does not hold the form's own 20 px
// padding: that padding and the 14 px the form's rows and the amount box's
// words are inset by, so the row lines up with them
export const EARN_FOOT_ROW_INSET = 34;

// The steps above the button, easing in and out: they stay drawn while
// their space closes
function FooterPath({
  progress,
  animate,
  children,
}: {
  progress?: ReactNode;
  animate: boolean;
  children: (path: ReactNode) => ReactNode;
}) {
  const lastRef = useRef(progress);
  if (progress) {
    lastRef.current = progress;
  }
  const path = progress || lastRef.current;
  // Steps there as the form opens show at once; later ones ease in
  const [isThereAtOpen] = useState(Boolean(progress));
  if (!animate) return progress ? children(progress) : null;
  return (
    <HeightTransition
      hide={!progress}
      duration={PATH_EASE_MS}
      skipInitialAnimation={isThereAtOpen}
    >
      {path ? children(path) : null}
    </HeightTransition>
  );
}

/**
 * An Earn form's button, as Swap's: one large button the form's full width,
 * with the steps it runs above it whenever it names more than one. On a page
 * (the details page) and in a wide window it ends the form; elsewhere in a
 * modal it is the modal's footer, over the amount stages a phone keyboard
 * shows
 */
export function EarnFormFooter({
  isInModalContext,
  progress,
  animateProgress = true,
  confirmText,
  confirmButtonProps,
  secondaryAction,
  keyboardStage,
  extraContent,
  keypadZone,
}: {
  isInModalContext: boolean;
  progress?: ReactNode;
  animateProgress?: boolean;
  confirmText?: string;
  confirmButtonProps: IButtonProps;
  // A second way beside the button, as wide as it (Receive beside Buy)
  secondaryAction?: {
    label: string;
    onPress: () => void;
    disabled?: boolean;
    loading?: boolean;
  };
  keyboardStage?: ReactNode;
  extraContent?: ReactNode;
  // The in-app keypad's zone (Send's), given the button: in the modal's
  // footer the button then shares one slot with the quick amounts, over
  // the keys
  keypadZone?: (action: ReactNode) => ReactNode;
}) {
  const isInline = useIsEarnActionInline(isInModalContext);
  const placement = useContext(EarnFormActionPlacementContext);
  const maxContentWidth = useContext(EarnPhoneContentWidthContext);
  // The Earn guide's step card and ways row at the button (D121 to D124)
  const guideSlot = useContext(EarnGuideFooterSlotContext);
  const isWide = typeof placement === 'number';
  // Every form's button eases between its looks, the loading form's too:
  // the footer that follows it reuses the same button, which must not take
  // on an animation it didn't start with
  const buttonProps: IButtonProps = {
    ...EARN_BUTTON_LOOK_TRANSITION,
    ...confirmButtonProps,
    ...(secondaryAction ? { flex: 1 } : { w: '100%' }),
  };
  const renderSecondary = (extra?: IButtonProps) =>
    secondaryAction ? (
      <Button
        testID="earn-form-secondary-action"
        flex={1}
        size="large"
        {...extra}
        disabled={secondaryAction.disabled}
        loading={secondaryAction.loading}
        onPress={secondaryAction.onPress}
      >
        {secondaryAction.label}
      </Button>
    ) : undefined;
  if (isInline) {
    return (
      <YStack bg="$bgApp">
        {guideSlot?.card ? (
          <YStack pb="$3">
            <EarnPhoneGuideCard {...guideSlot.card} arrow="down" fill />
          </YStack>
        ) : null}
        {guideSlot?.ways ? <EarnWaysRow ways={guideSlot.ways} pb="$3" /> : null}
        {extraContent}
        <FooterPath progress={progress} animate={animateProgress}>
          {(path) => (
            <Stack px={PATH_INSET} pb="$3">
              {path}
            </Stack>
          )}
        </FooterPath>
        <Page.FooterActions
          p={0}
          onConfirmText={confirmText}
          cancelButton={renderSecondary(
            isInModalContext ? undefined : PAGE_SECOND_BUTTON,
          )}
          buttonContainerProps={EARN_FULL_WIDTH_BUTTONS}
          confirmButtonProps={{
            ...buttonProps,
            // The details page keeps its own size
            ...(isInModalContext ? { size: 'large' } : null),
          }}
        />
      </YStack>
    );
  }
  // The button 12 px over the window's edge (D200, D400: at 578 of 640)
  const footerPaddingBottom =
    isWide || placement === 'fixed' ? '$3' : undefined;
  const actions = (
    <EarnFooterFade>
      <YStack bg="$bgApp">
        {guideSlot?.card && !isWide ? (
          <YStack px="$5" pt="$3">
            <EarnPhoneGuideCard {...guideSlot.card} arrow="down" fill />
          </YStack>
        ) : null}
        {guideSlot?.ways ? (
          <EarnWaysRow ways={guideSlot.ways} px="$5" pt="$3" />
        ) : null}
        {extraContent}
        <FooterPath progress={progress} animate={animateProgress}>
          {(path) => (
            <Stack px="$5" pt="$5">
              <Stack px={PATH_INSET}>{path}</Stack>
            </Stack>
          )}
        </FooterPath>
        {keypadZone ? (
          keypadZone(
            <Page.FooterActions
              onConfirmText={confirmText}
              cancelButton={renderSecondary()}
              buttonContainerProps={EARN_FULL_WIDTH_BUTTONS}
              confirmButtonProps={{ ...buttonProps, size: 'large' }}
            />,
          )
        ) : (
          <Page.FooterActions
            pb={footerPaddingBottom}
            onConfirmText={confirmText}
            cancelButton={renderSecondary(
              isWide ? { minHeight: 50 } : undefined,
            )}
            buttonContainerProps={EARN_FULL_WIDTH_BUTTONS}
            confirmButtonProps={{
              ...buttonProps,
              size: 'large',
              ...(isWide ? { minHeight: 50 } : undefined),
            }}
          />
        )}
      </YStack>
      {keyboardStage}
    </EarnFooterFade>
  );
  let footer = actions;
  if (isWide) {
    footer = (
      <XStack>
        <YStack flex={1} minWidth={0}>
          {actions}
        </YStack>
        <Stack w={placement} flexShrink={0} position="relative">
          {/* Beside the button, over the offers' column, pointing at it */}
          {guideSlot?.card ? (
            <Stack position="absolute" left="$3" bottom="$3" zIndex={1}>
              <EarnPhoneGuideCard
                {...guideSlot.card}
                arrow="left"
                arrowOffset={GUIDE_ARROW_BOTTOM}
              />
            </Stack>
          ) : null}
        </Stack>
      </XStack>
    );
  } else if (maxContentWidth) {
    footer = (
      <YStack w="100%" maxWidth={maxContentWidth} alignSelf="center">
        {actions}
      </YStack>
    );
  }
  return (
    // The keypad never raises the system keyboard, yet iOS reports one for
    // a focused field the page has typed into; it must not lift the footer
    <Page.Footer disableKeyboardAnimation={Boolean(keypadZone)}>
      {footer}
    </Page.Footer>
  );
}
