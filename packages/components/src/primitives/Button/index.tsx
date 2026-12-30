import type { ButtonHTMLAttributes } from 'react';
import { Children, useMemo, useState } from 'react';

import {
  type ColorTokens,
  type FontSizeTokens,
  ThemeableStack,
  type ThemeableStackProps,
  styled,
  useProps,
  withStaticProperties,
} from '@onekeyhq/components/src/shared/tamagui';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { Haptics } from '../Haptics';
import { Icon } from '../Icon';
import { SizableText } from '../SizeableText';
import { Spinner } from '../Spinner';

import {
  GLASS_HEADER_BAREIFY_RESET,
  useInGlassHeader,
} from './GlassHeaderContext';
import { useButtonPressHaptic } from './PressHapticContext';
import { useSharedPress } from './useEvent';

import type { IIconProps, IKeyOfIcons } from '../Icon';
import type { GestureResponderEvent } from 'react-native';

export interface IButtonProps extends ThemeableStackProps {
  'aria-controls'?: string;
  type?: ButtonHTMLAttributes<HTMLButtonElement>['type'];
  size?: 'small' | 'medium' | 'large';
  variant?:
    | 'secondary'
    | 'tertiary'
    | 'primary'
    | 'destructive'
    | 'accent'
    | 'link';
  icon?: IKeyOfIcons;
  /**
   * Extra props for the leading `icon`, e.g. `{ y: -1 }` to optically lift a
   * glyph whose weight sits low.
   */
  iconProps?: Omit<IIconProps, 'name' | 'size'>;
  iconAfter?: IKeyOfIcons;
  /**
   * Extra props for the trailing `iconAfter`, e.g. `{ ml: '$0' }` to pull a
   * chevron up to the label.
   */
  iconAfterProps?: Omit<IIconProps, 'name' | 'size'>;
  disabled?: boolean;
  loading?: boolean;
  onPressLoadingEnabled?: boolean;

  children?: React.ReactNode;
  color?: ColorTokens;
  iconColor?: ColorTokens;
  textAlign?: 'left' | 'center' | 'right';
  /**
   * stop propagation from button.
   *
   * @default true
   */
  stopPropagation?: boolean;
  onPressDebounce?: number;
  /**
   * Whether to render children as text component.
   *
   * @default true
   */
  childrenAsText?: boolean;
  textEllipsis?: boolean;
  /**
   * Unique identifier for tracking/analytics purposes.
   */
  trackID?: string;
}

const BUTTON_VARIANTS: Record<
  Exclude<IButtonProps['variant'], undefined>,
  {
    color: ColorTokens;
    iconColor: ColorTokens;
    bg: ColorTokens;
    hoverBg: ColorTokens;
    activeBg: ColorTokens;
    focusRingColor: ColorTokens;
  }
> = {
  primary: {
    color: '$textInverse',
    iconColor: '$iconInverse',
    bg: '$bgPrimary',
    hoverBg: '$bgPrimaryHover',
    activeBg: '$bgPrimaryActive',
    focusRingColor: '$focusRing',
  },
  tertiary: {
    color: '$textSubdued',
    iconColor: '$iconSubdued',
    bg: '$transparent',
    hoverBg: '$bgHover',
    activeBg: '$bgActive',
    focusRingColor: '$focusRing',
  },
  destructive: {
    color: '$textOnColor',
    iconColor: '$iconOnColor',
    bg: '$bgCriticalEmphasis',
    hoverBg: '$bgCriticalEmphasisHover',
    activeBg: '$bgCriticalEmphasisActive',
    focusRingColor: '$focusRingCritical',
  },
  secondary: {
    color: '$text',
    iconColor: '$icon',
    bg: '$bgStrong',
    hoverBg: '$bgStrongHover',
    activeBg: '$bgStrongActive',
    focusRingColor: '$focusRing',
  },
  accent: {
    color: '$textInverse',
    iconColor: '$iconInverse',
    bg: '$bgAccent',
    hoverBg: '$bgAccentHover',
    activeBg: '$bgAccentActive',
    focusRingColor: '$focusRing',
  },
  link: {
    color: '$textInfo',
    iconColor: '$iconInfo',
    bg: '$transparent',
    hoverBg: '$transparent',
    activeBg: '$transparent',
    focusRingColor: '$focusRing',
  },
};

// A disabled button's own colors: a fill lighter than any button you can
// press, with the disabled text and icon colors.
export const BUTTON_DISABLED_COLORS = {
  bg: '$neutral2',
  color: '$textDisabled',
  iconColor: '$iconDisabled',
} as const;

