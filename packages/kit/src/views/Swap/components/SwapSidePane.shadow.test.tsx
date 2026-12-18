/** @jest-environment jsdom */
// A panel beside the form has no card around it, so it casts no shadow. On
// Android a shadow is a separate prop (elevation), and drawn on a view without
// a background it shows as a gray frame around the panel.

import type { ReactNode } from 'react';

import { render } from '@testing-library/react';

import { TwapDesktopOrderPanel } from '../twap/components/TwapOrderListPanel';
import { TwapSchedulePreviewCard } from '../twap/components/TwapSchedulePreview';

import LimitDesktopOrderPanel from './LimitDesktopOrderPanel';
import SwapProviderListPanel from './SwapProviderListPanel';

const mockPanelProps: Record<string, unknown>[] = [];

function mockAutoStub(overrides: Record<string, unknown> = {}) {
  const stub = () => null;
  return new Proxy(overrides, {
    get: (target, key): unknown => {
      if (key === '__esModule') return true;
      if (key === 'then') return undefined;
      return typeof key === 'string' && key in target ? target[key] : stub;
    },
  });
}

jest.mock('@onekeyhq/components', () =>
  mockAutoStub({
    YStack: ({
      children,
      ...props
    }: Record<string, unknown> & { children?: ReactNode }) => {
      mockPanelProps.push(props);
      return children;
    },
  }),
);
jest.mock('moti', () => mockAutoStub());
jest.mock('react-native', () => ({
  StyleSheet: { create: <T,>(styles: T) => styles },
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/swap', () => {
  // Nothing picked or typed yet
  const useNothing = () => [undefined, jest.fn()];
  const atoms: Record<string, unknown> = {
    useSwapFromTokenAmountAtom: () => [{ value: '' }],
    useSwapToTokenAmountAtom: () => [{ value: '' }],
    useSwapSortedQuoteListAtom: () => [[]],
    useSwapQuoteCurrentEventProviderKeysAtom: () => [[]],
    useSwapQuoteEventTotalCountAtom: () => [{ count: 0 }],
  };
  return new Proxy(atoms, {
    get: (target, key: string) =>
      key === '__esModule' ? true : (target[key] ?? useNothing),
  });
});
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/swap/quoteProgress', () =>
  mockAutoStub(),
);
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsAtom: () => [{}, jest.fn()],
  useSettingsPersistAtom: () => [{ currencyInfo: {} }, jest.fn()],
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => mockAutoStub());
jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  appEventBus: { on: jest.fn(), off: jest.fn() },
}));
jest.mock('../hooks/useSwapState', () => mockAutoStub());
jest.mock('../pages/components/LimitOrderList', () => () => null);
jest.mock('../utils/swapAmountUtils', () => mockAutoStub());
jest.mock('../utils/swapErrorUtils', () => mockAutoStub());
jest.mock('../twap/utils/twapDisplayUtils', () =>
  mockAutoStub({ buildTwapSchedulePreviewRows: () => [] }),
);
jest.mock('./SwapPreQuoteIntro', () => mockAutoStub());
jest.mock('./SwapProviderListItem', () => () => null);
jest.mock('./SwapRefreshButton', () => () => null);

const PANELS = {
  'the provider list': (beside: boolean) => (
    <SwapProviderListPanel
      refreshAction={jest.fn()}
      hasXmrQuoteAddresses={false}
      compact={beside}
      borderless={beside}
    />
  ),
  'the limit orders': (beside: boolean) => (
    <LimitDesktopOrderPanel onOpenOrdersClick={jest.fn()} borderless={beside} />
  ),
  'the TWAP orders': (beside: boolean) => (
    <TwapDesktopOrderPanel
      loading={false}
      nowMs={1_700_000_000_000}
      openOrders={[]}
      historyOrders={[]}
      onOrderPress={jest.fn()}
      borderless={beside}
    />
  ),
  'the TWAP schedule': (beside: boolean) => (
    <TwapSchedulePreviewCard
      numberOfParts={2}
      intervalSeconds={60}
      borderless={beside}
    />
  ),
};

describe.each(Object.entries(PANELS))('%s', (_name, renderPanel) => {
  function getPanelShadow(beside: boolean) {
    mockPanelProps.length = 0;
    render(renderPanel(beside));
    const { elevationAndroid, style } = mockPanelProps[0];
    return { elevationAndroid, style };
  }

  test('casts no shadow beside the form', () => {
    expect(getPanelShadow(true)).toEqual({
      elevationAndroid: undefined,
      style: undefined,
    });
  });

  test('keeps the card shadow on the desktop page', () => {
    expect(getPanelShadow(false)).toEqual({
      elevationAndroid: '$1',
      style: expect.objectContaining({ shadowRadius: 24 }),
    });
  });
});
