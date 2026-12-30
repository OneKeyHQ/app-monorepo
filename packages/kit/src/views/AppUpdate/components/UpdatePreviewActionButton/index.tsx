import { useCallback } from 'react';

import { useIntl } from 'react-intl';

import type { IPageFooterProps } from '@onekeyhq/components';
import { Page, YStack } from '@onekeyhq/components';
import {
  useAppUpdateInfo,
  useDownloadPackage,
} from '@onekeyhq/kit/src/components/AppUpdate';
import { openUpdateStore } from '@onekeyhq/kit/src/components/AppUpdate/updateDialogs';
import { capsuleRouteFacts } from '@onekeyhq/kit/src/components/AppUpdate/updateStrategy';
import { useDesktopUpdateHandoff } from '@onekeyhq/kit/src/components/AppUpdate/useDesktopUpdateHandoff';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { showIntercom } from '@onekeyhq/kit/src/views/Intercom/client';
import {
  EUpdateFileType,
  getUpdateFileType,
  updateIntent,
} from '@onekeyhq/shared/src/appUpdate';
import { Machine } from '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { EAppUpdateRoutes } from '@onekeyhq/shared/src/routes/appUpdate';

import { AppUpdateTestIDs } from '../../testIDs';

import type { IUpdatePreviewActionButton } from './type';

export const UpdatePreviewActionButton: IUpdatePreviewActionButton = ({
  isForceUpdate,
  onContactSupport,
}: {
  isForceUpdate?: boolean;
  onContactSupport?: () => void;
}) => {
  const intl = useIntl();
  const appUpdateInfo = useAppUpdateInfo();

  const navigation = useAppNavigation();

  const downloadActions = useDownloadPackage();
  const { requestTransfer } = downloadActions;
  const handoffDesktopUpdate = useDesktopUpdateHandoff(
    navigation.pushFullModal,
    downloadActions,
  );

  const updateFileType = getUpdateFileType({
    latestVersion: appUpdateInfo.data?.latestVersion,
    jsBundleVersion: appUpdateInfo.data?.jsBundleVersion,
  });

  const previewAction = Machine.rules.PreviewAction({
    extension: false,
    shell: updateFileType === EUpdateFileType.appShell,
    store: !!appUpdateInfo.data?.storeUrl?.startsWith('https://'),
    source: !!(
      appUpdateInfo.data?.downloadUrl ||
      appUpdateInfo.data?.jsBundle?.downloadUrl
    ),
  });
  type IPreviewConfirmMeta = {
    action: 'store' | 'download' | 'helpLink';
    label: ETranslations;
  };
  const confirmMeta: IPreviewConfirmMeta = Machine.flow(
    'PreviewAction',
    {
      extension: false,
      shell: updateFileType === EUpdateFileType.appShell,
      store: !!appUpdateInfo.data?.storeUrl?.startsWith('https://'),
      source: !!(
        appUpdateInfo.data?.downloadUrl ||
        appUpdateInfo.data?.jsBundle?.downloadUrl
      ),
    },
    {
      Store: (): IPreviewConfirmMeta => ({
        action: 'store',
        label: ETranslations.update_update_now,
      }),
      HelpLink: (): IPreviewConfirmMeta => ({
        action: 'helpLink',
        label: ETranslations.update_manual_update,
      }),
      Ignore: (): IPreviewConfirmMeta => ({
        action: 'download',
        label: ETranslations.update_download_and_verify_text,
      }),
      Transfer: (): IPreviewConfirmMeta => ({
        action: 'download',
        label: ETranslations.update_download_and_verify_text,
      }),
    },
  );
  const handleToUpdate: IPageFooterProps['onConfirm'] = useCallback(() => {
    const data = appUpdateInfo.data;
    if (!data) return;
    defaultLogger.app.appUpdate.changelogUpdateClicked({
      action: confirmMeta.action,
    });
    Machine.act(previewAction, {
      Store: () => {
        if (data.storeUrl?.startsWith('https://'))
          void openUpdateStore(data.storeUrl, !!isForceUpdate);
      },
      Transfer: () =>
        Machine.flow('CapsuleRoute', capsuleRouteFacts(data, !!isForceUpdate), {
          Capsule: () => {
            void handoffDesktopUpdate(data, navigation.popStack, (descriptor) =>
              intl.formatMessage(descriptor),
            );
          },
          Standard: () => {
            void requestTransfer(data.status, updateIntent(data));
            navigation.push(EAppUpdateRoutes.DownloadVerify, { isForceUpdate });
          },
        }),
      HelpLink: () => {},
      Ignore: () => {},
    });
  }, [
    appUpdateInfo.data,
    confirmMeta.action,
    handoffDesktopUpdate,
    intl,
    requestTransfer,
    isForceUpdate,
    navigation,
    previewAction,
  ]);
  const handleContactSupport = useCallback(() => {
    if (onContactSupport) {
      onContactSupport();
      return;
    }
    void showIntercom();
  }, [onContactSupport]);
  const help = Machine.flow(
    'PreviewHelp',
    { forced: !!isForceUpdate },
    {
      true: () => ({
        stacked: true,
        onCancelText: intl.formatMessage({
          id: ETranslations.swap_review_tx_failed_2,
        }),
        onCancel: (_close: () => void) => {
          handleContactSupport();
        },
        cancelButtonProps: {
          testID: AppUpdateTestIDs.contactUsBtn,
        },
      }),
      false: () => ({ stacked: false }),
    },
  );

  return (
    <Page.Footer>
      <YStack>
        <Page.FooterActions
          {...help}
          onConfirmText={intl.formatMessage({
            id: confirmMeta.label,
          })}
          onConfirm={handleToUpdate}
        />
      </YStack>
    </Page.Footer>
  );
};