export const getSharedButtonStyles = ({
  variant,
  disabled,
  loading,
  disabledColors = false,
}: Partial<IButtonProps> & {
  // The caller draws its content in the returned colors, so a disabled button
  // can take the disabled colors instead of fading to 40%.
  disabledColors?: boolean;
}) => {
  const { iconColor, color, bg, hoverBg, activeBg, focusRingColor } =
    BUTTON_VARIANTS[variant || 'secondary'];

  if (disabled && !loading && disabledColors) {
    return {
      color: BUTTON_DISABLED_COLORS.color,
      iconColor: BUTTON_DISABLED_COLORS.iconColor,
      sharedFrameStyles: {
        bg: bg === '$transparent' ? bg : BUTTON_DISABLED_COLORS.bg,
        borderWidth: '$px',
        borderColor: '$transparent',
      },
    };
  }

  const sharedFrameStyles = {
    bg,
    borderWidth: '$px',
    borderColor: '$transparent',
    ...(!disabled && !loading
      ? {
          hoverStyle: { bg: hoverBg },
          pressStyle: { bg: activeBg },
          focusable: true,
          focusVisibleStyle: {
            outlineColor: focusRingColor,
            outlineStyle: 'solid',
            outlineWidth: 2,
          },
        }
      : {
          opacity: 0.4,
        }),
  };

  return {
    color,
    iconColor,
    sharedFrameStyles,
  };
};

const useSizeStyles = (size: IButtonProps['size']) =>
  useMemo(() => {
    const sizes = {
      small: {
        py: '$1',
        px: '$2.5',
        iconSidePx: '$2.5',
        iconGap: '$2',
        textVariant: '$bodyMdMedium',
      },
      medium: {
        py: '$1.5',
        px: '$3.5',
        // An icon beside the label reads heavier than the text, so its side
        // gets a tighter edge and gap to keep the pair optically centered.
        iconSidePx: '$2.5',
        iconGap: '$1.5',
        textVariant: '$bodyLgMedium',
      },
      large: {
        py: '$3',
        px: '$5',
        iconSidePx: '$5',
        iconGap: '$2',
        textVariant: '$bodyLgMedium',
      },
    };
    return sizes[size || 'medium'] || sizes.medium;
  }, [size]);

export const ButtonFrame = styled(ThemeableStack, {
  // `type="button"` is load-bearing: inside a <form>, a <button> without a type
  // is a submit button. The first one becomes the form's default button, so a
  // key press in a text field would activate that button (pasting into the
  // address field, opening a picker) and submit instead of doing nothing. Only
  // `Form`'s hidden submit button may opt into `type="submit"`.
  // The accessible label is supplied by ButtonFrame children at render time.
  // eslint-disable-next-line jsx-a11y/control-has-associated-label
  render: <button type="button" />,
  role: 'button',
  // Keep children under the button when loading opacity changes during screen dismissal.
  ...(platformEnv.isNativeAndroid && { collapsable: false }),
  flexDirection: 'row',
  justifyContent: 'center',
  alignItems: 'center',
  borderRadius: '$full',
});

function ButtonIcon({
  size,
  ...props
}: Pick<IButtonProps, 'size'> & Omit<IIconProps, 'size'>) {
  return <Icon size={size === 'small' ? '$4.5' : '$5'} {...props} />;
}

type ISharedFrameStylesProps = {
  hoverStyle: {
    bg: ColorTokens;
  };
  pressStyle: {
    bg: ColorTokens;
  };
  focusable: boolean;
  focusVisibleStyle: {
    outlineColor: ColorTokens;
    outlineStyle: string;
    outlineWidth: number;
  };
  bg: ColorTokens;
  borderWidth: string;
  borderColor: string;
};

