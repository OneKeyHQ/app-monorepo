import { memo, useEffect } from 'react';
import type { ReactNode } from 'react';

import { StyleSheet } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import type { IKeyOfIcons } from '@onekeyhq/components';
import {
  Icon,
  SizableText,
  Spinner,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { HardwareDevice } from '@onekeyhq/components/src/content/HardwareDevice';
import type {
  IHardwareDeviceColor,
  IHardwareDeviceScene,
  IHardwareDeviceType,
} from '@onekeyhq/components/src/content/HardwareDevice';
import {
  CARD_SURFACE_BG,
  useCardEdgeProps,
} from '@onekeyhq/kit/src/hooks/useCardSurface';
import {
  SETUP_CARD_SHADOW,
  SetupCardGlow,
} from '@onekeyhq/kit/src/views/Onboardingv2/components/SetupCard';
import { SetupCardBackground } from '@onekeyhq/kit/src/views/Onboardingv2/components/SetupCardBackground';

export type IAuthenticatorHeroMode =
  | 'connecting'
  | 'enter_pin'
  | 'confirm'
  | 'sync_time'
  | 'generating'
  | 'success'
  | 'warning'
  | 'critical';

const PULSE_DURATION_MS = 2200;
const BADGE_ENTRY_SCALE = 0.6;
const BADGE_SPRING = { damping: 11, stiffness: 240, mass: 0.7 } as const;
const STAGE_CARD_RADIUS = 24;

const STAGE_WEB_SHADOW = {
  boxShadow: SETUP_CARD_SHADOW,
} as const;

const styles = StyleSheet.create({
  pulseLayer: {
    position: 'absolute',
    width: 132,
    height: 132,
    borderRadius: 66,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cornerBadge: {
    position: 'absolute',
    top: -8,
    right: -12,
  },
});

function AmbientPulseRing({
  delayMs = 0,
  borderColor,
}: {
  delayMs?: number;
  borderColor: '$brand8' | '$borderActive';
}) {
  const reducedMotion = useReducedMotion();
  const progress = useSharedValue(0);

  useEffect(() => {
    if (reducedMotion) {
      progress.value = 0;
      return;
    }
    progress.value = 0;
    progress.value = withDelay(
      delayMs,
      withRepeat(
        withTiming(1, {
          duration: PULSE_DURATION_MS,
          easing: Easing.out(Easing.cubic),
        }),
        -1,
        false,
      ),
    );
    return () => {
      cancelAnimation(progress);
    };
  }, [delayMs, progress, reducedMotion]);

  const animatedStyle = useAnimatedStyle(
    () => ({
      opacity: reducedMotion ? 0 : (1 - progress.value) * 0.42,
      transform: [{ scale: 0.82 + progress.value * 0.44 }],
    }),
    [progress, reducedMotion],
  );

  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.pulseLayer, animatedStyle]}
    >
      <Stack
        w="100%"
        h="100%"
        borderRadius="$full"
        borderWidth={1.5}
        borderColor={borderColor}
      />
    </Animated.View>
  );
}

