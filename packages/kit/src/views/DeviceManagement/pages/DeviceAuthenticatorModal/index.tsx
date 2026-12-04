import { useCallback, useMemo } from 'react';
import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  Checkbox,
  Divider,
  Empty,
  Page,
  QRCode,
  SizableText,
  Spinner,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import { useAppRoute } from '@onekeyhq/kit/src/hooks/useAppRoute';
import useRecoveryPhraseProtected from '@onekeyhq/kit/src/hooks/useRecoveryPhraseProtected';
import { ScanQrCode } from '@onekeyhq/kit/src/views/ScanQrCode/components';
import type { ITotpHardwareErrorInfo } from '@onekeyhq/shared/src/hardware/totpErrors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type {
  EModalDeviceManagementRoutes,
  ETabDeviceManagementRoutes,
  IModalDeviceManagementParamList,
  ITabDeviceManagementParamList,
} from '@onekeyhq/shared/src/routes';
import { TOTP_DEFAULT_MAX_ACCOUNTS } from '@onekeyhq/shared/src/utils/totpMigrationUtils';
import type { ITotpQrParseErrorCode } from '@onekeyhq/shared/src/utils/totpMigrationUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';

import { DeviceManagementTestIDs } from '../../testIDs';
import { DeviceCommonHeader } from '../DeviceCommonHeader';
import { ListItemGroup } from '../ListItemGroup';
import { LIST_ITEM_TITLE_SIZE } from '../listItemGroupLayout';

import { useAuthenticatorSession } from './useAuthenticatorSession';

import type {
  IAuthenticatorHardwareClient,
  IAuthenticatorStep,
} from './useAuthenticatorSession';

// Match DeviceDetailsFrame column width on wide viewports (desktop/web).
const AUTHENTICATOR_CONTENT_MAX_WIDTH = 640;

function SensitiveQrCaptureGuard() {
  useRecoveryPhraseProtected({ dialogType: 'sensitiveInformation' });
  return null;
}

