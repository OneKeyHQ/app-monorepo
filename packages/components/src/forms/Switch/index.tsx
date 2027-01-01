import { useCallback, useMemo, useState } from 'react';

import {
  SwitchStyledContext,
  TMSwitch,
  useTheme,
} from '@onekeyhq/components/src/shared/tamagui';
import type { GetProps } from '@onekeyhq/components/src/shared/tamagui';
import { ANIMATE_ONLY_TRANSFORM } from '@onekeyhq/components/src/utils/animationConstants';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import type { IFormFieldProps } from '../types';

export enum ESwitchSize {
  extraSmall = 'extraSmall',
  small = 'small',
  large = 'large',
}

type ISwitchSize = 'extraSmall' | 'small' | 'large';

const SWITCH_SIZE_CONFIG = {
  extraSmall: {
    trackWidth: 32,
    trackHeight: '$5',
    thumbSize: '$4',
  },
  small: {
    trackWidth: 38,
    trackHeight: '$6',
    thumbSize: '$5',
  },
  large: {
    trackWidth: 54,
    trackHeight: '$8',
    thumbSize: '$7',
  },
} as const;

export type ISwitchProps = IFormFieldProps<
  boolean,
  Omit<
    GetProps<typeof TMSwitch>,
    'checked' | 'onChange' | 'onCheckedChange' | 'value'
  > & {
    size?: ISwitchSize;
    thumbProps?: Partial<GetProps<typeof TMSwitch.Thumb>>;
  }
> & {
  isUncontrolled?: boolean;
};

function DesktopSwitchThumb({
  thumbSize,
  thumbProps,
}: {
  thumbSize: (typeof SWITCH_SIZE_CONFIG)[ISwitchSize]['thumbSize'];
  thumbProps?: ISwitchProps['thumbProps'];
}) {
  const { active } = SwitchStyledContext.useStyledContext();

  // Move by the track's inner width minus the thumb width in one transform.
  // Animating left separately can drift under load. CSS sizing also avoids
  // replaying the transition when a hidden desktop tab becomes visible.
  return (
    <TMSwitch.Thumb
      unstyled
      w={thumbSize}
      h={thumbSize}
      borderRadius="$full"
      bg="$bg"
      position="absolute"
      left={0}
      top="50%"
      x={active ? 'calc(100cqw - 100%)' : 0}
      y="-50%"
      transition="switch"
      animateOnly={ANIMATE_ONLY_TRANSFORM}
      {...thumbProps}
    />
  );
}

export function Switch({
  value,
  defaultChecked,
  onChange,
  size = 'large',
  disabled,
  isUncontrolled,
  thumbProps,
  testID,
  ...restProps
}: ISwitchProps) {
  const theme = useTheme();
  const [stateChecked, setStateChecked] = useState(defaultChecked);
  const sizeConfig = SWITCH_SIZE_CONFIG[size];
  let nativeScale = 1;
  if (size === ESwitchSize.extraSmall) {
    nativeScale = platformEnv.isNativeAndroid ? 0.82 : 0.7;
  }

  const checked = isUncontrolled ? stateChecked : value;

  const handleCheckedChange = useCallback(
    (v: boolean) => {
      if (isUncontrolled) {
        setStateChecked(v);
      }
      onChange?.(v);
    },
    [isUncontrolled, onChange],
  );

  const nativeProps = useMemo(
    () => ({
      disabled,
      testID,
      // The off-track fill is $neutral4, the design's stamp for the toggle.
      // On iOS 26 this deliberately paints over the Liquid Glass off-track:
      // the glass sampling a dark surface (the device stage's near-black
      // face) rendered the off state close to invisible, which costs more
      // than the faint sliver a solid background bleeds past the glass.
      ios_backgroundColor: theme.neutral4.val,
      trackColor: {
        false: theme.neutral4.val,
        // On iOS the on-state uses the brand green ($bgAccent) so "activated"
        // reads unmistakably — a saturated color cue, not just a darker/lighter
        // track. The native thumb is $bg (white in light mode, near-black in
        // dark mode); both sit at high contrast on the green track. Non-iOS
        // keeps the monochrome $bgPrimary fill.
        true: platformEnv.isNativeIOS
          ? theme.bgAccent.val
          : theme.bgPrimary.val,
      },
      thumbColor: theme.bg.val,
      style: {
        opacity: disabled ? 0.5 : 1,
        ...(nativeScale !== 1
          ? {
              transform: [{ scaleX: nativeScale }, { scaleY: nativeScale }],
            }
          : {}),
      },
    }),
    [
      disabled,
      testID,
      nativeScale,
      theme.neutral4.val,
      theme.bgAccent.val,
      theme.bgPrimary.val,
      theme.bg.val,
    ],
  );

  return (
    <TMSwitch
      render="span"
      flexShrink={0}
      unstyled
      checked={checked}
      defaultChecked={defaultChecked}
      onCheckedChange={handleCheckedChange}
      native
      containerType={platformEnv.isDesktop ? 'inline-size' : undefined}
      w={sizeConfig.trackWidth}
      h={sizeConfig.trackHeight}
      minHeight={sizeConfig.trackHeight}
      bg={checked ? '$bgPrimary' : '$neutral5'}
      p="$0"
      borderRadius="$full"
      borderWidth="$0.5"
      borderColor="$transparent"
      opacity={disabled ? 0.5 : 1}
      disabled={disabled}
      nativeProps={nativeProps}
      testID={testID}
      {...restProps}
    >
      {platformEnv.isDesktop ? (
        <DesktopSwitchThumb
          thumbSize={sizeConfig.thumbSize}
          thumbProps={thumbProps}
        />
      ) : (
        <TMSwitch.Thumb
          unstyled
          w={sizeConfig.thumbSize}
          h={sizeConfig.thumbSize}
          borderRadius="$full"
          bg="$bg"
          transition="switch"
          animateOnly={ANIMATE_ONLY_TRANSFORM}
          {...thumbProps}
        />
      )}
    </TMSwitch>
  );
}