function FloatingCornerBadge({ mode }: { mode: IAuthenticatorHeroMode }) {
  const reducedMotion = useReducedMotion();
  const progress = useSharedValue(reducedMotion ? 1 : 0);

  useEffect(() => {
    if (reducedMotion) {
      progress.value = 1;
      return;
    }
    progress.value = 0;
    progress.value = withSpring(1, BADGE_SPRING);
  }, [mode, progress, reducedMotion]);

  const badgeStyle = useAnimatedStyle(
    () => ({
      opacity: Math.min(1, progress.value * 2),
      transform: [
        {
          scale: BADGE_ENTRY_SCALE + (1 - BADGE_ENTRY_SCALE) * progress.value,
        },
      ],
    }),
    [progress],
  );

  if (mode === 'success') {
    return (
      <Animated.View style={[styles.cornerBadge, badgeStyle]}>
        <Stack borderRadius="$full" bg={CARD_SURFACE_BG} p="$0.5">
          <Icon name="CheckRadioSolid" color="$brand9" size="$7" />
        </Stack>
      </Animated.View>
    );
  }

  if (mode === 'warning' || mode === 'critical') {
    return (
      <Animated.View style={[styles.cornerBadge, badgeStyle]}>
        <Stack borderRadius="$full" bg={CARD_SURFACE_BG} p="$0.5">
          <Icon
            name={mode === 'warning' ? 'InfoCircleSolid' : 'ErrorSolid'}
            color={mode === 'warning' ? '$iconCaution' : '$iconCritical'}
            size="$7"
          />
        </Stack>
      </Animated.View>
    );
  }

  let badgeIcon: IKeyOfIcons | null = null;
  if (mode === 'sync_time') {
    badgeIcon = 'ClockTimeHistorySolid';
  } else if (
    mode === 'connecting' ||
    mode === 'enter_pin' ||
    mode === 'confirm'
  ) {
    badgeIcon = 'OnekeyBrand';
  }

  return (
    <Animated.View style={[styles.cornerBadge, badgeStyle]}>
      <Stack
        w={30}
        h={30}
        borderRadius="$full"
        bg={CARD_SURFACE_BG}
        borderWidth={1.5}
        borderColor="$borderSubdued"
        alignItems="center"
        justifyContent="center"
      >
        {badgeIcon ? (
          <Icon
            name={badgeIcon}
            size="$4"
            color={mode === 'sync_time' ? '$icon' : '$brand9'}
          />
        ) : (
          <Spinner size="small" />
        )}
      </Stack>
    </Animated.View>
  );
}

const VALID_REPLICA_TYPES = new Set<IHardwareDeviceType>([
  'pro2',
  'neo',
  'pro',
  'touch',
  'classic',
  'classic1s',
  'classicpure',
  'mini',
]);

function normalizeDeviceType(raw: string | undefined): IHardwareDeviceType {
  if (raw && VALID_REPLICA_TYPES.has(raw as IHardwareDeviceType)) {
    return raw as IHardwareDeviceType;
  }
  return 'pro2';
}

export const AuthenticatorDeviceHero = memo(function AuthenticatorDeviceHero({
  mode,
  deviceType,
  deviceColor,
  statusPill,
}: {
  mode: IAuthenticatorHeroMode;
  deviceType?: string;
  deviceColor?: string;
  statusPill?: string;
}) {
  const resolvedType = normalizeDeviceType(deviceType);
  const resolvedColor = deviceColor as IHardwareDeviceColor | undefined;

  const isAnimatedState =
    mode === 'connecting' ||
    mode === 'enter_pin' ||
    mode === 'confirm' ||
    mode === 'sync_time' ||
    mode === 'generating';

  let deviceAnimation: IHardwareDeviceScene | undefined;
  if (mode === 'enter_pin') {
    deviceAnimation = 'enterPin';
  } else if (mode === 'confirm') {
    deviceAnimation = 'confirm';
  } else if (
    mode === 'connecting' ||
    mode === 'sync_time' ||
    mode === 'generating' ||
    mode === 'success'
  ) {
    deviceAnimation = 'connecting';
  }

  let backdropColor:
    | '$bgStrong'
    | '$bgSuccessSubdued'
    | '$bgCautionSubdued'
    | '$bgCriticalSubdued' = '$bgStrong';
  if (mode === 'success') {
    backdropColor = '$bgSuccessSubdued';
  } else if (mode === 'warning') {
    backdropColor = '$bgCautionSubdued';
  } else if (mode === 'critical') {
    backdropColor = '$bgCriticalSubdued';
  }

  const deviceWidth = mode === 'confirm' || mode === 'enter_pin' ? 86 : 80;
  const isBrandPulse =
    mode === 'confirm' || mode === 'enter_pin' || mode === 'connecting';

  return (
    <YStack alignItems="center" gap="$3">
      <Stack
        w={164}
        h={164}
        alignItems="center"
        justifyContent="center"
        position="relative"
      >
        {/* Soft grounded halo behind the hardware silhouette */}
        <Stack
          position="absolute"
          w={128}
          h={128}
          borderRadius="$full"
          bg={backdropColor}
          opacity={isBrandPulse ? 0.55 : 0.72}
        />

        {/* Dual staggered ambient pulse rings during live hardware activity */}
        {isAnimatedState ? (
          <>
            <AmbientPulseRing
              delayMs={0}
              borderColor={isBrandPulse ? '$brand8' : '$borderActive'}
            />
            <AmbientPulseRing
              delayMs={PULSE_DURATION_MS / 2}
              borderColor={isBrandPulse ? '$brand8' : '$borderActive'}
            />
          </>
        ) : null}

        {/* Code-drawn OneKey hardware replica with authentic Pro 2 screen animations */}
        <Stack position="relative" alignItems="center" justifyContent="center">
          <HardwareDevice
            deviceType={resolvedType}
            color={resolvedColor}
            width={deviceWidth}
            animation={deviceAnimation}
            instantEntry
            shadow
          />
          <FloatingCornerBadge mode={mode} />
        </Stack>
      </Stack>

      {statusPill ? (
        <XStack
          alignItems="center"
          gap="$1.5"
          px="$3"
          py="$1.5"
          borderRadius="$full"
          bg="$bgStrong"
        >
          {isAnimatedState ? (
            <Spinner size="small" />
          ) : (
            <Icon name="OnekeyBrand" size="$3.5" color="$brand9" />
          )}
          <SizableText size="$bodySmMedium" color="$textSubdued">
            {statusPill}
          </SizableText>
        </XStack>
      ) : null}
    </YStack>
  );
});

