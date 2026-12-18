import type { ReactElement, ReactNode } from 'react';
import {
  Children,
  forwardRef,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { useIntl } from 'react-intl';
import { AccessibilityInfo, PixelRatio, StyleSheet } from 'react-native';

import { styled } from '@onekeyhq/components/src/shared/tamagui';
import type {
  ColorTokens,
  TamaguiElement,
} from '@onekeyhq/components/src/shared/tamagui';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  Button,
  Icon,
  SizableText,
  Stack,
  XStack,
  YStack,
} from '../../primitives';
import { s } from '../../utils/scale';
import { IconButton } from '../IconButton';

import type {
  IButtonProps,
  IKeyOfIcons,
  ISizableTextProps,
  IStackProps,
  IYStackProps,
} from '../../primitives';
import type { LayoutChangeEvent } from 'react-native';

export type INoticeType =
  | 'info'
  | 'warning'
  | 'critical'
  | 'success'
  | 'default';

export type INoticeTypeProps =
  | {
      /**
       * - `critical`: something failed, can't be submitted, or causes a loss.
       * - `warning`: there is something to do first, or a risk to weigh.
       */
      type: 'critical' | 'warning';
      /** The shape of the icon tells these two apart, so there is no other. */
      icon?: undefined;
    }
  | {
      /**
       * - `info`: just so the user knows.
       * - `success`: something worked out.
       * - `default`: fixed explanatory text.
       */
      type: 'info' | 'success' | 'default';
      /** Shows what the notice is about, in place of the type's own icon. */
      icon?: IKeyOfIcons;
    };

type INoticeTitle =
  | {
      /** The notice itself, when it takes a sentence or two. */
      title: string | undefined;
      renderTitle?: undefined;
    }
  | {
      title?: undefined;
      renderTitle: (props: ISizableTextProps) => ReactElement;
    };

type INone<T> = { [K in keyof T]?: undefined };

type INoticeBody = {
  /** More about the title, or on its own a notice that takes a paragraph. */
  description?: string;
  /**
   * A description the caller draws, such as text from the server. Nothing in it
   * is pressed: that is what the action is for.
   */
  descriptionComponent?: ReactNode;
};

/** What a notice that cannot be closed says. */
type INoticeContentProps =
  | (INoticeTitle & INoticeBody)
  | ({ title?: undefined; renderTitle?: undefined } & INoticeBody &
      ({ description: string } | { descriptionComponent: ReactNode }));

/**
 * What a notice that can be closed says: text only, as the whole bar is what
 * is pressed.
 */
type INoticeTextProps = INone<{
  renderTitle: unknown;
  descriptionComponent: unknown;
}> &
  (
    | { title: string | undefined; description?: string }
    | { title?: undefined; description: string }
  );

type INoticeActionBase = {
  /** What the action does, such as "View". The notice's text leaves it out. */
  primary: string;
  onPrimaryPress: () => void;
  primaryTestID?: string;
};

type INoticeSecondaryAction = {
  secondary: string | undefined;
  onSecondaryPress: () => void;
  isSecondaryDisabled?: boolean;
  secondaryTestID?: string;
  /** `secondary` when the two actions weigh the same. */
  secondaryVariant?: 'secondary' | 'tertiary';
};

/**
 * On a notice that cannot be closed: a button at the end of the bar while the
 * text beside it takes two lines or fewer, and under the text when it would take
 * more. Two buttons go under the text by default.
 */
type INoticeButtonAction = INoticeActionBase & {
  isPrimaryLoading?: boolean;
  isPrimaryDisabled?: boolean;
  /**
   * Use `under` to keep the text at full width. With two buttons, `auto`
   * puts the pair beside the text when the text fits on one line.
   */
  placement?: 'under' | 'auto';
} & (INoticeSecondaryAction | INone<INoticeSecondaryAction>);

/**
 * On a notice that can be closed: the whole bar, with `primary` and a chevron
 * after the text.
 */
type INoticeLinkAction = INoticeActionBase &
  INone<
    {
      isPrimaryLoading: boolean;
      isPrimaryDisabled: boolean;
      placement: unknown;
    } & INoticeSecondaryAction
  >;

