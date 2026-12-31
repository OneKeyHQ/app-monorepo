/* oxlint-disable onekey/require-testid -- stories: nothing here is tested by its id. */
import type { ReactNode } from 'react';

import {
  Command,
  CommandGroup,
  CommandList,
} from '@onekeyhq/components/src/desktop/ui/command';
import { MarketWatchListProviderMirrorV2 } from '@onekeyhq/kit/src/views/Market/MarketWatchListProviderMirrorV2';
import { ItemRow } from '@onekeyhq/kit/src/views/UniversalSearch/desktop/rows';
import {
  TokenTable,
  Waiting,
} from '@onekeyhq/kit/src/views/UniversalSearch/desktop/tables';
import { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms/jotaiContextStoreMap';
import { EUniversalSearchType } from '@onekeyhq/shared/types/search';
import type { IUniversalSearchResultItem } from '@onekeyhq/shared/types/search';

import { btc, eth, logoOf, sol } from '../stage/samples';

import type { Meta, StoryObj } from '@storybook/react-native-web-vite';

const nothing = () => undefined;
const TOKENS = [
  {
    symbol: 'BTC',
    name: 'Bitcoin',
    network: btc,
    price: '97214.5',
    change: '1.24',
  },
  {
    symbol: 'ETH',
    name: 'Ethereum',
    network: eth,
    price: '3284.36',
    change: '2.41',
  },
  {
    symbol: 'SOL',
    name: 'Solana',
    network: sol,
    price: '187.02',
    change: '-1.08',
  },
].map(
  ({ change, network, ...token }) =>
    ({
      type: EUniversalSearchType.V2MarketToken,
      payload: {
        ...token,
        network,
        address: '',
        isNative: true,
        logoUrl: logoOf(network) ?? '',
        priceChange24hPercent: change,
        liquidity: '48210000',
        marketCap: '395100000000',
        volume24h: '18240000000',
        decimals: 18,
        communityRecognized: true,
      },
    }) as unknown as IUniversalSearchResultItem,
);
const OTHERS = [
  {
    type: EUniversalSearchType.Settings,
    payload: {
      id: 'currency',
      title: 'Default currency',
      icon: 'DollarOutline',
      sectionTitle: 'Preferences',
    },
  },
  {
    type: EUniversalSearchType.Dapp,
    payload: { dappId: 'lido', name: 'Lido', url: 'https://lido.fi', logo: '' },
  },
  {
    type: EUniversalSearchType.HelpCenter,
    payload: {
      id: 'recovery',
      title: 'Back up a recovery phrase',
      summary: 'Write the words down in order and keep them offline.',
      url: '',
    },
  },
] as unknown as IUniversalSearchResultItem[];

// The window they come in, without its field. The stars ask which tokens are on the watchlist.
const Results = ({ children }: { children: ReactNode }) => (
  <div className="sk-results" data-ws-reset="">
    <Command shouldFilter={false} className="tw:h-auto">
      <CommandList data-ws-results="">
        <MarketWatchListProviderMirrorV2
          storeName={EJotaiContextStoreNames.marketWatchListV2}
        >
          <CommandGroup>{children}</CommandGroup>
        </MarketWatchListProviderMirrorV2>
      </CommandList>
    </Command>
  </div>
);

const meta = {
  title: 'Search/Results',
  component: ItemRow,
  parameters: { own: true, wide: true },
} satisfies Meta<typeof ItemRow>;
export default meta;

export const Tokens: StoryObj = {
  tags: ['!manifest'],
  render: () => (
    <Results>
      <TokenTable items={TOKENS} open={nothing} />
    </Results>
  ),
};

export const Rows: StoryObj = {
  tags: ['!manifest'],
  render: () => (
    <Results>
      {OTHERS.map((item) => (
        <ItemRow key={item.type} item={item} onOpen={nothing} />
      ))}
    </Results>
  ),
};

export const Loading: StoryObj = {
  tags: ['!manifest'],
  render: () => (
    <Results>
      <Waiting />
    </Results>
  ),
};
