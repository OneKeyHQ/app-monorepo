import { useCallback, useEffect, useMemo, useRef } from 'react';

import { useIntl } from 'react-intl';

import { Toast } from '@onekeyhq/components';
import { useIsMounted } from '@onekeyhq/kit/src/hooks/useIsMounted';
import { useSwapEntryNetworks } from '@onekeyhq/kit/src/hooks/useSwapEntryNetworks';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  getSwapEntryNetworkSupport,
  isSwapEntryDisabledToken,
} from '@onekeyhq/shared/src/utils/swapEntryUtils';
import type { ISwapNetwork } from '@onekeyhq/shared/types/swap/types';

export type ITokenDetailsSwapCandidate = {
  networkId?: string;
  contractAddress?: string;
  isNative?: boolean;
  networkName?: string;
  // The network rules Swap out itself (vault settings), whatever the catalog says.
  networkUnsupported?: boolean;
};

function pickSwapCandidate<T extends ITokenDetailsSwapCandidate>(
  candidates: T[],
  swapNetworks?: ISwapNetwork[],
) {
  return candidates.find(
    (candidate) =>
      !candidate.networkUnsupported &&
      !isSwapEntryDisabledToken(candidate) &&
      getSwapEntryNetworkSupport({
        networkId: candidate.networkId,
        swapNetworks,
      }) !== 'unsupported',
  );
}

// The token details Swap action: which of the token's networks Swap opens with
// (`candidates` in order of preference), and why it cannot when none is left.
// The catalog is read from Swap's cache; when there is none the network is
// checked on press. `isActive` is off while the page is kept mounted out of
// view (another pager tab, a covered route).
export function useTokenDetailsSwapEntry<T extends ITokenDetailsSwapCandidate>({
  candidates,
  isActive = true,
}: {
  candidates: T[];
  isActive?: boolean;
}) {
  const intl = useIntl();
  const { swapNetworks, refreshSwapNetworks } = useSwapEntryNetworks({
    fetchWhenMissing: false,
  });

  const swapCandidate = useMemo(
    () => pickSwapCandidate(candidates, swapNetworks),
    [candidates, swapNetworks],
  );
  const unavailableReason = useMemo(() => {
    const only = candidates.length === 1 ? candidates[0] : undefined;
    // One network that Swap lacks is named; a token Swap cannot trade is not
    // the network's doing.
    return only?.networkName && !isSwapEntryDisabledToken(only)
      ? intl.formatMessage(
          { id: ETranslations.swap_network_not_supported__msg },
          { network: only.networkName },
        )
      : intl.formatMessage({ id: ETranslations.swap_token_not_supported__msg });
  }, [candidates, intl]);
  const swapUnavailableReason =
    candidates.length && !swapCandidate ? unavailableReason : undefined;

  const hasCatalogUnsupportedCandidate = candidates.some(
    (candidate) =>
      getSwapEntryNetworkSupport({
        networkId: candidate.networkId,
        swapNetworks,
      }) === 'unsupported',
  );
  useEffect(() => {
    // The cached catalog may predate a network Swap has added since.
    if (hasCatalogUnsupportedCandidate) void refreshSwapNetworks();
  }, [hasCatalogUnsupportedCandidate, refreshSwapNetworks]);

  const isMountedRef = useIsMounted();
  const isActiveRef = useRef(isActive);
  isActiveRef.current = isActive;
  const isCheckingRef = useRef(false);
  const pressSwap = useCallback(
    async (openSwap: (candidate: T) => void | Promise<void>) => {
      if (swapUnavailableReason) {
        Toast.message({ title: swapUnavailableReason });
        return;
      }
      if (!swapCandidate) return;
      if (
        getSwapEntryNetworkSupport({
          networkId: swapCandidate.networkId,
          swapNetworks,
        }) !== 'unknown'
      ) {
        await openSwap(swapCandidate);
        return;
      }
      if (isCheckingRef.current) return;
      isCheckingRef.current = true;
      try {
        // A failed refresh leaves the decision to Swap, as before.
        const refreshed = await refreshSwapNetworks();
        // The user has moved on while the check was pending.
        if (!isMountedRef.current || !isActiveRef.current) return;
        const confirmed = pickSwapCandidate(candidates, refreshed);
        if (!confirmed) {
          Toast.message({ title: unavailableReason });
          return;
        }
        await openSwap(confirmed);
      } finally {
        isCheckingRef.current = false;
      }
    },
    [
      candidates,
      isMountedRef,
      refreshSwapNetworks,
      swapCandidate,
      swapNetworks,
      swapUnavailableReason,
      unavailableReason,
    ],
  );

  return { swapCandidate, swapUnavailableReason, pressSwap };
}
