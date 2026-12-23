/** @jest-environment jsdom */

import type { ComponentProps, PropsWithChildren } from 'react';
import { createContext, useContext } from 'react';

import { act, render } from '@testing-library/react';

import { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms/jotaiContextStoreMap';
import { ETabMarketRoutes } from '@onekeyhq/shared/src/routes';

let requests: { address: string; resolve: (response: unknown) => void }[] = [];
let liveAddress: string | undefined;
let headers: string[] = [];
const InFront = createContext(true);
const Children = (props?: PropsWithChildren) => props?.children ?? null;

// The state, its actions, the polling and the providers are the real ones. Of
// everything else, hooks answer nothing and components show their children.
const mockModule = (path: string, known: Record<string, unknown> = {}) =>
  jest.doMock(
    path,
    () =>
      new Proxy(known, {
        get: (_, name: string) =>
          known[name] ?? (name.startsWith('use') ? () => ({}) : Children),
      }),
  );
[
  'react-intl',
  '@react-navigation/elements',
  '@onekeyhq/kit/src/hooks/useRouteIsFocused',
  '../../../components/AccountSelector',
  '../../../provider/TradingViewEmbedGlobalPreload',
  '../../Earn/hooks/useHeaderHeightCacheKey',
  '../../Earn/hooks/useNativeStackHeaderHeightEstimate',
  '../../Earn/hooks/useSettledHeaderHeight',
  '../hooks',
  './components/MarketDetailInvalidParamsFallback',
  './hooks/useLegacyMarketAsset',
  './hooks/useMarketDetailBackNavigation',
  './hooks/useMarketDetailChartMode',
  './hooks/useMarketDetailTabBarVisibility',
  './hooks/usePendingMarketAsset',
  './hooks/StockShareTitleQuoteContext',
  './hooks/useSyncMarketWidgetQuote',
  './layouts/MarketDetailResponsiveLayout',
  './utils/marketDetailPagePreload',
].forEach((path) => mockModule(path));
mockModule('@onekeyhq/shared/src/platformEnv', { default: { isNative: true } });
mockModule('@onekeyhq/kit/src/components/Currency', {
  useCurrency: () => ({ id: 'usd' }),
});
mockModule('@onekeyhq/kit/src/hooks/useLocaleVariant', {
  useLocaleVariant: () => 'en-US',
});
mockModule('@react-navigation/native', {
  useIsFocused: () => useContext(InFront),
});
mockModule('@onekeyhq/components', {
  HeaderScrollGestureContext: createContext({}),
  Page: Object.assign(({ children }: PropsWithChildren) => children, {
    Body: Children,
  }),
  getCurrentVisibilityState: () => true,
  onVisibilityStateChange: () => () => undefined,
  useDeferredPromise: () => ({ resolve: Children, reset: Children }),
});
mockModule('@onekeyhq/kit/src/background/instance/backgroundApiProxy', {
  default: {
    serviceMarketV2: {
      fetchMarketTokenDetailByTokenAddress: (address: string) =>
        new Promise((resolve) => {
          requests.push({ address, resolve });
        }),
    },
  },
});
mockModule('./hooks/StockDetailContext', {
  StockDetailProvider: Children,
  useStockDetail: () => ({}),
});
mockModule('./components/TokenSelector/useLiveTokenOverride', {
  setCurrentTokenLiveData: (data?: { address: string }) => {
    liveAddress = data?.address;
  },
});
mockModule('./components/MarketDetailHeader', {
  MarketDetailHeader: () => {
    const { tokenDetail, tokenDetailPreview } = jest
      .requireActual<typeof import('./hooks/useTokenDetail')>(
        './hooks/useTokenDetail',
      )
      .useTokenDetail();
    headers.push((tokenDetail ?? tokenDetailPreview)?.name ?? 'skeleton');
    return headers.at(-1);
  },
});

const { MarketDetailV2 } =
  jest.requireActual<typeof import('./MarketDetailV2')>('./MarketDetailV2');
const { tokenDetailPreviewAtom } = jest.requireActual<
  typeof import('@onekeyhq/kit/src/states/jotai/contexts/marketV2')
>('@onekeyhq/kit/src/states/jotai/contexts/marketV2');
const { jotaiContextStore } = jest.requireActual<
  typeof import('@onekeyhq/kit/src/states/jotai/utils/jotaiContextStore')
>('@onekeyhq/kit/src/states/jotai/utils/jotaiContextStore');

// Token pages mounted below each other, the last one in front.
const stack = (...tokenAddresses: string[]) =>
  tokenAddresses.map((tokenAddress, index) => (
    <InFront.Provider
      key={String(index)}
      value={index === tokenAddresses.length - 1}
    >
      <p>
        <MarketDetailV2
          navigation={
            {
              getState: () => ({ routeNames: [] }),
            } as unknown as ComponentProps<typeof MarketDetailV2>['navigation']
          }
          route={{
            key: String(index),
            name: ETabMarketRoutes.MarketDetailV2,
            params: { network: 'evm--1', tokenAddress },
          }}
        />
      </p>
    </InFront.Provider>
  ));
const shown = () =>
  [...document.querySelectorAll('p')].map((page) => page.textContent);
const asked = () => requests.map(({ address }) => address);
const wait = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
const answer = async (address: string) => {
  const token = { address, name: `detail ${address}` };
  requests.splice(asked().indexOf(address), 1)[0].resolve({ data: { token } });
  await wait(0);
};

beforeEach(() => {
  jest.useFakeTimers();
  requests = [];
  headers = [];
});
afterEach(() => jest.useRealTimers());

it('shows its own detail while the page below it keeps asking for another', async () => {
  const { rerender } = render(stack('0xa'));
  await wait(0);
  await answer('0xa');
  rerender(stack('0xa', '0xb'));
  await wait(6000);
  expect(asked()).toEqual(['0xb', '0xa']);

  await answer('0xb');
  expect(shown()).toEqual(['detail 0xa', 'detail 0xb']);
  await answer('0xa');
  expect(shown()).toEqual(['detail 0xa', 'detail 0xb']);
  expect(liveAddress).toBe('0xb');

  rerender(stack('0xa'));
  expect(shown()).toEqual(['detail 0xa']);
  await wait(6000);
  expect(asked()).toEqual(['0xa']);
});

it('starts from the preview its opener left for it, once', () => {
  const leavePreview = (address: string) =>
    jotaiContextStore
      .getOrCreateStore({
        storeName: EJotaiContextStoreNames.marketWatchListV2,
      })
      .set(tokenDetailPreviewAtom(), {
        address,
        networkId: 'evm--1',
        name: `preview ${address}`,
        symbol: address,
        decimals: 18,
        selectedAt: 1,
      });
  leavePreview('0xc');
  const { rerender } = render(stack('0xc'));
  expect(headers[0]).toBe('preview 0xc');

  // A token selected on the page switches it in place.
  leavePreview('0xd');
  rerender(stack('0xd'));
  expect(shown()).toEqual(['preview 0xd']);

  rerender(stack());
  rerender(stack('0xd'));
  expect(shown()).toEqual(['skeleton']);

  // One left for another token shows on none of them.
  leavePreview('0xe');
  headers = [];
  rerender(stack('0xd', '0xf'));
  expect(new Set(headers)).toEqual(new Set(['skeleton']));
});