/** Where a notice goes. How it looks is its own business. */
export type INoticeLayoutProps = Pick<
  IStackProps,
  'm' | 'mx' | 'my' | 'mt' | 'mb' | 'flex' | 'w' | 'id' | 'testID'
>;

/**
 * How a notice looks follows from whether it can be closed and whether it has
 * an action:
 * - neither: the text alone;
 * - an action only: a button, or two;
 * - `onClose` only: a close button;
 * - both: the close button, and the whole bar does the action, whose words and
 *   a chevron end the text.
 */
export type INoticeProps = INoticeTypeProps &
  INoticeLayoutProps & {
    /** Only for announcements and dApp requests at the top of a page. */
    fullBleed?: boolean;
    /** Use the quieter neutral surface for low-priority announcements. */
    subdued?: boolean;
    /**
     * Reads the notice out to screen readers when it shows up or changes. For the
     * answer to what the user just did, when nothing else tells them: not for what
     * is there when the page opens, nor for what updates on its own. A notice that
     * isn't made of plain text gives the text to read.
     */
    announce?: boolean | string;
  } & (
    | ({
        onClose?: undefined;
        action?: INoticeButtonAction;
      } & INoticeContentProps)
    | ({
        /**
         * Makes the notice one that can be closed; it hides right away. Only for
         * notices that are safe to ignore, and the caller remembers that it was
         * closed.
         */
        onClose?: () => void;
        action?: INoticeLinkAction;
      } & INoticeTextProps)
  );

const NoticeFrame = styled(XStack, {
  name: 'Notice',
  paddingHorizontal: '$4',
  paddingVertical: '$3.5',
  alignItems: 'center',
  gap: '$3',
  borderRadius: '$3',
  borderCurve: 'continuous',
  variants: {
    fullBleed: {
      true: {
        paddingHorizontal: '$pagePadding',
        borderRadius: 0,
        // Full-bleed notices stack at the top of a page; a neutral hairline
        // keeps two of them from merging into one block.
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: '$borderSubdued',
      },
    },
  } as const,
});

// On the neutral surface the icon is the only thing that shows the type. The
// error icon is filled so it differs from the warning by shape, not only by hue.
const TYPE_ICONS: Record<
  INoticeType,
  { name?: IKeyOfIcons; color: ColorTokens }
> = {
  critical: { name: 'ErrorSolid', color: '$iconCritical' },
  warning: { name: 'ErrorOutline', color: '$iconCaution' },
  // In dark mode $iconInfo is step 8 while the other types use step 11, which
  // leaves the info icon too dim to carry the type on its own.
  info: { name: 'InfoCircleOutline', color: '$textInfo' },
  success: { name: 'CheckRadioOutline', color: '$iconSuccess' },
  default: { color: '$iconSubdued' },
};

// How tall a small button is: its line, paddings and borders.
const CONTROL_HEIGHT = s(20) + 2 * s(4) + 2;

// On iOS and Android this brings the touch area to 44. Next to a control that is
// closer than that, the area ends where the other one's begins.
const SLOP = (44 - CONTROL_HEIGHT) / 2;

const INLINE_HIT_SLOP = platformEnv.isNative
  ? { top: SLOP, bottom: SLOP }
  : undefined;
// Two of them may take two rows, and a quiet button starts 5 above its row.
const STACKED_PAIR_HIT_SLOP = platformEnv.isNative
  ? { top: 0, bottom: s(16) - 5 }
  : undefined;
const CLOSE_HIT_SLOP = platformEnv.isNative
  ? { top: SLOP, left: SLOP, right: SLOP, bottom: SLOP }
  : undefined;

// The glyph sits 5 and 6 inside its box. Its box is taken out of the line's
// height and the glyph moved back down onto the line.
const CHEVRON_SHIFT = [{ translateY: 5 }];

