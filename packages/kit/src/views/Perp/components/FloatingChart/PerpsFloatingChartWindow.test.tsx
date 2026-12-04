/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { cleanup, render } from '@testing-library/react';

import type { IFloatingChartHost } from '@onekeyhq/shared/src/modules/FloatingChart/types';

import { PerpsFloatingChartWindow } from './PerpsFloatingChartWindow';

const mockStopMirror = jest.fn();
const mockMirrorDocument = jest.fn(
  (_source: Document, _target: Window) => mockStopMirror,
);

jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
  }: {
    children?: ReactNode;
    testID?: string;
  }) => <div data-testid={testID}>{children}</div>;
  return { SizableText: Box, XStack: Box, YStack: Box };
});
jest.mock('@onekeyhq/kit/src/components/TradingView/TradingViewNative', () => ({
  TradingViewNative: ({
    source,
    testID,
  }: {
    source: { coin: string };
    testID?: string;
  }) => <div data-testid={testID}>chart of {source.coin}</div>,
}));
jest.mock(
  '@onekeyhq/kit/src/components/TradingView/TradingViewNative/useTradingViewNativeSettings',
  () => ({
    useTradingViewNativeIndicatorSettings: () => [{}, () => undefined],
  }),
);
jest.mock(
  '@onekeyhq/shared/src/modules/FloatingChart/web/mirrorDocument',
  () => ({
    mirrorDocument: (source: Document, target: Window) =>
      mockMirrorDocument(source, target),
  }),
);
jest.mock('../../hooks/usePerpsChartPanelInstrument', () => ({
  usePerpsChartPanelInstrument: (coin: string) => ({
    instrument: { mode: 'perp', coin },
  }),
}));
jest.mock('../../hooks/usePerpsNativeChartLines', () => ({
  usePerpsNativeChartLines: () => ({ chartComponents: [] }),
}));
jest.mock('../../hooks/usePerpsNativeChartMarks', () => ({
  usePerpsNativeChartMarks: () => [],
}));
jest.mock('../../hooks/usePerpsNativeChartMetadata', () => ({
  usePerpsNativeChartMetadata: () => ({ priceDecimalPlaces: 2 }),
}));
jest.mock('../../PerpsProviderMirror', () => ({
  PerpsProviderMirror: ({ children }: { children: ReactNode }) => children,
}));
jest.mock('../../PerpsAccountSelectorProviderMirror', () => ({
  PerpsAccountSelectorProviderMirror: ({ children }: { children: ReactNode }) =>
    children,
}));
jest.mock('../PerpChartTradeSettingsPopover', () => ({
  PerpChartTradeSettingsPopover: () => null,
}));
jest.mock('./perpsFloatingChartInstrument', () => ({
  PERPS_FLOATING_CHART_PANEL_ID: 'floating',
}));

/** An empty window of the page, as the floating chart module hands it over. */
function createHost(titleBarShowsTitle: boolean): IFloatingChartHost {
  const windowDocument = document.implementation.createHTMLDocument('');
  return {
    window: { document: windowDocument } as unknown as Window,
    title: 'BTC-USDC',
    titleBarShowsTitle,
  };
}

const find = (host: IFloatingChartHost, testID: string) =>
  host.window.document.body.querySelector(`[data-testid="${testID}"]`);

describe('floating chart window of the web and the desktop app', () => {
  beforeEach(() => jest.clearAllMocks());
  afterEach(cleanup);

  it('names the token above the chart when the title bar shows the site', () => {
    const host = createHost(false);
    const { container } = render(
      <PerpsFloatingChartWindow coin="BTC" host={host} />,
    );
    expect(find(host, 'perp-floating-chart-window-title')?.textContent).toBe(
      'BTC-USDC',
    );
    expect(find(host, 'perp-floating-chart-window-chart')?.textContent).toBe(
      'chart of BTC',
    );
    // In the window, in the page's styles; nothing of it on the page.
    expect(container.textContent).toBe('');
    expect(mockMirrorDocument).toHaveBeenCalledWith(document, host.window);
  });

  it('leaves the token to a title bar that shows it', () => {
    const host = createHost(true);
    render(<PerpsFloatingChartWindow coin="BTC" host={host} />);
    expect(find(host, 'perp-floating-chart-window-title')).toBeNull();
    expect(find(host, 'perp-floating-chart-window-chart')?.textContent).toBe(
      'chart of BTC',
    );
  });

  it('leaves the window as it found it', () => {
    const host = createHost(true);
    const { unmount } = render(
      <PerpsFloatingChartWindow coin="BTC" host={host} />,
    );
    expect(host.window.document.body.childElementCount).toBe(1);
    unmount();
    expect(host.window.document.body.childElementCount).toBe(0);
    expect(mockStopMirror).toHaveBeenCalledTimes(1);
  });
});