/**
 * OnboardingV2-inspired elevated stage card for hardware connection, confirmation,
 * and result screens:
 * - 24px continuous radius + glass specular top highlight (SETUP_CARD_SHADOW)
 * - Web/Desktop PixelShimmer canvas + Native radial SetupCardGlow backdrop
 * - Optional inline centered action slot for Desktop so CTAs sit cohesively inside the card
 */
export function AuthenticatorStageCard({
  mode,
  children,
  actionSlot,
}: {
  mode: IAuthenticatorHeroMode;
  children: ReactNode;
  actionSlot?: ReactNode;
}) {
  const cardEdgeProps = useCardEdgeProps();

  let backgroundEffect: ReactNode = null;
  if (mode === 'success' || mode === 'confirm' || mode === 'enter_pin') {
    backgroundEffect = (
      <SetupCardBackground
        variant="brand"
        glowSize={420}
        glowTop={-210}
        shimmerHeight={220}
      />
    );
  } else if (
    mode === 'connecting' ||
    mode === 'sync_time' ||
    mode === 'generating'
  ) {
    backgroundEffect = (
      <SetupCardBackground
        variant="neutral"
        glowSize={420}
        glowTop={-210}
        shimmerHeight={220}
      />
    );
  } else if (mode === 'warning') {
    backgroundEffect = (
      <SetupCardGlow color="#F59E0B" size={420} top={-220} opacity={0.14} />
    );
  } else if (mode === 'critical') {
    backgroundEffect = (
      <SetupCardGlow color="#EF4444" size={420} top={-220} opacity={0.15} />
    );
  }

  return (
    <YStack
      w="100%"
      borderRadius={STAGE_CARD_RADIUS}
      borderCurve="continuous"
      {...cardEdgeProps}
      $platform-web={STAGE_WEB_SHADOW}
    >
      <YStack
        position="relative"
        bg={CARD_SURFACE_BG}
        borderRadius={STAGE_CARD_RADIUS}
        borderCurve="continuous"
        overflow="hidden"
        px="$6"
        py="$7"
        gap="$5"
      >
        {backgroundEffect}
        <YStack position="relative" zIndex={1} gap="$5">
          {children}
          {actionSlot ? (
            <YStack
              w="100%"
              maxWidth={360}
              alignSelf="center"
              pt="$2"
              gap="$2.5"
            >
              {actionSlot}
            </YStack>
          ) : null}
        </YStack>
      </YStack>
    </YStack>
  );
}