// The bar that is pressed as a whole carries the surface, so that its hover and
// press fills take the surface's place instead of adding to it.
const BAR_HOVER_STYLE = { bg: '$bgStrongHover' } as const;
const BAR_PRESS_STYLE = { bg: '$bgStrongActive' } as const;
const BAR_FOCUS_STYLE = {
  outlineColor: '$focusRing',
  outlineStyle: 'solid',
  outlineWidth: 2,
  // A full-bleed bar has no room around it.
  outlineOffset: -2,
} as const;

// The close button is level with the first line of text, and hangs this far
// into the side padding so that it is as far from the side as from the top.
const CLOSE_TOP = s(14) + (s(20) - CONTROL_HEIGHT) / 2;
const CLOSE_OVERHANG = 7;

// The icon and the gap after it.
const ICON_COLUMN_WIDTH = s(20) + s(8);

const TEXT_LINE_HEIGHT = 20;
const HEADING_GAP = s(4);

type IMeasurable = {
  measure: (
    callback: (x: number, y: number, width: number, height: number) => void,
  ) => void;
};

type IButtonPlacement = 'measuring' | 'beside' | 'under';

// A single button allows two lines beside it; an adaptive pair allows one.
// With more, the buttons go under the text. The text is laid out beside the
// button first and measured before anything is painted, which a layout effect
// allows on the web and on the new architecture. It is measured again when its
// words or its width change, but not when the button starts loading, so that a
// press never moves the button.
function useButtonPlacement({
  enabled,
  words,
  hasTwoButtons,
}: {
  enabled: boolean;
  words: string;
  hasTwoButtons: boolean;
}) {
  const [placement, setPlacement] = useState<IButtonPlacement>('measuring');
  const rowRef = useRef<TamaguiElement>(null);
  const textRef = useRef<TamaguiElement>(null);
  const rowWidth = useRef(0);
  const measuredWords = useRef<string | null>(null);

  useLayoutEffect(() => {
    if (!enabled || placement !== 'measuring') return;
    const row = rowRef.current;
    const text = textRef.current;
    if (!row || !text) return;
    const decide = (width: number, textHeight: number) => {
      rowWidth.current = width;
      measuredWords.current = words;
      const fontScale = platformEnv.isNative ? PixelRatio.getFontScale() : 1;
      const maxHeight = hasTwoButtons
        ? TEXT_LINE_HEIGHT * fontScale
        : 2 * TEXT_LINE_HEIGHT * fontScale + HEADING_GAP;
      setPlacement(
        // 1 for rounding.
        textHeight > maxHeight + 1 ? 'under' : 'beside',
      );
    };
    if (platformEnv.isNative) {
      (row as unknown as IMeasurable).measure((_x, _y, width) => {
        (text as unknown as IMeasurable).measure((_tx, _ty, _tw, height) =>
          decide(width, height),
        );
      });
    } else {
      // Sizes before transforms, as a sheet that scales in has them.
      decide(
        (row as HTMLElement).offsetWidth,
        (text as HTMLElement).offsetHeight,
      );
    }
  }, [enabled, hasTwoButtons, placement, words]);

  useLayoutEffect(() => {
    if (
      enabled &&
      measuredWords.current !== null &&
      measuredWords.current !== words
    ) {
      setPlacement('measuring');
    }
  }, [enabled, words]);

  const onRowLayout = useCallback((event: LayoutChangeEvent) => {
    const { width } = event.nativeEvent.layout;
    if (Math.abs(width - rowWidth.current) < 0.5) return;
    rowWidth.current = width;
    setPlacement('measuring');
  }, []);

  return { placement, rowRef, textRef, onRowLayout };
}

// The room the close button takes from the heading: the button, less what hangs
// into the padding, and its touch area before it with 9 to spare.
const CLOSE_COLUMN_WIDTH = CONTROL_HEIGHT - CLOSE_OVERHANG + SLOP + 9;

type INoticeButtonProps = Pick<
  IButtonProps,
  'children' | 'testID' | 'onPress' | 'loading' | 'disabled' | 'hitSlop'
> & { variant?: 'secondary' | 'tertiary' };

