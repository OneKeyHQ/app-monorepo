import { useCallback, useMemo } from 'react';

import {
  ButtonFrame,
  Icon,
  Spinner,
  Stack,
  getSharedButtonStyles,
} from '../../primitives';
import {
  GLASS_HEADER_BAREIFY_RESET,
  useInGlassHeader,
} from '../../primitives/Button/GlassHeaderContext';
import { useSharedPress } from '../../primitives/Button/useEvent';
import { NATIVE_HIT_SLOP } from '../../utils/getFontSize';
import { LazyTooltip } from '../LazyTooltip';

import type { IButtonProps, IIconProps, IKeyOfIcons } from '../../primitives';
import type { ITooltipProps } from '../Tooltip';
import type { GestureResponderEvent } from 'react-native';

export interface IIconButtonProps extends Omit<
  IButtonProps,
  'iconAfter' | 'children' | 'icon'
> {
  icon: IKeyOfIcons;
  iconSize?: IIconProps['size'];
  iconProps?: IIconProps;
  allowPressWhenDisabled?: boolean;
  title?: ITooltipProps['renderContent'];
  // Allow triggering via the Enter or Space key.
  hotKey?: boolean;
  titlePlacement?: ITooltipProps['placement'];
  tooltipProps?: Partial<ITooltipProps>;
}

const sizes = {
  small: {
    p: '$1',
    negativeMargin: -5,
  },
  medium: {
    p: '$1.5',
    negativeMargin: -7,
  },
  large: {
    p: '$3',
    negativeMargin: -13,
  },
};

const getSizeStyles = (size: IButtonProps['size']) =>
  sizes[size || 'medium'] || sizes.medium;

export function IconButton(props: IIconButtonProps) {
  const {
    iconSize,
    disabled,
    loading,
    title,
    icon,
    iconProps,
    allowPressWhenDisabled = false,
    size,
    variant = 'secondary',
    hotKey = false,
    titlePlacement = 'top',
    tooltipProps,
    onPressDebounce,
    ...rest
  } = props;

  const visualDisabled = !!disabled;
  const effectiveDisabled = visualDisabled && !allowPressWhenDisabled;
  const { p, negativeMargin } = getSizeStyles(size);

  const { sharedFrameStyles, iconColor } = getSharedButtonStyles({
    disabled: visualDisabled,
    loading,
    variant,
    // A caller's own icon or fill color can't take the disabled colors, so
    // that button still fades. A caller that sets the opacity decides how its
    // disabled button looks.
    disabledColors:
      iconProps?.color === undefined &&
      rest.bg === undefined &&
      rest.backgroundColor === undefined &&
      rest.opacity === undefined,
  });

  const { onPress, onLongPress } = useSharedPress({ ...rest, onPressDebounce });

  const inGlassHeader = useInGlassHeader();
  const resolvedIconColor = iconProps?.color ?? iconColor;

  // Enter and Space don't press it (unless hotKey); every other key keeps
  // its default, so Tab still moves focus on
  const onKeyDown = useCallback((event: GestureResponderEvent) => {
    const { key } = event as GestureResponderEvent & { key?: string };
    if (key === 'Enter' || key === ' ' || key === 'Spacebar') {
      event.preventDefault();
    }
  }, []);

  const iconButtonElement = useMemo(
    () => (
      <ButtonFrame
        p={p}
        borderRadius="$full"
        disabled={effectiveDisabled || !!loading}
        aria-disabled={effectiveDisabled || !!loading}
        // @ts-expect-error
        onKeyDown={hotKey ? undefined : onKeyDown}
        hitSlop={size === 'small' ? NATIVE_HIT_SLOP : undefined}
        {...(variant === 'tertiary' && {
          m: negativeMargin,
        })}
        {...sharedFrameStyles}
        {...rest}
        // Inside the iOS 26 glass capsule, drop our self-drawn background/press
        // and the tertiary negative margin so we don't double up on the system
        // glass. Only ever true for buttons injected into the native glass bar
        // (see GlassHeaderContext / GLASS_HEADER_BAREIFY_RESET).
        {...(inGlassHeader && GLASS_HEADER_BAREIFY_RESET)}
        onPress={onPress}
        onLongPress={onLongPress}
      >
        {loading ? (
          <Stack
            {...(size !== 'small' && {
              m: '$0.5',
            })}
          >
            <Spinner color={inGlassHeader ? '$text' : iconColor} size="small" />
          </Stack>
        ) : (
          <Icon
            name={icon}
            size={iconSize || (size === 'small' ? '$5' : '$6')}
            {...iconProps}
            // In a glass header the neutral default icon colors ($icon /
            // $iconSubdued) look washed out on the capsule, so raise them to
            // high-contrast $text. Placed after {...iconProps} so it wins over a
            // caller-set default (e.g. the address-security shield's $iconSubdued,
            // or the Trade header actions which pass $icon). Semantic colors set
            // by the caller (success/critical/…) are preserved.
            color={
              inGlassHeader &&
              (resolvedIconColor === '$iconSubdued' ||
                resolvedIconColor === '$icon')
                ? '$text'
                : resolvedIconColor
            }
          />
        )}
      </ButtonFrame>
    ),
    [
      effectiveDisabled,
      hotKey,
      icon,
      iconColor,
      iconProps,
      iconSize,
      inGlassHeader,
      loading,
      negativeMargin,
      onKeyDown,
      onLongPress,
      onPress,
      p,
      resolvedIconColor,
      rest,
      sharedFrameStyles,
      size,
      variant,
    ],
  );

  if (title) {
    return (
      <LazyTooltip
        renderTrigger={iconButtonElement}
        renderContent={title}
        placement={titlePlacement}
        {...(variant === 'tertiary' && { offset: 12 })}
        {...tooltipProps}
      />
    );
  }

  return iconButtonElement;
}
