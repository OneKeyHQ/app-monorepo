import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { usePreventRemove } from '@react-navigation/core';
import { useIntl } from 'react-intl';

import type { IButtonProps, IPageScreenProps } from '@onekeyhq/components';
import {
  Alert,
  Button,
  EStepItemStatus,
  Page,
  SizableText,
  Stepper,
  XStack,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useNetworkRestore } from '@onekeyhq/kit/src/hooks/useNetworkRestore';
import { showIntercom } from '@onekeyhq/kit/src/views/Intercom/client';
import {
  getAppUpdateProgressScope,
  updateIntent,
} from '@onekeyhq/shared/src/appUpdate';
import { Machine } from '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { useDownloadProgress } from '@onekeyhq/shared/src/modules3rdParty/auto-update';
import { EUpdateErrorCode } from '@onekeyhq/shared/src/modules3rdParty/auto-update/error';
import type { IAppUpdatePagesParamList } from '@onekeyhq/shared/src/routes';
import { EAppUpdateRoutes, EModalRoutes } from '@onekeyhq/shared/src/routes';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';

import {
  useAppUpdateInfo,
  useDownloadPackage,
} from '../../../components/AppUpdate';
import { HyperlinkText } from '../../../components/HyperlinkText';
import { useForceUpdateContactSupport } from '../hooks/useForceUpdateContactSupport';
import { AppUpdateTestIDs } from '../testIDs';

const STEP_INDEX_MAP = {
  Hidden: -2,
  Offer: -1,
  Archive: 0,
  Signature: 1,
  CheckSignature: 2,
  CheckArchive: 3,
  Ready: 4,
  Finished: 6,
};

function RetryButton({ onPress }: IButtonProps) {
  const intl = useIntl();
  return (
    <XStack>
      <Button testID={AppUpdateTestIDs.retryBtn} onPress={onPress}>
        {intl.formatMessage({ id: ETranslations.global_retry })}
      </Button>
    </XStack>
  );
}

function ContactUsButton({ onPress }: { onPress?: () => void }) {
  const intl = useIntl();
  const handlePress = useCallback(() => {
    if (onPress) {
      onPress();
      return;
    }
    void showIntercom();
  }, [onPress]);
  return (
    <XStack>
      <Button testID={AppUpdateTestIDs.contactUsBtn} onPress={handlePress}>
        {intl.formatMessage({ id: ETranslations.swap_review_tx_failed_2 })}
      </Button>
    </XStack>
  );
}

