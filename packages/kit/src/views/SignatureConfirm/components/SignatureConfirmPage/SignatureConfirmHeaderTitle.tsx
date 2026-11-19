import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { useWindowDimensions } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import {
  Icon,
  SizableText,
  Skeleton,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IIconProps, IKeyOfIcons } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IDappSourceInfo } from '@onekeyhq/shared/types';
import {
  EHostSecurityLevel,
  type IHostSecurity,
} from '@onekeyhq/shared/types/discovery';

import { getSignGuardKeyProps } from './SignatureConfirmRow';
import {
  SIGN_GUARD_EASE_OUT,
  SIGN_GUARD_FOCUS_RING,
  SIGN_GUARD_MOTION,
} from './SignGuardWords';

import type { ViewStyle } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';

// While the request is read, the new page's title is a bar where the title will be (S1.1).
export const SIGNATURE_CONFIRM_LOADING_HEADER = {
  headerTitle: () => <Skeleton width={72} height={14} radius={8} />,
  headerTitleAlign: 'center' as const,
};

export type ISignatureConfirmSiteState =
  | 'none'
  | 'warning'
  | 'critical'
  | 'incomplete';

type IMarkState = Exclude<ISignatureConfirmSiteState, 'none'>;

const SITE_MARK: Record<
  IMarkState,
  { icon: IKeyOfIcons; color: IIconProps['color'] }
> = {
  warning: { icon: 'ShieldExclamationSolid', color: '$iconCaution' },
  critical: { icon: 'ShieldFailureSolid', color: '$iconCritical' },
  incomplete: { icon: 'ShieldQuestionOutline', color: '$iconSubdued' },
};

// The shield is 14 pt with 4 pt before the site; centered, the site moves half of that to make room.
const MARK_SIZE = 14;
const MARK_GAP = 4;
const MARK_SHIFT = (MARK_SIZE + MARK_GAP) / 2;

// The site line is 16 pt; this makes it a 44 pt target.
const SITE_HIT_SLOP = { top: 14, bottom: 14, left: 8, right: 8 };
const SITE_ROW: ViewStyle = {
  flexDirection: 'row',
  alignItems: 'center',
  gap: MARK_GAP,
  minWidth: 0,
  flexShrink: 1,
};
const FILL: ViewStyle = {
  position: 'absolute',
  top: 0,
  bottom: 0,
  left: 0,
  right: 0,
};

// A long site gives way from the left, so the registered domain at its end stays (S9.2). The web has no head ellipsis:
// there the line is set right to left, which puts the "…" in front, and a left-to-right mark keeps the host in order.
const SITE_WEB_STYLE = { direction: 'rtl' } as const;
const LEFT_TO_RIGHT_MARK = '\u200E';

// iOS keeps a custom title 16 pt clear of the ✕, which ends 58 pt in, and pushes one wider than the room that leaves on
// both sides off center. The site line stays inside that room and gives way there.
const IOS_TITLE_SIDE = 74;

type IMarkSlot = {
  id: number;
  state: IMarkState;
  role: 'shown' | 'entering' | 'leaving';
  // A shield that replaces another waits for it to leave; one that arrives on its own comes at once.
  delay: number;
};

// What the site's own check says, for the site line: a finding about the site, or a check that didn't finish.
export function getSignatureConfirmSiteState({
  urlSecurityInfo,
  isCheckIncomplete,
}: {
  urlSecurityInfo?: IHostSecurity;
  isCheckIncomplete: boolean;
}): ISignatureConfirmSiteState {
  if (urlSecurityInfo?.level === EHostSecurityLevel.High) {
    return 'critical';
  }
  if (urlSecurityInfo?.level === EHostSecurityLevel.Medium) {
    return 'warning';
  }
  return isCheckIncomplete ? 'incomplete' : 'none';
}

// The site a request comes from, as the user knows it: a WalletConnect peer by the origin it shows.
export function getSignatureConfirmSiteHost({
  sourceInfo,
  origin,
}: {
  sourceInfo?: IDappSourceInfo;
  origin?: string;
}) {
  const value = sourceInfo?.isWalletConnectRequest
    ? (sourceInfo.displayOrigin ?? '')
    : (origin ?? '');
  if (!value) {
    return '';
  }
  try {
    return new URL(value).host;
  } catch {
    return value;
  }
}