function useAuthenticatorCopy() {
  const intl = useIntl();
  const isZh = intl.locale.toLowerCase().startsWith('zh');

  return useMemo(
    () => ({
      isZh,
      done: intl.formatMessage({ id: ETranslations.global_done }),
      cancel: intl.formatMessage({ id: ETranslations.global_cancel }),
      retry: intl.formatMessage({ id: ETranslations.global_retry }),
      back: intl.formatMessage({ id: ETranslations.global_back }),
      importAction: intl.formatMessage({ id: ETranslations.global_import }),
      selectAll: intl.formatMessage({ id: ETranslations.global_select_all }),
      headerTitle: (step: IAuthenticatorStep) => {
        if (isZh) {
          switch (step) {
            case 'import_full':
            case 'import_scan':
            case 'import_insufficient':
            case 'import_confirm':
            case 'import_success':
              return '导入账户';
            case 'import_review':
              return '核对导入账户';
            case 'export_confirm':
            case 'export_generating':
            case 'export_qr':
              return '导出账户';
            case 'export_select':
              return '选择导出账户';
            case 'sync_time_confirm':
            case 'sync_time_success':
              return '同步时间';
            default:
              return '身份验证器';
          }
        }
        switch (step) {
          case 'import_full':
          case 'import_scan':
          case 'import_insufficient':
          case 'import_confirm':
          case 'import_success':
            return 'Import Accounts';
          case 'import_review':
            return 'Review Accounts';
          case 'export_confirm':
          case 'export_generating':
          case 'export_qr':
            return 'Export Accounts';
          case 'export_select':
            return 'Select Accounts to Export';
          case 'sync_time_confirm':
          case 'sync_time_success':
            return 'Sync Time';
          default:
            return 'Authenticator';
        }
      },
      usedQuota: (used: number, max: number) =>
        isZh ? `已用 ${used} / ${max}` : `Used ${used} / ${max}`,
      importAccounts: isZh ? '导入账户' : 'Import Accounts',
      exportAccounts: isZh ? '导出账户' : 'Export Accounts',
      syncTime: isZh ? '同步时间' : 'Sync Time',
      syncTimeSubtitle: isZh
        ? '若正确账户的新验证码连续被网站拒绝，可从 App 校时。'
        : 'If valid codes are repeatedly rejected, sync device time from OneKey App.',
      syncTimeNotSyncedSubtitle: isZh
        ? '设备断电重启后尚未校时，请立即同步时间以生成准确验证码。'
        : 'Device clock has not been synced since cold boot. Sync now for accurate codes.',
      accountFullTitle: isZh ? '账户已满' : 'Account Limit Reached',
      accountFullDesc: (deviceName: string, max: number) =>
        isZh
          ? `此设备已保存 ${max} 个账户。请先在 ${deviceName} 腾出空间，再导入账户。`
          : `This device already stores ${max} accounts. Remove some accounts on ${deviceName} and try again.`,
      insufficientTitle: isZh ? '剩余空间不足' : 'Not Enough Space',
      insufficientDesc: (
        requested: number,
        remaining: number,
        deviceName: string,
      ) =>
        isZh
          ? `本次有 ${requested} 个账户，设备仅剩 ${remaining} 个空位。本次未导入任何账户。请减少导出账户后重新扫码，或先在 ${deviceName} 腾出空间。`
          : `This batch has ${requested} accounts, with only ${remaining} slots left. No accounts were imported. Export fewer accounts and rescan, or free up space on ${deviceName}.`,
      scanHint: isZh
        ? '扫描另一台设备上的迁移二维码。'
        : 'Scan the migration QR code shown on another device.',
      scanErrorText: (code: ITotpQrParseErrorCode | null) => {
        if (!code) return null;
        if (isZh) {
          switch (code) {
            case 'split_batch_unsupported':
              return '暂不支持分片多码迁移，请减少单次导出的账户数量生成单张二维码后重新扫描。';
            case 'unsupported_entry':
              return '二维码包含不支持的条目或参数（仅支持标准 TOTP），本次未导入，请重新扫描。';
            case 'empty_accounts':
              return '二维码中未包含可导入的账户，请重新扫描。';
            default:
              return '不支持此二维码，请重新扫描。';
          }
        }
        switch (code) {
          case 'split_batch_unsupported':
            return 'Split multi-QR batches are not supported. Export fewer accounts into a single QR code and rescan.';
          case 'unsupported_entry':
            return 'Contains unsupported entries or parameters (TOTP only). Nothing was imported; please rescan.';
          case 'empty_accounts':
            return 'No accounts found in this QR code. Please rescan.';
          default:
            return 'Unsupported QR code. Please scan again.';
        }
      },
      reviewSummary: (sourceLabel: string, count: number) =>
        isZh
          ? `来源：${sourceLabel} · 共 ${count} 个账户`
          : `Source: ${sourceLabel} · ${count} accounts`,
      confirmOnDeviceTitle: (deviceName: string) =>
        isZh ? `请在 ${deviceName} 上确认` : `Confirm on ${deviceName}`,
      importConfirmDesc: isZh
        ? '确认并验证主 PIN 后，账户会保存到设备。'
        : 'After confirming and verifying your main PIN, accounts will be saved to your device.',
      exportConfirmDesc: isZh
        ? '在设备上确认并输入主 PIN 后，即可查看并选择要导出的账户。'
        : 'Confirm and enter your main PIN on the device to view and select accounts to export.',
      syncTimeInProgressTitle: isZh ? '正在同步时间' : 'Syncing Time',
      syncTimeConfirmDesc: (deviceName: string) =>
        isZh
          ? `正在将当前 UTC 时间写入 ${deviceName}，请稍候。`
          : `Writing current UTC time to ${deviceName}. Please wait.`,
      importedSuccessTitle: (count: number) =>
        isZh ? `已导入 ${count} 个账户` : `Imported ${count} accounts`,
      importedPartialNotice: isZh
        ? '写入过程中设备反馈部分结果不确定，请在设备上核对已保存的账户列表。'
        : 'Some entries returned an uncertain write status. Please check the saved account list on your device.',
      syncTimeSuccessTitle: isZh ? '时间已同步' : 'Time Synced',
      syncTimeSuccessDesc: isZh
        ? '设备时间已更新，可返回身份验证器查看最新验证码。'
        : 'Your device clock has been updated for TOTP verification codes.',
      exportEmptyList: isZh
        ? '此设备上暂无可导出的身份验证器账户。'
        : 'No Authenticator accounts found on this device.',
      exportExceedsQrLimit: isZh
        ? '已选账户超出单张静态二维码容量上限，请减少选择。'
        : 'Selected accounts exceed single QR code capacity. Please select fewer accounts.',
      exportUnsupportedPeriod: isZh
        ? 'Google 验证器迁移二维码仅支持 30 秒周期账户，请取消勾选非 30 秒周期账户。'
        : 'Google Authenticator migration QR only supports 30-second TOTP accounts. Deselect accounts with custom periods.',
      exportSessionCountdown: (sec: number) =>
        isZh ? `授权会话将在 ${sec} 秒后过期` : `Session expires in ${sec}s`,
      generateQr: isZh ? '生成二维码' : 'Generate QR Code',
      generatingQr: isZh ? '正在读取所选账户...' : 'Preparing QR Code...',
      exportQrScanHint: isZh
        ? '在另一台设备上扫描此二维码。'
        : 'Scan this QR code on another device.',
      exportQrSecurityHint: isZh
        ? '请妥善保管二维码，导出不会删除设备上的原账户。切至后台或退出将自动清除。'
        : 'Keep this QR code private. Exporting does not remove accounts from this device. Leaving or locking clears it automatically.',
      rescan: isZh ? '重新扫码' : 'Scan Again',
      errorCopy: (info: ITotpHardwareErrorInfo | null) => {
        if (!info) {
          return {
            title: isZh ? '操作失败' : 'Operation Failed',
            desc: isZh
              ? '请检查设备连接后重试。'
              : 'Check device connection and try again.',
          };
        }
        if (isZh) {
          switch (info.kind) {
            case 'timeout':
              return {
                title: '设备确认超时',
                desc: '等待设备确认或响应超时，本次敏感会话已清除，请重试。',
              };
            case 'main_pin_required':
              return {
                title: '需要验证主 PIN',
                desc: 'Attach-to-PIN 模式仅支持查看验证码，导入与导出操作需要在设备上验证主 PIN。',
              };
            case 'pin_invalid':
              return {
                title: '主 PIN 验证失败',
                desc: '请重新在设备上输入正确的主 PIN。',
              };
            case 'session_expired':
              return {
                title: '导出授权已过期',
                desc: '出于安全原因，导出会话已失效并清除了临时数据，请重新授权。',
              };
            case 'disconnected':
              return {
                title: '设备已断开连接',
                desc: '已自动清除临时迁移数据，请重新连接设备后再试。',
              };
            case 'busy':
              return {
                title: '设备正忙',
                desc: '请先完成或取消设备上的当前操作，再重试。',
              };
            case 'not_initialized':
              return {
                title: '设备尚未初始化',
                desc: '请先在设备上完成钱包创建或恢复，再进行此操作。',
              };
            case 'unsupported':
              return {
                title: '当前固件暂不支持',
                desc: '请将设备固件与 App 更新到支持 Pro 2 身份验证器迁移的版本后再试。',
              };
            default:
              return {
                title: '操作未完成',
                desc: info.message || '请检查设备连接状态后重试。',
              };
          }
        }
        switch (info.kind) {
          case 'timeout':
            return {
              title: 'Confirmation Timed Out',
              desc: 'Timed out waiting for device confirmation. Transient data has been cleared; please try again.',
            };
          case 'main_pin_required':
            return {
              title: 'Main PIN Required',
              desc: 'Attach-to-PIN unlocks viewing only. Verify your main PIN on the device to import or export accounts.',
            };
          case 'pin_invalid':
            return {
              title: 'Main PIN Verification Failed',
              desc: 'Please retry and enter your main PIN on the device.',
            };
          case 'session_expired':
            return {
              title: 'Export Session Expired',
              desc: 'For your security, the export session expired and sensitive data was cleared. Please re-authorize.',
            };
          case 'disconnected':
            return {
              title: 'Device Disconnected',
              desc: 'Transient migration data was cleared. Reconnect your device and try again.',
            };
          case 'busy':
            return {
              title: 'Device Busy',
              desc: 'Finish or cancel the current action on the device and try again.',
            };
          case 'not_initialized':
            return {
              title: 'Device Not Initialized',
              desc: 'Complete wallet setup on the device before performing this action.',
            };
          case 'unsupported':
            return {
              title: 'Firmware Update Required',
              desc: 'Your current firmware or SDK does not yet support Authenticator migration.',
            };
          default:
            return {
              title: 'Operation Failed',
              desc:
                info.message || 'Please check device connection and try again.',
            };
        }
      },
    }),
    [intl, isZh],
  );
}

