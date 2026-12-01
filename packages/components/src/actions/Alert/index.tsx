import type { ReactElement, ReactNode } from 'react';
import { Children, forwardRef, useCallback, useState } from 'react';

import { useIntl } from 'react-intl';
import { StyleSheet } from 'react-native';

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

export type IAlertType =
  | 'info'
  | 'warning'
  | 'critical'
  | 'success'
  | 'default';

export type IAlertTypeProps =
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

type IAlertTitle =
  | {
      /** The notice itself, when it takes a sentence or two. */
      title: string | undefined;
      renderTitle?: undefined;
    }
  | {
      title?: undefined;
      renderTitle: (props: ISizableTextProps) => ReactElement;
    };

type IAlertBody = {
  /** More about the title, or on its own a notice that takes a paragraph. */
  description?: string;
  descriptionComponent?: ReactNode;
  children?: ReactNode;
};

type IAlertContentProps =
  | (IAlertTitle & IAlertBody)
  | ({ title?: undefined; renderTitle?: undefined } & IAlertBody &
      (
        | { description: string }
        | { descriptionComponent: ReactNode }
        | { children: ReactNode }
      ));

type IAlertAction = {
  primary: string;
  onPrimaryPress: () => void;
  isPrimaryLoading?: boolean;
  isPrimaryDisabled?: boolean;
  primaryTestID?: string;
  /**
   * What the action is on an alert that can be closed. One that cannot always
   * has a button.
   * - `link` (default): a "label ›" link, for actions that lead somewhere (view,
   *   manage, learn more). It sits next to the text when both fit on one line,
   *   under it otherwise.
   * - `button`: a button under the text, for alerts that ask for something (turn
   *   on notifications, grant a permission).
   */
  kind?: 'link' | 'button';
  secondary?: string;
  onSecondaryPress?: () => void;
  isSecondaryDisabled?: boolean;
  secondaryTestID?: string;
  /** `secondary` when the two actions weigh the same. */
  secondaryVariant?: 'secondary' | 'tertiary';
};

/** Where an alert goes. How it looks is its own business. */
export type IAlertLayoutProps = Pick<
  IStackProps,
  | 'm'
  | 'mx'
  | 'my'
  | 'mt'
  | 'mb'
  | 'ml'
  | 'mr'
  | 'flex'
  | 'alignSelf'
  | 'w'
  | 'id'
  | 'role'
  | 'testID'
>;

export type IAlertProps = IAlertTypeProps &
  IAlertContentProps &
  IAlertLayoutProps & {
    /** Only for announcements and dApp requests at the top of a page. */
    fullBleed?: boolean;
    /**
     * Makes the alert one that can be closed; it hides right away. Only for
     * alerts that are safe to ignore, and the caller remembers that it was closed.
     */
    onClose?: () => void;
    action?: IAlertAction;
    /**
     * An alert that cannot be closed puts its buttons at the end of the bar, and
     * under the text when they would leave it too little room. `vertical` always
     * puts them under the text.
     */
    actionLayout?: 'vertical';
  };

