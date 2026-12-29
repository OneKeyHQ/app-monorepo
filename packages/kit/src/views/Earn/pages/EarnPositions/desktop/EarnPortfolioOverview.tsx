import { useMemo } from 'react';

import { YStack } from '@onekeyhq/components';
import { buildValueShares } from '@onekeyhq/kit/src/views/Earn/components/desktopHome/earnDesktopHome.utils';
import type { IEarnDesktopShareToken } from '@onekeyhq/kit/src/views/Earn/components/desktopHome/earnDesktopHome.utils';
import { DeFiPortfolioStackedBar } from '@onekeyhq/kit/src/views/Home/components/DeFiListBlock/DeFiPortfolioStackedBar';
import { buildPortfolioSlicesFromEntries } from '@onekeyhq/kit/src/views/Home/components/DeFiListBlock/DeFiPortfolioStats';

import type { IEarnProtocolView } from '../mobile/earnPositionModel';

// What a protocol's cards hold (deposited, activating and supplied rows, the
// most valuable first, each symbol once) and what they owe
function describeProtocolHoldings(protocol: IEarnProtocolView) {
  const held = new Map<string, IEarnDesktopShareToken & { value: number }>();
  let debtValue = 0;
  protocol.positions.forEach((position) =>
    position.sections.forEach((section) => {
      if (section.kind === 'borrowed') {
        section.assets.forEach((asset) => {
          debtValue += Math.abs(asset.value || 0);
        });
        return;
      }
      if (
        section.kind !== 'deposited' &&
        section.kind !== 'pendingActivation' &&
        section.kind !== 'supplied'
      ) {
        return;
      }
      section.assets.forEach((asset) => {
        const key = asset.symbol.toUpperCase();
        const current = held.get(key);
        held.set(key, {
          symbol: current?.symbol ?? asset.symbol,
          logoURI: current?.logoURI ?? asset.meta?.logoUrl,
          value: (current?.value ?? 0) + (asset.value || 0),
        });
      });
    }),
  );
  return {
    tokens: [...held.values()]
      .toSorted((a, b) => b.value - a.value)
      .map(({ symbol, logoURI }) => ({ symbol, logoURI })),
    debtValue,
  };
}

/**
 * The positions shown split by protocol across networks, as the home splits
 * its total, with what each holds and owes for the bar's hover cards. The
 * phone design's bar and its Protocols sheet read the same (P150, P163)
 */
export function usePortfolioValueShares(protocols: IEarnProtocolView[]) {
  return useMemo(
    () =>
      buildValueShares({
        items: protocols.map((protocol) => {
          const { tokens, debtValue } = describeProtocolHoldings(protocol);
          return {
            key: protocol.protocol.toLowerCase(),
            name: protocol.name,
            logoURI: protocol.logoURI,
            value: protocol.value.value,
            tokens,
            debtValue: debtValue || undefined,
          };
        }),
      }),
    [protocols],
  );
}

/**
 * The wide layout's allocation overview over the positions shown, reusing the
 * Home DeFi Tab's DeFiPortfolioStackedBar (Top-5 >= 3%, 1-decimal percents,
 * Others tail, and optional protocol click-to-focus).
 */
export function EarnPortfolioOverview({
  protocols,
  onOpenSplitProtocols,
}: {
  /** the protocol cards shown, after the network filter */
  protocols: IEarnProtocolView[];
  /** a share of the bar: its protocol's cards across networks */
  onOpenSplitProtocols?: (protocolKeys: string[]) => void;
}) {
  const slices = useMemo(
    () =>
      buildPortfolioSlicesFromEntries(
        protocols
          .filter((protocol) => protocol.value.value > 0)
          .map((protocol) => ({
            key: protocol.protocol.toLowerCase(),
            label: protocol.name,
            netWorth: protocol.value.value,
            networkIds: protocol.networkId ? [protocol.networkId] : [],
          })),
      ).slices,
    [protocols],
  );

  // Nothing valued yet (a first deposit still landing, D174): no bar
  if (slices.length === 0) {
    return null;
  }
  return (
    <YStack px="$5" userSelect="none">
      <DeFiPortfolioStackedBar
        slices={slices}
        onPressSlice={onOpenSplitProtocols}
      />
    </YStack>
  );
}
