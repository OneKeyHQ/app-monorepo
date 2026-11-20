import { useEffect, useRef, useState } from 'react';
import type { ComponentProps, ReactNode } from 'react';

import { useIntl } from 'react-intl';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { Page, XStack, YStack } from '@onekeyhq/components';
import type { IKeyOfIcons } from '@onekeyhq/components';
import type { TamaguiElement } from '@onekeyhq/components/src/shared/tamagui';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  CONFIRM_WIDE_BUTTON,
  useIsConfirmWide,
} from '../ConfirmSheet/ConfirmModalSize';

import { getSignGuardKeyProps } from './SignatureConfirmRow';
import { SignGuardClickGate } from './SignGuardClickGate';
import { getSignGuardButtonTitle } from './signGuardFinding';
import { SignGuardGoAheadPortal } from './SignGuardGoAheadPortal';
import { SignGuardHoldButton } from './SignGuardHoldButton';
import { SIGN_GUARD_FADE_IN, SIGN_GUARD_FADE_OUT } from './SignGuardPush';
import { SIGN_GUARD_LATE_TAP_GUARD_MS } from './signGuardTiming';
import {
  SIGN_GUARD_EASE_OUT,
  SIGN_GUARD_FOCUS_RING,
  SIGN_GUARD_MOTION,
  SIGN_GUARD_SURFACE_STYLE,
  SignGuardRiseIn,
  SignGuardWords,
  useSignGuardPressScale,
  useSignGuardSurfaceStyle,
} from './SignGuardWords';

import type { ISignGuardFinding, ISignGuardGoAhead } from './signGuardFinding';
import type { ISignGuardSurface, ISignGuardWords } from './SignGuardWords';
import type { ViewStyle } from 'react-native';

// The surface each kind of finding puts on the button.
export const SIGN_GUARD_FINDING_SURFACE: Record<
  ISignGuardFinding['kind'],
  ISignGuardSurface
> = {
  incomplete: 'waiting',
  warning: 'caution',
  critical: 'critical',
};

const WARNING_HOLD_MS = 1000;
const CRITICAL_HOLD_MS = 3000;

type IOnReject = ComponentProps<typeof Page.ConfirmButton>['onConfirm'];

const LOOK_BUTTON = {
  caution: {
    surface: 'caution',
    borderColor: '$caution4',
    icon: 'ShieldExclamationSolid',
    iconColor: '$iconCaution',
  },
  // An unfinished check found nothing: grey, the shield asks.
  neutral: {
    surface: 'waiting',
    borderColor: '$transparent',
    icon: 'ShieldQuestionOutline',
    iconColor: '$iconSubdued',
  },
  // A malicious site, the warning's way in red, without the ring: the triangle says danger. ✕ rejects until the details
  // show Reject.
  critical: {
    surface: 'critical',
    borderColor: '$transparent',
    icon: 'ErrorSolid',
    iconColor: '$iconCritical',
  },
} as const;

// Going ahead past a finding: on a phone a hold; with a mouse and a keyboard click, wait, click (a malicious site's wait
// starts once the statement is ticked).
export function GoAheadButton({
  tone,
  icon,
  holdMs,
  disabled,
  waitsForStatement,
  startsOnItsOwn,
  rollFrom,
  reason,
  onHeld,
}: {
  tone: 'caution' | 'critical' | 'neutral';
  icon?: IKeyOfIcons;
  holdMs: number;
  disabled?: boolean;
  // On a phone, the hold waiting only for the statement shows faded rather than disabled (S2.8).
  waitsForStatement?: boolean;
  startsOnItsOwn?: boolean;
  // Taking the look button's place as the details open, its words roll out before these roll in (S2.11).
  rollFrom?: ISignGuardWords;
  // What is gone past, named in the dialog a screen reader goes ahead through.
  reason?: string;
  onHeld: () => void;
}) {
  if (platformEnv.isNative) {
    return (
      <SignGuardHoldButton
        tone={tone}
        icon={icon}
        holdMs={holdMs}
        disabled={disabled}
        waitsForStatement={waitsForStatement}
        rollFrom={rollFrom}
        reason={reason}
        onHeld={onHeld}
      />
    );
  }
  return (
    <SignGuardClickGate
      tone={tone}
      icon={icon}
      holdMs={holdMs}
      disabled={disabled}
      startsOnItsOwn={startsOnItsOwn}
      rollFrom={rollFrom}
      onHeld={onHeld}
    />
  );
}

