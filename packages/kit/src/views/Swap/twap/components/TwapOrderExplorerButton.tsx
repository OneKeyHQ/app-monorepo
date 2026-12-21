import { useEffect, useRef, useState } from 'react';

import axios from 'axios';
import { useIntl } from 'react-intl';

import { IconButton } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';
import { isTransientNetworkLikeError } from '@onekeyhq/shared/src/utils/transientNetworkErrorUtils';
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

function isTransientError(error: unknown) {
  if (axios.isCancel(error)) return false;
  const status = axios.isAxiosError(error) ? error.response?.status : undefined;
  if (status !== undefined)
    return status === 408 || status === 429 || (status >= 500 && status < 600);
  return isTransientNetworkLikeError(error);
}

// CoW Explorer identifies the whole schedule by its indexed event ID.
// The creation tx and the individual parts' UIDs link to different pages.
async function fetchTwapEvent(
  variables: ITwapEventQuery,
  signal: AbortSignal,
): Promise<{ eventId: string } | 'retry' | undefined> {
  const { data } = await axios.post<{
    errors?: unknown;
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
  const errors = data?.errors;
  if (
    !Array.isArray(items) ||
    (errors !== undefined && (!Array.isArray(errors) || errors.length > 0))
  ) {
    return undefined;
  }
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

function TwapExplorerLink({
  chainId,
  prefix,
  hash,
  txHash,
  isFocused,
  isEnded,
}: ITwapEventQuery & {
  prefix: string;
  isFocused: boolean;
  isEnded: boolean;
}) {
  const intl = useIntl();
  const [eventId, setEventId] = useState<string>();
  const [retrying, setRetrying] = useState(false);
  const progress = useRef({ sent: 0, retryAt: 0, done: false });
  // An order can end while its initial lookup is still resolving.
  const shouldQuery = isFocused && (!retrying || !isEnded);

  useEffect(() => {
    const lookup = progress.current;
    if (lookup.done) return;
    if (!shouldQuery) {
      // Refocusing after a cancelled first request also counts as a retry.
      if (lookup.sent) setRetrying(true);
      return;
    }
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;

    const run = async () => {
      // A blur can cancel an issued request, but cannot restore its attempt.
      const delay = RETRY_DELAYS_MS[lookup.sent];
      lookup.sent += 1;
      if (delay) lookup.retryAt = Date.now() + delay;
      else lookup.done = true;
      const result = await fetchTwapEvent(
        { chainId, hash, txHash },
        controller.signal,
      ).catch((error: unknown) =>
        isTransientError(error) ? ('retry' as const) : undefined,
      );
      if (controller.signal.aborted) return;
      if (result === 'retry' && delay) {
        setRetrying(true);
        lookup.retryAt = Date.now() + delay;
        timer = setTimeout(() => void run(), delay);
      } else {
        lookup.done = true;
        if (result && result !== 'retry') setEventId(result.eventId);
      }
    };
    const remaining = lookup.retryAt - Date.now();
    if (remaining > 0) timer = setTimeout(() => void run(), remaining);
    else void run();
    return () => {
      if (timer) clearTimeout(timer);
      controller.abort();
    };
  }, [chainId, hash, txHash, shouldQuery]);

  if (!eventId) return null;

  const url = `https://explorer.cow.fi${prefix}/twap/${eventId}`;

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
  const network = COW_NETWORKS.get(order.networkId);
  const hash = normalizeHash(
    order.cowTwapHash || order.lastState?.singleOrderHash,
  );
  const txHash = normalizeHash(order.createTxId);
  if (!network || !hash || !txHash) return null;

  return (
    <TwapExplorerLink
      key={`${network.chainId}:${hash}:${txHash}`}
      chainId={network.chainId}
      prefix={network.prefix}
      hash={hash}
      txHash={txHash}
      isFocused={isFocused}
      isEnded={isEnded}
    />
  );
}