// A shield arrives from 0.9 with opacity, never from nothing, and leaves the same way in 120 ms.
function MarkIcon({
  slot,
  onGone,
}: {
  slot: IMarkSlot;
  onGone: (id: number) => void;
}) {
  const reduceMotion = useReducedMotion();
  const { id, role, delay } = slot;
  const opacity = useSharedValue(role === 'entering' ? 0 : 1);
  const scale = useSharedValue(role === 'entering' && !reduceMotion ? 0.9 : 1);
  useEffect(() => {
    if (role === 'entering') {
      const wait = reduceMotion ? 0 : delay;
      opacity.value = withDelay(
        wait,
        withTiming(1, {
          duration: reduceMotion
            ? SIGN_GUARD_MOTION.reducedMs
            : SIGN_GUARD_MOTION.inMs,
          easing: SIGN_GUARD_EASE_OUT,
        }),
      );
      if (!reduceMotion) {
        scale.value = withDelay(
          wait,
          withSpring(1, SIGN_GUARD_MOTION.shieldSpring),
        );
      }
      return undefined;
    }
    if (role === 'leaving') {
      const duration = reduceMotion
        ? SIGN_GUARD_MOTION.reducedMs
        : SIGN_GUARD_MOTION.outMs;
      opacity.value = withTiming(0, { duration, easing: SIGN_GUARD_EASE_OUT });
      if (!reduceMotion) {
        scale.value = withTiming(0.9, {
          duration,
          easing: SIGN_GUARD_EASE_OUT,
        });
      }
      const timer = setTimeout(() => onGone(id), duration);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [delay, id, onGone, opacity, reduceMotion, role, scale]);
  const style = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ scale: scale.value }],
  }));
  const mark = SITE_MARK[slot.state];
  return (
    <Animated.View style={[FILL, style]}>
      <Icon name={mark.icon} size="$3.5" color={mark.color} />
    </Animated.View>
  );
}

// The line is laid out with the shield's room at once; it starts where the site stood without it and eases over.
function SiteRow({ from, children }: { from: number; children: ReactNode }) {
  const reduceMotion = useReducedMotion();
  const shift = useSharedValue(reduceMotion ? 0 : from);
  useEffect(() => {
    shift.value = withTiming(0, {
      duration: SIGN_GUARD_MOTION.inMs,
      easing: SIGN_GUARD_EASE_OUT,
    });
  }, [shift]);
  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: shift.value }],
  }));
  return <Animated.View style={[SITE_ROW, style]}>{children}</Animated.View>;
}

// A malicious site turns the site red: the red copy fades in over the plain one.
function SiteHost({
  host,
  red,
  size,
}: {
  host: string;
  red: SharedValue<number>;
  size: '$bodySm' | '$bodyMd';
}) {
  const plainStyle = useAnimatedStyle(() => ({ opacity: 1 - red.value }));
  const redStyle = useAnimatedStyle(() => ({ opacity: red.value }));
  const textProps = {
    size,
    numberOfLines: 1,
    ellipsizeMode: 'head' as const,
    ...(platformEnv.isNative ? null : { style: SITE_WEB_STYLE }),
  };
  const shownHost = platformEnv.isNative ? host : LEFT_TO_RIGHT_MARK + host;
  return (
    <YStack flexShrink={1} minWidth={0}>
      <Animated.View style={plainStyle}>
        <SizableText {...textProps} color="$textSubdued">
          {shownHost}
        </SizableText>
      </Animated.View>
      <Animated.View pointerEvents="none" aria-hidden style={[FILL, redStyle]}>
        <SizableText {...textProps} color="$textCritical">
          {shownHost}
        </SizableText>
      </Animated.View>
    </YStack>
  );
}

