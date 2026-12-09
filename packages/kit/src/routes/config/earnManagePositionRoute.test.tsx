/** @jest-environment jsdom */

import assert from 'node:assert/strict';

import { useRouterConfig } from '.';

import { getPathFromState, getStateFromPath } from '@react-navigation/core';
import { renderHook } from '@testing-library/react';

import {
  EModalRoutes,
  EModalStakingRoutes,
  ERootRoutes,
} from '@onekeyhq/shared/src/routes';

import { earnManagePositionRouteConfig } from './earnManagePositionRoute';

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isWeb: true, isWebDappMode: false, isDev: false },
}));
jest.mock('@onekeyhq/shared/src/lazyLoad', () => ({
  __esModule: true,
  default: () => () => null,
}));
jest.mock('@onekeyhq/components', () => ({
  useRouterEventsRef: () => ({ current: [] }),
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({}));
jest.mock('@onekeyhq/shared/src/performance/init', () => ({
  debugLandingLog: jest.fn(),
}));
jest.mock('expo-linking', () => ({ createURL: () => '/' }));
jest.mock('react-intl', () => ({ useIntl: () => ({}) }));
jest.mock('../../hooks/usePerpTabConfig', () => ({
  usePerpTabConfig: () => ({ perpDisabled: false }),
}));
jest.mock('../LazyRootNavigators', () => ({}));
jest.mock('../routerPathConfig', () => ({
  modalRouterPathConfig: [
    {
      name: 'StakingModal',
      children: [{ name: 'ManagePosition', exact: true }],
    },
  ],
}));
jest.mock('../Tab/Navigator', () => ({ TabNavigator: () => null }));
jest.mock('../Tab/router', () => ({
  useTabRouterConfig: () => [
    { name: 'Market', rewrite: '/market', exact: true },
  ],
}));
jest.mock('../withOverlayPageHost', () => ({
  withOverlayPageHost: () => () => null,
}));
jest.mock('./deeplink', () => ({ registerDeepLinking: jest.fn() }));
jest.mock('./loggerUtmParams', () => ({
  captureAndReportLoggerUtmParamsFromUrl: jest.fn(),
}));

const config = {
  screens: {
    ManagePosition: {
      path: 'ManagePosition',
      exact: true,
      ...earnManagePositionRouteConfig,
    },
  },
};

const onStakeWithdrawSuccess = () => {
  globalThis.dispatchEvent(new Event('refresh-the-portfolio-callback'));
};

// What an Earn home row and a details page push, with the in-memory parts
// a URL must never carry
const windowParams = {
  networkId: 'evm--8453',
  symbol: 'USDC',
  provider: '',
  tab: 'deposit',
  tokenImageUri: 'https://example.com/usdc.png',
  enableProtocolSwitch: true,
  utm: { utmSource: 'twitter', utmCampaign: 'launch_1103' },
  earnOffers: {
    offerKey: 'aave-evm--8453-0xvault',
    amount: '12.5',
    offerOnly: false,
    wide: true,
    narrow: false,
    assetClass: 'stable',
    allNetworks: true,
    assetPick: { kind: 'class', assetClass: 'stable' },
    payKey: 'pay-with-key',
    draftOwner: { accountId: 'external--1', ownerToken: 'owner-token-secret' },
    guide: true,
  },
  details: { provider: { name: 'aave' } },
  onStakeWithdrawSuccess,
};

const restoredParams = {
  networkId: 'evm--8453',
  symbol: 'USDC',
  provider: '',
  tab: 'deposit',
  tokenImageUri: 'https://example.com/usdc.png',
  enableProtocolSwitch: true,
  utm: { utmSource: 'twitter', utmCampaign: 'launch_1103' },
  earnOffers: {
    offerKey: 'aave-evm--8453-0xvault',
    offerOnly: false,
    wide: true,
    narrow: false,
    assetClass: 'stable',
    allNetworks: true,
  },
};

function pathOf(params: Record<string, unknown>) {
  return getPathFromState(
    { routes: [{ name: 'ManagePosition', params }] },
    config,
  );
}

function paramsOf(path: string) {
  return getStateFromPath(path, config)?.routes[0].params as
    | Record<string, unknown>
    | undefined;
}

describe('Earn window URL', () => {
  it('keeps the offer and layout through a reload, and no in-memory state', () => {
    const path = pathOf(windowParams);
    const url = decodeURIComponent(path);
    expect(path.startsWith('/ManagePosition?')).toBe(true);
    expect(url).not.toContain('object Object');
    [
      'amount',
      '12.5',
      'payKey',
      'pay-with-key',
      'draftOwner',
      'owner-token-secret',
      '"guide"',
      'assetPick',
      'details',
      'onStakeWithdrawSuccess',
      'refresh-the-portfolio-callback',
    ].forEach((leak) => expect(url).not.toContain(leak));

    expect(paramsOf(path)).toEqual(restoredParams);
  });

  it('keeps an empty earnOffers, which opens the window as the router', () => {
    const path = pathOf({ ...restoredParams, earnOffers: {} });
    expect(paramsOf(path)).toEqual({ ...restoredParams, earnOffers: {} });
  });

  it('leaves out params that are not set', () => {
    const path = pathOf({
      networkId: 'evm--1',
      symbol: 'ETH',
      provider: 'lido',
      earnOffers: undefined,
      utm: undefined,
      enableProtocolSwitch: false,
      onStakeWithdrawSuccess: undefined,
    });
    expect(path).toBe(
      '/ManagePosition?networkId=evm--1&symbol=ETH&provider=lido',
    );
  });

  it('reads links written before this fix without spreading or calling strings', () => {
    const legacy = new URLSearchParams({
      networkId: 'evm--1',
      symbol: 'ETH',
      provider: 'lido',
      tab: 'withdraw',
      earnOffers: '[object Object]',
      utm: '[object Object]',
      details: '[object Object]',
      onStakeWithdrawSuccess: '() => { void refreshAll(); }',
      enableProtocolSwitch: 'false',
    });
    expect(paramsOf(`/ManagePosition?${legacy.toString()}`)).toEqual({
      networkId: 'evm--1',
      symbol: 'ETH',
      provider: 'lido',
      tab: 'withdraw',
      earnOffers: undefined,
      utm: undefined,
      details: undefined,
      onStakeWithdrawSuccess: undefined,
      enableProtocolSwitch: undefined,
    });
  });

  it.each([
    ['[]', undefined],
    ['null', undefined],
    ['"wide"', undefined],
    ['{bad', undefined],
    ['123', undefined],
    [
      '{"wide":"yes","assetClass":"doge","offerKey":5,"amount":"9","draftOwner":{"ownerToken":"x"}}',
      {},
    ],
    [
      '{"offerOnly":true,"assetClass":"eth"}',
      { offerOnly: true, assetClass: 'eth' },
    ],
  ])('parses earnOffers %s strictly', (value, expected) => {
    const path = `/ManagePosition?earnOffers=${encodeURIComponent(value)}`;
    expect(paramsOf(path)?.earnOffers).toEqual(expected);
  });

  it.each([
    ['{"utmSource":"with space","utmMedium":["kol"]}', undefined],
    ['["twitter"]', undefined],
    ['{"utmSource":" twitter ","referrer":"x"}', { utmSource: 'twitter' }],
  ])('parses utm %s as the stake request accepts it', (value, expected) => {
    const path = `/ManagePosition?utm=${encodeURIComponent(value)}`;
    expect(paramsOf(path)?.utm).toEqual(expected);
  });

  it.each([
    ['claim', undefined],
    ['deposit', 'deposit'],
    ['withdraw', 'withdraw'],
  ])('reads tab %s as one of the two sides', (value, expected) => {
    expect(paramsOf(`/ManagePosition?tab=${value}`)?.tab).toBe(expected);
  });

  it('round-trips through the app linking config and its allow list', () => {
    const { result } = renderHook(() => useRouterConfig());
    const { linking } = result.current.containerProps;
    assert.ok(linking?.getStateFromPath && linking.getPathFromState);
    const path = linking.getPathFromState(
      {
        routes: [
          {
            name: ERootRoutes.Modal,
            state: {
              routes: [
                {
                  name: EModalRoutes.StakingModal,
                  state: {
                    routes: [
                      {
                        name: EModalStakingRoutes.ManagePosition,
                        params: windowParams,
                      },
                    ],
                  },
                },
              ],
            },
          },
        ],
      },
      linking.config,
    );
    expect(path.startsWith('/ManagePosition?')).toBe(true);
    expect(decodeURIComponent(path)).not.toContain('object Object');

    const state = linking.getStateFromPath(path, linking.config);
    const route = state?.routes
      .find(({ name }) => name === ERootRoutes.Modal)
      ?.state?.routes.find(({ name }) => name === EModalRoutes.StakingModal)
      ?.state?.routes.find(
        ({ name }) => name === EModalStakingRoutes.ManagePosition,
      );
    assert.ok(route);
    expect(route.params).toEqual(restoredParams);
  });
});
