import { useCallback } from 'react';

import { useIntl } from 'react-intl';

import type { IPageFooterProps } from '@onekeyhq/components';
import { Page, YStack } from '@onekeyhq/components';
import {
  useAppUpdateInfo,
  useDownloadPackage,
} from '@onekeyhq/kit/src/components/AppUpdate';
import { openUpdateStore } from '@onekeyhq/kit/src/components/AppUpdate/updateDialogs';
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

  const { requestTransfer } = useDownloadPackage();

  const updateFileType = getUpdateFileType({
    latestVersion: appUpdateInfo.data?.latestVersion,
    jsBundleVersion: appUpdateInfo.data?.jsBundleVersion,
  });

  const previewAction = Machine.rules.PreviewAction({
    shell: updateFileType === EUpdateFileType.appShell,
    store: !!appUpdateInfo.data?.storeUrl?.startsWith('https://'),
    source: !!(
      appUpdateInfo.data?.downloadUrl ||
      appUpdateInfo.data?.jsBundle?.downloadUrl
    ),
  });
  const shouldOpenStore = Machine.act(previewAction, {
    Store: () => true,
    Ignore: () => false,
    Transfer: () => false,
  });
  const handleToUpdate: IPageFooterProps['onConfirm'] = useCallback(() => {
    const data = appUpdateInfo.data;
    if (!data) return;
    defaultLogger.app.appUpdate.changelogUpdateClicked({
      action: shouldOpenStore ? 'store' : 'download',
    });
    Machine.act(previewAction, {
      Store: () => {
        if (data.storeUrl?.startsWith('https://'))
          void openUpdateStore(data.storeUrl, !!isForceUpdate);
      },
      Transfer: () => {
        void requestTransfer(data.status, updateIntent(data));
        navigation.push(EAppUpdateRoutes.DownloadVerify, { isForceUpdate });
      },
      Ignore: () => {},
    });
  }, [
    appUpdateInfo.data,
    requestTransfer,
    isForceUpdate,
    navigation,
    previewAction,
    shouldOpenStore,
  ]);
  const handleContactSupport = useCallback(() => {
    if (onContactSupport) {
      onContactSupport();
      return;
    }
    void showIntercom();
  }, [onContactSupport]);

  return (
    <Page.Footer>
      <YStack>
        <Page.FooterActions
          stacked={isForceUpdate}
          onCancelText={
            isForceUpdate
              ? intl.formatMessage({
                  id: ETranslations.swap_review_tx_failed_2,
                })
              : undefined
          }
          onCancel={
            isForceUpdate
              ? (_close) => {
                  handleContactSupport();
                }
              : undefined
          }
          cancelButtonProps={
            isForceUpdate
              ? {
                  testID: AppUpdateTestIDs.contactUsBtn,
                }
              : undefined
          }
          onConfirmText={intl.formatMessage({
            id: shouldOpenStore
              ? ETranslations.update_update_now
              : ETranslations.update_download_and_verify_text,
          })}
          onConfirm={handleToUpdate}
        />
      </YStack>
    </Page.Footer>
  );
};