const ButtonComponent = ButtonFrame.styleable<IButtonProps, any, any>(
  (props: IButtonProps, ref: any) => {
    const {
      size = 'medium',
      icon,
      iconProps,
      iconAfter,
      iconAfterProps,
      disabled,
      loading,
      onPressLoadingEnabled,
      children,
      color: outerColor,
      iconColor: outerIconColor,
      textAlign,
      variant = 'secondary',
      childrenAsText = true,
      textEllipsis,
      onPress: onPressProp,
      ...rest
    } = useProps(props, {});

    const { py, px, iconSidePx, iconGap, textVariant } = useSizeStyles(size);
    const [internalLoading, setInternalLoading] = useState(false);
    const inGlassHeader = useInGlassHeader();

    const isLoading = loading || internalLoading;

    // Icon-only buttons keep the symmetric frame and the base gap, which
    // callers size their own padding around.
    const hasLabel = !!children;
    const framePx = variant === 'tertiary' ? '$2' : px;
    const iconEdgePx =
      hasLabel && variant !== 'tertiary' ? iconSidePx : framePx;
    const leadingPx = icon || isLoading ? iconEdgePx : framePx;
    const trailingPx = iconAfter ? iconEdgePx : framePx;
    const labelGap = hasLabel ? iconGap : '$2';
    const hasOnlyTextChildren =
      childrenAsText &&
      Children.toArray(children).every(
        (child) => typeof child === 'string' || typeof child === 'number',
      );

    const { sharedFrameStyles, iconColor, color } = getSharedButtonStyles({
      variant,
      disabled,
      loading: isLoading,
      // Custom content or colors from the caller can't take the disabled
      // colors, so those buttons still fade. An element child draws its own
      // color, so only plain text counts as text here. A caller that sets
      // the opacity decides how its disabled button looks.
      disabledColors:
        hasOnlyTextChildren &&
        !outerColor &&
        !outerIconColor &&
        !iconProps?.color &&
        !iconAfterProps?.color &&
        rest.bg === undefined &&
        rest.backgroundColor === undefined &&
        rest.opacity === undefined,
    }) as {
      sharedFrameStyles: ISharedFrameStylesProps;
      iconColor: ColorTokens;
      color: ColorTokens;
    };

    // Effective label color: caller override wins over the variant default.
    const buttonTextColor = outerColor || color;

    // Inside a zone that asks for it, a handled press plays a haptic first
    const pressHaptic = useButtonPressHaptic();
    const onPressWithHaptic = useMemo(
      () =>
        pressHaptic !== undefined && onPressProp
          ? (event: GestureResponderEvent) => {
              Haptics.impact(pressHaptic);
              return onPressProp(event);
            }
          : onPressProp,
      [onPressProp, pressHaptic],
    );

    const { onLongPress, onPress } = useSharedPress({
      ...rest,
      onPress: onPressWithHaptic,
    });

    const mergedHoverStyle = useMemo(
      () => ({
        ...sharedFrameStyles.hoverStyle,
        ...props.hoverStyle,
      }),
      [sharedFrameStyles.hoverStyle, props.hoverStyle],
    );

    const mergedFocusVisibleStyle = useMemo(
      () => ({
        ...sharedFrameStyles.focusVisibleStyle,
        ...props.focusVisibleStyle,
      }),
      [sharedFrameStyles.focusVisibleStyle, props.focusVisibleStyle],
    );

    const mergedPressStyle = useMemo(
      () => ({
        ...sharedFrameStyles.pressStyle,
        ...props.pressStyle,
      }),
      [sharedFrameStyles.pressStyle, props.pressStyle],
    );

    const handlePressWithLoading = useMemo(() => {
      if (!onPressLoadingEnabled || !onPress) {
        return onPress;
      }

      return async (event: any) => {
        try {
          setInternalLoading(true);
          // eslint-disable-next-line @typescript-eslint/await-thenable
          await onPress(event);
          setInternalLoading(false);
        } catch (error) {
          setInternalLoading(false);
          throw error;
        }
      };
    }, [onPressLoadingEnabled, onPress]);

    return (
      <ButtonFrame
        ref={ref}
        my={variant === 'tertiary' ? -5 : '$0'}
        mx={variant === 'tertiary' ? -9 : '$0'}
        py={variant === 'tertiary' ? '$1' : py}
        pl={leadingPx}
        pr={trailingPx}
        borderCurve="continuous"
        disabled={!!disabled || !!isLoading}
        aria-disabled={!!disabled || !!isLoading}
        {...sharedFrameStyles}
        hoverStyle={mergedHoverStyle}
        focusVisibleStyle={mergedFocusVisibleStyle}
        pressStyle={mergedPressStyle}
        {...rest}
        {...(inGlassHeader && {
          // Bare-ify on the glass capsule, plus horizontal padding so the pill
          // has room around the label (see GLASS_HEADER_BAREIFY_RESET).
          ...GLASS_HEADER_BAREIFY_RESET,
          py: '$1',
          px: '$3',
        })}
        onPress={handlePressWithLoading}
        onLongPress={onLongPress}
      >
        {icon && !isLoading ? (
          <ButtonIcon
            name={icon}
            size={size}
            mr={labelGap}
            color={outerIconColor || iconColor}
            {...iconProps}
          />
        ) : null}
        {isLoading ? (
          <Spinner
            size="small"
            mr={labelGap}
            color={outerIconColor || iconColor}
          />
        ) : null}
        {childrenAsText ? (
          <SizableText
            // Fix text truncation issues and Chinese punctuation display by allowing text to wrap onto multiple lines
            // https://www.cnblogs.com/fresh-bright/p/13685644.html
            //
            textBreakStrategy="simple"
            size={textVariant as FontSizeTokens}
            // Raise the subdued tertiary default to high-contrast $text on the
            // glass capsule (semantic / caller-set colors are preserved).
            color={
              inGlassHeader && buttonTextColor === '$textSubdued'
                ? '$text'
                : buttonTextColor
            }
            textAlign={textAlign}
            ellipsis={textEllipsis}
            userSelect={
              !platformEnv.isNative && hasOnlyTextChildren
                ? (rest.userSelect ?? 'none')
                : undefined
            }
          >
            {children}
          </SizableText>
        ) : (
          children
        )}
        {iconAfter ? (
          <ButtonIcon
            name={iconAfter}
            size={size}
            ml={labelGap}
            color={outerIconColor || iconColor}
            {...iconAfterProps}
          />
        ) : null}
      </ButtonFrame>
    );
  },
);

export const Button = withStaticProperties(ButtonComponent, {});
