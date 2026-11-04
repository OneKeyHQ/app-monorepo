import type { ComponentProps } from 'react';

import { useIntl } from 'react-intl';

import { Icon, Page, SizableText, XStack, YStack } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { SIGN_GUARD_PENDING_COPY } from './signGuardCopy';
import { getSignGuardButtonTitle } from './signGuardFinding';
import { SignGuardHoldButton } from './SignGuardHoldButton';

import type { ISignGuardFinding } from './signGuardFinding';

const WARNING_HOLD_MS = 1000;
const CRITICAL_HOLD_MS = 3000;

type IOnReject = ComponentProps<typeof Page.ConfirmButton>['onConfirm'];

// Before a look, a warning's button names the finding and opens it; it never confirms.
function LookButton({
  title,
  onPress,
}: {
  title: string;
  onPress: () => void;
}) {
  return (
    <XStack
      role="button"
      aria-label={title}
      h="$14"
      px="$4"
      gap="$2"
      alignItems="center"
      justifyContent="center"
      borderRadius="$full"
      borderCurve="continuous"
      borderWidth="$px"
      borderColor="$caution4"
      bg="$bgCautionSubdued"
      pressStyle={{ opacity: 0.8 }}
      cursor="pointer"
      onPress={onPress}
    >
      <Icon name="ShieldExclamationSolid" size="$5" color="$iconCaution" />
      <SizableText size="$bodyLgMedium" numberOfLines={1} flexShrink={1}>
        {title}
      </SizableText>
      <Icon name="ChevronRightSmallOutline" size="$5" color="$iconSubdued" />
    </XStack>
  );
}

// A malicious finding and the only way forward, which opens the details; it never confirms.
function ReasonLine({
  title,
  onPress,
}: {
  title: string;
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
      onPress={onPress}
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

function RejectButton({ onReject }: { onReject: IOnReject }) {
  return (
    <Page.ConfirmButton
      onConfirm={onReject}
      stacked
      variant="primary"
      size="large"
      h="$14"
      py="$0"
    >
      {SIGN_GUARD_PENDING_COPY.reject}
    </Page.ConfirmButton>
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

  let content;
  if (finding.kind === 'warning') {
    content =
      isDetailsOpen || hasLooked ? (
        <SignGuardHoldButton
          tone="caution"
          holdMs={WARNING_HOLD_MS}
          disabled={isBlocked}
          onHeld={onConfirm}
        />
      ) : (
        <LookButton title={title} onPress={onOpenDetails} />
      );
  } else if (isDetailsOpen) {
    content = (
      <YStack gap="$3">
        <SignGuardHoldButton
          tone="critical"
          holdMs={CRITICAL_HOLD_MS}
          disabled={!isStatementTicked || isBlocked}
          onHeld={onConfirm}
        />
        <RejectButton onReject={onReject} />
      </YStack>
    );
  } else {
    content = (
      <YStack gap="$1">
        <ReasonLine title={title} onPress={onOpenDetails} />
        <RejectButton onReject={onReject} />
      </YStack>
    );
  }
  return <YStack $md={{ flexGrow: 1, flexBasis: 0 }}>{content}</YStack>;
}