// The look button's words: the finding, its shield and the chevron to the details.
function getLookWords({
  title,
  look,
  icon,
}: {
  title: string;
  look: keyof typeof LOOK_BUTTON;
  icon?: IKeyOfIcons;
}): ISignGuardWords {
  const style = LOOK_BUTTON[look];
  return {
    text: title,
    color: '$text',
    icon: icon ?? style.icon,
    iconColor: style.iconColor,
    trailingIcon: 'ChevronRightSmallOutline',
  };
}

// Before a look, a warning's button names the finding and opens it; it never confirms. It takes the confirm button's
// slot: its surface eases from that button's and the finding rolls in with its shield.
export function LookButton({
  title,
  look = 'caution',
  icon,
  enteredFrom,
  isGuarded,
  isEntering = true,
  onPress,
}: {
  title: string;
  look?: keyof typeof LOOK_BUTTON;
  // In place of the look's shield: a site that isn't verified (S2.17), or what is looked at is not SignGuard's (an
  // unusually high fee).
  icon?: IKeyOfIcons;
  enteredFrom: ISignGuardSurface;
  isGuarded: boolean;
  // Crossing back in where Reject was, it only fades in with its slot: its words and shield don't arrive on their own.
  isEntering?: boolean;
  onPress: () => void;
}) {
  const style = LOOK_BUTTON[look];
  const isWide = useIsConfirmWide();
  const [isHovered, setIsHovered] = useState(false);
  const surfaceStyle = useSignGuardSurfaceStyle(
    style.surface,
    enteredFrom,
    isHovered,
  );
  const { scaleStyle, press } = useSignGuardPressScale();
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
        borderColor={style.borderColor}
        cursor="pointer"
        focusVisibleStyle={SIGN_GUARD_FOCUS_RING}
        {...(platformEnv.isNative
          ? undefined
          : getSignGuardKeyProps(isGuarded ? undefined : onPress))}
        onPressIn={() => press(true)}
        onPressOut={() => press(false)}
        onHoverIn={() => setIsHovered(true)}
        onHoverOut={() => setIsHovered(false)}
        onPress={isGuarded ? undefined : onPress}
      >
        <SignGuardWords
          isEntering={isEntering}
          words={{
            ...getLookWords({ title, look, icon }),
            isIconArriving: isEntering,
          }}
        />
      </XStack>
    </Animated.View>
  );
}

// A malicious finding's button and Reject cross where they stand as its details open and close, with the fades of the pages
// above them: the one leaving fades out, lying over the other on the footer's bottom edge, as the other fades in, rather
// than one surface easing into the other through a muddy red.

type ICrossSlot = {
  id: number;
  key: string;
  node: ReactNode;
  role: 'shown' | 'leaving';
};