function DeviceAuthenticatorModalContent() {
  const route = useAppRoute<
    IModalDeviceManagementParamList | ITabDeviceManagementParamList,
    | EModalDeviceManagementRoutes.DeviceAuthenticatorModal
    | ETabDeviceManagementRoutes.DeviceAuthenticator
  >();
  const { connectId = '', deviceName = 'OneKey Pro 2' } =
    (route.params as {
      walletId?: string;
      connectId?: string;
      deviceName?: string;
    }) || {};
  const copy = useAuthenticatorCopy();

  const hardwareClient = useMemo<IAuthenticatorHardwareClient>(
    () => ({
      getDeviceTotpStatus: (params) =>
        backgroundApiProxy.serviceHardware.getDeviceTotpStatus(params),
      importDeviceTotpAccounts: (params) =>
        backgroundApiProxy.serviceHardware.importDeviceTotpAccounts(params),
      exportDeviceTotpAccounts: (params) =>
        backgroundApiProxy.serviceHardware.exportDeviceTotpAccounts(params),
      syncDeviceTime: (params) =>
        backgroundApiProxy.serviceHardware.syncDeviceTime(params),
      getDeviceTime: (params) =>
        backgroundApiProxy.serviceHardware.getDeviceTime(params),
      cancel: (cid) =>
        backgroundApiProxy.serviceHardware.cancel({ connectId: cid }),
      isHardwareDeviceConnected: (params) =>
        backgroundApiProxy.serviceHardware.isHardwareDeviceConnected(params),
    }),
    [],
  );

  const { state, actions } = useAuthenticatorSession({
    connectId,
    client: hardwareClient,
  });

  const usedCount = state.status?.usedCount ?? 0;
  const maxCount = state.status?.maxCount ?? TOTP_DEFAULT_MAX_ACCOUNTS;

  const handleRetryFromError = useCallback(() => {
    if (state.lastAction === 'import') {
      void actions.startImportFlow();
    } else if (state.lastAction === 'export') {
      void actions.startExportFlow();
    } else if (state.lastAction === 'sync_time') {
      void actions.startManualSyncTime();
    } else {
      actions.returnHome();
    }
  }, [actions, state.lastAction]);

  const selectAllCheckedState = useMemo(() => {
    if (
      state.exportAccounts.length === 0 ||
      state.selectedExportRecordIds.length === 0
    ) {
      return false;
    }
    if (state.selectedExportRecordIds.length === state.exportAccounts.length) {
      return true;
    }
    return 'indeterminate' as const;
  }, [state.exportAccounts.length, state.selectedExportRecordIds.length]);

  const renderBody = () => {
    switch (state.step) {
      case 'home':
        return (
          <YStack gap="$4">
            <XStack alignItems="center" justifyContent="space-between">
              <SizableText size="$bodyMd" color="$textSubdued">
                {state.loadingStatus && !state.status
                  ? '...'
                  : copy.usedQuota(usedCount, maxCount)}
              </SizableText>
              {state.loadingStatus ? <Spinner size="small" /> : null}
            </XStack>

            <ListItemGroup withSeparator>
              <ListItem
                title={copy.importAccounts}
                titleProps={{ size: LIST_ITEM_TITLE_SIZE, color: '$text' }}
                drillIn
                onPress={actions.startImportFlow}
                testID={DeviceManagementTestIDs.authenticatorImportEntry}
              />
              <ListItem
                title={copy.exportAccounts}
                titleProps={{ size: LIST_ITEM_TITLE_SIZE, color: '$text' }}
                drillIn
                onPress={actions.startExportFlow}
                testID={DeviceManagementTestIDs.authenticatorExportEntry}
              />
              <ListItem
                title={copy.syncTime}
                subtitle={
                  state.deviceTime && !state.deviceTime.hasSynced
                    ? copy.syncTimeNotSyncedSubtitle
                    : copy.syncTimeSubtitle
                }
                titleProps={{ size: LIST_ITEM_TITLE_SIZE, color: '$text' }}
                drillIn
                onPress={actions.startManualSyncTime}
                testID={DeviceManagementTestIDs.authenticatorSyncTimeEntry}
              />
            </ListItemGroup>
          </YStack>
        );

      case 'import_full':
        return (
          <Empty
            icon="InfoCircleOutline"
            title={copy.accountFullTitle}
            description={`${copy.accountFullDesc(deviceName, maxCount)}\n\n${copy.usedQuota(usedCount, maxCount)}`}
            flex={1}
          />
        );

      case 'import_scan': {
        const scanErr = copy.scanErrorText(state.scanErrorCode);
        return (
          <YStack gap="$4">
            <Stack
              height={320}
              borderRadius="$4"
              overflow="hidden"
              backgroundColor="$bgBackdrop"
            >
              <ScanQrCode
                handleBarCodeScanned={actions.handleScannedQr}
                disableNavigationGuard
              />
            </Stack>
            <SizableText size="$bodyMd" color="$textSubdued" textAlign="center">
              {copy.scanHint}
            </SizableText>
            {scanErr ? (
              <SizableText
                size="$bodyMd"
                color="$textCaution"
                textAlign="center"
              >
                {scanErr}
              </SizableText>
            ) : null}
          </YStack>
        );
      }

      case 'import_insufficient': {
        const info = state.importInsufficient;
        return (
          <Empty
            icon="InfoCircleOutline"
            title={copy.insufficientTitle}
            description={`${copy.insufficientDesc(
              info?.requestedCount ?? 0,
              info?.remainingCount ?? 0,
              deviceName,
            )}\n\n${copy.usedQuota(
              info?.usedCount ?? usedCount,
              info?.maxCount ?? maxCount,
            )}`}
            flex={1}
          />
        );
      }

      case 'import_review':
        return (
          <YStack gap="$4">
            <YStack gap="$1">
              <SizableText size="$bodyMd" color="$textSubdued">
                {copy.usedQuota(usedCount, maxCount)}
              </SizableText>
              <SizableText size="$bodySm" color="$textSubdued">
                {copy.reviewSummary(
                  state.importSourceLabel,
                  state.importAccounts.length,
                )}
              </SizableText>
            </YStack>
            <ListItemGroup withSeparator>
              {state.importAccounts.map((item) => (
                <ListItem
                  key={item.batchEntryIndex}
                  title={item.issuer || item.account}
                  subtitle={item.account || undefined}
                  titleProps={{ size: LIST_ITEM_TITLE_SIZE, color: '$text' }}
                />
              ))}
            </ListItemGroup>
          </YStack>
        );

      case 'import_confirm':
      case 'export_confirm':
      case 'sync_time_confirm': {
        const isTimeSync = state.step === 'sync_time_confirm';
        let desc = copy.importConfirmDesc;
        if (state.step === 'export_confirm') {
          desc = copy.exportConfirmDesc;
        } else if (isTimeSync) {
          desc = copy.syncTimeConfirmDesc(deviceName);
        }
        return (
          <YStack
            flex={1}
            alignItems="center"
            justifyContent="center"
            py="$10"
            gap="$3"
          >
            <Spinner size="large" />
            <SizableText size="$headingLg" textAlign="center" mt="$2">
              {isTimeSync
                ? copy.syncTimeInProgressTitle
                : copy.confirmOnDeviceTitle(deviceName)}
            </SizableText>
            <SizableText size="$bodyMd" color="$textSubdued" textAlign="center">
              {desc}
            </SizableText>
          </YStack>
        );
      }

      case 'import_success': {
        const quotaText = copy.usedQuota(
          state.importResult?.usedCount ?? usedCount,
          state.importResult?.maxCount ?? maxCount,
        );
        const descText = state.importResult?.nextUnknown
          ? `${quotaText}\n\n${copy.importedPartialNotice}`
          : quotaText;
        return (
          <Empty
            icon="CheckRadioSolid"
            iconProps={{ color: '$iconSuccess' }}
            title={copy.importedSuccessTitle(
              state.importResult?.importedCount ?? 0,
            )}
            description={descText}
            flex={1}
          />
        );
      }

      case 'export_select':
        return (
          <YStack gap="$3">
            {state.exportRemainingSec !== null ? (
              <SizableText size="$bodySm" color="$textSubdued">
                {copy.exportSessionCountdown(state.exportRemainingSec)}
              </SizableText>
            ) : null}

            {state.exportAccounts.length === 0 ? (
              <Empty description={copy.exportEmptyList} py="$10" />
            ) : (
              <ListItemGroup withSeparator>
                <XStack
                  px="$4"
                  py="$3"
                  alignItems="center"
                  justifyContent="space-between"
                  onPress={actions.toggleSelectAllExportAccounts}
                >
                  <SizableText size={LIST_ITEM_TITLE_SIZE} color="$text">
                    {copy.selectAll}
                  </SizableText>
                  <Checkbox
                    value={selectAllCheckedState}
                    onChange={actions.toggleSelectAllExportAccounts}
                    shouldStopPropagation
                    testID="device-mgmt-authenticator-export-select-all"
                  />
                </XStack>
                {state.exportAccounts.map((item) => {
                  const checked = state.selectedExportRecordIds.includes(
                    item.recordId,
                  );
                  return (
                    <XStack
                      key={item.recordId}
                      px="$4"
                      py="$3"
                      alignItems="center"
                      justifyContent="space-between"
                      onPress={() => actions.toggleExportAccount(item.recordId)}
                    >
                      <YStack flex={1} pr="$3">
                        <SizableText size={LIST_ITEM_TITLE_SIZE} color="$text">
                          {item.issuer || item.account}
                        </SizableText>
                        {item.account ? (
                          <SizableText size="$bodyMd" color="$textSubdued">
                            {item.account}
                          </SizableText>
                        ) : null}
                      </YStack>
                      <Checkbox
                        value={checked}
                        onChange={() =>
                          actions.toggleExportAccount(item.recordId)
                        }
                        shouldStopPropagation
                        testID={`device-mgmt-authenticator-export-item-${item.recordId}`}
                      />
                    </XStack>
                  );
                })}
              </ListItemGroup>
            )}

            {state.exportQrBudget.exceedsLimit ||
            state.exportValidationError === 'oversized' ? (
              <SizableText size="$bodySm" color="$textCritical">
                {copy.exportExceedsQrLimit}
              </SizableText>
            ) : null}

            {state.exportValidationError === 'unsupported_period' ? (
              <SizableText size="$bodySm" color="$textCritical">
                {copy.exportUnsupportedPeriod}
              </SizableText>
            ) : null}
          </YStack>
        );

      case 'export_generating':
        return (
          <YStack
            flex={1}
            alignItems="center"
            justifyContent="center"
            py="$10"
            gap="$3"
          >
            <Spinner size="large" />
            <SizableText size="$bodyMd" color="$textSubdued">
              {copy.generatingQr}
            </SizableText>
          </YStack>
        );

      case 'export_qr':
        return (
          <YStack alignItems="center" justifyContent="center" py="$6" gap="$4">
            {state.exportQrUri ? (
              <Stack p="$4" borderRadius="$4" backgroundColor="$bgAppLight">
                <QRCode value={state.exportQrUri} size={220} ecl="L" />
              </Stack>
            ) : null}
            <SizableText size="$bodyMd" textAlign="center">
              {copy.exportQrScanHint}
            </SizableText>
            <SizableText size="$bodySm" color="$textSubdued" textAlign="center">
              {copy.exportQrSecurityHint}
            </SizableText>
            {state.exportRemainingSec !== null ? (
              <SizableText size="$bodySm" color="$textSubdued">
                {copy.exportSessionCountdown(state.exportRemainingSec)}
              </SizableText>
            ) : null}
          </YStack>
        );

      case 'sync_time_success':
        return (
          <Empty
            icon="CheckRadioSolid"
            iconProps={{ color: '$iconSuccess' }}
            title={copy.syncTimeSuccessTitle}
            description={copy.syncTimeSuccessDesc}
            flex={1}
          />
        );

      case 'error':
      default: {
        const errCopy = copy.errorCopy(state.errorInfo);
        return (
          <Empty
            icon="ErrorOutline"
            iconProps={{ color: '$iconCritical' }}
            title={errCopy.title}
            description={errCopy.desc}
            flex={1}
          />
        );
      }
    }
  };

  const renderFooter = () => {
    let footerContent: ReactNode = null;

    switch (state.step) {
      case 'import_full':
        footerContent = (
          <Button
            variant="primary"
            size="large"
            onPress={actions.returnHome}
            testID="device-mgmt-authenticator-full-done-btn"
          >
            {copy.done}
          </Button>
        );
        break;
      case 'import_insufficient':
        footerContent = (
          <Button
            variant="primary"
            size="large"
            onPress={actions.retryScan}
            testID="device-mgmt-authenticator-rescan-btn"
          >
            {copy.rescan}
          </Button>
        );
        break;
      case 'import_review':
        footerContent = (
          <Button
            variant="primary"
            size="large"
            onPress={actions.confirmImportToDevice}
            testID={DeviceManagementTestIDs.authenticatorImportSubmitBtn}
          >
            {copy.importAction}
          </Button>
        );
        break;
      case 'import_confirm':
      case 'export_confirm':
      case 'sync_time_confirm':
        footerContent = (
          <Button
            variant="secondary"
            size="large"
            onPress={actions.cancelPendingDeviceOperation}
            testID="device-mgmt-authenticator-cancel-confirm-btn"
          >
            {copy.cancel}
          </Button>
        );
        break;
      case 'import_success':
        footerContent = (
          <Button
            variant="primary"
            size="large"
            onPress={actions.returnHome}
            testID="device-mgmt-authenticator-import-done-btn"
          >
            {copy.done}
          </Button>
        );
        break;
      case 'export_select':
        footerContent = (
          <Button
            variant="primary"
            size="large"
            disabled={
              state.selectedExportRecordIds.length === 0 ||
              state.exportQrBudget.exceedsLimit
            }
            onPress={actions.generateExportQr}
            testID={DeviceManagementTestIDs.authenticatorExportGenerateBtn}
          >
            {copy.generateQr}
          </Button>
        );
        break;
      case 'export_qr':
        footerContent = (
          <Button
            variant="primary"
            size="large"
            onPress={actions.returnHome}
            testID="device-mgmt-authenticator-export-done-btn"
          >
            {copy.done}
          </Button>
        );
        break;
      case 'sync_time_success':
        footerContent = (
          <Button
            variant="primary"
            size="large"
            onPress={actions.returnHome}
            testID="device-mgmt-authenticator-sync-done-btn"
          >
            {copy.done}
          </Button>
        );
        break;
      case 'error':
        footerContent = (
          <YStack gap="$3">
            <Button
              variant="primary"
              size="large"
              onPress={handleRetryFromError}
              testID="device-mgmt-authenticator-error-retry-btn"
            >
              {copy.retry}
            </Button>
            <Button
              variant="secondary"
              size="large"
              onPress={actions.returnHome}
              testID="device-mgmt-authenticator-error-back-btn"
            >
              {copy.back}
            </Button>
          </YStack>
        );
        break;
      default:
        return null;
    }

    return (
      <Page.Footer>
        <Divider />
        <YStack
          w="100%"
          maxWidth={AUTHENTICATOR_CONTENT_MAX_WIDTH}
          alignSelf="center"
          px="$5"
          py="$4"
        >
          {footerContent}
        </YStack>
      </Page.Footer>
    );
  };

  const shouldProtectCapture =
    state.step === 'import_scan' || state.step === 'export_qr';

  return (
    <Page scrollEnabled>
      {shouldProtectCapture ? <SensitiveQrCaptureGuard /> : null}
      <DeviceCommonHeader title={copy.headerTitle(state.step)} />
      <Page.Body>
        <YStack
          flex={1}
          w="100%"
          maxWidth={AUTHENTICATOR_CONTENT_MAX_WIDTH}
          alignSelf="center"
          px="$5"
          py="$4"
        >
          {renderBody()}
        </YStack>
      </Page.Body>
      {renderFooter()}
    </Page>
  );
}

export function DeviceAuthenticatorModal() {
  return (
    <AccountSelectorProviderMirror
      config={{ sceneName: EAccountSelectorSceneName.home }}
      enabledNum={[0]}
    >
      <DeviceAuthenticatorModalContent />
    </AccountSelectorProviderMirror>
  );
}

export default DeviceAuthenticatorModal;
