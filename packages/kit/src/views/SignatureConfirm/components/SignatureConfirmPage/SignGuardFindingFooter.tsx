import { useEffect, useRef, useState } from 'react';
import type { ComponentProps, ReactNode } from 'react';

import { useIntl } from 'react-intl';
import Animated from 'react-native-reanimated';

import { Icon, Page, SizableText, XStack, YStack } from '@onekeyhq/components';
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
import { SIGN_GUARD_LATE_TAP_GUARD_MS } from './signGuardTiming';
import {
  SIGN_GUARD_FOCUS_RING,
  SIGN_GUARD_SURFACE_STYLE,
  SignGuardRiseIn,
  SignGuardWords,
  useSignGuardPressScale,
  useSignGuardSurfaceStyle,
} from './SignGuardWords';

import type { ISignGuardFinding, ISignGuardGoAhead } from './signGuardFinding';
import type { ISignGuardSurface, ISignGuardWords } from './SignGuardWords';

// The surface each kind of finding puts on the button.
export const SIGN_GUARD_FINDING_SURFACE: Record<
  ISignGuardFinding['kind'],
  ISignGuardSurface
> = {
  incomplete: 'waiting',
  warning: 'caution',
  critical: 'action',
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
  onPress,
}: {
  title: string;
  look?: keyof typeof LOOK_BUTTON;
  // In place of the look's shield: a site that isn't verified (S2.17), or what is looked at is not SignGuard's (an
  // unusually high fee).
  icon?: IKeyOfIcons;
  enteredFrom: ISignGuardSurface;
  isGuarded: boolean;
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
          isEntering
          words={{
            ...getLookWords({ title, look, icon }),
            isIconArriving: true,
          }}
        />
      </XStack>
    </Animated.View>
  );
}

// A malicious finding and the only way forward, which opens the details; it never confirms.
function ReasonLine({
  title,
  isGuarded,
  onPress,
}: {
  title: string;
  isGuarded: boolean;
  onPress: () => void;
}) {
  const intl = useIntl();
  // In a window already open, the reason sits at the footer's left, its words on the page's edge, as high as the button
  // beside it so Reject stays where the confirm button was.
  const isWide = useIsConfirmWide();
  const action = intl.formatMessage({
    id: ETranslations.sign_guard_confirm_anyway__action,
  });
  return (
    <XStack
      role="button"
      aria-label={`${title}. ${action}`}
      minHeight={isWide ? CONFIRM_WIDE_BUTTON.h : '$11'}
      gap="$1.5"
      alignItems="center"
      justifyContent={isWide ? 'flex-start' : 'center'}
      {...(isWide ? { px: '$2', mx: '$-2' } : null)}
      borderRadius="$2"
      cursor="pointer"
      hoverStyle={{ bg: '$bgHover' }}
      pressStyle={{ opacity: 0.6 }}
      focusVisibleStyle={SIGN_GUARD_FOCUS_RING}
      {...(platformEnv.isNative
        ? undefined
        : getSignGuardKeyProps(isGuarded ? undefined : onPress))}
      onPress={isGuarded ? undefined : onPress}
    >
      <Icon name="ShieldFailureSolid" size="$5" color="$iconCritical" />
      <SizableText size="$bodyMdMedium" color="$textCritical" flexShrink={1}>
        {title}
      </SizableText>
      <SizableText size="$bodyMd" color="$textSubdued">
        {`· ${action}`}
      </SizableText>
      <Icon name="ChevronRightSmallOutline" size="$5" color="$iconSubdued" />
    </XStack>
  );
}

// Reject takes the confirm button's own slot: the surface eases to black and the words roll.
function RejectButton({
  enteredFrom,
  isGuarded,
  onReject,
}: {
  enteredFrom: ISignGuardSurface;
  isGuarded: boolean;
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
            isEntering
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

// The footer when SignGuard found something to accept: a warning is looked at, then held for 1 s; a malicious finding makes
// Reject the button, and its details ask for the statement ticked and a 3 s hold.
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
  // A malicious finding: its reason (in its details, the way ahead) over Reject; in a window already open, at Reject's
  // left. The request and its details share the one container, so Reject stays the same button as the details open.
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
      <MaliciousStack gap="$3" {...maliciousStackProps}>
        {goAheadInPlace}
        <RejectButton
          key="reject"
          enteredFrom={enteredFrom}
          isGuarded={false}
          onReject={onReject}
        />
      </MaliciousStack>
    );
  } else {
    const reason = (
      <SignGuardRiseIn key="reason">
        <ReasonLine
          title={title}
          isGuarded={isGuarded}
          onPress={onOpenDetails}
        />
      </SignGuardRiseIn>
    );
    content = (
      <MaliciousStack gap="$1" {...maliciousStackProps}>
        {isWide ? (
          <YStack flex={1} minWidth={0}>
            {reason}
          </YStack>
        ) : (
          reason
        )}
        <RejectButton
          key="reject"
          enteredFrom={enteredFrom}
          isGuarded={isGuarded}
          onReject={onReject}
        />
      </MaliciousStack>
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
