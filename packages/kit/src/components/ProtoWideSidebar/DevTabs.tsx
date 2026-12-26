// PROTO(wide-sidebar) — what the console can do to the browser's tabs, in the test profile only, to see and check them with:
// $$protoScenario('none' | 'new' | 'few' | 'many' | 'pins', n) replaces them all, $$protoSeedTabs() adds some that break
// layouts, neither opening any; $$protoOpenFromActive(url, title) is a link opening a new tab, $$protoStartTabGo(url, title)
// an address typed on the start tab, $$protoAgeTabs(hours) time passing; $$protoTabs() lists them, $$protoNotes is what is
// remembered of them.
import { useEffect, useRef } from 'react';

import { switchTab } from '@onekeyhq/components/src/layouts/Navigation/Navigator/NavigationContainer';
import { ETabRoutes } from '@onekeyhq/shared/src/routes/tab';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import type { IWebTab } from '@onekeyhq/shared/types/discovery';

import {
  useBrowserAction,
  useBrowserTabActions,
} from '../../states/jotai/contexts/discovery';
import { tabNotes } from '../../views/Discovery/desktop/tabNotes';
import { useTabs } from '../../views/Discovery/desktop/useTabs';
import { withBrowserProvider } from '../../views/Discovery/pages/Browser/WithBrowserProvider';

type ISeed = Pick<IWebTab, 'url' | 'title' | 'isPinned'>;
const SEED: ISeed[] = [
  {
    url: 'https://app.uniswap.org/',
    title:
      'Uniswap Interface | Swap, earn, and build on the leading decentralized crypto trading protocol',
    isPinned: true,
  },
  {
    url: 'https://app.aave.com/',
    title: 'Aave - Open Source Liquidity Protocol',
    isPinned: true,
  },
  {
    url: 'https://etherscan.io/',
    title: 'Etherscan: Ethereum (ETH) Blockchain Explorer',
    isPinned: true,
  },
  { url: 'https://opensea.io/', title: 'OpenSea, the largest NFT marketplace' },
  { url: 'https://lido.fi/', title: 'Lido: Liquid Staking for Digital Tokens' },
  {
    url: 'https://app.hyperliquid.xyz/trade',
    title: 'Hyperliquid',
    isPinned: true,
  },
  { url: 'https://jup.ag/', title: 'Jupiter' },
  {
    url: 'https://curve.fi/',
    title:
      'Curve.fi — Curve is a decentralized exchange liquidity pool on Ethereum designed for extremely efficient stablecoin trading',
  },
  { url: 'https://defillama.com/', title: 'DefiLlama - DeFi Dashboard' },
  {
    url: 'https://app.1inch.io/',
    title:
      '1inch Network | Leading DeFi aggregator, swap tokens at the best rates',
  },
  { url: 'https://magiceden.io/', title: 'Magic Eden - NFT Marketplace' },
  { url: 'https://raydium.io/swap/', title: 'Swap | Raydium' },
  { url: 'https://compound.finance/', title: 'Compound' },
  { url: 'https://blur.io/', title: 'Blur: NFT Marketplace for Pro Traders' },
  { url: 'https://pump.fun/', title: 'pump' },
];
const FEW = SEED.slice(0, 3).map((tab) => ({ ...tab, isPinned: false }));
const tabOf = (seed: ISeed, at = 0): IWebTab => ({
  ...seed,
  id: generateUUID(),
  favicon: `${new URL(seed.url).origin}/favicon.ico`,
  type: 'normal',
  isActive: false,
  loading: false,
  canGoBack: false,
  timestamp: Date.now() + at,
});

function DevTabsView() {
  const tabs = useTabs();
  const actions = useBrowserTabActions().current;
  const browser = useBrowserAction().current;
  const latest = useRef(tabs);
  latest.current = tabs;
  useEffect(() => {
    const scene = (name: string, pins = 0) => {
      if (!actions.isBrowserDataReady()) return 'browser data not ready';
      const seeds =
        {
          none: [],
          new: [],
          few: FEW,
          many: SEED,
          pins: SEED.map((tab, at) => ({ ...tab, isPinned: at < pins })),
        }[name] ?? [];
      actions.setTabs(seeds.map(tabOf));
      if (name === 'new') actions.addBrowserHomeTab();
      switchTab(name === 'new' ? ETabRoutes.MultiTabBrowser : ETabRoutes.Home);
      return seeds.length;
    };
    Object.assign(globalThis, {
      $$protoScenario: scene,
      $$protoSeedTabs: () => {
        SEED.forEach((seed) =>
          actions.addWebTab({ ...tabOf(seed), shouldActivate: false }),
        );
        return SEED.length;
      },
      $$protoOpenFromActive: (url: string, title: string) =>
        actions.addWebTab(tabOf({ url, title })),
      $$protoStartTabGo: (url: string, title: string) => {
        const id = latest.current.blank?.id;
        if (!id) return 'no blank start tab';
        void browser.gotoSite({ id, url, title });
        return id;
      },
      $$protoAgeTabs: (hours: number) => {
        const { seenAt } = tabNotes.get();
        tabNotes.set({
          seenAt: Object.fromEntries(
            Object.entries(seenAt).map(([id, at]) => [
              id,
              at - hours * 3_600_000,
            ]),
          ),
        });
        return Object.keys(seenAt).length;
      },
      $$protoTabs: () =>
        [...latest.current.byId.values()].map((tab) => ({
          id: tab.id.slice(0, 4),
          type: tab.type,
          url: tab.url?.slice(0, 30),
          active: tab.isActive,
          pinned: tab.isPinned,
        })),
      $$protoNotes: tabNotes,
    });
  }, [actions, browser]);
  return null;
}

export const DevTabs = withBrowserProvider(DevTabsView);
