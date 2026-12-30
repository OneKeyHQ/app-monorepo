import { useEffect, useMemo, useRef } from 'react';

import { useIntl } from 'react-intl';

import {
  Dialog,
  Page,
  Progress,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EKeylessMigrationPhase } from '@onekeyhq/shared/types/keylessMigration';

import { getKeylessMigrationCopy } from '../keylessSunsetCopy';

import {
  type IScanResultProps,
  KeylessMigrationScanResult,
} from './KeylessMigrationScanResult';

const TABULAR_NUMS: ['tabular-nums'] = ['tabular-nums'];
// Keep the longer network action on one line in narrow modals.
const reselectButtonMd = {
  size: 'large',
  flexGrow: 1,
  flexBasis: 80,
  px: '$2',
} as const;

export type IKeylessMigrationScanningContentProps = IScanResultProps & {
  stage: 'scanning' | 'stopping' | 'stopped' | 'completed' | 'failed';
  phase: EKeylessMigrationPhase;
  scanCurrentAccountName?: string;
  scanCurrentNetworkName?: string;
};

export function KeylessMigrationScanningContent({
  stage,
  phase,
  scanScannedCount,
  scanTotalCount,
  scanCurrentAccountName,
  scanCurrentNetworkName,
  foundAssetCount,
  ...resultProps
}: IKeylessMigrationScanningContentProps) {
  const intl = useIntl();
  const copy = useMemo(
    () => getKeylessMigrationCopy(intl.locale),
    [intl.locale],
  );
  const scanning = phase === EKeylessMigrationPhase.Scanning;

  if (stage === 'completed' || stage === 'stopped' || stage === 'failed') {
    return (
      <KeylessMigrationScanResult
        {...resultProps}
        stage={stage}
        scanScannedCount={scanScannedCount}
        scanTotalCount={scanTotalCount}
        foundAssetCount={foundAssetCount}
      />
    );
  }

  const hasProgress = scanning && scanTotalCount > 0;
  const scanProgressPct = hasProgress
    ? Math.min(
        scanScannedCount < scanTotalCount ? 99 : 100,
        Math.round((scanScannedCount / scanTotalCount) * 100),
      )
    : 0;
  const finishing =
    stage === 'stopping' || (hasProgress && scanScannedCount >= scanTotalCount);
  const showTarget = scanning && !finishing;
  const account = showTarget ? scanCurrentAccountName?.trim() : undefined;
  const network = showTarget ? scanCurrentNetworkName?.trim() : undefined;
  const status = finishing
    ? copy.step5.stoppingPartial
    : copy.step3.preparingScan;

  return (
    <YStack
      flex={1}
      minHeight={0}
      alignItems="center"
      px="$5"
      gap="$3"
      testID="keyless-migration-scanning-view"
    >
      {/* Equal space on either side keeps the bar centered as the text changes. */}
      <XStack
        flex={1}
        flexBasis={0}
        minHeight={0}
        w="100%"
        maxWidth={320}
        alignItems="flex-end"
        justifyContent="center"
        gap="$1"
        testID="keyless-migration-scan-detail-text"
      >
        <SizableText
          size="$headingMd"
          numberOfLines={1}
          ellipsizeMode="tail"
          minWidth={0}
          flexShrink={1}
        >
          {account || network || status}
        </SizableText>
        {account && network ? (
          <SizableText
            size="$headingMd"
            numberOfLines={1}
            maxWidth="60%"
            flexShrink={0}
          >
            {`· ${network}`}
          </SizableText>
        ) : null}
      </XStack>
      <Progress
        w="100%"
        maxWidth={320}
        size="medium"
        animated={false}
        value={scanProgressPct}
      />
      <YStack flex={1} flexBasis={0} minHeight={0} w="100%" alignItems="center">
        {hasProgress ? (
          <SizableText
            size="$bodySm"
            color="$textSubdued"
            textAlign="center"
            fontVariant={TABULAR_NUMS}
            testID="keyless-migration-scan-progress-text"
          >
            {copy.step3.scanningProgress(scanScannedCount, scanTotalCount)}
          </SizableText>
        ) : null}
      </YStack>
    </YStack>
  );
}

