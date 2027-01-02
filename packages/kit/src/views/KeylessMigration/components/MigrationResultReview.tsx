import { useState } from 'react';

import { useIntl } from 'react-intl';

import {
  Dialog,
  Icon,
  IconButton,
  NumberSizeableText,
  ScrollView,
  SizableText,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { NetworkAvatarBase } from '@onekeyhq/kit/src/components/NetworkAvatar';
import { getListedNetworkMap } from '@onekeyhq/shared/src/config/networkIds';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { positiveValue } from '@onekeyhq/shared/src/utils/keylessMigrationOrder';
import {
  EKeylessMigrationItemStatus,
  type IKeylessMigrationFailedScan,
} from '@onekeyhq/shared/types/keylessMigration';

import { formatPreviewValue } from '../migrationPreview';

import { MigrationSourceInfo } from './MigrationGroup';

import type { getKeylessMigrationCopy } from '../keylessSunsetCopy';
import type { IReviewRow } from '../migrationResults';

type ICopy = ReturnType<typeof getKeylessMigrationCopy>;

export function showMigrationReviewDetails({
  title,
  rows,
  copy,
  description,
  close,
}: {
  title: string;
  rows: IReviewRow[];
  copy: ICopy;
  description: string;
  close: string;
}) {
  Dialog.show({
    title,
    description,
    showCancelButton: false,
    onConfirmText: close,
    renderContent: (
      <ScrollView maxHeight={350}>
        {rows.map((row) => (
          <MigrationResultReviewRow key={row.id} row={row} copy={copy} />
        ))}
      </ScrollView>
    ),
  });
}

const HOLDING_ICONS = {
  nft: 'ImageMountainsOutline',
  perps: 'ChartTrendingUpOutline',
  defi: 'CoinsOutline',
} as const;

export function MigrationFailedNetworkRow({
  networkId,
  networkName,
  logoURI,
  failedScans,
  copy,
  hint,
}: {
  networkId: string;
  networkName: string;
  logoURI?: string;
  failedScans: IKeylessMigrationFailedScan[];
  copy: ICopy['step5'];
  hint?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const timedOut =
    failedScans.length > 0 &&
    failedScans.every(({ errorMessage }) =>
      /time(d)?\s*out|超时/i.test(errorMessage),
    );
  const status = timedOut ? copy.timeout : copy.balanceQueryFailed;
  return (
    <YStack testID={`keyless-review-network-${networkId}`} minWidth={0}>
      <XStack
        testID={`keyless-scan-error-toggle-${networkId}`}
        render={
          <button type="button" aria-label={`${networkName} · ${status}`} />
        }
        role="button"
        focusable
        aria-expanded={expanded}
        onPress={() => setExpanded((open) => !open)}
        cursor="pointer"
        hoverStyle={{ bg: '$bgHover' }}
        pressStyle={{ opacity: 0.7 }}
        borderWidth={0}
        borderRadius="$2"
        bg="$transparent"
        minHeight={44}
        alignItems="center"
        gap="$2"
        px="$1"
        py="$1.5"
      >
        <NetworkAvatarBase
          size="$6"
          networkName={networkName}
          logoURI={logoURI || getListedNetworkMap()[networkId]?.logoURI || ''}
        />
        <SizableText
          flex={1}
          minWidth={0}
          textAlign="left"
          size="$bodyMdMedium"
        >
          {networkName}
        </SizableText>
        <SizableText
          maxWidth="52%"
          size="$bodySm"
          textAlign="right"
          color="$textCaution"
        >
          {status}
        </SizableText>
        <Icon
          name={
            expanded ? 'ChevronDownSmallOutline' : 'ChevronRightSmallOutline'
          }
          size="$4"
          color="$iconSubdued"
        />
      </XStack>
      {expanded ? (
        <YStack gap="$2" p="$2.5" mb="$1" borderRadius="$2" bg="$bgSubdued">
          {failedScans.length ? (
            failedScans.map(({ accountId, accountName, errorMessage }) => (
              <YStack key={accountId} gap="$0.5" minWidth={0}>
                <SizableText size="$bodySmMedium">
                  {accountName || accountId}
                </SizableText>
                <SizableText
                  size="$bodySm"
                  color="$textSubdued"
                  selectable
                  style={
                    platformEnv.isNative
                      ? undefined
                      : { overflowWrap: 'anywhere' }
                  }
                >
                  {errorMessage?.trim() ? errorMessage : copy.noErrorDetails}
                </SizableText>
              </YStack>
            ))
          ) : (
            <SizableText size="$bodySm" color="$textSubdued">
              {copy.noErrorDetails}
            </SizableText>
          )}
        </YStack>
      ) : null}
      {hint ? (
        <SizableText size="$bodySm" color="$textSubdued" pl="$9" pb="$2">
          {hint}
        </SizableText>
      ) : null}
    </YStack>
  );
}

export function MigrationResultReviewRow({
  row,
  copy,
}: {
  row: IReviewRow;
  copy: ICopy;
}) {
  const intl = useIntl();
  if (row.type === 'reviewAsset') {
    const { asset } = row;
    const showReason =
      asset.status === EKeylessMigrationItemStatus.UnsupportedTarget;
    const title = copy.preview.unavailableTitle(asset.symbol);
    return (
      <XStack
        testID={`keyless-review-asset-${row.id}`}
        alignItems="center"
        gap="$2"
        px="$4"
        py="$2.5"
      >
        <NetworkAvatarBase
          size="$6"
          networkName={asset.networkName}
          logoURI={asset.networkLogoURI ?? ''}
        />
        <YStack flex={1} minWidth={0} gap="$1">
          <SizableText size="$bodyMdMedium" numberOfLines={1}>
            {asset.networkName}
          </SizableText>
          <XStack>
            <MigrationSourceInfo compact asset={asset} />
          </XStack>
        </YStack>
        <YStack maxWidth="45%" alignItems="flex-end" gap="$0.5">
          <NumberSizeableText
            size="$bodyMdMedium"
            formatter="balance"
            formatterOptions={{ tokenSymbol: asset.symbol }}
            numberOfLines={1}
          >
            {asset.balanceParsed}
          </NumberSizeableText>
          {positiveValue(asset.fiatValue) ? (
            <SizableText numberOfLines={1} color="$textSubdued" size="$bodySm">
              {formatPreviewValue(asset.fiatValue)}
            </SizableText>
          ) : null}
        </YStack>
        {showReason ? (
          <IconButton
            testID={`keyless-review-reason-${row.id}`}
            icon="InfoCircleOutline"
            variant="tertiary"
            size="small"
            iconProps={{ color: '$iconSubdued' }}
            aria-label={title}
            onPress={() =>
              Dialog.show({
                title,
                description: copy.preview.unavailableReason(asset),
                showCancelButton: false,
                onConfirmText: intl.formatMessage({
                  id: ETranslations.global_got_it,
                }),
              })
            }
          />
        ) : null}
      </XStack>
    );
  }
  if (row.type === 'reviewNetwork' && row.failedScans) {
    return (
      <MigrationFailedNetworkRow
        networkId={row.id}
        networkName={row.name}
        logoURI={row.logoURI}
        failedScans={row.failedScans}
        copy={copy.step5}
        hint={row.hint}
      />
    );
  }
  const isNetwork = row.type === 'reviewNetwork';
  return (
    <XStack
      testID={`keyless-review-${isNetwork ? 'network' : 'holding'}-${row.id}`}
      alignItems="flex-start"
      gap="$2.5"
      px="$4"
      py="$2.5"
    >
      {isNetwork ? (
        <NetworkAvatarBase
          size="$6"
          networkName={row.name}
          logoURI={row.logoURI ?? ''}
        />
      ) : (
        <Stack
          width="$6"
          height="$6"
          alignItems="center"
          justifyContent="center"
        >
          <Icon name={HOLDING_ICONS[row.id]} size="$5" color="$iconSubdued" />
        </Stack>
      )}
      <YStack flex={1} minWidth={0} gap="$1">
        <XStack alignItems="center" gap="$2">
          <SizableText flex={1} size="$bodyMdMedium">
            {isNetwork ? row.name : row.title}
          </SizableText>
          {!isNetwork ? (
            <SizableText numberOfLines={1} maxWidth="55%" size="$bodyMdMedium">
              {row.value}
            </SizableText>
          ) : null}
        </XStack>
        <SizableText size="$bodySm" color="$textSubdued">
          {row.hint}
        </SizableText>
      </YStack>
    </XStack>
  );
}
