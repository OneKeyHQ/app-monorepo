import { useCallback, useMemo, useRef } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';

import { earnPortfolioAccountScope } from '../../utils/portfolioAccountScope';

import {
  appendCatalogStrategies,
  projectCatalog,
  projectHolding,
} from './desktopCatalog';

import type { IDesktopCatalogRow } from './desktopCatalog';
import type { IEarnDesktopHoldRow } from './earnDesktopHome.utils';
import type { IEarnDesktopHoldOwner } from './useEarnDesktopHoldRows';

const EMPTY_ROWS: IDesktopCatalogRow[] = [];
const EMPTY_HOLDINGS: IEarnDesktopHoldRow[] = [];

export function useDesktopCatalog({
  enabled,
  networkIds = [],
  refreshGeneration = 0,
}: {
  enabled: boolean;
  networkIds?: string[];
  refreshGeneration?: number;
}) {
  const [{ currencyInfo, locale, theme }] = useSettingsPersistAtom();
  const networksKey = [...new Set(networkIds)].toSorted().join('|');
  const scope = JSON.stringify([currencyInfo.id, locale, theme, networksKey]);
  const previousRefresh = useRef(refreshGeneration);
  const refresh = useRef(false);
  const { result, isLoading, run } = usePromiseResult(
    async () => {
      if (!enabled) return undefined;
      const force =
        refresh.current || previousRefresh.current !== refreshGeneration;
      previousRefresh.current = refreshGeneration;
      refresh.current = false;
      try {
        const data = await backgroundApiProxy.serviceStaking.getEarnCatalog({
          networkIds: networksKey ? networksKey.split('|') : [],
          refresh: force,
        });
        const ids = [
          ...new Set(
            data.items.flatMap((item) =>
              item.offers.map((offer) => offer.networkId),
            ),
          ),
        ];
        const { networks } = ids.length
          ? await backgroundApiProxy.serviceNetwork.getNetworksByIds({
              networkIds: ids,
            })
          : { networks: [] };
        const byId = new Map(networks.map((network) => [network.id, network]));
        return {
          scope,
          rows: appendCatalogStrategies(
            data.items.map((item) => projectCatalog(item, byId, data.currency)),
          ),
          failed: false,
        };
      } catch {
        return { scope, rows: EMPTY_ROWS, failed: true };
      }
    },
    [enabled, scope, networksKey, refreshGeneration],
    { watchLoading: true, resumeOnEffectReconnect: true },
  );
  const retry = useCallback(async () => {
    refresh.current = true;
    await run();
  }, [run]);
  const current = enabled && result?.scope === scope ? result : undefined;
  return {
    rows: current?.rows ?? EMPTY_ROWS,
    isLoading: enabled && (!current || Boolean(isLoading)),
    failed: current?.failed ?? false,
    retry,
  };
}

export function useHoldingEarn({
  enabled,
  isAligned,
  version,
  owner,
}: {
  enabled: boolean;
  isAligned: boolean;
  version: number;
  owner: IEarnDesktopHoldOwner;
}) {
  const { activeAccount } = useActiveAccount({ num: 0 });
  const [{ currencyInfo, locale, theme }] = useSettingsPersistAtom();
  const {
    isExternalOwner,
    ownerRevision,
    ownerToken,
    isOwnerCurrent,
    verifyOwnerCurrent,
  } = owner;
  const { account, indexedAccount, network, ready } = activeAccount;
  const accountId = account?.id ?? '';
  const indexedAccountId = account?.indexedAccountId || indexedAccount?.id;
  const networkId = network?.id;
  const scope = JSON.stringify([
    earnPortfolioAccountScope({ account, indexedAccountId }),
    networkId,
    version,
    isAligned,
    ownerRevision,
    ownerToken,
    currencyInfo.id,
    locale,
    theme,
  ]);
  const refresh = useRef(false);
  const canRead =
    enabled &&
    ready &&
    isAligned &&
    (!isExternalOwner || Boolean(ownerToken && isOwnerCurrent()));
  const { result, isLoading, run } = usePromiseResult(
    async () => {
      if (!canRead) return undefined;
      if (!accountId && !indexedAccountId)
        return { scope, rows: EMPTY_HOLDINGS, failed: false };
      if (!networkId) return undefined;
      const force = refresh.current;
      refresh.current = false;
      try {
        if (isExternalOwner && !(await verifyOwnerCurrent())) return undefined;
        const data = await backgroundApiProxy.serviceStaking.getHoldingEarn({
          accountId,
          indexedAccountId,
          networkId,
          refresh: force,
        });
        if (isExternalOwner && !(await verifyOwnerCurrent())) return undefined;
        return {
          scope,
          rows: data.items.flatMap(
            (item) => projectHolding(item, data.currency) ?? [],
          ),
          failed: false,
        };
      } catch {
        return { scope, rows: EMPTY_HOLDINGS, failed: true };
      }
    },
    [
      scope,
      canRead,
      accountId,
      indexedAccountId,
      networkId,
      isExternalOwner,
      verifyOwnerCurrent,
    ],
    { watchLoading: true, resumeOnEffectReconnect: true },
  );
  const retry = useCallback(async () => {
    refresh.current = true;
    await run();
  }, [run]);
  const current = canRead && result?.scope === scope ? result : undefined;
  return useMemo(
    () => ({
      rows: current?.rows ?? EMPTY_HOLDINGS,
      scopeKey: scope,
      failedSymbols: current?.failed ? ['holding-earn'] : undefined,
      isRetrying: Boolean(current?.failed && isLoading),
      retry,
      isLoaded: Boolean(current),
      isDisplayReady: Boolean(current && !current.failed),
      isDisplayUnavailable: Boolean(current?.failed),
    }),
    [current, scope, isLoading, retry],
  );
}
