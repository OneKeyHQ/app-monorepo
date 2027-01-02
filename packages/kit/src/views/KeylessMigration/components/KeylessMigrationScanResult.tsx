import { type ReactNode, useMemo } from 'react';

import { useIntl } from 'react-intl';
import Svg, { Circle } from 'react-native-svg';

import {
  Button,
  Dialog,
  Icon,
  ScrollView,
  SizableText,
  Stack,
  Tooltip,
  XStack,
  YStack,
  useTheme,
} from '@onekeyhq/components';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { positiveValue } from '@onekeyhq/shared/src/utils/keylessMigrationOrder';
import type {
  IKeylessMigrationFailedScan,
  IKeylessMigrationFilteredToken,
  IKeylessMigrationNetworkIssue,
  IKeylessNonDirectHoldingsSummary,
} from '@onekeyhq/shared/types/keylessMigration';

import { getKeylessMigrationCopy } from '../keylessSunsetCopy';
import { groupFailedScans, holdingRows } from '../migrationResults';
import { formatAssetEstimate } from '../transfer/transferFacts';

import { MigrationSourceInfo } from './MigrationGroup';
import {
  MigrationFailedNetworkRow,
  showMigrationReviewDetails,
} from './MigrationResultReview';

export type IScanResultProps = {
  scanScannedCount: number;
  scanTotalCount: number;
  foundAssetCount: number;
  remainingNetworkIds: string[];
  failedScans: IKeylessMigrationFailedScan[];
  networkIssues?: IKeylessMigrationNetworkIssue[];
  retried?: boolean;
  filteredRiskyCount?: number;
  filteredRiskyTokens?: IKeylessMigrationFilteredToken[];
  nonDirectHoldings?: IKeylessNonDirectHoldingsSummary;
  openingPreview?: boolean;
  onRetryScan: () => void;
  onScanRemainingNetworks: () => void;
  onRetryFailedNetworks: () => void;
};

function StoppedProgress({
  fraction,
  label,
}: {
  fraction: number;
  label: string;
}) {
  const theme = useTheme();
  const circumference = 2 * Math.PI * 23;
  return (
    <Tooltip
      placement="top"
      renderContent={label}
      renderTrigger={
        <Stack
          alignItems="center"
          justifyContent="center"
          role="img"
          aria-label={label}
          testID="keyless-migration-stopped-progress"
        >
          <Svg width={54} height={54}>
            <Circle
              cx={27}
              cy={27}
              r={23}
              fill="none"
              stroke={theme.neutral5.val}
              strokeWidth={3}
            />
            {fraction > 0 ? (
              <Circle
                cx={27}
                cy={27}
                r={23}
                fill="none"
                stroke={theme.icon.val}
                strokeWidth={3}
                strokeLinecap="round"
                strokeDasharray={`${circumference * Math.min(fraction, 1)} ${circumference}`}
                transform="rotate(-90 27 27)"
              />
            ) : null}
          </Svg>
          <Stack
            position="absolute"
            width={14}
            height={14}
            borderRadius="$1"
            bg="$icon"
          />
        </Stack>
      }
    />
  );
}

type IResult = IScanResultProps & { stage: 'completed' | 'stopped' | 'failed' };
type ICopy = ReturnType<typeof getKeylessMigrationCopy>['step5'];

function getScanSummary(
  {
    stage,
    retried,
    scanScannedCount: done,
    scanTotalCount: total,
    foundAssetCount: found,
    failedScans,
    remainingNetworkIds,
  }: IResult,
  copy: ICopy,
) {
  if (stage === 'failed') {
    return {
      title: copy.interrupted,
      detail: retried ? copy.retryInterrupted : copy.interruptedHint,
    };
  }
  // A zero is meaningful only if at least one balance query succeeded.
  if (!found && !done) {
    if (remainingNetworkIds.length)
      return { title: copy.notChecked, detail: copy.unfinished };
    if (failedScans.length)
      return {
        title: copy.unknownBalance,
        detail: total ? copy.checksFailed(total) : copy.noResultsHint,
      };
    return { title: copy.noAddresses, detail: copy.checkAddresses };
  }
  if (found) return { title: copy.foundAssetsCount(found), detail: undefined };
  const incomplete =
    failedScans.length || remainingNetworkIds.length || done < total;
  return {
    title: incomplete ? copy.partialEmpty : copy.empty,
    detail: undefined,
  };
}

const noticeButtonMd = { minHeight: 40, minWidth: 44 } as const;

function ScanNotice({
  title,
  testID,
  titleID,
  children,
  caution,
}: {
  title: string;
  testID?: string;
  titleID?: string;
  children?: ReactNode;
  caution?: boolean;
}) {
  return (
    <XStack
      minHeight="$12"
      px="$3"
      py="$2"
      gap="$2"
      alignItems="center"
      testID={testID}
    >
      <Stack
        w="$2"
        h="$2"
        borderRadius="$full"
        bg={caution ? '$iconCaution' : '$iconSubdued'}
      />
      <SizableText flex={1} size="$bodyMdMedium" testID={titleID}>
        {title}
      </SizableText>
      {children}
    </XStack>
  );
}