// Buttons inside a notice sit one step darker than the standard ones, so they
// stand out more from the notice's own $bgStrong surface. A loading button keeps
// that fill but, like a disabled one, does not answer to hover or press; a
// disabled button keeps the Button's own disabled colors.
function getOnSurfaceButtonStyle({
  variant,
  disabled,
  loading,
}: Pick<INoticeButtonProps, 'variant' | 'disabled' | 'loading'>) {
  const isFilled = variant === 'secondary';
  if (loading) {
    return isFilled ? ({ bg: '$neutral5' } as const) : {};
  }
  if (disabled) {
    return {};
  }
  return isFilled
    ? ({
        bg: '$neutral5',
        hoverStyle: { bg: '$neutral6' },
        pressStyle: { bg: '$neutral7' },
      } as const)
    : ({
        hoverStyle: { bg: '$neutral5' },
        pressStyle: { bg: '$neutral6' },
      } as const);
}

function NoticeButton({ variant = 'secondary', ...props }: INoticeButtonProps) {
  return (
    // testID flows through {...props}.
    // oxlint-disable-next-line onekey/require-testid
    <Button
      size="small"
      maxWidth="100%"
      // A label that wraps is centered on the web without being told.
      textAlign="center"
      variant={variant}
      {...getOnSurfaceButtonStyle({ ...props, variant })}
      {...props}
    />
  );
}

