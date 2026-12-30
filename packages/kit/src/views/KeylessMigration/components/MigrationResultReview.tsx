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
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { positiveValue } from '@onekeyhq/shared/src/utils/keylessMigrationOrder';
import { EKeylessMigrationItemStatus } from '@onekeyhq/shared/types/keylessMigration';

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