function FilteredTokenRow({
  token,
}: {
  token: IKeylessMigrationFilteredToken;
}) {
  const fiat = positiveValue(token.fiatValue);
  return (
    <XStack alignItems="flex-start" gap="$2" py="$2" minWidth={0}>
      <Token
        tokenImageUri={token.logoURI || undefined}
        networkImageUri={token.networkLogoURI}
        symbol={token.symbol}
        size="md"
      />
      <YStack flex={1} minWidth={0} gap="$0.5">
        <XStack gap="$2" alignItems="flex-start">
          <YStack flex={1} minWidth={0}>
            <SizableText size="$bodyMdMedium" numberOfLines={1}>
              {token.symbol || token.name || '--'}
            </SizableText>
            <SizableText size="$bodyXs" color="$textSubdued" numberOfLines={1}>
              {token.networkName}
            </SizableText>
          </YStack>
          <YStack alignItems="flex-end" maxWidth="55%" minWidth={0}>
            <SizableText
              size="$bodyMdMedium"
              textAlign="right"
              maxWidth="100%"
              style={
                platformEnv.isNative ? undefined : { overflowWrap: 'anywhere' }
              }
            >
              {token.balanceParsed}
            </SizableText>
            {fiat ? (
              <SizableText
                size="$bodyXs"
                color="$textSubdued"
                numberOfLines={1}
              >
                {formatAssetEstimate(fiat)}
              </SizableText>
            ) : null}
          </YStack>
        </XStack>
        <XStack>
          <MigrationSourceInfo compact asset={token} />
        </XStack>
      </YStack>
    </XStack>
  );
}

function resultIcon(caution: boolean, found: number) {
  if (caution)
    return {
      name: 'ErrorOutline',
      color: '$iconCaution',
      bg: '$bgCautionSubdued',
    } as const;
  if (found)
    return {
      name: 'CheckLargeOutline',
      color: '$iconSuccess',
      bg: '$bgSuccessSubdued',
    } as const;
  return {
    name: 'WalletOutline',
    color: '$iconSubdued',
    bg: '$bgSubdued',
  } as const;
}