function DownloadVerify({
  route,
}: IPageScreenProps<IAppUpdatePagesParamList, EAppUpdateRoutes.UpdatePreview>) {
  const intl = useIntl();
  const { isForceUpdate: isForceUpdateParam } = route.params || {};
  const { isForceUpdate, handleContactSupport } = useForceUpdateContactSupport({
    routeKey: route.key,
    initialForceUpdate: isForceUpdateParam,
  });
  usePreventRemove(!!isForceUpdate, () => {});
  const { data } = useAppUpdateInfo();
  const { isInternetReachable } = useNetworkRestore();
  const showOfflineAlert =
    isInternetReachable === false &&
    [
      EAppUpdateStatus.downloadPackage,
      EAppUpdateStatus.downloadPackageFailed,
      EAppUpdateStatus.downloadASC,
      EAppUpdateStatus.downloadASCFailed,
    ].includes(data.status);
  const navigation = useAppNavigation();
  const { downloadPackage, showUpdateInCompleteDialog, installPackage } =
    useDownloadPackage();

  const intent = updateIntent(data);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const showInCompleteDialog = useCallback(async () => {
    // Losing the package clears downloadedEvent and readyAt. Compare the remaining
    // release and attempt identity before binding the prompt to the new checkpoint.
    const live = await backgroundApiProxy.serviceAppUpdate.getUpdateInfo();
    const locked = await backgroundApiProxy.serviceApp.isAppLocked();
    if (!mounted.current) return;
    Machine.flow(
      'IncompleteDialog',
      {
        same:
          updateIntent(live) ===
          updateIntent({
            ...data,
            downloadedEvent: undefined,
            readyAt: undefined,
          }),
        status: live.status,
        locked,
      },
      {
        true: () =>
          showUpdateInCompleteDialog({
            intent: updateIntent(live),
            onCancel: () => navigation.popStack(),
          }),
        false: () => undefined,
      },
    );
  }, [navigation, showUpdateInCompleteDialog, data]);

  const [installing, setIsInstalling] = useState(false);
  const [isGPGSkipped, setIsGPGSkipped] = useState(false);

  useEffect(() => {
    void backgroundApiProxy.serviceDevSetting
      .getSkipBundleGPGVerification()
      .then(setIsGPGSkipped);
  }, []);

  const handleToManualInstall = useCallback(() => {
    navigation.pushModal(EModalRoutes.AppUpdateModal, {
      screen: EAppUpdateRoutes.ManualInstall,
    });
  }, [navigation]);

  const handleToUpdate = useCallback(async () => {
    setIsInstalling(true);
    const resetTimer = setTimeout(() => {
      setIsInstalling(false);
    }, 5500);
    try {
      await installPackage(
        () => {},
        () => {
          void showInCompleteDialog().catch(() => undefined);
        },
        { userInitiated: true, installSource: 'legacy', intent },
      );
    } finally {
      clearTimeout(resetTimer);
      setIsInstalling(false);
    }
  }, [installPackage, showInCompleteDialog, intent]);
  const stepIndex =
    STEP_INDEX_MAP[Machine.rules.DownloadPage({ status: data.status })];
  const hasError = Machine.rules.StepError({ status: data.status });

  const percent = useDownloadProgress(getAppUpdateProgressScope(data));

  // Neither bridge identifies the attempt that produced a progress sample.
  // Only a claimed transfer can change a failed download back to running.
  const renderDownloadError = useCallback(
    () => (
      <HyperlinkText
        size="$bodyLg"
        color="$textSubdued"
        translationId={
          data.errorText ===
          ETranslations.update_network_instability_check_connection
            ? data.errorText
            : ETranslations.update_retrying_fails_help_text
        }
        values={{
          reason: intl.formatMessage({
            id: data.errorText || ETranslations.global_update_failed,
          }),
        }}
      />
    ),
    [data.errorText, intl],
  );
  const fileUrl = useMemo(() => {
    if (data?.downloadUrl?.startsWith('https:')) {
      return data.downloadUrl;
    }
    if (data.jsBundle?.downloadUrl?.startsWith('https:')) {
      return data.jsBundle?.downloadUrl;
    }
    return data.downloadedEvent?.downloadUrl || '';
  }, [
    data.downloadUrl,
    data.downloadedEvent?.downloadUrl,
    data.jsBundle?.downloadUrl,
  ]);

  const headerLeft = useCallback(() => {
    return null;
  }, []);

  const headerParams = useMemo(() => {
    const title = intl.formatMessage({
      id: ETranslations.update_download_and_verify_text,
    });
    return {
      title,
      headerLeft: isForceUpdate ? headerLeft : undefined,
    };
  }, [intl, isForceUpdate, headerLeft]);

  const help = Machine.flow(
    'FooterHelp',
    { status: data.status, forced: !!isForceUpdate },
    {
      true: () => ({
        stacked: true,
        onCancelText: intl.formatMessage({
          id: ETranslations.swap_review_tx_failed_2,
        }),
        onCancel: () => {
          void handleContactSupport();
        },
        cancelButtonProps: { testID: AppUpdateTestIDs.contactUsBtn },
      }),
      false: () => ({ stacked: false }),
    },
  );
  const handleRetry = useCallback(() => {
    void downloadPackage({ userInitiated: true, intent });
  }, [downloadPackage, intent]);
  const footer = Machine.flow(
    'Footer',
    { status: data.status },
    {
      Manual: () => ({
        label: ETranslations.update_manual_update,
        confirm: handleToManualInstall,
        disabled: false,
        icon: undefined,
      }),
      Retry: () => ({
        label: ETranslations.global_retry,
        confirm: handleRetry,
        disabled: false,
        icon: undefined,
      }),
      Install: () => ({
        label: ETranslations.global_install,
        confirm: handleToUpdate,
        disabled: false,
        icon: 'BadgeVerifiedSolid' as const,
      }),
      Disabled: () => ({
        label: ETranslations.global_install,
        confirm: () => undefined,
        disabled: true,
        icon: undefined,
      }),
    },
  );
  const renderError = (id: ETranslations) => (
    <XStack pt="$4" gap="$3" flexDirection="column" alignItems="flex-start">
      <SizableText size="$bodyLg" color="$textCritical">
        {intl.formatMessage({ id })}
      </SizableText>
      <RetryButton onPress={handleRetry} />
    </XStack>
  );
  const message = Machine.flow(
    'DownloadMessage',
    {
      status: data.status,
      location: data.updateError?.code === EUpdateErrorCode.installLocation,
    },
    {
      Location: () =>
        renderError(ETranslations.app_update_move_to_applications__desc),
      Missing: () =>
        renderError(
          ETranslations.update_update_incomplete_package_missing_desc,
        ),
      Failure: () =>
        renderError(data.errorText ?? ETranslations.global_update_failed),
      Hidden: () => null,
    },
  );

  return (
    <Page scrollEnabled>
      <Page.Header {...headerParams} />
      <Page.Body px="$5" py="$2.5">
        {showOfflineAlert ? (
          <Alert
            type="warning"
            closable={false}
            mb="$5"
            title={intl.formatMessage({
              id: ETranslations.update_network_exception_check_connection,
            })}
          />
        ) : null}
        <Stepper stepIndex={stepIndex} hasError={hasError}>
          <Stepper.Item
            title={intl.formatMessage({
              id: ETranslations.update_download_package_label,
            })}
            badgeText={Number(percent) > 0 ? `${percent}%` : undefined}
            renderDescription={({ status }) => {
              if (status === EStepItemStatus.Failed) {
                return renderDownloadError();
              }

              if (fileUrl) {
                return (
                  <HyperlinkText
                    size="$bodyLg"
                    color="$textSubdued"
                    translationId={ETranslations.update_download_package_desc}
                    values={{
                      file: fileUrl.split('/').pop() || '',
                    }}
                    onAction={() => {
                      openUrlExternal(
                        'https://github.com/OneKeyHQ/app-monorepo/releases',
                      );
                    }}
                  />
                );
              }
              return null;
            }}
            renderAction={({ status }) =>
              status === EStepItemStatus.Failed ? (
                <RetryButton onPress={handleRetry} />
              ) : null
            }
          />
          <Stepper.Item
            title={intl.formatMessage({
              id: ETranslations.update_download_asc_label,
            })}
            renderTitle={({ status }) =>
              isGPGSkipped && status === EStepItemStatus.Done ? (
                <SizableText size="$bodySm" color="$textCritical">
                  ASC Download Skipped (Dev)
                </SizableText>
              ) : null
            }
            renderDescription={({ status }) => {
              if (status === EStepItemStatus.Failed) {
                return renderDownloadError();
              }
              return (
                <SizableText size="$bodyLg" color="$textSubdued">
                  {intl.formatMessage({
                    id: ETranslations.update_download_asc_desc,
                  })}
                </SizableText>
              );
            }}
            renderAction={({ status }) =>
              status === EStepItemStatus.Failed ? (
                <RetryButton onPress={handleRetry} />
              ) : null
            }
          />
          <Stepper.Item
            title={intl.formatMessage({
              id: ETranslations.update_verify_asc_label,
            })}
            renderTitle={({ status }) =>
              isGPGSkipped && status === EStepItemStatus.Done ? (
                <SizableText size="$bodySm" color="$textCritical">
                  GPG Verification Skipped (Dev)
                </SizableText>
              ) : null
            }
            renderDescription={({ status }) => {
              if (status === EStepItemStatus.Done) {
                return (
                  <SizableText size="$bodyLg" color="$textSuccess">
                    {intl.formatMessage({
                      id: ETranslations.update_verify_asc_success_desc,
                    })}
                  </SizableText>
                );
              }
              if (status === EStepItemStatus.Failed) {
                if (
                  data.errorText ===
                  ETranslations.update_installation_package_possibly_compromised
                ) {
                  return (
                    <HyperlinkText
                      size="$bodyLg"
                      color="$textSubdued"
                      translationId={
                        ETranslations.update_retrying_fails_help_text
                      }
                      values={{
                        reason: (
                          <SizableText size="$bodyLg" color="$textSubdued">
                            {intl.formatMessage({
                              id: ETranslations.update_installation_package_possibly_compromised,
                            })}
                          </SizableText>
                        ),
                      }}
                    />
                  );
                }
                return (
                  <SizableText size="$bodyLg" color="$textCritical">
                    {intl.formatMessage({
                      id: ETranslations.update_signature_verification_failed_alert_text,
                    })}
                  </SizableText>
                );
              }
              return (
                <SizableText size="$bodyLg" color="$textSubdued">
                  {intl.formatMessage({
                    id: ETranslations.update_verify_asc_desc,
                  })}
                </SizableText>
              );
            }}
            renderAction={({ status }) => {
              if (status === EStepItemStatus.Failed) {
                return (
                  <XStack gap="$3" flexWrap="wrap">
                    <RetryButton onPress={handleRetry} />
                    <ContactUsButton
                      onPress={() => {
                        void handleContactSupport();
                      }}
                    />
                  </XStack>
                );
              }
              return null;
            }}
          />
          <Stepper.Item
            title={intl.formatMessage({
              id: ETranslations.update_verify_package_label,
            })}
            renderTitle={({ status }) =>
              isGPGSkipped && status === EStepItemStatus.Done ? (
                <SizableText size="$bodySm" color="$textCritical">
                  Package Verification Skipped (Dev)
                </SizableText>
              ) : null
            }
            renderDescription={({ status }) => {
              if (status === EStepItemStatus.Done) {
                return (
                  <SizableText size="$bodyLg" color="$textSuccess">
                    {intl.formatMessage({
                      id: ETranslations.update_verify_package_success_desc,
                    })}
                  </SizableText>
                );
              }
              if (status === EStepItemStatus.Failed) {
                if (
                  data.errorText ===
                  ETranslations.update_installation_package_possibly_compromised
                ) {
                  return (
                    <HyperlinkText
                      size="$bodyLg"
                      color="$textSubdued"
                      translationId={
                        ETranslations.update_retrying_fails_help_text
                      }
                      values={{
                        reason: (
                          <SizableText size="$bodyLg" color="$textSubdued">
                            {intl.formatMessage({
                              id: ETranslations.update_installation_package_possibly_compromised,
                            })}
                          </SizableText>
                        ),
                      }}
                    />
                  );
                }
                return (
                  <SizableText size="$bodyLg" color="$textCritical">
                    {intl.formatMessage({
                      id: ETranslations.update_installation_not_safe_alert_text,
                    })}
                  </SizableText>
                );
              }
              return (
                <SizableText size="$bodyLg" color="$textSubdued">
                  {intl.formatMessage({
                    id: ETranslations.update_verify_package_desc,
                  })}
                </SizableText>
              );
            }}
            renderAction={({ status }) => {
              if (status === EStepItemStatus.Failed) {
                return (
                  <XStack gap="$3" flexWrap="wrap">
                    <RetryButton onPress={handleRetry} />
                    <ContactUsButton
                      onPress={() => {
                        void handleContactSupport();
                      }}
                    />
                  </XStack>
                );
              }
              return null;
            }}
          />
        </Stepper>
        {message}
      </Page.Body>
      <Page.Footer
        {...help}
        onConfirmText={intl.formatMessage({ id: footer.label })}
        confirmButtonProps={{
          loading: installing,
          icon: footer.icon,
          disabled: footer.disabled || installing,
        }}
        onConfirm={footer.confirm}
      />
    </Page>
  );
}

export default DownloadVerify;