function CrossSlot({
  slot,
  onGone,
}: {
  slot: ICrossSlot;
  onGone: (id: number) => void;
}) {
  const reduceMotion = useReducedMotion();
  const { id, role } = slot;
  // The first is there from the start; each one after it fades in.
  const opacity = useSharedValue(id === 0 ? 1 : 0);
  useEffect(() => {
    const reduced = {
      duration: SIGN_GUARD_MOTION.reducedMs,
      easing: SIGN_GUARD_EASE_OUT,
    };
    if (role === 'leaving') {
      const out = reduceMotion ? reduced : SIGN_GUARD_FADE_OUT;
      opacity.value = withTiming(0, out);
      const timer = setTimeout(() => onGone(id), out.duration);
      return () => clearTimeout(timer);
    }
    opacity.value = withTiming(1, reduceMotion ? reduced : SIGN_GUARD_FADE_IN);
    return undefined;
  }, [id, onGone, opacity, reduceMotion, role]);
  const style = useAnimatedStyle(() => ({ opacity: opacity.value }));
  // Its width in the footer, kept once it leaves: in a window already open the two buttons differ in width, and the one
  // leaving stays exactly where it stood, at the footer's right.
  const [width, setWidth] = useState<number>();
  const isLeaving = role === 'leaving';
  const leavingLayout: ViewStyle = {
    position: 'absolute',
    bottom: 0,
    right: 0,
    ...(width === undefined ? { left: 0 } : { width }),
  };
  return (
    <Animated.View
      onLayout={
        isLeaving
          ? undefined
          : (event) => {
              const next = event.nativeEvent.layout.width;
              setWidth((current) => (current === next ? current : next));
            }
      }
      style={[isLeaving ? leavingLayout : null, style]}
      pointerEvents={isLeaving ? 'none' : 'auto'}
      aria-hidden={isLeaving}
    >
      {slot.node}
    </Animated.View>
  );
}

function FindingCross({
  crossKey,
  children,
}: {
  // What shows: the finding's button, or what its details put in the footer.
  crossKey: string;
  children: ReactNode;
}) {
  const [slots, setSlots] = useState<ICrossSlot[]>(() => [
    { id: 0, key: crossKey, node: children, role: 'shown' },
  ]);
  const head = slots[slots.length - 1];
  if (head.key !== crossKey) {
    setSlots([
      ...slots.map((slot) => ({ ...slot, role: 'leaving' as const })),
      { id: head.id + 1, key: crossKey, node: children, role: 'shown' },
    ]);
  } else if (head.node !== children) {
    setSlots([...slots.slice(0, -1), { ...head, node: children }]);
  }
  const [removeSlot] = useState(() => (id: number) => {
    setSlots((current) => current.filter((slot) => slot.id !== id));
  });
  return (
    <YStack>
      {slots.map((slot) => (
        <CrossSlot key={slot.id} slot={slot} onGone={removeSlot} />
      ))}
    </YStack>
  );
}

// Reject takes the confirm button's own slot: the surface eases to black and the words roll.
function RejectButton({
  enteredFrom,
  isGuarded,
  isEntering = true,
  onReject,
}: {
  enteredFrom: ISignGuardSurface;
  isGuarded: boolean;
  // Crossing in where the finding's button was, it only fades in with its slot: its words don't rise on their own.
  isEntering?: boolean;
  onReject: IOnReject;
}) {
  const intl = useIntl();
  const rejectText = intl.formatMessage({
    id: ETranslations.sign_guard_reject__action,
  });
  const [isHovered, setIsHovered] = useState(false);
  const surfaceStyle = useSignGuardSurfaceStyle(
    'action',
    enteredFrom,
    isHovered,
  );
  const { scaleStyle, press } = useSignGuardPressScale();
  const isWide = useIsConfirmWide();
  // With a keyboard, a malicious request puts the focus on Reject first.
  const wrapRef = useRef<TamaguiElement | null>(null);
  useEffect(() => {
    if (platformEnv.isNative) {
      return;
    }
    const wrap = wrapRef.current as unknown as HTMLElement | null;
    wrap?.querySelector<HTMLElement>('[role="button"], button')?.focus();
  }, []);
  return (
    <YStack ref={wrapRef}>
      {/* The surface is drawn behind the button so it can ease; pressed, both sink together. */}
      <Animated.View style={scaleStyle}>
        <Animated.View
          pointerEvents="none"
          style={[SIGN_GUARD_SURFACE_STYLE, surfaceStyle]}
        />
        <Page.ConfirmButton
          onConfirm={isGuarded ? () => {} : onReject}
          stacked
          variant="primary"
          size="large"
          h="$14"
          py="$0"
          {...(isWide ? CONFIRM_WIDE_BUTTON : null)}
          childrenAsText={false}
          bg="$transparent"
          hoverStyle={{ bg: '$transparent' }}
          pressStyle={{ bg: '$transparent' }}
          focusVisibleStyle={SIGN_GUARD_FOCUS_RING}
          onPressIn={() => press(true)}
          onPressOut={() => press(false)}
          onMouseEnter={() => setIsHovered(true)}
          onMouseLeave={() => setIsHovered(false)}
          aria-label={rejectText}
        >
          <SignGuardWords
            isEntering={isEntering}
            words={{
              text: rejectText,
              color: '$textInverse',
            }}
          />
        </Page.ConfirmButton>
      </Animated.View>
    </YStack>
  );
}

