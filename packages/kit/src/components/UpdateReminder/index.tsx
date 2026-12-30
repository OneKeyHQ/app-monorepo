import { useCallback, useMemo } from 'react';

import { useIntl } from 'react-intl';
import { StyleSheet } from 'react-native';

import type {
  IIconProps,
  IStackProps,
  IXStackProps,
} from '@onekeyhq/components';
import {
  Button,
  Icon,
  SizableText,
  XStack,
  usePopoverContext,
  useTooltipContext,
} from '@onekeyhq/components';
import {
  EAppUpdateStatus,
  displayAppUpdateVersion,
  getUpdateFileType,
} from '@onekeyhq/shared/src/appUpdate';
import type { IAppUpdateInfo } from '@onekeyhq/shared/src/appUpdate';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  getUpdateReminderActionLabelId,
  isShowAppUpdateUIWhenUpdating,
  isToolboxUpdateIndicatorRedundant,
  useAppUpdateInfo,
} from '../AppUpdate';

import { DownloadProgress } from './DownloadProgress';

function UpdateStatusText({ updateInfo }: { updateInfo: IAppUpdateInfo }) {
  const intl = useIntl();
  const buildStyles = useCallback(
    () =>
      ({
        [EAppUpdateStatus.notify]: {
          iconName: 'DownloadOutline',
          iconColor: '$iconSuccess',
          renderText({
            updateInfo: appUpdateInfo,
          }: {
            updateInfo: IAppUpdateInfo;
          }) {
            return intl.formatMessage(
              { id: ETranslations.update_update_app_available },
              {
                version: displayAppUpdateVersion(appUpdateInfo),
              },
            );
          },
        },
        [EAppUpdateStatus.downloadPackage]: {
          iconName: 'RefreshCcwSolid',
          iconColor: '$iconSuccess',
          renderText: DownloadProgress,
        },
        [EAppUpdateStatus.downloadASC]: {
          iconName: 'RefreshCcwSolid',
          iconColor: '$iconSuccess',
          renderText() {
            return intl.formatMessage({
              id: ETranslations.update_download_asc_label,
            });
          },
        },
        [EAppUpdateStatus.verifyASC]: {
          iconName: 'RefreshCcwSolid',
          iconColor: '$iconSuccess',
          renderText() {
            return intl.formatMessage({
              id: ETranslations.update_verify_asc_label,
            });
          },
        },
        [EAppUpdateStatus.verifyPackage]: {
          iconName: 'RefreshCcwSolid',
          iconColor: '$iconSuccess',
          renderText() {
            return intl.formatMessage({
              id: ETranslations.update_verify_file_signature,
            });
          },
        },
        [EAppUpdateStatus.downloadPackageFailed]: {
          iconName: 'ErrorOutline',
          iconColor: '$iconCritical',
          renderText({
            updateInfo: appUpdateInfo,
          }: {
            updateInfo: IAppUpdateInfo;
          }) {
            return intl.formatMessage({
              id: appUpdateInfo.errorText || ETranslations.global_update_failed,
            });
          },
        },
        [EAppUpdateStatus.verifyASCFailed]: {
          iconName: 'ErrorOutline',
          iconColor: '$iconCritical',
          renderText({
            updateInfo: appUpdateInfo,
          }: {
            updateInfo: IAppUpdateInfo;
          }) {
            return intl.formatMessage({
              id: appUpdateInfo.errorText || ETranslations.global_update_failed,
            });
          },
        },
        [EAppUpdateStatus.verifyPackageFailed]: {
          iconName: 'ErrorOutline',
          iconColor: '$iconCritical',
          renderText({
            updateInfo: appUpdateInfo,
          }: {
            updateInfo: IAppUpdateInfo;
          }) {
            return intl.formatMessage({
              id: appUpdateInfo.errorText || ETranslations.global_update_failed,
            });
          },
        },
        [EAppUpdateStatus.downloadASCFailed]: {
          iconName: 'ErrorOutline',
          iconColor: '$iconCritical',
          renderText({
            updateInfo: appUpdateInfo,
          }: {
            updateInfo: IAppUpdateInfo;
          }) {
            return intl.formatMessage({
              id: appUpdateInfo.errorText || ETranslations.global_update_failed,
            });
          },
        },
        [EAppUpdateStatus.ready]: {
          iconName: 'Shield2CheckOutline',
          iconColor: '$iconSuccess',
          renderText({
            updateInfo: appUpdateInfo,
          }: {
            updateInfo: IAppUpdateInfo;
          }) {
            return intl.formatMessage(
              { id: ETranslations.update_app_version_ready_for_update },
              {
                version: displayAppUpdateVersion(appUpdateInfo),
              },
            );
          },
        },
        [EAppUpdateStatus.updateIncomplete]: {
          iconName: 'ErrorOutline',
          iconColor: '$iconCaution',
          renderText() {
            return intl.formatMessage({
              id: ETranslations.update_update_incomplete_text,
            });
          },
        },
        [EAppUpdateStatus.manualInstall]: {
          iconName: 'ErrorOutline',
          iconColor: '$iconCaution',
          renderText() {
            return intl.formatMessage({
              id: ETranslations.update_update_incomplete_text,
            });
          },
        },
        [EAppUpdateStatus.failed]: {
          iconName: 'ErrorOutline',
          iconColor: '$iconCritical',
          renderText({
            updateInfo: appUpdateInfo,
          }: {
            updateInfo: IAppUpdateInfo;
          }) {
            return intl.formatMessage({
              id: appUpdateInfo.errorText || ETranslations.global_update_failed,
            });
          },
        },
        [EAppUpdateStatus.done]: undefined,
      }) as Record<
        EAppUpdateStatus,
        | {
            iconName: IIconProps['name'];
            iconColor: IIconProps['color'];
            renderText: ({
              updateInfo,
            }: {
              updateInfo: IAppUpdateInfo;
            }) => string;
          }
        | undefined
      >,
    [intl],
  );
  const styles = buildStyles();
  const data = styles[updateInfo.status];

  const { iconName, iconColor, renderText } = data || {};
  const Component = renderText;
  return Component ? (
    <XStack alignItems="center" gap="$2" flex={1}>
      <Icon name={iconName} color={iconColor} size="$5" flexShrink={0} />
      <SizableText
        size="$bodyMdMedium"
        color="$text"
        flex={1}
        numberOfLines={1}
      >
        <Component updateInfo={updateInfo} />
      </SizableText>
    </XStack>
  ) : null;
}

