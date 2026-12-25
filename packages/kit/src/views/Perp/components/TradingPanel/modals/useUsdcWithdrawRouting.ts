import { useEffect, useMemo, useRef, useState } from 'react';

import { onVisibilityStateChange } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import {
  usePerpsCommonConfigPersistAtom,
  usePerpsCustomSettingsAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import {
  DEFAULT_USDC_WITHDRAW_DESTINATION_ID,
  USDC_WITHDRAW_DESTINATIONS,
  getUsdcWithdrawDestination,
} from '@onekeyhq/shared/types/hyperliquid/perp.constants';

// Only a display hint across modal mounts. A new form must confirm its own route.
let lastArbitrumRoute:
  | { route: 'bridge' | 'cctp'; fetchedAt: number }
  | undefined;
const ROUTE_PREVIEW_TTL_MS = 5 * 60_000;

export function useUsdcWithdrawRouting({
  enabled,
  isSubmitting,
  onRoutingChange,
}: {
  enabled: boolean;
  isSubmitting: boolean;
  onRoutingChange: () => void;
}) {
  const [{ perpConfigCommon }] = usePerpsCommonConfigPersistAtom();
  const [settings, setSettings] = usePerpsCustomSettingsAtom();
  const serverForceLegacy = perpConfigCommon.withdrawChannel === 'legacy';
  const [forceLegacyUsdcWithdraw, setForceLegacyUsdcWithdraw] =
    useState(serverForceLegacy);

  // Keep the form stable while the user is signing. The background validates
  // the current policy before signing and never changes an in-flight action.
  useEffect(() => {
    if (!isSubmitting) {
      setForceLegacyUsdcWithdraw(serverForceLegacy);
    }
  }, [isSubmitting, serverForceLegacy]);

  const saved = getUsdcWithdrawDestination(
    settings.lastUsdcWithdrawDestinationId,
  );
  const withdrawDestinationId =
    forceLegacyUsdcWithdraw || !saved
      ? DEFAULT_USDC_WITHDRAW_DESTINATION_ID
      : saved.id;
  const isArbitrum = withdrawDestinationId === 'arbitrum';

  const [arbitrumPreview, setArbitrumPreview] = useState<'cctp' | 'bridge'>(
    () =>
      lastArbitrumRoute &&
      Date.now() - lastArbitrumRoute.fetchedAt < ROUTE_PREVIEW_TTL_MS
        ? lastArbitrumRoute.route
        : 'cctp',
  );
  // An explicit retry uses the same runner as focus changes so its nonce still
  // protects the form from an older response.
  const retryRef = useRef<{ needsChecks: boolean } | undefined>(undefined);
  // Reuse the preload on open and resume. Submission rechecks the live policy.
  const {
    result,
    run: refreshWithdrawRoute,
    setResult: setRouteResult,
  } = usePromiseResult(
    async () => {
      if (!enabled || isSubmitting) return undefined;
      const retry = retryRef.current;
      retryRef.current = undefined;
      const route = await backgroundApiProxy.serviceHyperliquidExchange
        .getUsdcWithdrawRoute({
          destinationId: withdrawDestinationId,
          forceRefresh: Boolean(retry),
        })
        .catch(() => undefined);
      if (retry) {
        retry.needsChecks =
          route === 'cctp' ||
          (withdrawDestinationId === 'hyperevm' && route !== 'bridge');
      }
      return { route, forceLegacyUsdcWithdraw, withdrawDestinationId };
    },
    [enabled, isSubmitting, forceLegacyUsdcWithdraw, withdrawDestinationId],
    {
      overrideIsFocused: (focused) => focused && enabled && !isSubmitting,
      revalidateOnFocus: true,
      revalidateOnReconnect: true,
    },
  );
  const retryWithdrawRoute = async () => {
    const retry = { needsChecks: false };
    retryRef.current = retry;
    try {
      await refreshWithdrawRoute();
      return retry.needsChecks;
    } finally {
      if (retryRef.current === retry) retryRef.current = undefined;
    }
  };

  useEffect(() => {
    if (
      !forceLegacyUsdcWithdraw &&
      result?.withdrawDestinationId === 'arbitrum' &&
      !result.forceLegacyUsdcWithdraw &&
      result.route
    ) {
      lastArbitrumRoute = { route: result.route, fetchedAt: Date.now() };
      setArbitrumPreview(result.route);
    }
  }, [result, forceLegacyUsdcWithdraw]);
  useEffect(
    () =>
      onVisibilityStateChange((visible) => {
        if (visible && enabled && !isSubmitting) {
          void refreshWithdrawRoute();
        }
      }),
    [enabled, isSubmitting, refreshWithdrawRoute],
  );
  const currentResult =
    result?.forceLegacyUsdcWithdraw === forceLegacyUsdcWithdraw &&
    result.withdrawDestinationId === withdrawDestinationId
      ? result
      : undefined;
  // HyperEVM uses sendAsset directly, without an external withdrawal route.
  const isHyperEvm = withdrawDestinationId === 'hyperevm';
  const isWithdrawRouteReady =
    isHyperEvm ||
    Boolean(
      currentResult?.route && (isArbitrum || currentResult.route === 'cctp'),
    );
  const hasWithdrawRouteFetchFailed = Boolean(
    !isHyperEvm && currentResult && !currentResult.route,
  );
  // Never apply a cached Arbitrum bridge preview to a CCTP-only chain.
  const preferredRoute = isArbitrum
    ? (currentResult?.route ?? arbitrumPreview)
    : 'cctp';
  const withdrawRoute = forceLegacyUsdcWithdraw ? 'bridge' : preferredRoute;
  const previousRoutingRef = useRef({
    withdrawDestinationId,
    forceLegacyUsdcWithdraw,
    route: withdrawRoute,
  });

  useEffect(() => {
    if (!enabled || isSubmitting) {
      return;
    }
    const previous = previousRoutingRef.current;
    if (
      previous.forceLegacyUsdcWithdraw !== forceLegacyUsdcWithdraw ||
      (previous.withdrawDestinationId === withdrawDestinationId &&
        previous.route !== withdrawRoute)
    ) {
      onRoutingChange();
    }
    previousRoutingRef.current = {
      withdrawDestinationId,
      forceLegacyUsdcWithdraw,
      route: withdrawRoute,
    };
    if (
      forceLegacyUsdcWithdraw &&
      settings.lastUsdcWithdrawDestinationId !==
        DEFAULT_USDC_WITHDRAW_DESTINATION_ID
    ) {
      setSettings((current) =>
        current.lastUsdcWithdrawDestinationId ===
        settings.lastUsdcWithdrawDestinationId
          ? {
              ...current,
              lastUsdcWithdrawDestinationId:
                DEFAULT_USDC_WITHDRAW_DESTINATION_ID,
            }
          : current,
      );
    }
  }, [
    enabled,
    isSubmitting,
    forceLegacyUsdcWithdraw,
    withdrawRoute,
    withdrawDestinationId,
    onRoutingChange,
    settings.lastUsdcWithdrawDestinationId,
    setSettings,
  ]);

  const withdrawDestinations = useMemo(
    () =>
      forceLegacyUsdcWithdraw
        ? USDC_WITHDRAW_DESTINATIONS.filter(({ id }) => id === 'arbitrum')
        : USDC_WITHDRAW_DESTINATIONS,
    [forceLegacyUsdcWithdraw],
  );

  return {
    withdrawRoute,
    isWithdrawRouteReady,
    hasWithdrawRouteFetchFailed,
    withdrawDestinationId,
    withdrawDestinations,
    setRouteResult,
    refreshWithdrawRoute,
    retryWithdrawRoute,
  };
}
