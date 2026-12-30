import { useIntl } from 'react-intl';

import {
  Dialog,
  Icon,
  Progress,
  SizableText,
  Stack,
  YStack,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { getKeylessMigrationCopy } from '../keylessSunsetCopy';

export type IAddressCreateProgress = {
  phase: 'running' | 'done' | 'partial' | 'cancelled' | 'checkFailed';
  current: number;
  total: number;
  createdCount: number;
  failedCount: number;
  errorMessages: string[];
};

export function AddressCreateProgressDialog({
  state,
  onCancelFlow,
  onRetryFlow,
}: {
  state: IAddressCreateProgress;
  onCancelFlow: () => Promise<void> | void;
  onRetryFlow: () => Promise<void> | void;
}) {
  const intl = useIntl();
  const copy = getKeylessMigrationCopy(intl.locale);
  const isEnded = state.phase !== 'running';
  const isSuccess = state.phase === 'done';
  const checkFailed = state.phase === 'checkFailed';
  const canRetry = isEnded && !isSuccess && !checkFailed;
  const pct =
    state.total > 0
      ? Math.min(100, Math.ceil((state.current / state.total) * 100))
      : 0;

  let statusText: string;
  if (state.phase === 'running') {
    statusText = copy.addressSetup.progressDetail(state.current, state.total);
  } else if (checkFailed) {
    statusText = copy.addressSetup.checkFailed;
  } else if (state.phase === 'cancelled') {
    statusText = copy.addressSetup.dialogCancelled;
  } else {
    statusText = copy.addressSetup.dialogDoneSummary(
      state.createdCount,
      state.failedCount,
    );
  }

  let confirmText = intl.formatMessage({ id: ETranslations.global_cancel });
  if (isSuccess) {
    confirmText = intl.formatMessage({ id: ETranslations.global_done });
  } else if (checkFailed) {
    confirmText = intl.formatMessage({ id: ETranslations.global_close });
  } else if (canRetry) {
    confirmText = copy.addressSetup.retryCreation;
  }

  return (
    <Stack>
      <YStack
        py="$2.5"
        px="$5"
        gap="$4"
        alignItems="center"
        justifyContent="center"
      >
        <YStack
          alignItems="center"
          justifyContent="center"
          alignSelf="center"
          w="100%"
          maxWidth="$80"
          gap="$3"
        >
          {isSuccess ? (
            <Icon name="CheckRadioSolid" size="$12" color="$iconSuccess" />
          ) : null}

          {canRetry || checkFailed ? (
            <Icon name="XCircleSolid" size="$12" color="$iconCritical" />
          ) : null}

          {!isEnded ? (
            <Progress
              testID="keyless-migration-address-progress"
              mt="$4"
              w="100%"
              size="medium"
              value={pct}
            />
          ) : null}

          <SizableText size="$bodyLg" textAlign="center">
            {statusText}
          </SizableText>

          {isEnded && state.errorMessages.length > 0 ? (
            <SizableText
              size="$bodySm"
              color="$textCritical"
              textAlign="center"
              numberOfLines={4}
            >
              {state.errorMessages.join('\n')}
            </SizableText>
          ) : null}
        </YStack>
      </YStack>

      <Dialog.Footer
        showCancelButton={canRetry}
        footerProps={{ flexWrap: 'wrap-reverse' }}
        onCancelText={intl.formatMessage({ id: ETranslations.global_close })}
        cancelButtonProps={{
          flexBasis: 'auto',
          testID: 'keyless-migration-address-dialog-close-btn',
        }}
        showConfirmButton
        confirmButtonProps={{
          flexBasis: 'auto',
          variant: isEnded ? 'primary' : 'secondary',
          testID: 'keyless-migration-address-dialog-action-btn',
        }}
        onConfirmText={confirmText}
        onConfirm={
          isSuccess || checkFailed
            ? undefined
            : async ({ preventClose }) => {
                preventClose();
                if (canRetry) {
                  await onRetryFlow();
                } else {
                  await onCancelFlow();
                }
              }
        }
      />
    </Stack>
  );
}