function UpdateAction({
  onUpdateAction,
  labelId,
}: {
  onUpdateAction: () => void;
  labelId: ETranslations;
}) {
  const intl = useIntl();
  return (
    <Button
      testID="update-reminder-intl-btn"
      size="small"
      variant="secondary"
      onPress={onUpdateAction}
      borderRadius="$1"
    >
      {intl.formatMessage({ id: labelId })}
    </Button>
  );
}

const UPDATE_REMINDER_BAR_STYLE: Record<
  EAppUpdateStatus,
  IStackProps | undefined
> = {
  [EAppUpdateStatus.notify]: {
    bg: '$bgSuccessSubdued',
    borderColor: '$borderSuccessSubdued',
  },
  [EAppUpdateStatus.downloadPackage]: {
    bg: '$bgSuccessSubdued',
    borderColor: '$borderSuccessSubdued',
  },
  [EAppUpdateStatus.downloadASC]: {
    bg: '$bgSuccessSubdued',
    borderColor: '$borderSuccessSubdued',
  },
  [EAppUpdateStatus.verifyASC]: {
    bg: '$bgSuccessSubdued',
    borderColor: '$borderSuccessSubdued',
  },
  [EAppUpdateStatus.verifyPackage]: {
    bg: '$bgSuccessSubdued',
    borderColor: '$borderSuccessSubdued',
  },
  [EAppUpdateStatus.ready]: {
    bg: '$bgSuccessSubdued',
    borderColor: '$borderSuccessSubdued',
  },
  [EAppUpdateStatus.downloadPackageFailed]: {
    bg: '$bgCriticalSubdued',
    borderColor: '$borderCriticalSubdued',
  },
  [EAppUpdateStatus.downloadASCFailed]: {
    bg: '$bgCriticalSubdued',
    borderColor: '$borderCriticalSubdued',
  },
  [EAppUpdateStatus.verifyASCFailed]: {
    bg: '$bgCriticalSubdued',
    borderColor: '$borderCriticalSubdued',
  },
  [EAppUpdateStatus.verifyPackageFailed]: {
    bg: '$bgCriticalSubdued',
    borderColor: '$borderCriticalSubdued',
  },
  [EAppUpdateStatus.failed]: {
    bg: '$bgCriticalSubdued',
    borderColor: '$borderCriticalSubdued',
  },
  [EAppUpdateStatus.done]: undefined,
  [EAppUpdateStatus.updateIncomplete]: {
    bg: '$bgCautionSubdued',
    borderColor: '$borderCautionSubdued',
  },
  [EAppUpdateStatus.manualInstall]: {
    bg: '$bgCautionSubdued',
    borderColor: '$borderCautionSubdued',
  },
};

