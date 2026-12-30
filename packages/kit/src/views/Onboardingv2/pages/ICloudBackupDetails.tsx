import { useCallback, useMemo, useState } from 'react';

import { useIntl } from 'react-intl';
import { StyleSheet } from 'react-native';

import type { IPageScreenProps } from '@onekeyhq/components';
import {
  Button,
  Dialog,
  Icon,
  SizableText,
  Toast,
  XStack,
  YStack,
  useMedia,
  useSafeAreaInsets,
} from '@onekeyhq/components';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import { WalletAvatar } from '@onekeyhq/kit/src/components/WalletAvatar';
import type { IBackupDataEncryptedPayload } from '@onekeyhq/shared/src/cloudBackup/cloudBackupTypes';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type {
  EOnboardingPagesV2,
  IOnboardingParamListV2,
} from '@onekeyhq/shared/src/routes';
import { formatDate } from '@onekeyhq/shared/src/utils/dateUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import type {
  IPrimeTransferData,
  IPrimeTransferPublicDataWalletDetail,
} from '@onekeyhq/shared/types/prime/primeTransferTypes';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { MultipleClickStack } from '../../../components/MultipleClickStack';
import { useIsMounted } from '../../../hooks/useIsMounted';
import { usePromiseResult } from '../../../hooks/usePromiseResult';
import { CloudAccountBar } from '../components/CloudAccountBar';
import { showCloudBackupPasswordDialog } from '../components/CloudBackupDialogs';
import { CloudBackupDetailsEmptyView } from '../components/CloudBackupEmptyView';
import { CloudBackupLoadingSkeleton } from '../components/CloudBackupLoadingSkeleton';
import { KeylessWalletBackupInfo } from '../components/KeylessWalletBackupInfo';
import { OnboardingPage } from '../components/Layout';
import { useCloudBackup } from '../hooks/useCloudBackup';
import { OnboardingTestIDs } from '../testIDs';

