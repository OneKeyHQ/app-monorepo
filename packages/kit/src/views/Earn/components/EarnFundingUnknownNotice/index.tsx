import { useCallback, useRef } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  Dialog,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

export {
  useEarnFundingUnknownRecovery,
  useEarnUnknownSendRecovery,
} from './useEarnFundingUnknownRecovery';
export type {
  IEarnFundingUnknownRecovery,
  IEarnUnknownSendRecovery,
} from './useEarnFundingUnknownRecovery';

// Brings a small button's 30 pt to the 44 pt touch area on phones
const HIT_SLOP = platformEnv.isNative ? { top: 7, bottom: 7 } : undefined;

export type IEarnFundingUnknownNoticeProps = {
  onRecheck: () => void;
  isRechecking?: boolean;
  // Shown only after a recheck in this view left the record unknown
  canDismiss?: boolean;
  // Runs once the user confirms; the dialog waits for it
  onDismiss?: () => Promise<unknown>;
  isDismissing?: boolean;
  // The surface is busy with something else
  isDisabled?: boolean;
  // Prefix for the line and its `-recheck` / `-dismiss` buttons
  testID?: string;
};

/**
 * The in-place line for a send whose status is unknown (T5): the reason,
 * Recheck and, after a recheck, a confirmed Dismiss. History stays on the
 * title bar's clock, which the surface keeps enabled while this shows.
 */
export function EarnFundingUnknownNotice({
  onRecheck,
  isRechecking,
  canDismiss,
  onDismiss,
  isDismissing,
  isDisabled,
  testID = 'earn-funding-unknown',
}: IEarnFundingUnknownNoticeProps) {
  const intl = useIntl();
  const isDialogOpen = useRef(false);
  const confirmDismiss = useCallback(() => {
    if (!onDismiss || isDialogOpen.current) return;
    isDialogOpen.current = true;
    Dialog.show({
      title: intl.formatMessage({ id: ETranslations.explore_dismiss }),
      description: intl.formatMessage({
        id: ETranslations.privacy_error_broadcast_unknown__msg,
      }),
      onConfirmText: intl.formatMessage({ id: ETranslations.explore_dismiss }),
      onConfirm: async () => {
        await onDismiss();
      },
      onClose: () => {
        isDialogOpen.current = false;
      },
    });
  }, [intl, onDismiss]);
  return (
    <YStack testID={testID} gap="$2">
      <SizableText size="$bodyMd" color="$textSubdued">
        {intl.formatMessage({
          id: ETranslations.privacy_error_broadcast_unknown__msg,
        })}
      </SizableText>
      <XStack gap="$2" flexWrap="wrap">
        <Button
          testID={`${testID}-recheck`}
          size="small"
          variant="secondary"
          hitSlop={HIT_SLOP}
          loading={isRechecking}
          disabled={Boolean(isDismissing || isDisabled)}
          onPress={onRecheck}
        >
          {intl.formatMessage({ id: ETranslations.global_refresh })}
        </Button>
        {canDismiss && onDismiss ? (
          <Button
            testID={`${testID}-dismiss`}
            size="small"
            variant="tertiary"
            hitSlop={HIT_SLOP}
            loading={isDismissing}
            disabled={Boolean(isRechecking || isDisabled)}
            onPress={confirmDismiss}
          >
            {intl.formatMessage({ id: ETranslations.explore_dismiss })}
          </Button>
        ) : null}
      </XStack>
    </YStack>
  );
}