export function KeylessMigrationScanResult(props: IResult) {
  const {
    stage,
    scanScannedCount,
    scanTotalCount,
    foundAssetCount,
    remainingNetworkIds,
    failedScans,
    openingPreview,
    onScanRemainingNetworks,
    onRetryFailedNetworks,
    retried,
    filteredRiskyCount,
    filteredRiskyTokens,
    nonDirectHoldings,
    onRetryScan,
  } = props;
  const intl = useIntl();
  const messages = useMemo(
    () => getKeylessMigrationCopy(intl.locale),
    [intl.locale],
  );
  const copy = messages.step5;
  const remaining = remainingNetworkIds.length;
  const failedNetworks = useMemo(
    () => groupFailedScans(failedScans),
    [failedScans],
  );
  const failed = failedNetworks.size;
  const retry = intl.formatMessage({ id: ETranslations.global_retry });
  const { title, detail } = getScanSummary(props, copy);
  const icon = resultIcon(failed > 0 || stage === 'failed', foundAssetCount);
  const filtered = filteredRiskyTokens?.length || filteredRiskyCount || 0;
  const holdings = foundAssetCount
    ? []
    : holdingRows(nonDirectHoldings, messages.progress.review);
  const holdingNames = holdings.map((row) =>
    row.type === 'reviewHolding' ? row.title : '',
  );
  const hasNotices = remaining || failed || filtered || holdings.length;

  const showFilteredDetails = () => {
    if (!filteredRiskyTokens?.length) return;
    Dialog.show({
      title: copy.filteredTokensTitle(filteredRiskyTokens.length),
      description: copy.filteredTokensHint,
      showCancelButton: false,
      onConfirmText: intl.formatMessage({ id: ETranslations.global_close }),
      renderContent: (
        <ScrollView maxHeight={280} testID="keyless-scan-filtered-list">
          {filteredRiskyTokens.map((token) => (
            <FilteredTokenRow key={token.id} token={token} />
          ))}
        </ScrollView>
      ),
    });
  };

  const showDetails = () => {
    const logos = new Map(
      props.networkIssues?.map(({ networkId, networkLogoURI }) => [
        networkId,
        networkLogoURI,
      ]),
    );
    Dialog.show({
      title: copy.failedScansTitle(failed),
      description: copy.failedScansDesc,
      renderContent: (
        <ScrollView maxHeight={280}>
          {Array.from(failedNetworks, ([networkId, scans]) => (
            <MigrationFailedNetworkRow
              key={networkId}
              networkId={networkId}
              networkName={scans[0].networkName}
              logoURI={logos.get(networkId)}
              failedScans={scans}
              copy={copy}
            />
          ))}
        </ScrollView>
      ),
      onCancelText: intl.formatMessage({ id: ETranslations.global_close }),
      onConfirmText: retry,
      // Scan startup shares the desktop renderer thread with the exit animation.
      onClose: (extra) => {
        if (extra?.flag === 'confirm') onRetryFailedNetworks();
      },
    });
  };

  return (
    <ScrollView flex={1} contentContainerStyle={{ flexGrow: 1 }}>
      <YStack
        flexGrow={1}
        alignItems="center"
        justifyContent="center"
        px="$4"
        $gtMd={{ px: '$10' }}
        py="$6"
        testID={`keyless-migration-scan-${stage}-view`}
      >
        {stage === 'stopped' ? (
          <StoppedProgress
            fraction={
              scanTotalCount > 0 ? scanScannedCount / scanTotalCount : 0
            }
            label={
              scanTotalCount > 0
                ? copy.checksSucceeded(scanScannedCount, scanTotalCount)
                : copy.stopped
            }
          />
        ) : (
          <Stack
            alignItems="center"
            justifyContent="center"
            w="$14"
            h="$14"
            borderRadius="$full"
            bg={icon.bg}
          >
            <Icon name={icon.name} color={icon.color} size="$8" />
          </Stack>
        )}
        <SizableText
          size="$headingXl"
          textAlign="center"
          mt="$4"
          testID={
            foundAssetCount || scanScannedCount
              ? 'keyless-migration-found-count'
              : 'keyless-migration-scan-result-title'
          }
        >
          {title}
        </SizableText>
        {detail ? (
          <SizableText
            size="$bodyMd"
            color="$textSubdued"
            textAlign="center"
            mt="$2"
          >
            {detail}
          </SizableText>
        ) : null}
        {stage === 'failed' ? (
          <Button
            mt="$5"
            variant="secondary"
            onPress={onRetryScan}
            testID="keyless-migration-retry-scan-btn"
          >
            {copy.retryScan}
          </Button>
        ) : null}
        {hasNotices ? (
          <YStack
            w="100%"
            maxWidth={460}
            mt="$6"
            py="$1"
            borderRadius="$4"
            bg="$bgSubdued"
          >
            {remaining ? (
              <ScanNotice
                title={copy.remainingTitle(remaining)}
                testID="keyless-migration-partial-scan-card"
              >
                <Button
                  size="small"
                  $md={noticeButtonMd}
                  variant="secondary"
                  disabled={openingPreview}
                  onPress={onScanRemainingNetworks}
                  testID="keyless-migration-scan-remaining-btn"
                >
                  {foundAssetCount
                    ? copy.scanRemaining
                    : messages.addressSetup.continueScanning}
                </Button>
              </ScanNotice>
            ) : null}
            {failed ? (
              <ScanNotice
                caution
                title={copy.failedScansTitle(failed, retried)}
                testID="keyless-migration-failed-scans-card"
                titleID="keyless-migration-failed-scans-title"
              >
                <XStack alignItems="center" gap="$1">
                  <Button
                    size="small"
                    $md={noticeButtonMd}
                    variant="tertiary"
                    disabled={openingPreview}
                    onPress={showDetails}
                    testID="keyless-scan-failure-details"
                  >
                    {intl.formatMessage({ id: ETranslations.global_details })}
                  </Button>
                  <Button
                    size="small"
                    $md={noticeButtonMd}
                    variant="secondary"
                    disabled={openingPreview}
                    onPress={onRetryFailedNetworks}
                    testID="keyless-migration-retry-failed-scans-btn"
                  >
                    {retry}
                  </Button>
                </XStack>
              </ScanNotice>
            ) : null}
            {filtered > 0 ? (
              <ScanNotice caution title={copy.filteredTokens(filtered)}>
                {filteredRiskyTokens?.length ? (
                  <Button
                    size="small"
                    $md={noticeButtonMd}
                    variant="tertiary"
                    disabled={openingPreview}
                    onPress={showFilteredDetails}
                    testID="keyless-scan-filtered-details"
                  >
                    {intl.formatMessage({ id: ETranslations.global_details })}
                  </Button>
                ) : null}
              </ScanNotice>
            ) : null}
            {holdings.length ? (
              <ScanNotice title={copy.separateHoldings(holdingNames)}>
                <Button
                  size="small"
                  $md={noticeButtonMd}
                  variant="secondary"
                  testID="keyless-migration-scan-holdings-btn"
                  onPress={() =>
                    showMigrationReviewDetails({
                      title: messages.progress.resultStatuses.holdings,
                      rows: holdings,
                      copy: messages,
                      description: copy.holdingsHint,
                      close: intl.formatMessage({
                        id: ETranslations.global_close,
                      }),
                    })
                  }
                >
                  {intl.formatMessage({ id: ETranslations.global_view })}
                </Button>
              </ScanNotice>
            ) : null}
          </YStack>
        ) : null}
      </YStack>
    </ScrollView>
  );
}
