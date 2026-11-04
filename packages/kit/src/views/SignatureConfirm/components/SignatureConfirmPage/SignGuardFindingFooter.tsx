import { useEffect, useState } from 'react';
import type { ComponentProps } from 'react';

import { useIntl } from 'react-intl';
import Animated from 'react-native-reanimated';

import { Icon, Page, SizableText, XStack, YStack } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { SIGN_GUARD_PENDING_COPY } from './signGuardCopy';
import { getSignGuardButtonTitle } from './signGuardFinding';
import { SignGuardHoldButton } from './SignGuardHoldButton';
import { SIGN_GUARD_LATE_TAP_GUARD_MS } from './signGuardTiming';
import {
  SIGN_GUARD_SURFACE_STYLE,
  SignGuardRiseIn,
  SignGuardWords,
  useSignGuardSurfaceStyle,
} from './SignGuardWords';

import type { ISignGuardFinding } from './signGuardFinding';
import type { ISignGuardSurface } from './SignGuardWords';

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

// Before a look, a warning's button names the finding and opens it; it never confirms. It takes the confirm button's
// slot: its surface eases from that button's and the finding rolls in with its shield.
function LookButton({
  title,
  look = 'caution',
  enteredFrom,
  isGuarded,
  onPress,
}: {
  title: string;
  look?: keyof typeof LOOK_BUTTON;
  enteredFrom: ISignGuardSurface;
  isGuarded: boolean;
  onPress: () => void;
}) {
  const style = LOOK_BUTTON[look];
  const surfaceStyle = useSignGuardSurfaceStyle(style.surface, enteredFrom);
  return (
    <YStack>
      <Animated.View
        pointerEvents="none"
        style={[SIGN_GUARD_SURFACE_STYLE, surfaceStyle]}
      />
      <XStack
        role="button"
        aria-label={title}
        h="$14"
        px="$4"
        alignItems="center"
        justifyContent="center"
        borderRadius="$full"
        borderCurve="continuous"
        borderWidth="$px"
        borderColor={style.borderColor}
        pressStyle={{ opacity: 0.8 }}
        cursor="pointer"
        onPress={isGuarded ? undefined : onPress}
      >
        <SignGuardWords
          isEntering
          words={{
            text: title,
            color: '$text',
            icon: style.icon,
            iconColor: style.iconColor,
            isIconArriving: true,
            trailingIcon: 'ChevronRightSmallOutline',
          }}
        />
      </XStack>
    </YStack>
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
  const action = intl.formatMessage({
    id: ETranslations.global_continue_anyway,
  });
  return (
    <XStack
      role="button"
      aria-label={`${title}. ${action}`}
      minHeight="$11"
      gap="$1.5"
      alignItems="center"
      justifyContent="center"
      cursor="pointer"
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
  const surfaceStyle = useSignGuardSurfaceStyle('action', enteredFrom);
  return (
    <YStack>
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
        childrenAsText={false}
        bg="$transparent"
        hoverStyle={{ bg: '$transparent' }}
        pressStyle={{ bg: '$transparent' }}
        aria-label={SIGN_GUARD_PENDING_COPY.reject}
      >
        <SignGuardWords
          isEntering
          words={{
            text: SIGN_GUARD_PENDING_COPY.reject,
            color: '$textInverse',
          }}
        />
      </Page.ConfirmButton>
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
  onOpenDetails,
  onConfirm,
  onReject,
}: {
  finding: ISignGuardFinding;
  isDetailsOpen: boolean;
  hasLooked: boolean;
  isStatementTicked: boolean;
  // The request can't be sent for another reason (the fee, the balance).
  isBlocked: boolean;
  // The surface of the button the finding takes over: waiting while checking, the action once the button was live.
  enteredFrom?: ISignGuardSurface;
  onOpenDetails: () => void;
  onConfirm: () => void;
  onReject: IOnReject;
}) {
  const intl = useIntl();
  const title = getSignGuardButtonTitle(
    finding,
    intl.formatMessage({
      id: ETranslations.dapp_connect_security_checks_risk_review_required__title,
    }),
  );
  // A finding that takes over the button ignores taps for a moment, so a tap meant for what was there never lands on it.
  const [isGuarded, setIsGuarded] = useState(true);
  useEffect(() => {
    const timer = setTimeout(
      () => setIsGuarded(false),
      SIGN_GUARD_LATE_TAP_GUARD_MS,
    );
    return () => clearTimeout(timer);
  }, []);

  let content;
  if (finding.kind === 'incomplete') {
    content =
      isDetailsOpen || hasLooked ? (
        <SignGuardHoldButton
          tone="neutral"
          holdMs={WARNING_HOLD_MS}
          disabled={isBlocked}
          onHeld={onConfirm}
        />
      ) : (
        <LookButton
          title={SIGN_GUARD_PENDING_COPY.checkIncomplete}
          look="neutral"
          enteredFrom={enteredFrom}
          isGuarded={isGuarded}
          onPress={onOpenDetails}
        />
      );
  } else if (finding.kind === 'warning') {
    content =
      isDetailsOpen || hasLooked ? (
        <SignGuardHoldButton
          tone="caution"
          holdMs={WARNING_HOLD_MS}
          disabled={isBlocked}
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
    content = (
      <YStack gap="$3">
        <SignGuardRiseIn key="hold">
          <SignGuardHoldButton
            tone="critical"
            holdMs={CRITICAL_HOLD_MS}
            disabled={!isStatementTicked || isBlocked}
            onHeld={onConfirm}
          />
        </SignGuardRiseIn>
        <RejectButton
          key="reject"
          enteredFrom={enteredFrom}
          isGuarded={false}
          onReject={onReject}
        />
      </YStack>
    );
  } else {
    content = (
      <YStack gap="$1">
        <SignGuardRiseIn key="reason">
          <ReasonLine
            title={title}
            isGuarded={isGuarded}
            onPress={onOpenDetails}
          />
        </SignGuardRiseIn>
        <RejectButton
          key="reject"
          enteredFrom={enteredFrom}
          isGuarded={isGuarded}
          onReject={onReject}
        />
      </YStack>
    );
  }
  return (
    <YStack flexGrow={1} flexBasis={0}>
      {content}
    </YStack>
  );
}
