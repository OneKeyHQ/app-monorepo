import { useState } from 'react';

import { useIntl } from 'react-intl';
import Animated from 'react-native-reanimated';

import { XStack } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  CONFIRM_WIDE_BUTTON,
  useIsConfirmWide,
} from '../ConfirmSheet/ConfirmModalSize';

import { getSignGuardKeyProps } from './SignatureConfirmRow';
import { SignGuardClickGate } from './SignGuardClickGate';
import { SignGuardHoldButton } from './SignGuardHoldButton';
import {
  SIGN_GUARD_FOCUS_RING,
  SIGN_GUARD_SURFACE_STYLE,
  SignGuardWords,
  useSignGuardPressScale,
  useSignGuardSurfaceStyle,
} from './SignGuardWords';

import type { ISignGuardSurface } from './SignGuardWords';

const HOLD_MS = 1000;

// In the action's place, the way to the fee's choices and why it is high (T3.9); it never confirms. Its surface eases from
// the button's it takes the place of, and its words roll in with their mark.
export function HighFeeLookButton({
  enteredFrom,
  onPress,
}: {
  enteredFrom: ISignGuardSurface;
  onPress: () => void;
}) {
  const intl = useIntl();
  const isWide = useIsConfirmWide();
  const [isHovered, setIsHovered] = useState(false);
  const surfaceStyle = useSignGuardSurfaceStyle(
    'caution',
    enteredFrom,
    isHovered,
  );
  const { scaleStyle, press } = useSignGuardPressScale();
  const title = intl.formatMessage({
    id: ETranslations.tx_confirm_fee_high__title,
  });
  return (
    <Animated.View style={scaleStyle}>
      <Animated.View
        pointerEvents="none"
        style={[SIGN_GUARD_SURFACE_STYLE, surfaceStyle]}
      />
      <XStack
        role="button"
        aria-label={title}
        {...(isWide ? CONFIRM_WIDE_BUTTON : { h: '$14', px: '$4' })}
        alignItems="center"
        justifyContent="center"
        borderRadius="$full"
        borderCurve="continuous"
        borderWidth="$px"
        borderColor="$caution4"
        cursor="default"
        focusVisibleStyle={SIGN_GUARD_FOCUS_RING}
        {...(platformEnv.isNative ? undefined : getSignGuardKeyProps(onPress))}
        onPressIn={() => press(true)}
        onPressOut={() => press(false)}
        onHoverIn={() => setIsHovered(true)}
        onHoverOut={() => setIsHovered(false)}
        onPress={onPress}
      >
        <SignGuardWords
          isEntering
          words={{
            text: title,
            color: '$text',
            icon: 'GasSolid',
            iconColor: '$iconCaution',
            isIconArriving: true,
            trailingIcon: 'ChevronRightSmallOutline',
          }}
        />
      </XStack>
    </Animated.View>
  );
}

// Going ahead with it under the choices (T3.10): a hold on a phone; with a mouse and a keyboard click, wait, click.
// onStart: the hold (or the first click) begins, on the fee then on the page.
export function HighFeeGoAheadButton({
  onStart,
  onHeld,
}: {
  onStart: () => void;
  onHeld: () => void;
}) {
  const intl = useIntl();
  return platformEnv.isNative ? (
    <SignGuardHoldButton
      icon="GasSolid"
      holdMs={HOLD_MS}
      reason={intl.formatMessage({
        id: ETranslations.tx_confirm_fee_high__title,
      })}
      onStart={onStart}
      onHeld={onHeld}
    />
  ) : (
    <SignGuardClickGate
      icon="GasSolid"
      holdMs={HOLD_MS}
      onStart={onStart}
      onHeld={onHeld}
    />
  );
}
