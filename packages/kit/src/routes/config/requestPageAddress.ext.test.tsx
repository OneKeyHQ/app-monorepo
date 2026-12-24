/** @jest-environment jsdom */

import { useRouterConfig } from '.';

import { renderHook } from '@testing-library/react';

import {
  EDAppConnectionModal,
  EModalRoutes,
  EModalSignatureConfirmRoutes,
  ERootRoutes,
} from '@onekeyhq/shared/src/routes';

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isExtension: true },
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
jest.mock('./getStateFromPath', () =>
  jest.requireActual<typeof import('./getStateFromPath.ext')>(
    './getStateFromPath.ext',
  ),
);
jest.mock('./loggerUtmParams', () => ({
  captureAndReportLoggerUtmParamsFromUrl: jest.fn(),
}));

const query = JSON.stringify({ text: 'REQUEST-TEXT' });

// The pages that keep their address while they are open.
const PAGES_WITH_RULE: string[] = [
  EModalSignatureConfirmRoutes.TxConfirmFromDApp,
  EModalSignatureConfirmRoutes.BatchTxConfirmFromDApp,
  EModalSignatureConfirmRoutes.MessageConfirmFromDApp,
];

// The pages that a request opens in a window of its own.
const PAGES = [
  ...Object.values(EDAppConnectionModal)
    .filter((page) => page !== EDAppConnectionModal.VerifyMessage)
    .map((page) => [EModalRoutes.DAppConnectionModal, page] as const),
  ...[...PAGES_WITH_RULE, EModalSignatureConfirmRoutes.WeblnSendPayment].map(
    (page) => [EModalRoutes.SignatureConfirmModal, page] as const,
  ),
];

afterEach(() => {
  globalThis.location.hash = '';
});

it.each([ERootRoutes.Modal, ERootRoutes.iOSFullScreen])(
  'each page opens by its address: /%s',
  (root) => {
    const { result } = renderHook(() => useRouterConfig());
    const { linking } = result.current.containerProps;
    expect(PAGES).toHaveLength(18);
    for (const [modal, page] of PAGES) {
      const address = `/${root}/${modal}/${page}?query=${encodeURIComponent(query)}`;
      globalThis.location.hash = address;

      const state = linking?.getStateFromPath?.('', linking.config);
      expect(state).toEqual({
        index: 1,
        routes: [
          { name: ERootRoutes.Main },
          {
            name: root,
            state: {
              routes: [
                {
                  name: modal,
                  state: {
                    routes: [{ name: page, params: { query }, path: address }],
                  },
                },
              ],
            },
          },
        ],
      });
      expect(state && linking?.getPathFromState?.(state, linking.config)).toBe(
        PAGES_WITH_RULE.includes(page)
          ? `/ui-expand-tab.html#${address}`
          : '/ui-expand-tab.html',
      );
    }
  },
);