export default function ICloudBackupDetails({
  route,
}: IPageScreenProps<
  IOnboardingParamListV2,
  EOnboardingPagesV2.ICloudBackupDetails
>) {
  const { bottom } = useSafeAreaInsets();
  const intl = useIntl();
  const { gtMd } = useMedia();
  const _backupTime = route.params?.backupTime;
  const actionType = route.params?.actionType;
  const hideRestoreButton = route.params?.hideRestoreButton;
  const isMountedRef = useIsMounted();
  const [accountRefreshNonce, setAccountRefreshNonce] = useState(0);
  const {
    doBackup,
    prepareBackup,
    doDeleteBackup,
    doRestoreBackup,
    checkLoading,
    goToPageBackupList,
  } = useCloudBackup({ returnToSource: route.params?.returnToSource });

  const {
    result: loadResult,
    isLoading: fetchLoading,
    run: reloadBackupData,
  } = usePromiseResult<
    | {
        data?: IPrimeTransferData | IBackupDataEncryptedPayload;
        offerCloudImport?: boolean;
      }
    | undefined
  >(
    async () => {
      await timerUtils.wait(300);
      if (actionType === 'backup') {
        if (!isMountedRef.current) return undefined;
        let cloudReady = false;
        try {
          const data = await prepareBackup({
            onCloudReady: () => {
              cloudReady = true;
            },
          });
          if (!isMountedRef.current) return undefined;
          if (data) setAccountRefreshNonce((nonce) => nonce + 1);
          return { data };
        } catch (error) {
          if (!isMountedRef.current) return undefined;
          const isUserCancel = errorToastUtils.isUserCancelStyleError(error);
          if (!isUserCancel) {
            errorToastUtils.toastIfError(error);
            errorToastUtils.showToastOfError(error);
          }
          // Settle both automatic loading and Retry into the retryable empty
          // result. User cancellation must not escape as an unhandled rejection.
          // When the cloud account is ready but local wallet data cannot be
          // read (e.g. after moving to a new phone), existing cloud backups
          // can still be restored.
          return { offerCloudImport: cloudReady && !isUserCancel };
        }
      }
      if (actionType === 'restore') {
        if (!route.params?.backupId) {
          Toast.error({
            title: 'Backup ID is required for restore',
          });
          throw new OneKeyLocalError('Backup ID is required for restore');
        }
        const data = await backgroundApiProxy.serviceCloudBackupV2.download({
          recordId: route.params?.backupId,
        });
        return { data: data?.payload };
      }
      return undefined;
    },
    [actionType, route.params?.backupId, prepareBackup, isMountedRef],
    {
      watchLoading: true,
    },
  );
  const backupData = loadResult?.data;

  const walletDataFromBackup = useMemo(() => {
    return backupData?.publicData?.walletDetails ?? [];
  }, [backupData]);

  const [walletDataMocked, setWalletDataMocked] = useState<
    IPrimeTransferPublicDataWalletDetail[] | undefined
  >(undefined);
  const walletData = useMemo(() => {
    return walletDataMocked ?? walletDataFromBackup;
  }, [walletDataMocked, walletDataFromBackup]);

  const formattedDate = useMemo(() => {
    let dateTime: number | undefined;
    if (backupData?.publicData?.dataTime) {
      dateTime = backupData?.publicData?.dataTime;
    }
    if (!dateTime) {
      return '';
    }
    // return '';
    return formatDate(new Date(dateTime), {
      hideSeconds: true,
    });
  }, [backupData?.publicData?.dataTime]);

  const handleImport = useCallback(async () => {
    await doRestoreBackup({
      payload: backupData as IBackupDataEncryptedPayload,
      recordId: route.params?.backupId,
    });
  }, [backupData, doRestoreBackup, route.params?.backupId]);

  const handleBackup = useCallback(async () => {
    if (!backupData) {
      throw new OneKeyLocalError('Backup data not found');
    }
    await doBackup({ data: backupData as IPrimeTransferData });
  }, [backupData, doBackup]);

  const walletListView = useMemo(() => {
    return walletData.map((item, index) => (
      <ListItem
        key={index}
        gap="$3"
        bg="$bg"
        $platform-web={{
          boxShadow:
            '0 0 0 1px rgba(0, 0, 0, 0.04), 0 0 2px 0 rgba(0, 0, 0, 0.08), 0 1px 2px 0 rgba(0, 0, 0, 0.06)',
        }}
        $theme-dark={{
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: '$neutral3',
        }}
        $platform-native={{
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: '$borderSubdued',
        }}
        borderRadius="$5"
        borderCurve="continuous"
        p="$3"
        m="$0"
        userSelect="none"
      >
        <WalletAvatar img={item.avatar} wallet={undefined} />
        <YStack gap={2} flex={1}>
          <SizableText
            size="$bodyMdMedium"
            $platform-native={{
              size: '$bodyLgMedium',
            }}
          >
            {item.name}
          </SizableText>
          <SizableText
            size="$bodySm"
            color="$textSubdued"
            $platform-native={{
              size: '$bodyMd',
            }}
          >
            {intl.formatMessage(
              { id: ETranslations.global_number_accounts },
              { number: item.accountsCount },
            )}
          </SizableText>
        </YStack>
      </ListItem>
    ));
  }, [intl, walletData]);

  const renderContent = () => {
    if (fetchLoading) {
      return <CloudBackupLoadingSkeleton />;
    }
    if (actionType === 'backup' && !backupData) {
      return (
        <>
          <Button
            testID={OnboardingTestIDs.iCloudBackupDetailsRetryBtn}
            onPress={() => reloadBackupData()}
          >
            {intl.formatMessage({ id: ETranslations.global_retry })}
          </Button>
          {loadResult?.offerCloudImport ? (
            <Button
              testID={OnboardingTestIDs.iCloudBackupDetailsImportFromCloudBtn}
              onPress={() => goToPageBackupList()}
            >
              {intl.formatMessage({
                id: platformEnv.isNativeAndroid
                  ? ETranslations.backup_import_from_google_drive
                  : ETranslations.backup_import_from_icloud,
              })}
            </Button>
          ) : null}
        </>
      );
    }
    if (!walletData?.length) {
      return <CloudBackupDetailsEmptyView />;
    }
    // return null;
    return walletListView;
  };

  const isButtonDisabled = useMemo(() => {
    return fetchLoading || checkLoading || !backupData || !walletData.length;
  }, [fetchLoading, checkLoading, backupData, walletData.length]);

  const actionButtons = (
    <XStack gap="$3" w="100%" py="$3">
      {actionType === 'backup' ? (
        <>
          <Button
            testID={OnboardingTestIDs.iCloudBackupDetailsBackupNowBtn}
            loading={checkLoading}
            disabled={isButtonDisabled}
            flex={1}
            variant="primary"
            size="large"
            onPress={handleBackup}
          >
            {intl.formatMessage({ id: ETranslations.backup_backup_now })}
          </Button>
          <Button
            testID={OnboardingTestIDs.iCloudBackupDetailsSettingsBtn}
            loading={checkLoading}
            size="large"
            onPress={async () => {
              await goToPageBackupList({
                hideRestoreButton: true,
              });
            }}
            childrenAsText={false}
          >
            <Icon name="SettingsOutline" />
          </Button>
        </>
      ) : null}

      {actionType === 'restore' ? (
        <>
          {!hideRestoreButton ? (
            <Button
              testID={OnboardingTestIDs.iCloudBackupDetailsImportBtn}
              loading={checkLoading}
              disabled={isButtonDisabled}
              flex={1}
              variant="primary"
              size="large"
              onPress={handleImport}
            >
              {intl.formatMessage({ id: ETranslations.global_import })}
            </Button>
          ) : null}
          <Button
            testID={OnboardingTestIDs.iCloudBackupDetailsDeleteBtn}
            loading={checkLoading}
            disabled={!route.params?.backupId}
            size="large"
            flex={hideRestoreButton ? 1 : undefined}
            onPress={async () => {
              doDeleteBackup({
                recordID: route.params?.backupId ?? '',
              });
            }}
            childrenAsText={false}
          >
            <Icon name="DeleteOutline" />
          </Button>
        </>
      ) : null}
    </XStack>
  );

  return (
    <OnboardingPage
      testID={OnboardingTestIDs.iCloudBackupDetailsPage}
      safeAreaEnabled={false}
      scrollable
      headerTitle={formattedDate}
      contentContainerProps={{
        maxWidth: 480,
        gap: '$3',
        paddingTop: 20,
        // TODO: Move this content-owned inset into OnboardingPage. This page
        // opts out of Page safe-area handling, so merge the native inset with
        // the existing design padding locally instead of stacking both values.
        paddingBottom: Math.max(bottom, 20),
      }}
    >
      <CloudAccountBar refreshNonce={accountRefreshNonce} />
      {renderContent()}
      <MultipleClickStack
        h="$10"
        showDevBgColor
        debugComponent={
          <YStack gap="$2">
            <Button
              testID={OnboardingTestIDs.iCloudBackupDetailsDevShowBackupDataBtn}
              onPress={async () => {
                Dialog.debugMessage({
                  debugMessage: backupData,
                });
              }}
            >
              showBackupData
            </Button>
            <Button
              testID={
                OnboardingTestIDs.iCloudBackupDetailsDevShowPrivateDataBtn
              }
              onPress={async () => {
                showCloudBackupPasswordDialog({
                  intl,
                  onSubmit: async (password) => {
                    const privateData =
                      await backgroundApiProxy.serviceCloudBackupV2.restorePreparePrivateData(
                        {
                          payload: backupData as IBackupDataEncryptedPayload,
                          password,
                        },
                      );
                    Dialog.debugMessage({
                      debugMessage: privateData,
                    });
                  },
                });
              }}
            >
              showBackupPrivateData
            </Button>
            <Button
              testID={
                OnboardingTestIDs.iCloudBackupDetailsDevMockEmptyWalletsBtn
              }
              onPress={async () => {
                setWalletDataMocked([]);
              }}
            >
              Mock Empty Wallets
            </Button>
            <Button
              testID={OnboardingTestIDs.iCloudBackupDetailsDevBackup30Btn}
              loading={checkLoading}
              disabled={isButtonDisabled}
              flex={1}
              onPress={async () => {
                await doBackup({
                  data: backupData as IPrimeTransferData,
                  backupTimes: 30,
                });
              }}
            >
              备份 30 份
            </Button>
          </YStack>
        }
      />
      <YStack {...(!gtMd && { mt: 'auto' })} gap="$3">
        <KeylessWalletBackupInfo backupRecordId={route.params?.backupId} />
        {actionButtons}
      </YStack>
    </OnboardingPage>
  );
}
