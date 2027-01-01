import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { ISupportContextInput } from '@onekeyhq/shared/src/modules3rdParty/intercom/supportContext';
import {
  formatDateWithTimeZone,
  formatRelativeDate,
  formatTime,
} from '@onekeyhq/shared/src/utils/dateUtils';
import { numberFormat } from '@onekeyhq/shared/src/utils/numberUtils';
import type { IHeadlessBuyOrder } from '@onekeyhq/shared/types/fiatCrypto';

import { formatPrice } from './DetailRow';
import { getHeadlessBuyOrderStatusLabelId } from './OrderStatusBadge';
import { getProviderDisplayName } from './ProviderLogo';

import type { IntlShape } from 'react-intl';

// "Buy ETH · $100.00" — banner rows, list rows and the detail header.
export function formatHeadlessBuyOrderTitle(
  intl: IntlShape,
  order: IHeadlessBuyOrder,
): string {
  return intl.formatMessage(
    { id: ETranslations.buy_order_summary__title },
    { token: order.tokenSymbol, amount: formatPrice(order.fiatAmount) },
  );
}

// "Today 14:02" / "2026/10/12 09:30" — the moment the order was submitted.
export function formatHeadlessBuyOrderTime(order: IHeadlessBuyOrder): string {
  const date = new Date(order.submittedAt ?? order.createdAt);
  return `${formatRelativeDate(date)} ${formatTime(date, {
    hideSeconds: true,
  })}`;
}

// What support gets with this order, once the user agrees to send it.
export function getHeadlessBuyOrderSupportContext(
  intl: IntlShape,
  order: IHeadlessBuyOrder,
): ISupportContextInput {
  const amount = order.outAmount ?? order.payout;
  const received =
    amount === undefined
      ? order.tokenSymbol
      : numberFormat(String(amount), {
          formatter: 'balance',
          formatterOptions: { tokenSymbol: order.tokenSymbol },
        });
  return {
    key: `buy:${order.transactionId}`,
    title: 'buyOrder',
    description: `${formatPrice(order.fiatAmount)} → ${received}`,
    fields: [
      {
        name: 'status',
        value: intl.formatMessage({
          id: getHeadlessBuyOrderStatusLabelId(order.status),
        }),
      },
      { name: 'orderId', value: order.transactionId },
      {
        name: 'provider',
        value: order.providerName && getProviderDisplayName(order.providerName),
      },
      {
        name: 'createdAt',
        value: formatDateWithTimeZone(order.submittedAt ?? order.createdAt),
      },
      { name: 'txHash', value: order.transactionHash },
      { name: 'statusCode', value: order.rawStatus },
    ],
  };
}