const AlertFrame = styled(XStack, {
  name: 'Alert',
  paddingHorizontal: '$4',
  paddingVertical: '$3.5',
  alignItems: 'center',
  gap: '$3',
  // One neutral surface for every type; the type only colors the icon.
  backgroundColor: '$bgStrong',
  borderRadius: '$3',
  borderCurve: 'continuous',
  variants: {
    fullBleed: {
      true: {
        paddingHorizontal: '$pagePadding',
        borderRadius: 0,
        // Full-bleed alerts stack at the top of a page; a neutral hairline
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
  IAlertType,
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

// Small buttons are 30 tall. On iOS and Android these bring them to 44 without
// reaching into the button next to them.
const ACTION_HIT_SLOP = platformEnv.isNative
  ? { top: 7, bottom: 7 }
  : undefined;
const CLOSE_HIT_SLOP = platformEnv.isNative
  ? { top: 7, bottom: 7, left: 7, right: 7 }
  : undefined;

// The icon and the gap after it.
const ICON_COLUMN_WIDTH = s(20) + s(8);

// With less room than this next to the buttons, the text breaks every word or
// two, so the buttons drop under it.
const MIN_TEXT_WIDTH = 140;

// The room the close button takes from the heading: the gap before it, its icon,
// paddings and borders, and its own margins (4 before, -7 after).
const CLOSE_COLUMN_WIDTH = s(12) + (s(20) + 2 * s(4) + 2) + (4 - 7);

type IAlertButtonProps = Pick<
  IButtonProps,
  'children' | 'testID' | 'onPress' | 'loading' | 'disabled'
> & { variant?: 'secondary' | 'tertiary' };

// Buttons inside an alert sit one step darker than the standard ones, so they
// stand out more from the alert's own $bgStrong surface. A loading button keeps
// that fill but, like a disabled one, does not answer to hover or press; a
// disabled button keeps the Button's own disabled colors.
function getOnSurfaceButtonStyle({
  variant,
  disabled,
  loading,
}: Pick<IAlertButtonProps, 'variant' | 'disabled' | 'loading'>) {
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

function AlertButton({ variant = 'secondary', ...props }: IAlertButtonProps) {
  return (
    // testID flows through {...props}.
    // oxlint-disable-next-line onekey/require-testid
    <Button
      size="small"
      maxWidth="100%"
      hitSlop={ACTION_HIT_SLOP}
      variant={variant}
      {...getOnSurfaceButtonStyle({ ...props, variant })}
      {...props}
    />
  );
}

// The quiet "label ›" action of an alert that can be closed.
function AlertLink({ children, ...props }: Omit<IAlertButtonProps, 'variant'>) {
  return (
    // Yoga needs this wrapper to wrap the row the link sits in. With the text as
    // the only flexible child it gives the text no basis and never wraps, so
    // this one can shrink too; and on a row that wraps it ignores the negative
    // margins of a tertiary button, so they live in here.
    <Stack flexShrink={1} maxWidth="100%">
      {/* testID flows through {...props}. */}
      {/* oxlint-disable-next-line onekey/require-testid */}
      <Button
        size="small"
        variant="tertiary"
        childrenAsText={false}
        hitSlop={ACTION_HIT_SLOP}
        {...getOnSurfaceButtonStyle({ ...props, variant: 'tertiary' })}
        {...props}
      >
        <XStack alignItems="center" flexShrink={1}>
          {/* A button centers its text; a link that wraps reads from the left. */}
          <SizableText size="$bodyMdMedium" flexShrink={1} textAlign="left">
            {children}
          </SizableText>
          {/* The glyph sits 6 inside its box; without that the link's right
              side would look looser than its left. */}
          <Icon
            name="ChevronRightSmallOutline"
            size="$4.5"
            mr={-6}
            color="$iconSubdued"
          />
        </XStack>
      </Button>
    </Stack>
  );
}

export const Alert = forwardRef<TamaguiElement, IAlertProps>(
  (
    {
      type,
      icon,
      title,
      renderTitle,
      description,
      descriptionComponent,
      children,
      fullBleed,
      action,
      actionLayout,
      onClose: onCloseProp,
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

    if (isClosed) return null;

    const { testID } = rest;
    // Some types come from the server, which may send one that isn't known here.
    const typeIcon = TYPE_ICONS[type] ?? TYPE_ICONS.default;
    const iconName = icon ?? typeIcon.name;
    const iconColumnWidth = iconName ? ICON_COLUMN_WIDTH : 0;
    const hasHeading = Boolean(title || renderTitle);
    // The icon lines up with the first line of text. Children on their own are a
    // custom row of unknown height, so the icon centers on them instead.
    const hasText = hasHeading || Boolean(description || descriptionComponent);
    const iconAndTextAlign = hasText ? 'flex-start' : 'center';

    const isClosable = Boolean(onCloseProp);
    // What can be closed can be ignored, so its action is a quiet link unless it
    // asks for something. A button never goes next to the close button.
    const isLink = Boolean(
      action && isClosable && action.kind !== 'button' && !action.secondary,
    );
    const isStacked = isClosable || actionLayout === 'vertical';

    const primaryButton: IAlertButtonProps | undefined = action && {
      testID:
        action.primaryTestID ??
        (testID ? `${testID}-action` : 'alert-primary-btn'),
      onPress: action.onPrimaryPress,
      loading: action.isPrimaryLoading,
      disabled: action.isPrimaryDisabled,
      children: action.primary,
    };
    const buttons =
      action && !isLink ? (
        <>
          <AlertButton {...primaryButton} />
          {action.secondary ? (
            <AlertButton
              testID={
                action.secondaryTestID ??
                (testID ? `${testID}-secondary` : 'alert-secondary-btn')
              }
              variant={action.secondaryVariant ?? 'tertiary'}
              onPress={action.onSecondaryPress}
              disabled={action.isSecondaryDisabled}
            >
              {action.secondary}
            </AlertButton>
          ) : null}
        </>
      ) : null;
    const stackedButtons = isStacked ? buttons : null;
    const inlineButtons = isStacked ? null : buttons;

    const body = (
      <>
        {description ? (
          // On its own the description is the message, so it is not subdued.
          <SizableText
            size="$bodyMd"
            color={hasHeading ? '$textSubdued' : '$text'}
          >
            {description}
          </SizableText>
        ) : null}
        {descriptionComponent}
        {children}
        {stackedButtons ? (
          <XStack pt="$2" gap="$4" alignItems="center" flexWrap="wrap">
            {stackedButtons}
          </XStack>
        ) : null}
      </>
    );
    const hasBody = Boolean(
      description || descriptionComponent || children || stackedButtons,
    );

    const textContent = (
      <>
        {title ? <SizableText size="$bodyMdMedium">{title}</SizableText> : null}
        {renderTitle?.({ size: '$bodyMdMedium' })}
        {isClosable && hasHeading && hasBody ? (
          // The close button only takes room from the heading; the body runs on
          // underneath it.
          <YStack gap="$1" mr={-CLOSE_COLUMN_WIDTH}>
            {body}
          </YStack>
        ) : (
          body
        )}
      </>
    );

    const iconAndText = (
      <>
        {iconName ? (
          <Stack>
            <Icon name={iconName} size="$5" color={typeIcon.color} />
          </Stack>
        ) : null}
        {isLink ? (
          // The link stays on the first line when the text fits on one line
          // next to it, and drops under the text otherwise.
          <XStack
            flex={1}
            flexWrap="wrap"
            columnGap="$3"
            rowGap="$2"
            alignItems="flex-start"
          >
            <YStack flexGrow={1} flexShrink={1} flexBasis="auto" gap="$1">
              {textContent}
            </YStack>
            <AlertLink {...primaryButton} />
          </XStack>
        ) : (
          <YStack flex={1} gap="$1">
            {textContent}
          </YStack>
        )}
      </>
    );

    return (
      <AlertFrame ref={ref} fullBleed={fullBleed} {...rest}>
        {inlineButtons ? (
          // The row starts where the text does and the icon hangs out to its
          // left, so buttons that drop to the next line land under the text. They
          // can shrink because Yoga only wraps the row if the text isn't the one
          // child that can.
          <XStack
            flex={1}
            ml={iconColumnWidth}
            flexWrap="wrap"
            alignItems="center"
            gap="$3"
          >
            <XStack
              flexGrow={1}
              flexShrink={1}
              flexBasis={iconColumnWidth + MIN_TEXT_WIDTH}
              ml={-iconColumnWidth}
              gap="$2"
              alignItems={iconAndTextAlign}
            >
              {iconAndText}
            </XStack>
            <XStack
              flexShrink={1}
              maxWidth="100%"
              flexWrap="wrap"
              columnGap="$4"
              rowGap="$2"
              alignItems="center"
            >
              {inlineButtons}
            </XStack>
          </XStack>
        ) : (
          <XStack flex={1} gap="$2" alignItems={iconAndTextAlign}>
            {iconAndText}
          </XStack>
        )}
        {isClosable ? (
          <Stack alignSelf="flex-start">
            <IconButton
              testID={testID ? `${testID}-close` : 'alert-close-btn'}
              aria-label={intl.formatMessage({
                id: ETranslations.explore_dismiss,
              })}
              icon="CrossedSmallOutline"
              size="small"
              variant="tertiary"
              hotKey
              // Right: as far from the side of the bar as from its top. Left:
              // room for its own touch area next to the link.
              mr={-7}
              ml={4}
              hitSlop={CLOSE_HIT_SLOP}
              {...getOnSurfaceButtonStyle({ variant: 'tertiary' })}
              onPress={onClose}
            />
          </Stack>
        ) : null}
      </AlertFrame>
    );
  },
);
Alert.displayName = 'Alert';

/**
 * Alerts that can show at the same time. Takes no room in its parent's gap when
 * there are none, which it can only tell from the children it is given: leave out
 * the ones that would render nothing, and don't wrap them in a fragment.
 */
export function AlertGroup({ children, ...rest }: IYStackProps) {
  return Children.toArray(children).length ? (
    <YStack gap="$2" {...rest}>
      {children}
    </YStack>
  ) : null;
}
