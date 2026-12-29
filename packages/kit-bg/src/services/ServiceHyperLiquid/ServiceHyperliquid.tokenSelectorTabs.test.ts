import {
  createPromiseTarget,
  waitAsync,
} from '@onekeyhq/shared/src/utils/promiseUtils';

import {
  perpTokenSelectorTabsAtom,
  perpsUserConfigPersistAtom,
} from '../../states/jotai/atoms';
import { globalJotaiStorageReadyHandler } from '../../states/jotai/jotaiStorage';

import ServiceHyperliquid from './ServiceHyperliquid';

import type { ISimpleDbPerpData } from '../../dbs/simple/entity/SimpleDbEntityPerp';

jest.mock('p-timeout', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('@nktkas/hyperliquid', () => ({}));
jest.mock('./hyperLiquidApiClients', () => ({ hyperLiquidApiClients: {} }));

it('restores the last server categories on restart, including a confirmed empty list', async () => {
  const previousScope = globalThis.$onekeyIsInBackground;
  globalThis.$onekeyIsInBackground = true;
  globalJotaiStorageReadyHandler.resolveReady(true);
  let saved: ISimpleDbPerpData = {};
  const tabs = [{ tabId: 'stocks', name: 'Stocks', tokens: ['xyz:NVDA'] }];
  const start = (read = async () => saved) =>
    new ServiceHyperliquid({
      backgroundApi: {
        simpleDb: {
          perp: {
            getPerpData: read,
            setPerpData: async (
              update: (previous: ISimpleDbPerpData) => ISimpleDbPerpData,
            ) => {
              saved = update(saved);
            },
          },
        },
        serviceDApp: { notifyHyperliquidPerpConfigChanged: jest.fn() },
      },
    });
  try {
    await perpTokenSelectorTabsAtom.set(null);
    const first = start();
    await waitAsync(0);
    expect(await perpTokenSelectorTabsAtom.get()).toBeNull();
    await first.updatePerpConfig(
      { referrerConfig: {}, tokenSelectorTabs: tabs },
      { fromServerConfig: true },
    );
    expect(saved.tokenSelectorTabs).toEqual(tabs);
    await perpTokenSelectorTabsAtom.set(null);
    const restarted = start();
    await waitAsync(0);
    expect(await perpTokenSelectorTabsAtom.get()).toEqual(tabs);
    await restarted.updatePerpConfig({ referrerConfig: {} });
    expect(await perpTokenSelectorTabsAtom.get()).toEqual(tabs);

    const lateRead = createPromiseTarget<ISimpleDbPerpData>();
    await perpTokenSelectorTabsAtom.set(null);
    start(() => lateRead.ready);
    await restarted.updatePerpConfig(
      { referrerConfig: {} },
      { fromServerConfig: true },
    );
    expect(saved.tokenSelectorTabs).toEqual([]);
    lateRead.resolveTarget({ tokenSelectorTabs: tabs });
    await waitAsync(0);
    expect(await perpTokenSelectorTabsAtom.get()).toEqual([]);
    await perpTokenSelectorTabsAtom.set(null);
    start();
    await waitAsync(0);
    expect(await perpTokenSelectorTabsAtom.get()).toEqual([]);
  } finally {
    await perpTokenSelectorTabsAtom.set(null);
    globalThis.$onekeyIsInBackground = previousScope;
  }
});

it('keeps explicit consent across Perps cache replacement and honors a later reset', async () => {
  const previousScope = globalThis.$onekeyIsInBackground;
  globalThis.$onekeyIsInBackground = true;
  globalJotaiStorageReadyHandler.resolveReady(true);
  const initial = await perpsUserConfigPersistAtom.get();
  let saved: ISimpleDbPerpData = {};
  const start = () =>
    new ServiceHyperliquid({
      backgroundApi: {
        simpleDb: { perp: { getPerpData: async () => saved } },
      },
    });
  try {
    const service = start();
    expect(await service.getHyperliquidTermsAccepted()).toBe(false);
    saved = { hyperliquidTermsAccepted: true };
    expect(await service.getHyperliquidTermsAccepted()).toBe(true);
    saved = {};
    const restarted = start();
    expect(await restarted.getHyperliquidTermsAccepted()).toBe(true);
    await restarted.setHyperliquidTermsAccepted(false);
    saved = { hyperliquidTermsAccepted: true };
    expect(await restarted.getHyperliquidTermsAccepted()).toBe(false);
    await restarted.setHyperliquidTermsAccepted(true);
    expect(await perpsUserConfigPersistAtom.get()).toEqual({
      ...initial,
      hyperliquidTermsAccepted: true,
    });
  } finally {
    await perpsUserConfigPersistAtom.set(initial);
    globalThis.$onekeyIsInBackground = previousScope;
  }
});