// The footer when SignGuard found something to accept: a warning is looked at, then held for 1 s; a malicious finding is
// looked at the same way, in red, and its details ask for the statement ticked and a 3 s hold, with Reject under it.
export function SignGuardFindingFooter({
  finding,
  isDetailsOpen,
  hasLooked,
  isStatementTicked,
  isBlocked,
  enteredFrom = 'waiting',
  goAheadSlot,
  setGoAhead,
  onOpenDetails,
  onConfirm,
  onReject,
}: {
  finding: ISignGuardFinding;
  isDetailsOpen: boolean;
  hasLooked: boolean;
  isStatementTicked: boolean;
  // With a mouse and a keyboard, where the details keep a malicious site's way ahead.
  goAheadSlot?: TamaguiElement | null;
  // On a phone, how the details get what their hold under the statement confirms with.
  setGoAhead?: (goAhead: ISignGuardGoAhead | null) => void;
  // The request can't be sent for another reason (the fee, the balance).
  isBlocked: boolean;
  // The surface of the button the finding takes over: waiting while checking, the action once the button was live.
  enteredFrom?: ISignGuardSurface;
  onOpenDetails: () => void;
  onConfirm: () => void;
  onReject: IOnReject;
}) {
  const intl = useIntl();
  const isWide = useIsConfirmWide();
  const title = getSignGuardButtonTitle(
    finding,
    intl.formatMessage({
      id: ETranslations.dapp_connect_security_checks_risk_review_required__title,
    }),
  );
  // On a phone, a malicious site's hold sits in its details right under the statement: the footer only hands it what
  // confirms, and keeps Reject.
  const isGoAheadInDetails = Boolean(
    setGoAhead && finding.kind === 'critical' && isDetailsOpen,
  );
  useEffect(() => {
    setGoAhead?.(
      isGoAheadInDetails
        ? {
            holdMs: CRITICAL_HOLD_MS,
            isBlocked,
            reason: title,
            onHeld: onConfirm,
          }
        : null,
    );
  }, [setGoAhead, isGoAheadInDetails, isBlocked, title, onConfirm]);
  useEffect(() => () => setGoAhead?.(null), [setGoAhead]);
  // A finding that takes over the button ignores taps for a moment, so a tap meant for what was there never lands on it.
  const [isGuarded, setIsGuarded] = useState(true);
  useEffect(() => {
    const timer = setTimeout(
      () => setIsGuarded(false),
      SIGN_GUARD_LATE_TAP_GUARD_MS,
    );
    return () => clearTimeout(timer);
  }, []);

  // Once a malicious finding's details have opened or closed here, its button and Reject cross rather than each easing
  // in from the surface before it.
  const [shownDetailsOpen, setShownDetailsOpen] = useState(isDetailsOpen);
  const [hasCrossed, setHasCrossed] = useState(false);
  if (shownDetailsOpen !== isDetailsOpen) {
    setShownDetailsOpen(isDetailsOpen);
    setHasCrossed(true);
  }

  const incompleteTitle = intl.formatMessage({
    id: finding.isSiteUnverified
      ? ETranslations.sign_guard_unverified_site__title
      : ETranslations.sign_guard_check_incomplete__title,
  });
  // The check is done on a site that isn't verified: its shield asks nothing, before the look and on the hold (S2.17,
  // S2.18).
  const incompleteIcon: IKeyOfIcons | undefined = finding.isSiteUnverified
    ? 'ShieldOutline'
    : undefined;
  // The look button gives way to the hold as the details open: its words roll out before the hold's roll in (S2.11).
  // What was on screen is the last committed, as with the surface a button takes over.
  const isLookShown =
    (finding.kind === 'incomplete' || finding.kind === 'warning') &&
    !isDetailsOpen &&
    !hasLooked;
  const [wasLookShown, setWasLookShown] = useState(isLookShown);
  useEffect(() => {
    setWasLookShown(isLookShown);
  }, [isLookShown]);
  // A malicious finding's details: the way ahead over Reject; in a window already open, at Reject's left.
  const MaliciousStack = isWide ? XStack : YStack;
  const maliciousStackProps = isWide
    ? ({
        flex: 1,
        gap: '$4',
        alignItems: 'center',
        justifyContent: 'flex-end',
      } as const)
    : undefined;

  let content;
  if (finding.kind === 'incomplete') {
    content =
      isDetailsOpen || hasLooked ? (
        <GoAheadButton
          tone="neutral"
          icon={incompleteIcon}
          holdMs={WARNING_HOLD_MS}
          disabled={isBlocked}
          rollFrom={
            wasLookShown
              ? getLookWords({
                  title: incompleteTitle,
                  look: 'neutral',
                  icon: incompleteIcon,
                })
              : undefined
          }
          reason={incompleteTitle}
          onHeld={onConfirm}
        />
      ) : (
        <LookButton
          title={incompleteTitle}
          look="neutral"
          icon={incompleteIcon}
          enteredFrom={enteredFrom}
          isGuarded={isGuarded}
          onPress={onOpenDetails}
        />
      );
  } else if (finding.kind === 'warning') {
    content =
      isDetailsOpen || hasLooked ? (
        <GoAheadButton
          tone="caution"
          holdMs={WARNING_HOLD_MS}
          disabled={isBlocked}
          rollFrom={
            wasLookShown ? getLookWords({ title, look: 'caution' }) : undefined
          }
          reason={title}
          onHeld={onConfirm}
        />
      ) : (
        <LookButton
          title={title}
          enteredFrom={enteredFrom}
          isGuarded={isGuarded}
          onPress={onOpenDetails}
        />
      );
  } else if (isDetailsOpen) {
    const goAhead = (
      <SignGuardRiseIn key="hold">
        <GoAheadButton
          tone="critical"
          holdMs={CRITICAL_HOLD_MS}
          disabled={!isStatementTicked || isBlocked}
          waitsForStatement={!isStatementTicked && !isBlocked}
          startsOnItsOwn
          reason={title}
          onHeld={onConfirm}
        />
      </SignGuardRiseIn>
    );
    let goAheadInPlace: ReactNode = isGoAheadInDetails ? null : goAhead;
    if (!platformEnv.isNative) {
      goAheadInPlace = goAheadSlot ? (
        <SignGuardGoAheadPortal target={goAheadSlot as unknown as HTMLElement}>
          {goAhead}
        </SignGuardGoAheadPortal>
      ) : null;
    }
    content = (
      <FindingCross crossKey="details">
        <MaliciousStack gap="$3" {...maliciousStackProps}>
          {goAheadInPlace}
          <RejectButton
            key="reject"
            enteredFrom={hasCrossed ? 'action' : enteredFrom}
            isGuarded={false}
            isEntering={!hasCrossed}
            onReject={onReject}
          />
        </MaliciousStack>
      </FindingCross>
    );
  } else {
    content = (
      <FindingCross crossKey="look">
        <LookButton
          title={title}
          look="critical"
          enteredFrom={hasCrossed ? 'critical' : enteredFrom}
          isGuarded={isGuarded}
          isEntering={!hasCrossed}
          onPress={onOpenDetails}
        />
      </FindingCross>
    );
  }
  // In a window already open, the button keeps its own width at the footer's right.
  return isWide ? (
    <XStack flex={1} justifyContent="flex-end" alignItems="center">
      {content}
    </XStack>
  ) : (
    <YStack flexGrow={1} flexBasis={0}>
      {content}
    </YStack>
  );
}
