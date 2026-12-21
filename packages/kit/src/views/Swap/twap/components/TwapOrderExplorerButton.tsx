import { useEffect, useState } from 'react';

import axios from 'axios';
import { useIntl } from 'react-intl';

import { IconButton } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';
import type { ISwapTwapLocalOrder } from '@onekeyhq/shared/types/swap/twapTypes';

const COW_NETWORKS = new Map([
  ['evm--1', { chainId: 1, prefix: '' }],
  ['evm--42161', { chainId: 42_161, prefix: '/arb1' }],
  ['evm--8453', { chainId: 8453, prefix: '/base' }],
]);

const HASH_PATTERN = /^0x[0-9a-f]{64}$/i;

function normalizeHash(value: unknown) {
  return typeof value === 'string' && HASH_PATTERN.test(value)
    ? value.toLowerCase()
    : undefined;
}

type ITwapEventQuery = {
  chainId: number;
  hash: string;
  txHash: string;
};

type ITwapEvent = ITwapEventQuery & { eventId: string };

// CoW Explorer identifies the whole schedule by its indexed event ID.
// The creation tx and the individual parts' UIDs link to different pages.
async function fetchTwapEvent(variables: ITwapEventQuery, signal: AbortSignal) {
  const { data } = await axios.post<{
    data?: {
      programmaticOrders?: {
        items: ITwapEvent[];
      };
    };
  }>(
    'https://programmatic-orders.cow.fi/',
    {
      query: `query TwapEvent($chainId: Int!, $hash: String!, $txHash: String!) {
        programmaticOrders(
          where: { chainId: $chainId, hash: $hash, txHash: $txHash, orderType: TWAP }
          limit: 2
        ) {
          items { eventId chainId hash txHash }
        }
      }`,
      variables,
    },
    { timeout: 10_000, signal },
  );
  const items = data.data?.programmaticOrders?.items;
  const match = items?.[0];
  if (
    !Array.isArray(items) ||
    items.length !== 1 ||
    typeof match?.eventId !== 'string' ||
    !/^\d{60,78}$/.test(match.eventId)
  ) {
    return undefined;
  }
  return match;
}

export function TwapOrderExplorerButton({
  order,
}: {
  order: ISwapTwapLocalOrder;
}) {
  const intl = useIntl();
  const network = COW_NETWORKS.get(order.networkId);
  const hash = normalizeHash(
    order.cowTwapHash || order.lastState?.singleOrderHash,
  );
  const txHash = normalizeHash(order.createTxId);
  const [event, setEvent] = useState<ITwapEvent>();

  useEffect(() => {
    if (!network || !hash || !txHash) {
      return;
    }
    const controller = new AbortController();
    void fetchTwapEvent(
      { chainId: network.chainId, hash, txHash },
      controller.signal,
    ).then(
      (match) => {
        if (!controller.signal.aborted) setEvent(match);
      },
      // A lookup failure should not interrupt viewing the order.
      () => undefined,
    );
    return () => controller.abort();
  }, [network, hash, txHash]);

  if (
    !network ||
    !hash ||
    !txHash ||
    !event ||
    event.chainId !== network.chainId ||
    event.hash !== hash ||
    event.txHash !== txHash
  ) {
    return null;
  }

  const url = `https://explorer.cow.fi${network.prefix}/twap/${event.eventId}`;

  const title = intl.formatMessage({
    id: ETranslations.global_view_in_blockchain_explorer,
  });

  return (
    <IconButton
      testID="swap-twap-detail-explorer"
      title={title}
      aria-label={title}
      variant="tertiary"
      hotKey
      icon="OpenOutline"
      iconSize="$4"
      size="small"
      onPress={() => openUrlExternal(url)}
    />
  );
}