function BasicUpdateReminder() {
  const appUpdateInfo = useAppUpdateInfo(true);
  const { data, onUpdateActionDirect } = appUpdateInfo;
  const { closePopover } = usePopoverContext();
  const { closeTooltip } = useTooltipContext();
  const handlePress = useCallback(async () => {
    await closePopover?.();
    await closeTooltip?.();
    onUpdateActionDirect?.();
  }, [closePopover, closeTooltip, onUpdateActionDirect]);

  const showUpdateUI = useMemo(() => {
    return isShowAppUpdateUIWhenUpdating({
      updateStrategy: appUpdateInfo.data.updateStrategy,
      updateStatus: data.status,
    });
  }, [appUpdateInfo.data.updateStrategy, data.status]);

  const fileType = useMemo(
    () =>
      getUpdateFileType({
        latestVersion: data.latestVersion,
        jsBundleVersion: data.jsBundleVersion,
      }),
    [data.latestVersion, data.jsBundleVersion],
  );

  // A downloaded hot update (jsBundle at `ready`) applies on click by
  // restarting, so the CTA reads "Update now" rather than the generic "View".
  const actionLabelId = useMemo(
    () =>
      getUpdateReminderActionLabelId({ fileType, updateStatus: data.status }),
    [fileType, data.status],
  );
  const style = UPDATE_REMINDER_BAR_STYLE[data.status];
  if (!appUpdateInfo.isNeedUpdate || !style) {
    return null;
  }

  if (!showUpdateUI) {
    return null;
  }

  // Desktop already shows dedicated header controls for hot updates and
  // capsule-managed app-shell updates; avoid a duplicate Action Center bar.
  if (
    isToolboxUpdateIndicatorRedundant({
      isDesktop: !!platformEnv.isDesktop,
      fileType,
      appUpdateInfo: data,
    })
  ) {
    return null;
  }

  return (
    <XStack
      px="$5"
      py="$1.5"
      gap="$3"
      justifyContent="space-between"
      alignItems="center"
      borderWidth={StyleSheet.hairlineWidth}
      borderLeftWidth={0}
      borderRightWidth={0}
      borderCurve="continuous"
      {...(style as IXStackProps)}
    >
      <UpdateStatusText updateInfo={data} />
      <UpdateAction onUpdateAction={handlePress} labelId={actionLabelId} />
    </XStack>
  );
}

export const UpdateReminder = platformEnv.isWeb
  ? () => null
  : BasicUpdateReminder;
