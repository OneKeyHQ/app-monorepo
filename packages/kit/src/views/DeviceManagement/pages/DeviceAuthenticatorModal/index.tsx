import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { useNavigation as useNativeNavigation } from '@react-navigation/native';
import { useIntl } from 'react-intl';
import { BackHandler } from 'react-native';

import type { IKeyOfIcons } from '@onekeyhq/components';
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  Divider,
  Empty,
  Icon,
  IconButton,
  Page,
  QRCode,
  SizableText,
  Skeleton,
  Spinner,
  Stack,
  Toast,
  XStack,
  YStack,
  useMedia,
  useSafeAreaInsets,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import { useAppRoute } from '@onekeyhq/kit/src/hooks/useAppRoute';
import {
  CARD_SURFACE_BG,
  CARD_SURFACE_RADIUS,
  useCardEdgeProps,
} from '@onekeyhq/kit/src/hooks/useCardSurface';
import useRecoveryPhraseProtected from '@onekeyhq/kit/src/hooks/useRecoveryPhraseProtected';
import { ScanQrCode } from '@onekeyhq/kit/src/views/ScanQrCode/components';
import * as scanFromUrlModule from '@onekeyhq/kit/src/views/ScanQrCode/utils/scanFromURLAsync';
import { useHardwareUiStateAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/hardware';
import { useAppIsLockedAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock';
import type { ITotpHardwareErrorInfo } from '@onekeyhq/shared/src/hardware/totpErrors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import PhotoLibrary from '@onekeyhq/shared/src/modules3rdParty/photo-library';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type {
  EModalDeviceManagementRoutes,
  ETabDeviceManagementRoutes,
  IModalDeviceManagementParamList,
  ITabDeviceManagementParamList,
} from '@onekeyhq/shared/src/routes';
import { getHardwareDeviceColor } from '@onekeyhq/shared/src/utils/hardwareDeviceColors';
import {
  TOTP_DEFAULT_MAX_ACCOUNTS,
  TOTP_DEFAULT_PERIOD,
} from '@onekeyhq/shared/src/utils/totpMigrationUtils';
import type {
  ITotpAlgorithm,
  ITotpDigits,
  ITotpQrParseErrorCode,
} from '@onekeyhq/shared/src/utils/totpMigrationUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import { EHardwareUiStateAction } from '@onekeyhq/shared/types/hardwareUi';

import { DeviceManagementTestIDs } from '../../testIDs';
import { DeviceCommonHeader } from '../DeviceCommonHeader';
import { ListItemGroup } from '../ListItemGroup';
import {
  LIST_ITEM_GROUP_ITEM_PROPS,
  LIST_ITEM_TITLE_SIZE,
  getDevicePageEndPadding,
} from '../listItemGroupLayout';

import {
  AuthenticatorDeviceHero,
  AuthenticatorStageCard,
} from './AuthenticatorDeviceHero';
import { useAuthenticatorSession } from './useAuthenticatorSession';

import type {
  IAuthenticatorHardwareClient,
  IAuthenticatorStep,
} from './useAuthenticatorSession';

// Match DeviceDetailsFrame single-column geometry across Desktop, Web, and Mobile.
const AUTHENTICATOR_COLUMN_WIDTH = 640 + 12 * 2;

const HERO_STAGE_STEPS = new Set<IAuthenticatorStep>([
  'import_checking',
  'import_full',
  'import_insufficient',
  'import_confirm',
  'export_confirm',
  'export_expired',
  'sync_time_confirm',
  'import_success',
  'export_generating',
  'sync_time_success',
  'error',
]);

const ALERT_ICON_INFO: IKeyOfIcons = 'InfoCircleOutline';
const ALERT_ICON_ERROR: IKeyOfIcons = 'ErrorOutline';
const ALERT_ICON_LOCK: IKeyOfIcons = 'LockOutline';

/**
 * Reusable bordered card matching OneKey's ListItemGroup surface across light/dark themes.
 */
function AuthenticatorCard({
  children,
  p = '$4',
  gap = '$3',
  flex,
  minWidth,
}: {
  children: ReactNode;
  p?: '$4' | '$5' | '$6';
  gap?: '$2' | '$2.5' | '$3' | '$4' | '$5';
  flex?: number;
  minWidth?: number;
}) {
  const cardEdgeProps = useCardEdgeProps();
  return (
    <YStack
      flex={flex}
      minWidth={minWidth}
      borderRadius={CARD_SURFACE_RADIUS}
      {...cardEdgeProps}
    >
      <YStack
        flex={flex}
        bg={CARD_SURFACE_BG}
        borderRadius={CARD_SURFACE_RADIUS}
        overflow="hidden"
        p={p}
        gap={gap}
        justifyContent="space-between"
      >
        {children}
      </YStack>
    </YStack>
  );
}

/**
 * Clean monochrome letter badge for TOTP issuer/account rows.
 */
function AccountMonogram({ label }: { label: string }) {
  const trimmed = label.trim();
  const initial = trimmed ? trimmed[0].toUpperCase() : '#';
  return (
    <Stack
      w={36}
      h={36}
      borderRadius="$full"
      bg="$bgStrong"
      alignItems="center"
      justifyContent="center"
      flexShrink={0}
    >
      <SizableText size="$bodyMdMedium" color="$text">
        {initial}
      </SizableText>
    </Stack>
  );
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatLastCheckedTime(timestampMs: number, isZh: boolean): string {
  const date = new Date(timestampMs);
  const now = new Date();
  const timeText = `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
  const isSameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (isSameDay) {
    return isZh ? `今天 ${timeText}` : `Today ${timeText}`;
  }
  const monthDay = `${pad2(date.getMonth() + 1)}/${pad2(date.getDate())}`;
  if (date.getFullYear() === now.getFullYear()) {
    return `${monthDay} ${timeText}`;
  }
  return `${date.getFullYear()}/${monthDay} ${timeText}`;
}

/**
 * Equal-weight icon guidance row for on-device confirmation instructions.
 * Avoids implying live sub-step tracking when Protocol V2 firmware runs confirm + PIN
 * inside a single blocking RPC without intermediate host UI events.
 */
function ConfirmGuidanceRow({
  icon,
  text,
}: {
  icon: IKeyOfIcons;
  text: string;
}) {
  return (
    <XStack alignItems="center" gap="$2.5">
      <Stack
        w={24}
        h={24}
        borderRadius="$2"
        bg="$bgStrong"
        alignItems="center"
        justifyContent="center"
        flexShrink={0}
      >
        <Icon name={icon} size="$3.5" color="$iconSubdued" />
      </Stack>
      <SizableText size="$bodySm" color="$textSubdued" flex={1}>
        {text}
      </SizableText>
    </XStack>
  );
}

function formatNonDefaultTotpMeta({
  algorithm,
  digits,
  period,
  isZh,
}: {
  algorithm: ITotpAlgorithm;
  digits: ITotpDigits;
  period: number;
  isZh: boolean;
}): string | null {
  const parts: string[] = [];
  if (algorithm !== 'SHA1') parts.push(algorithm);
  if (digits !== 6) parts.push(isZh ? `${digits}位` : `${digits}d`);
  if (period !== TOTP_DEFAULT_PERIOD) parts.push(`${period}s`);
  return parts.length > 0 ? parts.join(' · ') : null;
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
            case 'import_checking':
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
            case 'export_expired':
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
          case 'import_checking':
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
          case 'export_expired':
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
      storedAccountsLabel: isZh ? '已保存账户' : 'Stored Accounts',
      usedQuota: (used: number, max: number) =>
        isZh ? `已用 ${used} / ${max}` : `Used ${used} / ${max}`,
      remainingSlots: (remaining: number) =>
        isZh ? `剩 ${remaining} 空位` : `${remaining} left`,
      fullBadge: isZh ? '已满' : 'Full',
      statusNotSyncedHint: isZh ? '尚未核对容量' : 'Not checked yet',
      syncStatusAction: isZh ? '同步' : 'Sync',
      statusLockedHint: isZh ? '设备已锁定' : 'Device locked',
      unlockToCheck: isZh ? '解锁查看' : 'Unlock',
      statusUnavailableHint: isZh ? '暂未读取到容量' : 'Capacity unavailable',
      lastCheckedCompact: (ts: number) =>
        isZh
          ? `上次核对 · ${formatLastCheckedTime(ts, true)}`
          : `Checked · ${formatLastCheckedTime(ts, false)}`,
      homeSnapshotFootnote: isZh
        ? '以上状态为上次与设备核对的记录；设备端增删账户或断电重启后，请点击刷新或同步。'
        : 'Statuses reflect the last device check. Refresh or sync after offline changes or device restart.',
      clockPendingLabel: isZh ? '待核对' : 'Unchecked',
      clockPendingHint: isZh
        ? '验证码异常时同步 UTC 时间'
        : 'Sync UTC time if codes fail',
      clockUnsyncedHint: isZh
        ? '设备断电重启后需重新校时'
        : 'Re-sync needed after cold boot',
      clockSyncedHint: isZh
        ? '若设备曾重启或验证码异常请同步'
        : 'Re-sync if device restarted offline',
      syncActionShort: isZh ? '同步' : 'Sync',
      migrationGroupTitle: isZh ? '账户迁移' : 'Account Migration',
      clockGroupTitle: isZh ? '设备时钟' : 'Device Clock',
      importAccounts: isZh ? '导入账户' : 'Import Accounts',
      importAccountsSubtitle: isZh
        ? '扫描或选择迁移二维码，将 2FA 账户写入设备'
        : 'Scan or pick a migration QR code to save 2FA accounts',
      exportAccounts: isZh ? '导出账户' : 'Export Accounts',
      exportAccountsSubtitle: isZh
        ? '授权后选择账户生成迁移二维码'
        : 'Authorize on device and generate a migration QR code',
      syncTime: isZh ? '同步时间' : 'Sync Time',
      syncTimeSubtitle: isZh
        ? '若验证码持续无效，可将当前 UTC 时间校对到设备'
        : 'Sync current UTC time to device if valid codes are rejected',
      syncTimeNotSyncedTitle: isZh
        ? '上次核对时设备尚未校时'
        : 'Clock Unsynced at Last Check',
      syncTimeNotSyncedSubtitle: isZh
        ? '设备断电重启后尚未校时，请先同步时间以确保验证码准确。'
        : 'Clock had not been synced since cold boot. Sync now for accurate codes.',
      syncNowAction: isZh ? '立即同步' : 'Sync Now',
      clockSyncedBadge: isZh ? '上次已校时' : 'Last Synced',
      clockUnsyncedBadge: isZh ? '上次未校时' : 'Unsynced',
      checkingDeviceTitle: (deviceName: string) =>
        isZh ? `正在连接 ${deviceName}` : `Connecting to ${deviceName}`,
      checkingDevicePill: isZh ? '等待设备响应' : 'Waiting for device',
      checkingDeviceDesc: isZh
        ? '正在检查设备剩余容量。如设备处于锁屏状态，请在设备上输入主 PIN 解锁。'
        : 'Checking available account capacity. If locked, enter your main PIN on the device.',
      accountFullTitle: isZh ? '账户已满' : 'Account Limit Reached',
      accountFullDesc: (deviceName: string, max: number) =>
        isZh
          ? `此设备已保存 ${max} 个账户。请先在 ${deviceName} 腾出空间，再导入新账户。`
          : `This device already stores ${max} accounts. Remove some accounts on ${deviceName} and try again.`,
      insufficientTitle: isZh ? '剩余空间不足' : 'Not Enough Space',
      insufficientDesc: (
        requested: number,
        remaining: number,
        deviceName: string,
      ) =>
        isZh
          ? `本次二维码包含 ${requested} 个账户，设备仅剩 ${remaining} 个空位，本次未导入任何账户。请减少导出数量后重试，或先在 ${deviceName} 腾出空间。`
          : `This QR contains ${requested} accounts, with only ${remaining} slots left. No accounts were imported. Export fewer accounts or free up space on ${deviceName}.`,
      scanHint: isZh
        ? '对准另一台设备上的迁移二维码（支持分片多码连续扫描），或从相册/本地文件导入二维码图片。'
        : 'Point camera at a migration QR code (supports multi-QR batches), or choose a QR image.',
      pickQrImage: isZh ? '从图片导入二维码' : 'Choose QR Image',
      pickingQrImage: isZh ? '正在识别图片...' : 'Reading QR Image...',
      scanSecurityFootnote: isZh
        ? '支持 Google 验证器单码/多码迁移与标准 otpauth:// 二维码。密钥仅在内存中处理，不会保存或上传。'
        : 'Supports single and multi-QR Google Authenticator migration and otpauth:// codes. Secrets stay in memory only.',
      multiQrProgressTitle: (
        scanned: number,
        total: number,
        accounts: number,
      ) =>
        isZh
          ? `多码迁移进度：已扫描 ${scanned} / ${total} 张（共 ${accounts} 个账户）`
          : `Multi-QR Progress: ${scanned} / ${total} scanned (${accounts} accounts)`,
      multiQrShardLabel: (index1Based: number) =>
        isZh ? `第 ${index1Based} 张` : `QR ${index1Based}`,
      multiQrNextHint: isZh
        ? '请继续扫描或选择下一张迁移二维码。'
        : 'Scan or choose the next migration QR code to continue.',
      multiQrDuplicateHint: (index1Based: number) =>
        isZh
          ? `第 ${index1Based} 张二维码已扫描，请切换到下一张继续。`
          : `QR ${index1Based} was already scanned. Switch to the next QR code.`,
      multiQrBatchResetHint: isZh
        ? '检测到新的迁移批次，已自动切换为当前批次。'
        : 'Detected a different migration batch and started fresh.',
      resetMultiQrBatch: isZh ? '重新开始' : 'Reset',
      scanErrorText: (code: ITotpQrParseErrorCode | null) => {
        if (!code) return null;
        if (isZh) {
          switch (code) {
            case 'unsupported_entry':
              return '二维码包含不支持的条目或参数（仅支持标准 TOTP），本次未导入，请重新扫描。';
            case 'empty_accounts':
              return '二维码中未包含可导入的账户，请重新扫描。';
            default:
              return '无法识别该二维码，请确认是有效的身份验证器二维码后重试。';
          }
        }
        switch (code) {
          case 'unsupported_entry':
            return 'Contains unsupported entries or parameters (TOTP only). Nothing was imported; please rescan.';
          case 'empty_accounts':
            return 'No accounts found in this QR code. Please rescan.';
          default:
            return 'Unrecognized QR code. Please scan a valid Authenticator QR code.';
        }
      },
      reviewSourceLabel: isZh ? '来源' : 'Source',
      reviewCountLabel: isZh ? '待导入数量' : 'Accounts',
      reviewQuotaAfterLabel: isZh ? '导入后容量' : 'Capacity After',
      reviewCountValue: (count: number) =>
        isZh
          ? `${count} 个账户`
          : `${count} ${count === 1 ? 'account' : 'accounts'}`,
      importSubmitLabel: (count: number) =>
        isZh ? `导入 ${count} 个账户` : `Import ${count}`,
      confirmOnDeviceTitle: (deviceName: string) =>
        isZh ? `请在 ${deviceName} 上确认` : `Confirm on ${deviceName}`,
      enterPinOnDeviceTitle: (deviceName: string) =>
        isZh
          ? `请在 ${deviceName} 上输入主 PIN`
          : `Enter Main PIN on ${deviceName}`,
      enterPinOnDevicePill: isZh ? '等待输入主 PIN' : 'Waiting for main PIN',
      enterPinOnDeviceDesc: isZh
        ? '请在设备屏幕上输入主 PIN 完成解锁与授权验证。'
        : 'Enter your main PIN on the device screen to unlock and authorize.',
      confirmOnDevicePill: isZh
        ? '请在设备屏幕上操作'
        : 'Action required on device',
      syncTimePill: isZh ? '正在校准设备 UTC 时钟' : 'Syncing device UTC clock',
      importConfirmDesc: isZh
        ? '请在设备屏幕上核对信息并完成主 PIN 验证，验证通过后账户将写入设备。'
        : 'Review the request on your device and verify your main PIN to save these accounts.',
      exportConfirmDesc: isZh
        ? '请在设备屏幕上允许导出并输入主 PIN，验证通过后可选择要导出的账户。'
        : 'Approve export and enter your main PIN on the device to choose accounts to export.',
      confirmStep1Import: isZh
        ? '在设备上核对导入账户数量并点击确认'
        : 'Review account count and confirm on device',
      confirmStep1Export: isZh
        ? '在设备上允许身份验证器导出授权'
        : 'Approve Authenticator export on device',
      confirmStep2Pin: isZh
        ? '在设备上输入主 PIN 完成安全验证'
        : 'Enter your main PIN on device to authorize',
      syncTimeInProgressTitle: isZh ? '正在同步时间' : 'Syncing Time',
      syncTimeConfirmDesc: (deviceName: string) =>
        isZh
          ? `正在将当前 UTC 时间写入 ${deviceName}，请保持设备连接。`
          : `Writing current UTC time to ${deviceName}. Keep your device connected.`,
      importedSuccessTitle: (count: number) =>
        isZh ? `已导入 ${count} 个账户` : `Imported ${count} Accounts`,
      importedPartialNotice: isZh
        ? '写入过程中设备反馈部分结果不确定，请在设备上核对已保存的账户列表。'
        : 'Some entries returned an uncertain write status. Please check the saved account list on your device.',
      syncTimeSuccessTitle: isZh ? '时间已同步' : 'Time Synced',
      syncTimeSuccessDesc: isZh
        ? '设备时钟已更新，可返回身份验证器查看最新验证码。'
        : 'Your device clock has been updated for accurate verification codes.',
      exportEmptyTitle: isZh ? '暂无可导出账户' : 'No Accounts to Export',
      exportEmptyList: isZh
        ? '此设备上尚未保存任何身份验证器账户。'
        : 'No Authenticator accounts found on this device.',
      exportSelectedCount: (selected: number, total: number) =>
        isZh
          ? `已选 ${selected} / ${total}`
          : `${selected} of ${total} selected`,
      exportQrCountLabel: (count: number) =>
        isZh
          ? `将生成 ${count} 张迁移二维码`
          : `Will generate ${count} ${count === 1 ? 'QR code' : 'QR codes'}`,
      exportQrPageBadge: (current1Based: number, total: number) =>
        isZh
          ? `第 ${current1Based} / ${total} 张`
          : `QR ${current1Based} of ${total}`,
      prevQr: isZh ? '上一张' : 'Previous',
      nextQr: isZh ? '下一张' : 'Next',
      exportUnsupportedPeriod: isZh
        ? 'Google 验证器迁移二维码仅支持 30 秒周期账户，请取消勾选非 30 秒周期账户。'
        : 'Google Authenticator migration QR only supports 30-second TOTP accounts. Deselect accounts with custom periods.',
      exportSessionCountdownBadge: (sec: number) =>
        isZh ? `${sec}s 后过期` : `Expires in ${sec}s`,
      generateQr: (count: number) => {
        if (count > 0) {
          return isZh ? `生成二维码 (${count})` : `Generate QR (${count})`;
        }
        return isZh ? '生成二维码' : 'Generate QR Code';
      },
      generatingQr: isZh ? '正在生成迁移二维码...' : 'Preparing QR Code...',
      exportQrSelectedSummary: (count: number) =>
        isZh
          ? `包含 ${count} 个验证器账户`
          : `Contains ${count} ${count === 1 ? 'account' : 'accounts'}`,
      exportQrScanHint: (qrCount: number) => {
        if (qrCount > 1) {
          return isZh
            ? `请依次扫描全部 ${qrCount} 张二维码以完成完整迁移。`
            : `Scan all ${qrCount} QR codes in sequence to complete migration.`;
        }
        return isZh
          ? '使用另一台设备上的身份验证器扫描此二维码。'
          : 'Scan this QR code with an authenticator app on another device.';
      },
      exportQrSecurityHint: isZh
        ? '导出不会删除设备上的原账户。切换应用、锁屏或离开本页后，二维码将自动清除。'
        : 'Exporting does not remove accounts from this device. Switching apps, locking, or leaving clears it automatically.',
      captureProtectionActivating: isZh
        ? '正在启用防截屏保护...'
        : 'Enabling screen-capture protection...',
      captureProtectionFailed: isZh
        ? '无法启用防截屏保护，为保障密钥安全已暂停显示二维码与扫码界面。请返回重试。'
        : 'Screen-capture protection could not be activated. Credential QR display and scanning are paused for your security.',
      captureProtectionWebWarning: isZh
        ? '当前平台无法阻止系统截屏或录屏，请确保周围环境安全后再操作。'
        : 'This platform cannot block OS screenshots or screen recording. Make sure your surroundings are private.',
      exportExpiredTimeoutTitle: isZh
        ? '导出授权已超时'
        : 'Export Session Timed Out',
      exportExpiredTimeoutDesc: isZh
        ? '出于安全考虑，导出授权超过 2 分钟已自动失效并清除临时密钥与二维码。设备上的账户不受影响，如需继续请重新导出。'
        : 'For your security, the export session expired after 2 minutes and all temporary secrets were cleared. Your device accounts are unaffected.',
      exportExpiredBackgroundTitle: isZh
        ? '导出会话已自动清除'
        : 'Export Session Cleared',
      exportExpiredBackgroundDesc: isZh
        ? '检测到应用切换至后台或锁屏，出于安全考虑已立即清除临时密钥与二维码。如需继续请重新在设备上授权导出。'
        : 'Temporary secrets and QR codes were cleared automatically when the app moved to the background. Re-authorize on your device to continue.',
      reExportAction: isZh ? '重新导出' : 'Export Again',
      exitToHome: isZh ? '退出' : 'Exit',
      adjustSelection: isZh ? '调整选择' : 'Change Selection',
      rescan: isZh ? '重新扫码' : 'Scan Again',
      errorCopy: (info: ITotpHardwareErrorInfo | null) => {
        if (!info) {
          return {
            title: isZh ? '无法完成操作' : 'Unable to Complete Action',
            desc: isZh
              ? '请确认设备已正常连接并保持解锁状态，然后重试。'
              : 'Make sure your device is connected and unlocked, then try again.',
          };
        }
        if (isZh) {
          switch (info.kind) {
            case 'device_locked':
              return {
                title: '设备已锁定',
                desc: '请先在设备上输入主 PIN 解锁，再重试操作。',
              };
            case 'timeout':
              return {
                title: '设备响应超时',
                desc: '等待设备确认或通讯响应超时，临时数据已自动清除，请重试。',
              };
            case 'main_pin_required':
              return {
                title: '需要验证主 PIN',
                desc: '隐藏钱包 PIN 仅支持查看验证码，导入与导出需要在设备上验证主 PIN。',
              };
            case 'pin_invalid':
              return {
                title: '主 PIN 验证失败',
                desc: 'PIN 码不正确，请重试并在设备上输入正确的主 PIN。',
              };
            case 'session_expired':
              return {
                title: '导出授权已过期',
                desc: '出于安全考虑，导出会话已过期并清除临时数据，请重新在设备上授权。',
              };
            case 'disconnected':
              return {
                title: '设备未连接',
                desc: '请确认设备已通过 USB 或蓝牙正常连接且未被其他程序占用，然后重试。',
              };
            case 'busy':
              return {
                title: '设备正忙',
                desc: '设备正在执行其他操作，请先在设备上完成或取消后再试。',
              };
            case 'not_initialized':
              return {
                title: '设备尚未初始化',
                desc: '请先在设备上完成钱包创建或恢复，再使用身份验证器。',
              };
            case 'unsupported':
              return {
                title: '当前固件暂不支持',
                desc: '请将设备固件与安全芯片更新至支持身份验证器迁移的版本后再试。',
              };
            case 'invalid_data':
              return {
                title: '账户数据无效',
                desc: '部分账户名称或密钥格式不符合设备要求，请核对后重新扫描。',
              };
            case 'se_error':
              return {
                title: '硬件安全芯片处理失败',
                desc: '设备安全芯片未能完成本次读写。若导入包含重复账户或存储受限，请核对后重试。',
              };
            default:
              return {
                title: '无法完成操作',
                desc: '请确认设备已正常连接并保持解锁状态，然后重试。',
              };
          }
        }
        switch (info.kind) {
          case 'device_locked':
            return {
              title: 'Device Locked',
              desc: 'Unlock your device with your main PIN and try again.',
            };
          case 'timeout':
            return {
              title: 'Device Response Timed Out',
              desc: 'Timed out waiting for device confirmation or response. Transient data has been cleared; please try again.',
            };
          case 'main_pin_required':
            return {
              title: 'Main PIN Required',
              desc: 'Attach-to-PIN unlocks viewing only. Verify your main PIN on the device to import or export accounts.',
            };
          case 'pin_invalid':
            return {
              title: 'Incorrect Main PIN',
              desc: 'Please retry and enter your main PIN on the device.',
            };
          case 'session_expired':
            return {
              title: 'Export Session Expired',
              desc: 'For your security, the export session expired and sensitive data was cleared. Please re-authorize on device.',
            };
          case 'disconnected':
            return {
              title: 'Device Not Connected',
              desc: 'Make sure your device is connected via USB or Bluetooth and not in use by another app, then try again.',
            };
          case 'busy':
            return {
              title: 'Device Busy',
              desc: 'Finish or cancel the current action on your device and try again.',
            };
          case 'not_initialized':
            return {
              title: 'Device Not Initialized',
              desc: 'Complete wallet setup on the device before using Authenticator.',
            };
          case 'unsupported':
            return {
              title: 'Firmware Update Required',
              desc: 'Update your device firmware to a version that supports Authenticator migration.',
            };
          case 'invalid_data':
            return {
              title: 'Invalid Account Data',
              desc: 'One or more account labels or secret keys do not meet device requirements. Please rescan.',
            };
          case 'se_error':
            return {
              title: 'Secure Element Request Failed',
              desc: 'The device secure element could not complete this request. Check for duplicate accounts and try again.',
            };
          default:
            return {
              title: 'Unable to Complete Action',
              desc: 'Make sure your device is connected and unlocked, then try again.',
            };
        }
      },
    }),
    [intl, isZh],
  );
}

function DeviceAuthenticatorModalContent() {
  const intl = useIntl();
  const { gtMd, gtSm } = useMedia();
  const { bottom } = useSafeAreaInsets();
  const nativeNavigation = useNativeNavigation();
  const route = useAppRoute<
    IModalDeviceManagementParamList | ITabDeviceManagementParamList,
    | EModalDeviceManagementRoutes.DeviceAuthenticatorModal
    | ETabDeviceManagementRoutes.DeviceAuthenticator
  >();
  const {
    connectId = '',
    deviceName = 'OneKey Pro 2',
    deviceType = 'pro2',
    deviceColor: routeDeviceColor,
  } = (route.params as {
    walletId?: string;
    connectId?: string;
    deviceName?: string;
    deviceType?: string;
    deviceColor?: string;
  }) || {};
  const deviceColor =
    routeDeviceColor ||
    getHardwareDeviceColor({
      deviceType,
      serialNo: connectId,
    });
  const copy = useAuthenticatorCopy();

  const [pickingQrImage, setPickingQrImage] = useState(false);
  const pickingQrImageRef = useRef(false);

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

  const [isAppLocked] = useAppIsLockedAtom();

  const { state, actions } = useAuthenticatorSession({
    connectId,
    client: hardwareClient,
    isAppLocked,
  });

  const shouldProtectCapture =
    state.step === 'import_scan' ||
    state.step === 'import_review' ||
    state.step === 'export_select' ||
    state.step === 'export_qr';

  const captureProtection = useRecoveryPhraseProtected({
    dialogType: 'sensitiveInformation',
    enabled: shouldProtectCapture,
  });
  const captureStatus = captureProtection?.status ?? 'idle';
  const isCaptureActive = captureStatus === 'active';
  const isCaptureBlocked = shouldProtectCapture && captureStatus === 'failed';
  const isCaptureWebUnsupported =
    shouldProtectCapture && captureStatus === 'unsupported';
  // Fail-closed: on platforms supporting OS capture protection (macOS/Windows
  // Desktop, iOS, Android), hold the camera preview and QR plate until status
  // is explicitly 'active' (never render during 'idle' or 'pending').
  const isCapturePending =
    shouldProtectCapture &&
    !isCaptureActive &&
    !isCaptureBlocked &&
    !isCaptureWebUnsupported;

  const [hardwareUiState] = useHardwareUiStateAtom();
  const isDeviceRequestingPin =
    hardwareUiState?.action === EHardwareUiStateAction.EnterPinOnDevice ||
    hardwareUiState?.action === EHardwareUiStateAction.REQUEST_PIN ||
    hardwareUiState?.action === EHardwareUiStateAction.INVALID_PIN;

  // Intercept Desktop header `<`, Web browser back, iOS swipe-back, and Android back
  // while inside a sub-step so navigating back returns to the previous Authenticator step
  // instead of popping straight out to Device Details / Settings.
  useEffect(() => {
    const unsubscribe = nativeNavigation.addListener('beforeRemove', (e) => {
      if (state.step === 'home') {
        return;
      }
      const actionType = e.data.action.type;
      if (actionType !== 'GO_BACK' && actionType !== 'POP') {
        return;
      }
      e.preventDefault();
      actions.stepBack();
    });
    return unsubscribe;
  }, [actions, nativeNavigation, state.step]);

  // Intercept Android hardware back button while inside a sub-step.
  useEffect(() => {
    if (!platformEnv.isNativeAndroid || state.step === 'home') {
      return;
    }
    const sub = BackHandler.addEventListener('hardwareBackPress', () =>
      actions.stepBack(),
    );
    return () => {
      sub.remove();
    };
  }, [actions, state.step]);

  const handleStepBack = useCallback(() => {
    actions.stepBack();
  }, [actions]);

  const handlePickQrImage = useCallback(async () => {
    if (pickingQrImageRef.current) return;
    pickingQrImageRef.current = true;
    setPickingQrImage(true);
    actions.clearScanError();
    let pickedUri: string | null = null;
    try {
      const result = await PhotoLibrary.pickImage().catch(() => {
        Toast.error({
          title: intl.formatMessage({
            id: ETranslations.global_an_error_occurred,
          }),
        });
        return { canceled: true } as const;
      });
      if (result.canceled || !result.uri) return;
      pickedUri = result.uri;

      let qrText: string | null = null;
      try {
        if (typeof scanFromUrlModule.scanSymbolsFromURLAsync === 'function') {
          const decoded =
            await scanFromUrlModule.scanSymbolsFromURLAsync(pickedUri);
          qrText = decoded.symbols[0]?.text ?? null;
        } else {
          qrText = await scanFromUrlModule.scanFromURLAsync(pickedUri);
        }
      } catch {
        qrText = null;
      }

      if (!qrText) {
        Toast.error({
          title: intl.formatMessage({
            id: ETranslations.scan_no_recognizable_qr_code_found,
          }),
        });
        return;
      }

      await actions.handleScannedQr(qrText);
    } finally {
      if (pickedUri) {
        void PhotoLibrary.releasePickedImage(pickedUri).catch(() => {});
      }
      pickingQrImageRef.current = false;
      setPickingQrImage(false);
    }
  }, [actions, intl]);

  const usedCount = state.status?.usedCount ?? 0;
  const maxCount = state.status?.maxCount ?? TOTP_DEFAULT_MAX_ACCOUNTS;
  const remainingCount =
    state.status?.remainingCount ?? Math.max(0, maxCount - usedCount);
  const capacityRatio = maxCount > 0 ? Math.min(1, usedCount / maxCount) : 0;
  let capacityFillColor:
    | '$bgPrimary'
    | '$bgCautionStrong'
    | '$bgCriticalStrong' = '$bgPrimary';
  if (usedCount >= maxCount) {
    capacityFillColor = '$bgCriticalStrong';
  } else if (capacityRatio >= 0.85) {
    capacityFillColor = '$bgCautionStrong';
  }

  const isClockUnsynced = Boolean(
    state.deviceTime && !state.deviceTime.hasSynced,
  );

  const handleRetryFromError = useCallback(() => {
    if (state.lastAction === 'import') {
      if (state.importAccounts.length > 0) {
        void actions.confirmImportToDevice();
      } else {
        void actions.startImportFlow();
      }
    } else if (state.lastAction === 'export') {
      void actions.startExportFlow();
    } else if (state.lastAction === 'sync_time') {
      void actions.startManualSyncTime();
    } else {
      actions.returnHome();
    }
  }, [actions, state.importAccounts.length, state.lastAction]);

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

  const isHeroStageStep = HERO_STAGE_STEPS.has(state.step);
  // On wide Desktop/Web layouts, keep hero stage CTAs centered inside the OnboardingV2 card
  // instead of floating across a disconnected full-width bottom bar.
  const useInlineStageActions = gtMd && isHeroStageStep;

  const renderStepActions = (): ReactNode => {
    const twoActionRow = (secondaryBtn: ReactNode, primaryBtn: ReactNode) =>
      gtSm ? (
        <XStack gap="$3">
          <Stack flex={1}>{secondaryBtn}</Stack>
          <Stack flex={1}>{primaryBtn}</Stack>
        </XStack>
      ) : (
        <YStack gap="$2.5">
          {primaryBtn}
          {secondaryBtn}
        </YStack>
      );

    switch (state.step) {
      case 'import_checking':
      case 'import_confirm':
      case 'export_confirm':
      case 'sync_time_confirm':
        return (
          <Button
            variant="secondary"
            size="large"
            onPress={actions.cancelPendingDeviceOperation}
            testID="device-mgmt-authenticator-cancel-confirm-btn"
          >
            {copy.cancel}
          </Button>
        );
      case 'import_full':
        return (
          <Button
            variant="primary"
            size="large"
            onPress={actions.returnHome}
            testID="device-mgmt-authenticator-full-done-btn"
          >
            {copy.done}
          </Button>
        );
      case 'import_insufficient':
        return twoActionRow(
          <Button
            variant="secondary"
            size="large"
            onPress={actions.returnHome}
            testID="device-mgmt-authenticator-insufficient-back-btn"
          >
            {copy.back}
          </Button>,
          <Button
            variant="primary"
            size="large"
            onPress={actions.retryScan}
            testID="device-mgmt-authenticator-rescan-btn"
          >
            {copy.rescan}
          </Button>,
        );
      case 'import_review':
        return twoActionRow(
          <Button
            variant="secondary"
            size="large"
            onPress={actions.retryScan}
            testID="device-mgmt-authenticator-review-rescan-btn"
          >
            {copy.rescan}
          </Button>,
          <Button
            variant="primary"
            size="large"
            onPress={actions.confirmImportToDevice}
            testID={DeviceManagementTestIDs.authenticatorImportSubmitBtn}
          >
            {copy.importSubmitLabel(state.importAccounts.length)}
          </Button>,
        );
      case 'import_success':
        return (
          <Button
            variant="primary"
            size="large"
            onPress={actions.returnHome}
            testID="device-mgmt-authenticator-import-done-btn"
          >
            {copy.done}
          </Button>
        );
      case 'export_select':
        return state.exportAccounts.length === 0 ? (
          <Button
            variant="primary"
            size="large"
            onPress={actions.returnHome}
            testID="device-mgmt-authenticator-export-empty-done-btn"
          >
            {copy.done}
          </Button>
        ) : (
          twoActionRow(
            <Button
              variant="secondary"
              size="large"
              onPress={actions.returnHome}
              testID="device-mgmt-authenticator-export-cancel-btn"
            >
              {copy.cancel}
            </Button>,
            <Button
              variant="primary"
              size="large"
              disabled={state.selectedExportRecordIds.length === 0}
              onPress={actions.generateExportQr}
              testID={DeviceManagementTestIDs.authenticatorExportGenerateBtn}
            >
              {copy.generateQr(state.selectedExportRecordIds.length)}
            </Button>,
          )
        );
      case 'export_qr':
        return twoActionRow(
          <Button
            variant="secondary"
            size="large"
            onPress={handleStepBack}
            testID="device-mgmt-authenticator-export-adjust-btn"
          >
            {copy.adjustSelection}
          </Button>,
          <Button
            variant="primary"
            size="large"
            onPress={actions.returnHome}
            testID="device-mgmt-authenticator-export-done-btn"
          >
            {copy.done}
          </Button>,
        );
      case 'export_expired':
        return twoActionRow(
          <Button
            variant="secondary"
            size="large"
            onPress={actions.returnHome}
            testID="device-mgmt-authenticator-expired-exit-btn"
          >
            {copy.exitToHome}
          </Button>,
          <Button
            variant="primary"
            size="large"
            onPress={actions.startExportFlow}
            testID="device-mgmt-authenticator-expired-retry-btn"
          >
            {copy.reExportAction}
          </Button>,
        );
      case 'sync_time_success':
        return (
          <Button
            variant="primary"
            size="large"
            onPress={actions.returnHome}
            testID="device-mgmt-authenticator-sync-done-btn"
          >
            {copy.done}
          </Button>
        );
      case 'error':
        return twoActionRow(
          <Button
            variant="secondary"
            size="large"
            onPress={actions.returnHome}
            testID="device-mgmt-authenticator-error-back-btn"
          >
            {copy.back}
          </Button>,
          <Button
            variant="primary"
            size="large"
            onPress={handleRetryFromError}
            testID="device-mgmt-authenticator-error-retry-btn"
          >
            {copy.retry}
          </Button>,
        );
      default:
        return null;
    }
  };

  const inlineStageActions = useInlineStageActions ? renderStepActions() : null;

  const renderBody = () => {
    switch (state.step) {
      case 'home': {
        const isInitialSkeleton = state.loadingStatus && !state.status;
        const hasAnySnapshot = Boolean(state.status || state.deviceTime);

        let clockDotColor: '$brand9' | '$iconCaution' | '$iconDisabled' =
          '$iconDisabled';
        let clockStatusText = copy.clockPendingLabel;
        let clockStatusColor: '$text' | '$textCaution' | '$textSubdued' =
          '$textSubdued';
        let clockHintText = copy.clockPendingHint;
        if (state.deviceTime) {
          if (isClockUnsynced) {
            clockDotColor = '$iconCaution';
            clockStatusText = copy.clockUnsyncedBadge;
            clockStatusColor = '$textCaution';
            clockHintText = copy.clockUnsyncedHint;
          } else {
            clockDotColor = '$brand9';
            clockStatusText = copy.clockSyncedBadge;
            clockStatusColor = '$text';
            clockHintText = copy.clockSyncedHint;
          }
        }

        let capacityEmptyHint = copy.statusNotSyncedHint;
        if (state.statusError) {
          capacityEmptyHint =
            state.statusError.kind === 'device_locked'
              ? copy.statusLockedHint
              : copy.statusUnavailableHint;
        }

        const unifiedStatusCard = (
          <AuthenticatorCard p="$4" gap="$4">
            {/* Top Section: Stored Accounts Capacity */}
            {isInitialSkeleton ? (
              <YStack gap="$2.5">
                <XStack alignItems="center" justifyContent="space-between">
                  <Skeleton w={96} h="$4" radius={4} />
                  <Skeleton w={72} h="$4" radius={4} />
                </XStack>
                <Skeleton w="100%" h={5} radius={999} />
                <Skeleton w={120} h="$3" radius={4} />
              </YStack>
            ) : (
              <YStack gap="$2.5">
                <XStack
                  alignItems="center"
                  justifyContent="space-between"
                  gap="$2"
                >
                  <XStack alignItems="center" gap="$2">
                    <Icon
                      name="ShieldKeyholeOutline"
                      size="$5"
                      color="$iconSubdued"
                    />
                    <SizableText size={LIST_ITEM_TITLE_SIZE} color="$text">
                      {copy.storedAccountsLabel}
                    </SizableText>
                  </XStack>
                  <XStack alignItems="center" gap="$2">
                    <XStack alignItems="baseline" gap="$1">
                      <SizableText
                        size="$headingMd"
                        color={state.status?.isFull ? '$textCritical' : '$text'}
                        fontVariant={['tabular-nums']}
                      >
                        {state.status ? usedCount : '--'}
                      </SizableText>
                      <SizableText
                        size="$bodySm"
                        color="$textSubdued"
                        fontVariant={['tabular-nums']}
                      >
                        / {maxCount}
                      </SizableText>
                    </XStack>
                    {state.status ? (
                      <Badge
                        badgeType={state.status.isFull ? 'critical' : 'default'}
                        badgeSize="sm"
                      >
                        {state.status.isFull
                          ? copy.fullBadge
                          : copy.remainingSlots(remainingCount)}
                      </Badge>
                    ) : null}
                    {state.loadingStatus ? (
                      <Stack
                        w={28}
                        h={28}
                        alignItems="center"
                        justifyContent="center"
                      >
                        <Spinner size="small" />
                      </Stack>
                    ) : (
                      <IconButton
                        icon="RefreshCwOutline"
                        size="small"
                        variant="tertiary"
                        onPress={() => {
                          void actions.refreshStatus({ interactive: true });
                        }}
                        testID="device-mgmt-authenticator-refresh-btn"
                      />
                    )}
                  </XStack>
                </XStack>

                <Stack
                  w="100%"
                  h={5}
                  borderRadius="$full"
                  bg="$bgStrong"
                  overflow="hidden"
                >
                  <Stack
                    h="100%"
                    w={`${Math.round(capacityRatio * 100)}%`}
                    borderRadius="$full"
                    bg={capacityFillColor}
                  />
                </Stack>

                {state.status ? (
                  <SizableText
                    size="$bodySm"
                    color="$textSubdued"
                    fontVariant={['tabular-nums']}
                    numberOfLines={1}
                  >
                    {state.statusUpdatedAt
                      ? copy.lastCheckedCompact(state.statusUpdatedAt)
                      : copy.statusNotSyncedHint}
                  </SizableText>
                ) : (
                  <XStack
                    alignItems="center"
                    justifyContent="space-between"
                    gap="$2"
                  >
                    <SizableText
                      size="$bodySm"
                      color="$textSubdued"
                      flex={1}
                      numberOfLines={1}
                    >
                      {capacityEmptyHint}
                    </SizableText>
                    <Button
                      size="small"
                      variant="secondary"
                      onPress={() => {
                        void actions.refreshStatus({ interactive: true });
                      }}
                      testID={
                        state.statusError
                          ? 'device-mgmt-authenticator-status-retry-btn'
                          : 'device-mgmt-authenticator-status-sync-btn'
                      }
                    >
                      {state.statusError?.kind === 'device_locked'
                        ? copy.unlockToCheck
                        : copy.syncStatusAction}
                    </Button>
                  </XStack>
                )}
              </YStack>
            )}

            <Divider />

            {/* Bottom Section: Device Clock Status + One-Tap Sync */}
            <XStack alignItems="center" justifyContent="space-between" gap="$3">
              <YStack flex={1} minWidth={0} gap="$1">
                <XStack alignItems="center" gap="$2" flexWrap="wrap">
                  <Icon
                    name={
                      isClockUnsynced
                        ? 'ClockAlertOutline'
                        : 'ClockTimeHistoryOutline'
                    }
                    size="$5"
                    color={isClockUnsynced ? '$iconCaution' : '$iconSubdued'}
                  />
                  <SizableText size={LIST_ITEM_TITLE_SIZE} color="$text">
                    {copy.clockGroupTitle}
                  </SizableText>
                  <XStack alignItems="center" gap="$1.5">
                    <Stack
                      w={7}
                      h={7}
                      borderRadius="$full"
                      bg={clockDotColor}
                    />
                    <SizableText size="$bodySmMedium" color={clockStatusColor}>
                      {clockStatusText}
                    </SizableText>
                  </XStack>
                </XStack>

                <SizableText
                  size="$bodySm"
                  color="$textSubdued"
                  fontVariant={['tabular-nums']}
                  numberOfLines={2}
                >
                  {state.deviceTimeUpdatedAt
                    ? `${copy.lastCheckedCompact(state.deviceTimeUpdatedAt)} · ${clockHintText}`
                    : clockHintText}
                </SizableText>
              </YStack>

              <Button
                size="small"
                variant={isClockUnsynced ? 'primary' : 'secondary'}
                onPress={actions.startManualSyncTime}
                testID={DeviceManagementTestIDs.authenticatorSyncTimeEntry}
              >
                {isClockUnsynced ? copy.syncNowAction : copy.syncActionShort}
              </Button>
            </XStack>
          </AuthenticatorCard>
        );

        return (
          <YStack gap="$5">
            {/* Unified Device Status Card: Stored Accounts + Device Clock */}
            <YStack gap="$2.5">
              {unifiedStatusCard}

              {hasAnySnapshot ? (
                <XStack alignItems="center" gap="$1.5" px="$1">
                  <Icon
                    name="InfoCircleOutline"
                    size="$3.5"
                    color="$iconSubdued"
                    flexShrink={0}
                  />
                  <SizableText size="$bodySm" color="$textSubdued" flex={1}>
                    {copy.homeSnapshotFootnote}
                  </SizableText>
                </XStack>
              ) : null}
            </YStack>

            {/* Primary Migration Actions */}
            <ListItemGroup title={copy.migrationGroupTitle} withSeparator>
              <ListItem
                icon="ImportOutline"
                title={copy.importAccounts}
                subtitle={copy.importAccountsSubtitle}
                titleProps={{ size: LIST_ITEM_TITLE_SIZE, color: '$text' }}
                drillIn
                onPress={actions.startImportFlow}
                testID={DeviceManagementTestIDs.authenticatorImportEntry}
              >
                {state.status && state.status.isFull ? (
                  <Badge badgeType="critical" badgeSize="sm">
                    {copy.fullBadge}
                  </Badge>
                ) : null}
                {state.status && !state.status.isFull ? (
                  <SizableText
                    size="$bodySm"
                    color="$textSubdued"
                    fontVariant={['tabular-nums']}
                  >
                    {copy.remainingSlots(remainingCount)}
                  </SizableText>
                ) : null}
              </ListItem>
              <ListItem
                icon="UploadOutline"
                title={copy.exportAccounts}
                subtitle={copy.exportAccountsSubtitle}
                titleProps={{ size: LIST_ITEM_TITLE_SIZE, color: '$text' }}
                drillIn
                onPress={actions.startExportFlow}
                testID={DeviceManagementTestIDs.authenticatorExportEntry}
              />
            </ListItemGroup>
          </YStack>
        );
      }

      case 'import_checking': {
        const heroMode = isDeviceRequestingPin ? 'enter_pin' : 'connecting';
        return (
          <AuthenticatorStageCard
            mode={heroMode}
            actionSlot={inlineStageActions}
          >
            <YStack alignItems="center" gap="$4">
              <AuthenticatorDeviceHero
                mode={heroMode}
                deviceType={deviceType}
                deviceColor={deviceColor}
                statusPill={
                  isDeviceRequestingPin
                    ? copy.enterPinOnDevicePill
                    : copy.checkingDevicePill
                }
              />
              <YStack alignItems="center" gap="$2">
                <SizableText size="$headingXl" textAlign="center">
                  {isDeviceRequestingPin
                    ? copy.enterPinOnDeviceTitle(deviceName)
                    : copy.checkingDeviceTitle(deviceName)}
                </SizableText>
                <SizableText
                  size="$bodyMd"
                  color="$textSubdued"
                  textAlign="center"
                  maxWidth={400}
                >
                  {isDeviceRequestingPin
                    ? copy.enterPinOnDeviceDesc
                    : copy.checkingDeviceDesc}
                </SizableText>
              </YStack>
            </YStack>
          </AuthenticatorStageCard>
        );
      }

      case 'import_full':
        return (
          <AuthenticatorStageCard
            mode="warning"
            actionSlot={inlineStageActions}
          >
            <YStack alignItems="center" gap="$4">
              <AuthenticatorDeviceHero
                mode="warning"
                deviceType={deviceType}
                deviceColor={deviceColor}
              />
              <YStack alignItems="center" gap="$2">
                <SizableText size="$headingXl" textAlign="center">
                  {copy.accountFullTitle}
                </SizableText>
                <SizableText
                  size="$bodyMd"
                  color="$textSubdued"
                  textAlign="center"
                  maxWidth={420}
                >
                  {copy.accountFullDesc(deviceName, maxCount)}
                </SizableText>
              </YStack>
              <Badge badgeType="critical" badgeSize="lg">
                {copy.usedQuota(usedCount, maxCount)}
              </Badge>
            </YStack>
          </AuthenticatorStageCard>
        );

      case 'import_scan': {
        const scanErr = copy.scanErrorText(state.scanErrorCode);
        const batchProgress = state.importBatchProgress;
        let batchNoticeText: string | null = null;
        if (batchProgress) {
          if (
            batchProgress.lastScanNotice === 'shard_duplicate' &&
            batchProgress.lastScannedIndex !== null
          ) {
            batchNoticeText = copy.multiQrDuplicateHint(
              batchProgress.lastScannedIndex + 1,
            );
          } else if (batchProgress.lastScanNotice === 'batch_reset') {
            batchNoticeText = copy.multiQrBatchResetHint;
          } else {
            batchNoticeText = copy.multiQrNextHint;
          }
        }
        return (
          <YStack gap="$4">
            {batchProgress ? (
              <AuthenticatorCard p="$4" gap="$3">
                <XStack
                  alignItems="center"
                  justifyContent="space-between"
                  gap="$2"
                >
                  <SizableText
                    size="$bodyMdMedium"
                    color="$text"
                    flex={1}
                    fontVariant={['tabular-nums']}
                  >
                    {copy.multiQrProgressTitle(
                      batchProgress.scannedIndices.length,
                      batchProgress.batchSize,
                      batchProgress.collectedAccountCount,
                    )}
                  </SizableText>
                  <Button
                    size="small"
                    variant="tertiary"
                    onPress={actions.resetImportBatch}
                    testID="device-mgmt-authenticator-reset-multi-qr-btn"
                  >
                    {copy.resetMultiQrBatch}
                  </Button>
                </XStack>
                <XStack gap="$2" flexWrap="wrap">
                  {Array.from({ length: batchProgress.batchSize }, (_, idx) => {
                    const isDone = batchProgress.scannedIndices.includes(idx);
                    return (
                      <Badge
                        key={idx}
                        badgeType={isDone ? 'success' : 'default'}
                        badgeSize="sm"
                      >
                        {copy.multiQrShardLabel(idx + 1)}
                      </Badge>
                    );
                  })}
                </XStack>
                {batchNoticeText ? (
                  <SizableText
                    size="$bodySm"
                    color={
                      batchProgress.lastScanNotice === 'shard_duplicate'
                        ? '$textCaution'
                        : '$textSubdued'
                    }
                  >
                    {batchNoticeText}
                  </SizableText>
                ) : null}
              </AuthenticatorCard>
            ) : null}

            <AuthenticatorCard p="$4" gap="$4">
              {isCaptureBlocked ? (
                <Alert
                  type="critical"
                  icon={ALERT_ICON_ERROR}
                  description={copy.captureProtectionFailed}
                />
              ) : (
                <>
                  <Stack
                    w="100%"
                    aspectRatio={gtMd ? 16 / 10 : 1}
                    maxHeight={gtMd ? 360 : 340}
                    borderRadius="$4"
                    overflow="hidden"
                    backgroundColor="$bgBackdrop"
                    borderWidth={1}
                    borderColor="$borderSubdued"
                    alignItems="center"
                    justifyContent="center"
                  >
                    {isCapturePending ? (
                      <YStack alignItems="center" gap="$3" p="$4">
                        <Spinner size="large" />
                        <SizableText
                          size="$bodySm"
                          color="$textSubdued"
                          textAlign="center"
                        >
                          {copy.captureProtectionActivating}
                        </SizableText>
                      </YStack>
                    ) : (
                      <ScanQrCode
                        handleBarCodeScanned={actions.handleScannedQr}
                        disableNavigationGuard
                      />
                    )}
                  </Stack>

                  <SizableText
                    size="$bodyMd"
                    color="$textSubdued"
                    textAlign="center"
                  >
                    {copy.scanHint}
                  </SizableText>

                  <Button
                    variant="secondary"
                    size="large"
                    icon="ImageMountainsOutline"
                    loading={pickingQrImage}
                    disabled={isCapturePending}
                    onPress={handlePickQrImage}
                    testID="device-mgmt-authenticator-pick-qr-image-btn"
                  >
                    {pickingQrImage ? copy.pickingQrImage : copy.pickQrImage}
                  </Button>
                </>
              )}
            </AuthenticatorCard>

            {isCaptureWebUnsupported ? (
              <Alert
                type="warning"
                icon={ALERT_ICON_INFO}
                description={copy.captureProtectionWebWarning}
              />
            ) : null}

            {scanErr ? (
              <Alert
                type="warning"
                icon={ALERT_ICON_INFO}
                description={scanErr}
              />
            ) : null}

            <SizableText
              size="$bodySm"
              color="$textSubdued"
              textAlign="center"
              px="$2"
            >
              {copy.scanSecurityFootnote}
            </SizableText>
          </YStack>
        );
      }

      case 'import_insufficient': {
        const info = state.importInsufficient;
        return (
          <AuthenticatorStageCard
            mode="warning"
            actionSlot={inlineStageActions}
          >
            <YStack alignItems="center" gap="$4">
              <AuthenticatorDeviceHero
                mode="warning"
                deviceType={deviceType}
                deviceColor={deviceColor}
              />
              <YStack alignItems="center" gap="$2">
                <SizableText size="$headingXl" textAlign="center">
                  {copy.insufficientTitle}
                </SizableText>
                <SizableText
                  size="$bodyMd"
                  color="$textSubdued"
                  textAlign="center"
                  maxWidth={440}
                >
                  {copy.insufficientDesc(
                    info?.requestedCount ?? 0,
                    info?.remainingCount ?? 0,
                    deviceName,
                  )}
                </SizableText>
              </YStack>
              <Badge badgeType="warning" badgeSize="lg">
                {copy.usedQuota(
                  info?.usedCount ?? usedCount,
                  info?.maxCount ?? maxCount,
                )}
              </Badge>
            </YStack>
          </AuthenticatorStageCard>
        );
      }

      case 'import_review': {
        const nextUsed = Math.min(
          maxCount,
          usedCount + state.importAccounts.length,
        );
        return (
          <YStack gap="$5">
            <AuthenticatorCard p="$4" gap="$2.5">
              <XStack alignItems="center" justifyContent="space-between">
                <SizableText size="$bodyMd" color="$textSubdued">
                  {copy.reviewSourceLabel}
                </SizableText>
                <SizableText size="$bodyMdMedium" color="$text">
                  {state.importSourceLabel}
                </SizableText>
              </XStack>
              <XStack alignItems="center" justifyContent="space-between">
                <SizableText size="$bodyMd" color="$textSubdued">
                  {copy.reviewCountLabel}
                </SizableText>
                <SizableText
                  size="$bodyMdMedium"
                  color="$text"
                  fontVariant={['tabular-nums']}
                >
                  {copy.reviewCountValue(state.importAccounts.length)}
                </SizableText>
              </XStack>
              <XStack alignItems="center" justifyContent="space-between">
                <SizableText size="$bodyMd" color="$textSubdued">
                  {copy.reviewQuotaAfterLabel}
                </SizableText>
                <SizableText
                  size="$bodyMdMedium"
                  color="$text"
                  fontVariant={['tabular-nums']}
                >
                  {usedCount} → {nextUsed} / {maxCount}
                </SizableText>
              </XStack>
            </AuthenticatorCard>

            <ListItemGroup withSeparator>
              {state.importAccounts.map((item) => {
                const displayTitle = item.issuer || item.account;
                const displaySubtitle =
                  item.issuer && item.account ? item.account : undefined;
                const extraMeta = formatNonDefaultTotpMeta({
                  algorithm: item.algorithm,
                  digits: item.digits,
                  period: item.period,
                  isZh: copy.isZh,
                });
                return (
                  <ListItem
                    key={item.batchEntryIndex}
                    renderAvatar={<AccountMonogram label={displayTitle} />}
                    title={displayTitle}
                    subtitle={displaySubtitle}
                    titleProps={{ size: LIST_ITEM_TITLE_SIZE, color: '$text' }}
                  >
                    {extraMeta ? (
                      <Badge badgeType="default" badgeSize="sm">
                        {extraMeta}
                      </Badge>
                    ) : null}
                  </ListItem>
                );
              })}
            </ListItemGroup>
          </YStack>
        );
      }

      case 'import_confirm':
      case 'export_confirm':
      case 'sync_time_confirm': {
        const isTimeSync = state.step === 'sync_time_confirm';
        const isExport = state.step === 'export_confirm';
        const showPinPrompt = !isTimeSync && isDeviceRequestingPin;

        let heroMode: 'sync_time' | 'enter_pin' | 'confirm' = 'confirm';
        let statusPill = copy.confirmOnDevicePill;
        let title = copy.confirmOnDeviceTitle(deviceName);
        let desc = copy.importConfirmDesc;

        if (isTimeSync) {
          heroMode = 'sync_time';
          statusPill = copy.syncTimePill;
          title = copy.syncTimeInProgressTitle;
          desc = copy.syncTimeConfirmDesc(deviceName);
        } else if (showPinPrompt) {
          heroMode = 'enter_pin';
          statusPill = copy.enterPinOnDevicePill;
          title = copy.enterPinOnDeviceTitle(deviceName);
          desc = copy.enterPinOnDeviceDesc;
        } else if (isExport) {
          desc = copy.exportConfirmDesc;
        }

        return (
          <AuthenticatorStageCard
            mode={heroMode}
            actionSlot={inlineStageActions}
          >
            <YStack alignItems="center" gap="$4">
              <AuthenticatorDeviceHero
                mode={heroMode}
                deviceType={deviceType}
                deviceColor={deviceColor}
                statusPill={statusPill}
              />
              <YStack alignItems="center" gap="$2">
                <SizableText size="$headingXl" textAlign="center">
                  {title}
                </SizableText>
                <SizableText
                  size="$bodyMd"
                  color="$textSubdued"
                  textAlign="center"
                  maxWidth={420}
                >
                  {desc}
                </SizableText>
              </YStack>
            </YStack>

            {!isTimeSync && !showPinPrompt ? (
              <YStack
                bg="$bgSubdued"
                borderRadius="$4"
                p="$4"
                gap="$3"
                maxWidth={420}
                w="100%"
                alignSelf="center"
              >
                <ConfirmGuidanceRow
                  icon="ShieldKeyholeOutline"
                  text={
                    isExport ? copy.confirmStep1Export : copy.confirmStep1Import
                  }
                />
                <ConfirmGuidanceRow
                  icon="KeyOutline"
                  text={copy.confirmStep2Pin}
                />
              </YStack>
            ) : null}
          </AuthenticatorStageCard>
        );
      }

      case 'import_success': {
        const quotaText = copy.usedQuota(
          state.importResult?.usedCount ?? usedCount,
          state.importResult?.maxCount ?? maxCount,
        );
        return (
          <YStack gap="$4">
            <AuthenticatorStageCard
              mode="success"
              actionSlot={inlineStageActions}
            >
              <YStack alignItems="center" gap="$4">
                <AuthenticatorDeviceHero
                  mode="success"
                  deviceType={deviceType}
                  deviceColor={deviceColor}
                />
                <SizableText size="$headingXl" textAlign="center">
                  {copy.importedSuccessTitle(
                    state.importResult?.importedCount ?? 0,
                  )}
                </SizableText>
                <Badge badgeType="default" badgeSize="lg">
                  {quotaText}
                </Badge>
              </YStack>
            </AuthenticatorStageCard>

            {state.importResult?.nextUnknown ? (
              <Alert
                type="warning"
                icon={ALERT_ICON_INFO}
                description={copy.importedPartialNotice}
              />
            ) : null}
          </YStack>
        );
      }

      case 'export_select': {
        const isExpiringSoon =
          state.exportRemainingSec !== null && state.exportRemainingSec <= 30;
        const estimatedQrCount = state.exportQrBudget.estimatedQrCount;

        return (
          <YStack gap="$4">
            {/* Selection + TTL + Multi-QR Count Summary */}
            {state.exportAccounts.length > 0 ? (
              <AuthenticatorCard p="$4" gap="$2">
                <XStack alignItems="center" justifyContent="space-between">
                  <SizableText
                    size="$bodyMdMedium"
                    color="$text"
                    fontVariant={['tabular-nums']}
                  >
                    {copy.exportSelectedCount(
                      state.selectedExportRecordIds.length,
                      state.exportAccounts.length,
                    )}
                  </SizableText>
                  {state.exportRemainingSec !== null ? (
                    <Badge
                      badgeType={isExpiringSoon ? 'warning' : 'default'}
                      badgeSize="sm"
                    >
                      {copy.exportSessionCountdownBadge(
                        state.exportRemainingSec,
                      )}
                    </Badge>
                  ) : null}
                </XStack>

                {estimatedQrCount > 0 ? (
                  <SizableText
                    size="$bodySm"
                    color="$textSubdued"
                    fontVariant={['tabular-nums']}
                  >
                    {copy.exportQrCountLabel(estimatedQrCount)}
                  </SizableText>
                ) : null}
              </AuthenticatorCard>
            ) : null}

            {state.exportAccounts.length === 0 ? (
              <AuthenticatorCard p="$6" gap="$3">
                <Empty
                  icon="ShieldKeyholeOutline"
                  title={copy.exportEmptyTitle}
                  description={copy.exportEmptyList}
                  py="$6"
                />
              </AuthenticatorCard>
            ) : (
              <ListItemGroup withSeparator>
                <ListItem
                  {...LIST_ITEM_GROUP_ITEM_PROPS}
                  title={copy.selectAll}
                  titleProps={{ size: LIST_ITEM_TITLE_SIZE, color: '$text' }}
                  onPress={actions.toggleSelectAllExportAccounts}
                >
                  <Checkbox
                    value={selectAllCheckedState}
                    onChange={actions.toggleSelectAllExportAccounts}
                    shouldStopPropagation
                    testID="device-mgmt-authenticator-export-select-all"
                  />
                </ListItem>
                {state.exportAccounts.map((item) => {
                  const checked = state.selectedExportRecordIds.includes(
                    item.recordId,
                  );
                  const displayTitle = item.issuer || item.account;
                  const displaySubtitle =
                    item.issuer && item.account ? item.account : undefined;
                  const isCustomPeriod =
                    item.period !== undefined &&
                    item.period !== TOTP_DEFAULT_PERIOD;
                  return (
                    <ListItem
                      key={item.recordId}
                      {...LIST_ITEM_GROUP_ITEM_PROPS}
                      renderAvatar={<AccountMonogram label={displayTitle} />}
                      title={displayTitle}
                      subtitle={displaySubtitle}
                      titleProps={{
                        size: LIST_ITEM_TITLE_SIZE,
                        color: '$text',
                      }}
                      onPress={() => actions.toggleExportAccount(item.recordId)}
                    >
                      <XStack alignItems="center" gap="$2.5">
                        {isCustomPeriod ? (
                          <Badge badgeType="warning" badgeSize="sm">
                            {`${item.period}s`}
                          </Badge>
                        ) : null}
                        <Checkbox
                          value={checked}
                          onChange={() =>
                            actions.toggleExportAccount(item.recordId)
                          }
                          shouldStopPropagation
                          testID={`device-mgmt-authenticator-export-item-${item.recordId}`}
                        />
                      </XStack>
                    </ListItem>
                  );
                })}
              </ListItemGroup>
            )}

            {state.exportValidationError === 'unsupported_period' ? (
              <Alert
                type="critical"
                icon={ALERT_ICON_ERROR}
                description={copy.exportUnsupportedPeriod}
              />
            ) : null}
          </YStack>
        );
      }

      case 'export_generating':
        return (
          <AuthenticatorStageCard mode="generating">
            <YStack alignItems="center" py="$3" gap="$4">
              <AuthenticatorDeviceHero
                mode="generating"
                deviceType={deviceType}
                deviceColor={deviceColor}
                statusPill={copy.generatingQr}
              />
            </YStack>
          </AuthenticatorStageCard>
        );

      case 'export_qr': {
        const isExpiringSoon =
          state.exportRemainingSec !== null && state.exportRemainingSec <= 30;
        const totalQrs = state.exportQrUris.length;
        const isMultiQr = totalQrs > 1;
        const qrSize = gtMd ? 240 : 220;
        let exportQrPlate: ReactNode = null;
        if (isCaptureBlocked) {
          exportQrPlate = (
            <Alert
              type="critical"
              icon={ALERT_ICON_ERROR}
              description={copy.captureProtectionFailed}
            />
          );
        } else if (isCapturePending) {
          exportQrPlate = (
            <YStack
              alignItems="center"
              justifyContent="center"
              w={qrSize}
              h={qrSize}
              gap="$3"
            >
              <Spinner size="large" />
              <SizableText
                size="$bodySm"
                color="$textSubdued"
                textAlign="center"
              >
                {copy.captureProtectionActivating}
              </SizableText>
            </YStack>
          );
        } else if (state.exportQrUri) {
          exportQrPlate = (
            <Stack
              p="$5"
              borderRadius="$5"
              bg="$white"
              borderWidth={1}
              borderColor="$borderSubdued"
            >
              <QRCode value={state.exportQrUri} size={qrSize} ecl="L" />
            </Stack>
          );
        }
        return (
          <YStack gap="$4">
            <AuthenticatorCard p="$6" gap="$4">
              <YStack alignItems="center" gap="$4">
                {isMultiQr ? (
                  <Badge badgeType="info" badgeSize="lg">
                    {copy.exportQrPageBadge(state.exportQrIndex + 1, totalQrs)}
                  </Badge>
                ) : null}

                {exportQrPlate}

                {isMultiQr ? (
                  <XStack
                    w="100%"
                    maxWidth={280}
                    alignItems="center"
                    justifyContent="space-between"
                    gap="$3"
                  >
                    <Button
                      size="medium"
                      variant="secondary"
                      flex={1}
                      disabled={state.exportQrIndex <= 0}
                      onPress={() =>
                        actions.setExportQrIndex(state.exportQrIndex - 1)
                      }
                      testID="device-mgmt-authenticator-export-prev-qr-btn"
                    >
                      {copy.prevQr}
                    </Button>
                    <Button
                      size="medium"
                      variant="secondary"
                      flex={1}
                      disabled={state.exportQrIndex >= totalQrs - 1}
                      onPress={() =>
                        actions.setExportQrIndex(state.exportQrIndex + 1)
                      }
                      testID="device-mgmt-authenticator-export-next-qr-btn"
                    >
                      {copy.nextQr}
                    </Button>
                  </XStack>
                ) : null}

                <YStack alignItems="center" gap="$2">
                  <XStack alignItems="center" gap="$2" flexWrap="wrap">
                    <SizableText size="$bodyMdMedium" color="$text">
                      {copy.exportQrSelectedSummary(
                        state.selectedExportRecordIds.length,
                      )}
                    </SizableText>
                    {state.exportRemainingSec !== null ? (
                      <Badge
                        badgeType={isExpiringSoon ? 'warning' : 'default'}
                        badgeSize="sm"
                      >
                        {copy.exportSessionCountdownBadge(
                          state.exportRemainingSec,
                        )}
                      </Badge>
                    ) : null}
                  </XStack>
                  <SizableText
                    size="$bodyMd"
                    color="$textSubdued"
                    textAlign="center"
                  >
                    {copy.exportQrScanHint(totalQrs)}
                  </SizableText>
                </YStack>
              </YStack>
            </AuthenticatorCard>

            {isCaptureWebUnsupported ? (
              <Alert
                type="warning"
                icon={ALERT_ICON_INFO}
                description={copy.captureProtectionWebWarning}
              />
            ) : null}

            <Alert
              type="info"
              icon={ALERT_ICON_LOCK}
              description={copy.exportQrSecurityHint}
            />
          </YStack>
        );
      }

      case 'export_expired': {
        const isBgCleared = state.exportExpiredReason === 'background';
        return (
          <AuthenticatorStageCard
            mode="warning"
            actionSlot={inlineStageActions}
          >
            <YStack alignItems="center" gap="$4">
              <AuthenticatorDeviceHero
                mode="warning"
                deviceType={deviceType}
                deviceColor={deviceColor}
              />
              <YStack alignItems="center" gap="$2">
                <SizableText size="$headingXl" textAlign="center">
                  {isBgCleared
                    ? copy.exportExpiredBackgroundTitle
                    : copy.exportExpiredTimeoutTitle}
                </SizableText>
                <SizableText
                  size="$bodyMd"
                  color="$textSubdued"
                  textAlign="center"
                  maxWidth={440}
                >
                  {isBgCleared
                    ? copy.exportExpiredBackgroundDesc
                    : copy.exportExpiredTimeoutDesc}
                </SizableText>
              </YStack>
            </YStack>
          </AuthenticatorStageCard>
        );
      }

      case 'sync_time_success':
        return (
          <AuthenticatorStageCard
            mode="success"
            actionSlot={inlineStageActions}
          >
            <YStack alignItems="center" gap="$4">
              <AuthenticatorDeviceHero
                mode="success"
                deviceType={deviceType}
                deviceColor={deviceColor}
              />
              <YStack alignItems="center" gap="$2">
                <SizableText size="$headingXl" textAlign="center">
                  {copy.syncTimeSuccessTitle}
                </SizableText>
                <SizableText
                  size="$bodyMd"
                  color="$textSubdued"
                  textAlign="center"
                  maxWidth={400}
                >
                  {copy.syncTimeSuccessDesc}
                </SizableText>
              </YStack>
            </YStack>
          </AuthenticatorStageCard>
        );

      case 'error':
      default: {
        const errCopy = copy.errorCopy(state.errorInfo);
        return (
          <AuthenticatorStageCard
            mode="critical"
            actionSlot={inlineStageActions}
          >
            <YStack alignItems="center" gap="$4">
              <AuthenticatorDeviceHero
                mode="critical"
                deviceType={deviceType}
                deviceColor={deviceColor}
              />
              <YStack alignItems="center" gap="$2">
                <SizableText size="$headingXl" textAlign="center">
                  {errCopy.title}
                </SizableText>
                <SizableText
                  size="$bodyMd"
                  color="$textSubdued"
                  textAlign="center"
                  maxWidth={440}
                >
                  {errCopy.desc}
                </SizableText>
              </YStack>
            </YStack>
          </AuthenticatorStageCard>
        );
      }
    }
  };

  const renderFooter = () => {
    if (useInlineStageActions) {
      return null;
    }
    const footerContent = renderStepActions();
    if (!footerContent) {
      return null;
    }

    return (
      <Page.Footer>
        <Divider />
        <YStack
          w="100%"
          maxWidth={AUTHENTICATOR_COLUMN_WIDTH}
          alignSelf="center"
          px="$pagePadding"
          pt="$4"
          pb={platformEnv.isNative ? Math.max(16, bottom) : '$4'}
          $gtMd={{ px: '$6' }}
        >
          {footerContent}
        </YStack>
      </Page.Footer>
    );
  };

  const currentTitle = copy.headerTitle(state.step);

  return (
    <Page scrollEnabled safeAreaEnabled={!platformEnv.isNative}>
      <DeviceCommonHeader
        title={currentTitle}
        onBackPress={state.step === 'home' ? undefined : handleStepBack}
      />
      <Page.Body alignItems="stretch" pt="$0" pb="$0">
        <YStack
          flex={1}
          minWidth={0}
          alignItems="center"
          px="$pagePadding"
          pt="$4"
          pb={platformEnv.isNative ? getDevicePageEndPadding(bottom) : '$10'}
          $gtMd={{ px: '$6', pt: '$10', pb: '$12' }}
        >
          <YStack w="100%" maxWidth={AUTHENTICATOR_COLUMN_WIDTH} gap="$6">
            {/* Desktop/wide layouts omit title in DeviceCommonHeader; render native page heading here. */}
            {gtMd ? (
              <YStack gap="$1">
                <SizableText size="$heading3xl" color="$text">
                  {currentTitle}
                </SizableText>
                <SizableText size="$bodyMd" color="$textSubdued">
                  {deviceName}
                </SizableText>
              </YStack>
            ) : null}
            {renderBody()}
          </YStack>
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
