import { useCallback } from 'react';

import { StackActions } from '@react-navigation/native';
import { noop } from 'lodash';
import { useIntl } from 'react-intl';

import {
  LottieView,
  Notice,
  Page,
  SizableText,
  Stack,
  YStack,
} from '@onekeyhq/components';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useRouteIsFocused } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import {
  enableNotificationsBestEffort,
  isNotificationFullyEnabled,
} from '@onekeyhq/kit/src/utils/notificationPermissionUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EModalBulkExportHistoryRoutes } from '@onekeyhq/shared/src/routes/bulkExportHistory';

// Export-ready pushes belong to the Service updates switch.
const EXPORT_NOTIFICATION_CATEGORY = 'serviceNotificationEnabled';

function BulkExportHistoryTaskCreated() {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const isFocused = useRouteIsFocused();

  // The page copy promises "we'll notify you when it's ready", so remind the
  // user when notifications are not fully enabled (master switch + system
  // permission). Re-check on focus so the reminder hides after the user
  // returns from the permission guide or settings.
  const { result: isNotificationReady, run: recheckNotificationState } =
    usePromiseResult(
      async () => {
        noop(isFocused);
        try {
          return await isNotificationFullyEnabled({
            category: EXPORT_NOTIFICATION_CATEGORY,
          });
        } catch {
          // Best-effort: hide the reminder when the state can't be resolved.
          return true;
        }
      },
      [isFocused],
      { checkIsFocused: false, initResult: true },
    );

  const handleEnableNotificationsPress = useCallback(() => {
    void (async () => {
      await enableNotificationsBestEffort({
        navigation,
        category: EXPORT_NOTIFICATION_CATEGORY,
      });
      await recheckNotificationState();
    })();
  }, [navigation, recheckNotificationState]);

  const handleViewHistory = useCallback(() => {
    // Replace instead of push so that going back from the task list returns
    // to the export form page rather than this success page.
    navigation.dispatch(
      StackActions.replace(
        EModalBulkExportHistoryRoutes.BulkExportHistoryTaskList,
      ),
    );
  }, [navigation]);

  const handleClose = useCallback(() => {
    navigation.popStack();
  }, [navigation]);

  return (
    <Page>
      <Page.Header
        title={intl.formatMessage({
          id: ETranslations.global_export_transaction_history,
        })}
      />
      <Page.Body pt="$10">
        <YStack p="$5" alignItems="center" justifyContent="center" gap="$5">
          {/* The illus set has no success hero asset (only XMark/QuestionMark),
              and TxStatusSuccessCircle is a 56px status badge that falls apart
              at hero size, so reuse the generic done-tick animation from the
              swap result page until design ships a CheckMark illustration. */}
          <LottieView
            source={require('@onekeyhq/kit/assets/animations/lottie-swap-done.json')}
            width={120}
            height={120}
            autoPlay
            loop={false}
          />
          <YStack alignItems="center" maxWidth="$64">
            <SizableText size="$headingXl" textAlign="center" mb="$2">
              {intl.formatMessage({
                id: ETranslations.export_task_created__title,
              })}
            </SizableText>
            <SizableText size="$bodyLg" textAlign="center" color="$textSubdued">
              {intl.formatMessage({
                // Only promise "we'll notify you" when notifications can
                // actually deliver; otherwise point to Export History and let
                // the reminder banner below own the enable-notifications ask.
                id: isNotificationReady
                  ? ETranslations.export_started__desc
                  : ETranslations.export_started_track_progress__desc,
              })}
            </SizableText>
          </YStack>
        </YStack>
        {isNotificationReady ? null : (
          <Stack px="$5" pt="$5">
            <Notice
              type="info"
              icon="BellOutline"
              title={intl.formatMessage({
                id: ETranslations.export_notification_reminder__desc,
              })}
              action={{
                primary: intl.formatMessage({
                  id: ETranslations.global_enable,
                }),
                onPrimaryPress: handleEnableNotificationsPress,
              }}
            />
          </Stack>
        )}
      </Page.Body>
      <Page.Footer>
        <Page.FooterActions
          onCancelText={intl.formatMessage({
            id: ETranslations.export_history__action,
          })}
          cancelButtonProps={{
            onPress: handleViewHistory,
          }}
          onConfirmText={intl.formatMessage({
            id: ETranslations.global_done,
          })}
          confirmButtonProps={{
            onPress: handleClose,
          }}
        />
      </Page.Footer>
    </Page>
  );
}

export default BulkExportHistoryTaskCreated;