export const Notice = forwardRef<TamaguiElement, INoticeProps>(
  (
    {
      type,
      icon,
      title,
      renderTitle,
      description,
      descriptionComponent,
      fullBleed,
      subdued,
      action,
      onClose: onCloseProp,
      announce,
      ...rest
    },
    ref,
  ) => {
    const intl = useIntl();
    const [isClosed, setIsClosed] = useState(false);
    const onClose = useCallback(() => {
      setIsClosed(true);
      onCloseProp?.();
    }, [onCloseProp]);

    const announcement =
      announce === true
        ? [title, description].filter(Boolean).join('\n')
        : announce;
    useEffect(() => {
      // On the web the alert role does this.
      if (platformEnv.isNative && announcement && !isClosed) {
        AccessibilityInfo.announceForAccessibilityWithOptions(announcement, {
          // After what is being read, such as the key that was just pressed.
          queue: true,
        });
      }
    }, [announcement, isClosed]);

    const isButtonKeptUnder = action?.placement === 'under';
    const hasTwoButtons = Boolean(action?.secondary);
    const isStacked = hasTwoButtons && action?.placement !== 'auto';
    const buttonPlacement = useButtonPlacement({
      enabled:
        Boolean(action) && !onCloseProp && !isStacked && !isButtonKeptUnder,
      words: [title, description, action?.primary, action?.secondary].join(
        '\n',
      ),
      hasTwoButtons,
    });

    if (isClosed) return null;

    // Some types come from the server, which may send one that isn't known here.
    const typeIcon = TYPE_ICONS[type] ?? TYPE_ICONS.default;
    const iconName = icon ?? typeIcon.name;
    const iconColumnWidth = iconName ? ICON_COLUMN_WIDTH : 0;
    const hasHeading = Boolean(title || renderTitle);

    const isClosable = Boolean(onCloseProp);
    // What can be closed can be ignored, so its action is the quiet kind: the
    // whole bar, with the action's words at the end of the text. A button never
    // goes with the close button.
    const barAction = isClosable ? action : undefined;
    const surface = subdued ? '$bgSubdued' : '$bgStrong';
    const buttonAction = isClosable ? undefined : action;
    const hitSlop =
      hasTwoButtons && (isStacked || buttonPlacement.placement === 'under')
        ? STACKED_PAIR_HIT_SLOP
        : INLINE_HIT_SLOP;

    const buttons = buttonAction ? (
      <>
        <NoticeButton
          testID={buttonAction.primaryTestID ?? 'alert-primary-btn'}
          hitSlop={hitSlop}
          onPress={buttonAction.onPrimaryPress}
          loading={buttonAction.isPrimaryLoading}
          disabled={buttonAction.isPrimaryDisabled}
        >
          {buttonAction.primary}
        </NoticeButton>
        {buttonAction.secondary ? (
          <NoticeButton
            testID={buttonAction.secondaryTestID ?? 'alert-secondary-btn'}
            variant={buttonAction.secondaryVariant ?? 'tertiary'}
            hitSlop={hitSlop}
            onPress={buttonAction.onSecondaryPress}
            disabled={buttonAction.isSecondaryDisabled}
          >
            {buttonAction.secondary}
          </NoticeButton>
        ) : null}
      </>
    ) : null;
    const stackedButtons = isStacked ? buttons : null;
    const inlineButtons = isStacked ? null : buttons;

    // The words stand out from the text they end: dark after a description
    // under a heading, which is subdued, and subdued after text that is not.
    const actionWords = barAction ? (
      <>
        {'\u2002'}
        <SizableText
          size="$bodyMdMedium"
          color={hasHeading && description ? '$text' : '$textSubdued'}
        >
          {/* The words keep together, and the chevron keeps to them. */}
          {barAction.primary.replace(/ /g, '\u00A0')}
        </SizableText>
        {'\u00A0'}
        <Icon
          name="ChevronRightSmallOutline"
          size="$5"
          color="$iconSubdued"
          pointerEvents="none"
          // The web Icon renders a flex container, which breaks onto its own
          // line inside text; keep it inline.
          display={platformEnv.isNative ? undefined : 'inline-flex'}
          ml={-5}
          mr={-6}
          mt={-5}
          transform={CHEVRON_SHIFT}
        />
      </>
    ) : null;

    const body = (
      <>
        {description ? (
          // On its own the description is the message, so it is not subdued.
          <SizableText
            size="$bodyMd"
            color={hasHeading ? '$textSubdued' : '$text'}
          >
            {description}
            {actionWords}
          </SizableText>
        ) : null}
        {descriptionComponent}
        {stackedButtons ? (
          <XStack pt="$2" gap="$4" alignItems="center" flexWrap="wrap">
            {stackedButtons}
          </XStack>
        ) : null}
      </>
    );
    const hasBody = Boolean(
      description || descriptionComponent || stackedButtons,
    );

    const textContent = (
      <>
        {title ? (
          // The close button only takes room from the heading; the body runs
          // on underneath it.
          <SizableText
            size="$bodyMdMedium"
            mr={isClosable ? CLOSE_COLUMN_WIDTH : undefined}
          >
            {title}
            {description ? null : actionWords}
          </SizableText>
        ) : null}
        {renderTitle?.({ size: '$bodyMdMedium' })}
        {isClosable && !hasHeading && hasBody ? (
          <YStack gap="$1" mr={CLOSE_COLUMN_WIDTH}>
            {body}
          </YStack>
        ) : (
          body
        )}
      </>
    );

    // The icon lines up with the first line of text.
    const iconAndText = (
      <>
        {iconName ? (
          <Stack>
            <Icon name={iconName} size="$5" color={typeIcon.color} />
          </Stack>
        ) : null}
        <YStack flex={1} gap="$1">
          {textContent}
        </YStack>
      </>
    );

    let content: ReactNode;
    if (barAction) {
      const onKeyDown = (event: {
        key: string;
        preventDefault: () => void;
      }) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          barAction.onPrimaryPress();
        }
      };
      content = (
        <XStack
          flex={1}
          gap="$2"
          alignItems="flex-start"
          px={fullBleed ? '$pagePadding' : '$4'}
          py="$3.5"
          bg={surface}
          borderRadius={fullBleed ? 0 : '$3'}
          borderCurve="continuous"
          hoverStyle={BAR_HOVER_STYLE}
          pressStyle={BAR_PRESS_STYLE}
          focusVisibleStyle={BAR_FOCUS_STYLE}
          userSelect="none"
          cursor="default"
          testID={barAction.primaryTestID ?? 'alert-primary-btn'}
          onPress={barAction.onPrimaryPress}
          // Tamagui does not turn the React Native accessibility props into DOM
          // ones, so each platform gets the ones it reads.
          {...(platformEnv.isRuntimeBrowser
            ? { role: 'button' as const, tabIndex: 0, onKeyDown }
            : {
                accessibilityRole: 'button' as const,
                accessibilityLabel: [title, description, barAction.primary]
                  .filter(Boolean)
                  .join('\n'),
              })}
        >
          {iconAndText}
        </XStack>
      );
    } else if (inlineButtons) {
      const isUnder =
        isButtonKeptUnder || buttonPlacement.placement === 'under';
      content = (
        // The same elements either way, so that moving the button doesn't
        // mount it again.
        <XStack
          ref={buttonPlacement.rowRef}
          onLayout={buttonPlacement.onRowLayout}
          flex={1}
          flexDirection={isUnder ? 'column' : 'row'}
          alignItems={isUnder ? 'stretch' : 'center'}
          gap="$3"
        >
          <XStack
            ref={buttonPlacement.textRef}
            // Beside the button, the text takes what the button leaves.
            flexGrow={isUnder ? undefined : 1}
            flexShrink={isUnder ? undefined : 1}
            flexBasis={isUnder ? undefined : 0}
            minWidth={isUnder ? undefined : 0}
            gap="$2"
            alignItems="flex-start"
          >
            {iconAndText}
          </XStack>
          <XStack
            // Beside the text the button keeps its width; under it, it starts
            // where the text does.
            flexShrink={isUnder ? undefined : 0}
            maxWidth="100%"
            ml={isUnder ? iconColumnWidth : 0}
            gap={hasTwoButtons ? '$4' : undefined}
            flexWrap={hasTwoButtons && isUnder ? 'wrap' : undefined}
            alignItems={hasTwoButtons ? 'center' : undefined}
          >
            {inlineButtons}
          </XStack>
        </XStack>
      );
    } else {
      content = (
        <XStack flex={1} gap="$2" alignItems="flex-start">
          {iconAndText}
        </XStack>
      );
    }

    return (
      <NoticeFrame
        ref={ref}
        fullBleed={fullBleed}
        role={announce && !platformEnv.isNative ? 'alert' : undefined}
        {...rest}
        bg={barAction ? 'transparent' : surface}
        {...(barAction ? { px: 0, py: 0 } : null)}
      >
        {content}
        {isClosable ? (
          // Beside the text rather than in its row, so that the bar under it can
          // be pressed as a whole without holding it.
          <Stack
            position="absolute"
            top={CLOSE_TOP}
            right={(fullBleed ? s(20) : s(16)) - CLOSE_OVERHANG}
          >
            {/* Without a testID, so that a press isn't logged. */}
            {/* oxlint-disable-next-line onekey/require-testid */}
            <IconButton
              aria-label={intl.formatMessage({
                id: ETranslations.explore_dismiss,
              })}
              icon="CrossedSmallOutline"
              size="small"
              variant="tertiary"
              hotKey
              // Placed by its parent, so without the tertiary pull.
              m={0}
              hitSlop={CLOSE_HIT_SLOP}
              {...getOnSurfaceButtonStyle({ variant: 'tertiary' })}
              onPress={onClose}
            />
          </Stack>
        ) : null}
      </NoticeFrame>
    );
  },
);
Notice.displayName = 'Notice';

/**
 * Notices that can show at the same time. Takes no room in its parent's gap when
 * there are none, which it can only tell from the children it is given: leave out
 * the ones that would render nothing, and don't wrap them in a fragment.
 */
export function NoticeGroup({ children, ...rest }: IYStackProps) {
  return Children.toArray(children).length ? (
    <YStack gap="$2" {...rest}>
      {children}
    </YStack>
  ) : null;
}

// The names this component had before; kept for one release so that branches
// written against them still build. Lint points new code to the names above.
/** @deprecated Renamed to `Notice`. */
export const Alert = Notice;
/** @deprecated Renamed to `NoticeGroup`. */
export const AlertGroup = NoticeGroup;
/** @deprecated Renamed to `INoticeProps`. */
export type IAlertProps = INoticeProps;
/** @deprecated Renamed to `INoticeType`. */
export type IAlertType = INoticeType;
/** @deprecated Renamed to `INoticeTypeProps`. */
export type IAlertTypeProps = INoticeTypeProps;
/** @deprecated Renamed to `INoticeLayoutProps`. */
export type IAlertLayoutProps = INoticeLayoutProps;