export function KeylessMigrationScanningFooter({
  stage,
  canStop,
  foundAssetCount,
  openingPreview,
  onStopScan,
  onNext,
  onRetryScan,
  onReselectNetworks,
  onClose,
  hasFailedScans,
}: {
  stage: IKeylessMigrationScanningContentProps['stage'];
  canStop: boolean;
  foundAssetCount: number;
  openingPreview?: boolean;
  onStopScan: () => void;
  onNext: () => void;
  onRetryScan: () => void;
  onReselectNetworks: () => void;
  onClose: () => void;
  hasFailedScans: boolean;
}) {
  const intl = useIntl();
  const copy = useMemo(
    () => getKeylessMigrationCopy(intl.locale),
    [intl.locale],
  );
  const dialogRef = useRef<ReturnType<typeof Dialog.show> | undefined>(
    undefined,
  );
  // The scan keeps running while the prompt is open. A finished scan owns
  // the result screen, even if the user hasn't answered the prompt yet.
  useEffect(() => {
    if (!canStop) return;
    return () => {
      const dialog = dialogRef.current;
      dialogRef.current = undefined;
      void dialog?.close();
    };
  }, [canStop]);

  const confirmStop = () => {
    if (!canStop || dialogRef.current) return;
    const dialog = Dialog.show({
      tone: 'warning',
      title: copy.step5.stopTitle,
      description: copy.step5.stopDescription,
      onConfirmText: copy.addressSetup.continueScanning,
      onCancelText: copy.step5.stopScan,
      showExitButton: false,
      disableDrag: true,
      dismissOnOverlayPress: false,
      onCancel: (close) => {
        if (dialogRef.current !== dialog) return;
        dialogRef.current = undefined;
        onStopScan();
        void close();
      },
      onClose: () => {
        if (dialogRef.current === dialog) dialogRef.current = undefined;
      },
    });
    dialogRef.current = dialog;
  };

  if (stage === 'scanning' || stage === 'stopping') {
    return (
      <Page.FooterActions
        onConfirm={confirmStop}
        onConfirmText={copy.step5.stopScan}
        confirmButtonProps={{
          variant: 'secondary',
          disabled: !canStop,
          testID: 'keyless-migration-stop-scan-btn',
        }}
      />
    );
  }

  const confirmRestart = () => {
    Dialog.show({
      title: copy.step5.rescanTitle,
      description: copy.step5.rescanDescription,
      onCancelText: intl.formatMessage({ id: ETranslations.global_cancel }),
      onConfirmText: copy.step5.rescanAll,
      onClose: (extra) => {
        if (extra?.flag === 'confirm') onRetryScan();
      },
    });
  };

  if (stage === 'failed' || !foundAssetCount) {
    return (
      <Page.FooterActions
        onCancel={(_close) => onReselectNetworks()}
        onCancelText={copy.step5.reselectNetworks}
        cancelButtonProps={{
          $md: reselectButtonMd,
          testID: 'keyless-migration-reselect-networks-btn',
        }}
        onConfirm={onClose}
        onConfirmText={intl.formatMessage({ id: ETranslations.global_close })}
        confirmButtonProps={{ testID: 'keyless-migration-scan-close-btn' }}
      />
    );
  }

  return (
    <Page.FooterActions
      onConfirm={onNext}
      onConfirmText={
        hasFailedScans
          ? copy.step5.skipAndContinue
          : intl.formatMessage({ id: ETranslations.global_next })
      }
      confirmButtonProps={{
        disabled: openingPreview,
        loading: openingPreview,
        testID: 'keyless-migration-scan-next-btn',
      }}
      onCancel={stage === 'stopped' ? (_close) => confirmRestart() : undefined}
      onCancelText={copy.step5.rescanAll}
      cancelButtonProps={
        stage === 'stopped'
          ? {
              disabled: openingPreview,
              testID: 'keyless-migration-retry-scan-btn',
            }
          : undefined
      }
    />
  );
}
