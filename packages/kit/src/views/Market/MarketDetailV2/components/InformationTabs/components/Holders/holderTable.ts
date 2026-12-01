import { toNativeListText } from '@onekeyhq/kit/src/utils/nativeListText';
import type { IMarketHolderListItem } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/hooks/useMarketHolders.utils';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { numberFormatAsRenderText } from '@onekeyhq/shared/src/utils/numberUtils';

import type {
  DataColumn,
  DataRow,
  NativeListTableColumn,
} from '@onekeyfe/react-native-native-list';

export function holderLayout(width: number) {
  const paddingLeft = 20;
  const widePaddingRight = 12;
  const contentWidth = width - paddingLeft - widePaddingRight;
  // Keep the existing rank and address minima and one value-width per metric.
  const wide = contentWidth >= 40 + 200 + 3 * 80;
  const paddingRight = wide ? widePaddingRight : paddingLeft;
  const rankWidth = wide ? Math.max(40, Math.floor(contentWidth * 0.05)) : 28;
  const addressWidth = wide
    ? Math.max(200, Math.floor(contentWidth * 0.2))
    : undefined;
  const metricWidth = Math.floor(
    (contentWidth - rankWidth - (addressWidth ?? 0)) / 3,
  );
  return {
    wide,
    rankWidth,
    addressWidth,
    percentageWidth: wide ? metricWidth : 56,
    amountWidth: wide ? metricWidth : undefined,
    valueWidth: wide
      ? contentWidth - rankWidth - (addressWidth ?? 0) - 2 * metricWidth
      : 80,
    gap: wide ? 0 : 12,
    paddingLeft,
    paddingRight,
    // NativeList applies padding symmetrically, so the list wrapper supplies the difference.
    listInsetLeft: paddingLeft - paddingRight,
    rowHeight: wide ? 40 : 52,
  };
}

function formattedAmount(value: string, currency?: string) {
  const options = {
    formatter: 'marketCap',
    formatterOptions: { currency },
  } as const;
  return toNativeListText(
    numberFormatAsRenderText(value, options) || '-',
    true,
  );
}

function holderPercentage(value?: string) {
  if (!value) return '-';
  return value === '0.00' ? '<0.01%' : `${value}%`;
}

export function holderRowKey(networkId: string, address: string) {
  return `${networkId}:${address}`;
}

export function buildHolderRow(
  holder: IMarketHolderListItem,
  index: number,
  networkId: string,
  layout: ReturnType<typeof holderLayout>,
  actions: NonNullable<NativeListTableColumn['actions']>,
  alternateBackground?: string,
): DataRow {
  const { accountAddress, percentage } = holder;
  const rank: DataColumn = {
    key: 'rank',
    text: `${layout.wide ? '#' : ''}${holder.listRank ?? index + 1}`,
    tone: 'secondary',
  };
  const address: DataColumn = {
    key: 'address',
    text: accountUtils.shortenAddress({
      address: accountAddress,
      leadingLength: 6,
      trailingLength: 4,
    }),
  };
  const share: DataColumn = {
    key: 'share',
    text: holderPercentage(percentage),
    alignment: 'end',
  };
  const fiat: DataColumn = {
    key: 'value',
    ...formattedAmount(holder.fiatValue, '$'),
    alignment: 'end',
  };
  return {
    type: 'dataRow',
    key: holderRowKey(networkId, accountAddress),
    height: layout.rowHeight,
    separator: false,
    backgroundColor: layout.wide && index % 2 ? alternateBackground : undefined,
    columns: [rank, address, share, fiat],
    tableColumns: [
      { ...rank, width: layout.rankWidth },
      {
        ...address,
        width: layout.addressWidth,
        actions,
        actionPlacement: layout.wide ? 'inline' : 'below',
      },
      { ...share, width: layout.percentageWidth },
      ...(layout.wide
        ? [
            {
              key: 'amount',
              width: layout.amountWidth,
              ...formattedAmount(holder.amount),
              alignment: 'end' as const,
            },
          ]
        : []),
      { ...fiat, width: layout.valueWidth },
    ],
    style: {
      horizontalPadding: layout.paddingRight,
      verticalPadding: 0,
      columnGap: layout.gap,
      columns: { fontSize: 14, lineHeight: 20, fontWeight: 'regular' },
    },
  };
}
