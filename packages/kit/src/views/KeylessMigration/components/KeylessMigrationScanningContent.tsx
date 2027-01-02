import { useMemo } from 'react';

import { useIntl } from 'react-intl';

import {
  Dialog,
  Page,
  Progress,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { AccountAvatar } from '@onekeyhq/kit/src/components/AccountAvatar';
import { NetworkAvatarBase } from '@onekeyhq/kit/src/components/NetworkAvatar';
import { WalletAvatar } from '@onekeyhq/kit/src/components/WalletAvatar';
import type { IDBWallet } from '@onekeyhq/kit-bg/src/dbs/local/types';
import { getListedNetworkMap } from '@onekeyhq/shared/src/config/networkIds';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EKeylessMigrationPhase } from '@onekeyhq/shared/types/keylessMigration';

import { getKeylessMigrationCopy } from '../keylessSunsetCopy';

import {
  type IScanResultProps,
  KeylessMigrationScanResult,
} from './KeylessMigrationScanResult';
import { getMigrationAccountAvatarProps } from './MigrationAccountListContent';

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
  sourceWallet?: IDBWallet;
  scanCurrentAccountName?: string;
  scanCurrentIndexedAccountId?: string;
  scanCurrentAccountIdHash?: string;
  scanCurrentImportedAddress?: string;
  scanCurrentNetworkName?: string;
  scanCurrentNetworkId?: string;
  scanCurrentNetworkLogoURI?: string;
};

export function KeylessMigrationScanningContent({
  stage,
  phase,
  scanScannedCount,
  scanTotalCount,
  sourceWallet,
  scanCurrentAccountName,
  scanCurrentIndexedAccountId,
  scanCurrentAccountIdHash,
  scanCurrentImportedAddress,
  scanCurrentNetworkName,
  scanCurrentNetworkId,
  scanCurrentNetworkLogoURI,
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
      <YStack
        flex={1}
        flexBasis={0}
        minHeight={0}
        w="100%"
        maxWidth={320}
        justifyContent="flex-end"
        testID="keyless-migration-scan-detail-text"
      >
        <XStack
          alignItems="center"
          justifyContent="center"
          gap="$1.5"
          minHeight="$6"
        >
          {account ? (
            <XStack alignItems="center" gap="$2" flexShrink={1} minWidth={0}>
              {scanCurrentIndexedAccountId || scanCurrentImportedAddress ? (
                <AccountAvatar
                  key={
                    scanCurrentIndexedAccountId ?? scanCurrentImportedAddress
                  }
                  {...getMigrationAccountAvatarProps({
                    id: scanCurrentIndexedAccountId ?? '',
                    idHash: scanCurrentAccountIdHash,
                    name: account,
                    isIndexedAccount: !!scanCurrentIndexedAccountId,
                    addressPreview: scanCurrentImportedAddress,
                  })}
                  wallet={sourceWallet}
                  size="small"
                  compactWalletBadge
                  loadingStrategy="static"
                  loading={<AccountAvatar.Loading w="$6" h="$6" />}
                />
              ) : (
                <WalletAvatar wallet={sourceWallet} size="$6" />
              )}
              <SizableText
                size="$headingMd"
                numberOfLines={1}
                ellipsizeMode="tail"
                flexShrink={1}
                minWidth={0}
              >
                {account}
              </SizableText>
            </XStack>
          ) : null}
          {account && network ? (
            <SizableText size="$headingMd" color="$textSubdued">
              ·
            </SizableText>
          ) : null}
          {network ? (
            <XStack
              alignItems="center"
              gap="$1.5"
              maxWidth={account ? '50%' : '100%'}
              minWidth={0}
            >
              <NetworkAvatarBase
                size="$6"
                networkName={network}
                logoURI={
                  scanCurrentNetworkLogoURI ||
                  (scanCurrentNetworkId &&
                    getListedNetworkMap()[scanCurrentNetworkId]?.logoURI) ||
                  ''
                }
              />
              <SizableText
                size="$headingMd"
                numberOfLines={1}
                ellipsizeMode="tail"
                flexShrink={1}
                minWidth={0}
              >
                {network}
              </SizableText>
            </XStack>
          ) : null}
          {!account && !network ? (
            <SizableText size="$headingMd" numberOfLines={1} flexShrink={1}>
              {status}
            </SizableText>
          ) : null}
        </XStack>
      </YStack>
      <Progress
        w="100%"
        maxWidth={320}
        size="medium"
        animated={false}
        value={scanProgressPct}
      />
      <YStack flex={1} flexBasis={0} minHeight={0} w="100%" alignItems="center">
        <SizableText
          size="$bodySm"
          color="$textSubdued"
          textAlign="center"
          fontVariant={TABULAR_NUMS}
          testID="keyless-migration-scan-progress-text"
        >
          {copy.step3.scannedAssets(foundAssetCount)}
        </SizableText>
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

  if (stage === 'scanning' || stage === 'stopping') {
    return (
      <Page.FooterActions
        onConfirm={onStopScan}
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