// The request's header: its title centered, the site under it. Checking or nothing found, the site stands alone; a finding
// about the site puts its shield before it (the site in red when malicious), and a check that didn't finish the outlined
// one. A tap on a site with a finding opens why, as the button does. In a window already open, the title leans left as
// the window's other titles, and the site follows it on the same line.
export function SignatureConfirmHeaderTitle({
  title,
  host,
  caption,
  siteState,
  isWide,
  onPressSite,
}: {
  title: string;
  host?: string;
  // Under a request with no site: where it stands among those confirmed one by one (T1.7).
  caption?: string;
  siteState: ISignatureConfirmSiteState;
  isWide?: boolean;
  onPressSite?: () => void;
}) {
  const reduceMotion = useReducedMotion();
  const { width: windowWidth } = useWindowDimensions();
  const siteMaxWidth =
    platformEnv.isNativeIOS && !isWide
      ? windowWidth - 2 * IOS_TITLE_SIDE
      : undefined;
  // A new shield takes the place of the last: it leaves as the new one arrives, like the button's words.
  const [shownState, setShownState] = useState(siteState);
  const [slots, setSlots] = useState<IMarkSlot[]>(() =>
    siteState === 'none'
      ? []
      : [{ id: 0, state: siteState, role: 'shown', delay: 0 }],
  );
  if (siteState !== shownState) {
    setShownState(siteState);
    const leaving = slots.map((slot) => ({
      ...slot,
      role: 'leaving' as const,
    }));
    setSlots(
      siteState === 'none'
        ? leaving
        : [
            ...leaving,
            {
              id: (slots[slots.length - 1]?.id ?? -1) + 1,
              state: siteState,
              role: 'entering',
              delay: slots.length ? SIGN_GUARD_MOTION.inDelayMs : 0,
            },
          ],
    );
  }
  const [removeSlot] = useState(
    () => (id: number) =>
      setSlots((current) => current.filter((slot) => slot.id !== id)),
  );
  // The shield's room comes and goes with the first shield and the last one gone; centered, the site moves half of it.
  const hasMark = slots.length > 0;
  const markShift = isWide ? MARK_SIZE + MARK_GAP : MARK_SHIFT;
  const [row, setRow] = useState({ hasMark, key: 0, from: 0 });
  if (hasMark !== row.hasMark) {
    setRow({
      hasMark,
      key: row.key + 1,
      from: hasMark ? -markShift : markShift,
    });
  }

  const isCritical = siteState === 'critical';
  const redDelay =
    slots.find((slot) => slot.state === 'critical' && slot.role === 'entering')
      ?.delay ?? 0;
  const red = useSharedValue(isCritical ? 1 : 0);
  useEffect(() => {
    let duration: number = SIGN_GUARD_MOTION.outMs;
    if (reduceMotion) {
      duration = SIGN_GUARD_MOTION.reducedMs;
    } else if (isCritical) {
      duration = SIGN_GUARD_MOTION.inMs;
    }
    red.value = withDelay(
      isCritical && !reduceMotion ? redDelay : 0,
      withTiming(isCritical ? 1 : 0, {
        duration,
        easing: SIGN_GUARD_EASE_OUT,
      }),
    );
  }, [isCritical, red, redDelay, reduceMotion]);

  const canOpen =
    Boolean(onPressSite) &&
    (siteState === 'warning' || siteState === 'critical');
  const lineSize = isWide ? '$bodyMd' : '$bodySm';
  const Line = isWide ? XStack : YStack;
  // Centered on the title's 24-high line, the site's 20-high one would sit 1.5 above the title's baseline; 3 more above
  // it puts both on one baseline.
  const besideTitle = isWide ? { mt: 3 } : null;
  return (
    <Line
      alignItems="center"
      minWidth={0}
      maxWidth="100%"
      {...(isWide ? { gap: '$2' } : null)}
    >
      <SizableText
        size="$headingLg"
        numberOfLines={1}
        {...(isWide ? { flexShrink: 0 } : null)}
      >
        {title}
      </SizableText>
      {host ? (
        <XStack
          alignItems="center"
          minWidth={0}
          maxWidth={siteMaxWidth}
          {...besideTitle}
          {...(canOpen
            ? {
                role: 'button' as const,
                'aria-label': host,
                hitSlop: SITE_HIT_SLOP,
                cursor: 'pointer',
                borderRadius: '$1',
                hoverStyle: { opacity: 0.8 },
                pressStyle: { opacity: 0.6 },
                focusVisibleStyle: SIGN_GUARD_FOCUS_RING,
                ...(platformEnv.isNative
                  ? undefined
                  : getSignGuardKeyProps(onPressSite)),
                onPress: onPressSite,
              }
            : null)}
        >
          <SiteRow key={row.key} from={row.from}>
            {hasMark ? (
              <YStack w={MARK_SIZE} h={MARK_SIZE}>
                {slots.map((slot) => (
                  <MarkIcon key={slot.id} slot={slot} onGone={removeSlot} />
                ))}
              </YStack>
            ) : null}
            <SiteHost host={host} red={red} size={lineSize} />
          </SiteRow>
        </XStack>
      ) : null}
      {!host && caption ? (
        <SizableText
          size={lineSize}
          color="$textSubdued"
          numberOfLines={1}
          flexShrink={1}
          {...besideTitle}
        >
          {caption}
        </SizableText>
      ) : null}
    </Line>
  );
}
