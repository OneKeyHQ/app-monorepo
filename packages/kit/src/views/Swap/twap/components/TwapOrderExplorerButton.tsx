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

const RETRY_DELAYS_MS = [30_000, 60_000];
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

type ITwapLookup = ITwapEventQuery & {
  eventId?: string;
  nextAttempt?: number;
};

function isTransientError(error: unknown) {
  if (!axios.isAxiosError(error) || axios.isCancel(error)) return false;
  const status = error.response?.status;
  if (status !== undefined)
    return status === 408 || status === 429 || status >= 500;
  return (
    error.code === 'ERR_NETWORK' ||
    error.code === 'ECONNABORTED' ||
    error.code === 'ETIMEDOUT'
  );
}

// CoW Explorer identifies the whole schedule by its indexed event ID.
// The creation tx and the individual parts' UIDs link to different pages.
async function fetchTwapEvent(
  variables: ITwapEventQuery,
  signal: AbortSignal,
): Promise<{ eventId: string } | 'retry' | undefined> {
  const { data } = await axios.post<{
    errors?: unknown[];
    data?: {
      programmaticOrders?: {
        items: (ITwapEventQuery & { eventId: string })[];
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
  const items = data?.data?.programmaticOrders?.items;
  if (!Array.isArray(items) || data.errors?.length) return undefined;
  if (!items.length) return 'retry';
  const match = items[0];
  if (
    items.length !== 1 ||
    match?.chainId !== variables.chainId ||
    normalizeHash(match.hash) !== variables.hash ||
    normalizeHash(match.txHash) !== variables.txHash ||
    typeof match.eventId !== 'string' ||
    !/^\d{60,78}$/.test(match.eventId)
  ) {
    return undefined;
  }
  return { eventId: match.eventId };
}

export function TwapOrderExplorerButton({
  order,
  isFocused,
  isEnded,
}: {
  order: Pick<
    ISwapTwapLocalOrder,
    'networkId' | 'cowTwapHash' | 'lastState' | 'createTxId'
  >;
  isFocused: boolean;
  isEnded: boolean;
}) {
  const intl = useIntl();
  const network = COW_NETWORKS.get(order.networkId);
  const hash = normalizeHash(
    order.cowTwapHash || order.lastState?.singleOrderHash,
  );
  const txHash = normalizeHash(order.createTxId);
  const [lookup, setLookup] = useState<ITwapLookup>();
  // Hide a previous transaction's link before the new effect runs.
  const current =
    lookup &&
    lookup.chainId === network?.chainId &&
    lookup.hash === hash &&
    lookup.txHash === txHash
      ? lookup
      : undefined;
  const attempt = current?.nextAttempt ?? 0;
  const shouldQuery = isFocused && (!current || (!isEnded && attempt > 0));

  useEffect(() => {
    if (!shouldQuery || !network || !hash || !txHash) return;
    const query = { chainId: network.chainId, hash, txHash };
    const controller = new AbortController();
    const run = async () => {
      const result = await fetchTwapEvent(query, controller.signal).catch(
        (error: unknown) =>
          isTransientError(error) ? ('retry' as const) : undefined,
      );
      if (controller.signal.aborted) return;
      if (result === 'retry') {
        const nextAttempt =
          attempt < RETRY_DELAYS_MS.length ? attempt + 1 : undefined;
        setLookup({ ...query, nextAttempt });
      } else {
        setLookup({ ...query, ...result });
      }
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (attempt) {
      timer = setTimeout(() => void run(), RETRY_DELAYS_MS[attempt - 1]);
    } else {
      void run();
    }
    return () => {
      if (timer) clearTimeout(timer);
      controller.abort();
    };
  }, [network, hash, txHash, shouldQuery, attempt]);

  if (!network || !current?.eventId) return null;

  const url = `https://explorer.cow.fi${network.prefix}/twap/${current.eventId}`;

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
