import { presetNetworksMap } from '@onekeyhq/shared/src/config/presetNetworks';
import {
  EKeylessMigrationItemStatus,
  type IKeylessMigrationChainPlan,
} from '@onekeyhq/shared/types/keylessMigration';

// Add 24 addresses and 40 transfers to the two small funding examples.
// These local fixtures never call the account or transfer services.
export function fundingExamples(
  sample: IKeylessMigrationChainPlan,
  funded: ReadonlySet<string>,
): IKeylessMigrationChainPlan[] {
  return [
    presetNetworksMap.optimism,
    presetNetworksMap.base,
    presetNetworksMap.arbitrum,
    presetNetworksMap.linea,
    presetNetworksMap.polygon,
    presetNetworksMap.avalanche,
  ].flatMap((network, networkIndex) =>
    Array.from({ length: 4 }, (_, index) => {
      const position = networkIndex * 4 + index + 4;
      const groupKey = `${network.id}::example-${position}`;
      const sourceAccountName =
        position === 6
          ? 'Long-term savings and rewards · Account #6'
          : `Account #${position}`;
      const sourceAddress = `0x${String(position).padStart(40, '0')}`;
      const covered = funded.has(groupKey);
      const symbols = networkIndex < 4 ? ['USDC', 'DAI'] : ['USDC'];
      return {
        ...sample,
        groupKey,
        sourceAddress,
        sourceAccountName,
        sourceAccountId: groupKey,
        networkId: network.id,
        networkName: network.name,
        networkLogoURI: network.logoURI,
        nativeSymbol: network.symbol,
        nativeBalance: covered ? '0.0004' : '0',
        insufficientGas: !covered,
        estimatedTotalGasNative: symbols.length === 2 ? '0.00028' : '0.00014',
        items: symbols.map((symbol, i) => ({
          ...sample.items[0],
          id: `${groupKey}::${symbol}`,
          symbol,
          name: symbol,
          sourceAccountId: groupKey,
          sourceAccountName,
          sourceAddress,
          networkId: network.id,
          networkName: network.name,
          networkLogoURI: network.logoURI,
          tokenAddress: `0x${String(i + 5).repeat(40)}`,
          balance: '20',
          balanceParsed: '20',
          fiatValue: '20',
          estimatedFeeSymbol: network.symbol,
          estimatedFeeFiat: network.symbol === 'ETH' ? '0.42' : '0.01',
          status: covered
            ? EKeylessMigrationItemStatus.Ready
            : EKeylessMigrationItemStatus.InsufficientGas,
        })),
      };
    }),
  );
}
