import { useMemo } from 'react';

import { useIntl } from 'react-intl';

import {
  DashText,
  Icon,
  Notice,
  SizableText,
  Stack,
  XStack,
} from '@onekeyhq/components';
import type { ITableColumn } from '@onekeyhq/kit/src/components/ListView/TableList';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { BorrowTableList } from '@onekeyhq/kit/src/views/Borrow/components/BorrowTableList';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IBorrowEModeAsset } from '@onekeyhq/shared/types/staking';

import type { IEModeRow } from './emodeUtils';

function CapabilityBadge({
  available,
  accessibilityLabel,
}: {
  available: boolean;
  accessibilityLabel: string;
}) {
  return (
    <Stack
      accessible
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="text"
    >
      <Icon
        name={available ? 'Checkmark2SmallOutline' : 'MinusSmallOutline'}
        size="$5"
        w="$5"
        h="$5"
        br="$1"
        bg={available ? '$bgSuccess' : '$bgSubdued'}
        color={available ? '$iconSuccess' : '$iconSubdued'}
      />
    </Stack>
  );
}

// The dashed underline carries the "there is more to read here" cue that an
// info icon used to, without spending a second glyph of column width — these
// columns are only 76–104px wide. The column Stack centers this via its
// `align`, so the label needs no wrapper of its own.
function CapabilityHeader({
  label,
  tooltip,
}: {
  label: string;
  tooltip: string;
}) {
  return (
    <DashText
      size="$bodySmMedium"
      color="$textSubdued"
      dashColor="$borderStrong"
      dashThickness={0.5}
      numberOfLines={1}
      tooltip={tooltip}
    >
      {label}
    </DashText>
  );
}

export function EModeAssetsTable({ row }: { row: IEModeRow }) {
  const intl = useIntl();
  const columns = useMemo<ITableColumn<IBorrowEModeAsset>[]>(
    () => [
      {
        key: 'asset',
        label: intl.formatMessage({ id: ETranslations.global_asset }),
        flex: 1,
        minWidth: 0,
        render: (asset) => (
          <XStack ai="center" gap="$2" flex={1} minWidth={0}>
            <Stack flexShrink={0}>
              <Token
                size="md"
                tokenImageUri={asset.token.logoURI}
                symbol={asset.token.symbol}
              />
            </Stack>
            <SizableText
              size="$bodyMdMedium"
              flex={1}
              minWidth={0}
              numberOfLines={1}
            >
              {asset.token.symbol}
            </SizableText>
          </XStack>
        ),
      },
      {
        key: 'boostLtv',
        flex: '0 1 auto',
        minWidth: 76,
        maxWidth: 104,
        align: 'center',
        renderHeader: () => (
          <CapabilityHeader
            label={intl.formatMessage({
              id: ETranslations.boosted_ltv__title,
            })}
            tooltip={intl.formatMessage({
              id: ETranslations.defi_emode_collateral_capability__tooltip,
            })}
          />
        ),
        render: (asset) => (
          <CapabilityBadge
            available={asset.boostedLTV}
            accessibilityLabel={[
              asset.token.symbol,
              intl.formatMessage({ id: ETranslations.boosted_ltv__title }),
              intl.formatMessage({
                id: asset.boostedLTV
                  ? ETranslations.global_available
                  : ETranslations.global_not_available,
              }),
            ].join(', ')}
          />
        ),
      },
      {
        key: 'borrowable',
        flex: '0 1 auto',
        minWidth: 76,
        maxWidth: 104,
        align: 'center',
        renderHeader: () => (
          <CapabilityHeader
            label={intl.formatMessage({ id: ETranslations.defi_borrowable })}
            tooltip={intl.formatMessage({
              id: ETranslations.defi_emode_borrow_capability__tooltip,
            })}
          />
        ),
        render: (asset) => (
          <CapabilityBadge
            available={asset.borrowable}
            accessibilityLabel={intl.formatMessage(
              {
                id: asset.borrowable
                  ? ETranslations.defi_emode_can_borrow__a11y
                  : ETranslations.defi_emode_cannot_borrow__a11y,
              },
              { symbol: asset.token.symbol },
            )}
          />
        ),
      },
    ],
    [intl],
  );

  if (row.isOff) {
    return (
      <Notice
        type="default"
        title={intl.formatMessage({
          id: ETranslations.defi_emode_off_assets__desc,
        })}
      />
    );
  }

  return (
    <BorrowTableList<IBorrowEModeAsset>
      columns={columns}
      data={row.assets ?? []}
      emptyContent={intl.formatMessage({
        id: ETranslations.defi_emode_no_supported_assets,
      })}
      listProps={{
        keyExtractor: (asset) => asset.reserveAddress,
        rowGap: '$2',
        headerProps: {
          px: '$1.5',
          mx: '$0',
        },
        listItemProps: {
          px: '$1.5',
          mx: '$0',
        },
      }}
    />
  );
}
