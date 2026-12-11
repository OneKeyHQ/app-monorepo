/**
 * @jest-environment jsdom
 */

import type { ReactElement, ReactNode } from 'react';

import { render } from '@testing-library/react';

import { TradingViewNativeCompareLegendActions } from './TradingViewNativeCompareLegendActions';

const mockIconButton = jest.fn<null, [Record<string, unknown>]>(() => null);

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));

jest.mock('@onekeyhq/components', () => ({
  ActionList: ({ renderTrigger }: { renderTrigger: ReactElement }) =>
    renderTrigger,
  Icon: () => null,
  IconButton: (props: Record<string, unknown>) => mockIconButton(props),
  XStack: ({ children }: { children?: ReactNode }) => children,
}));

function renderActionButtons(rowHeight: number) {
  render(
    <TradingViewNativeCompareLegendActions
      borderColor="#e5e5e5"
      hidden={false}
      mode="percent"
      onAction={jest.fn()}
      onLeave={jest.fn()}
      region={{
        key: 'hyperliquid:mainnet:ETH',
        rect: { x: 8, y: 20, width: 120, height: rowHeight },
      }}
    />,
  );
  return mockIconButton.mock.calls.map(([props]) => props);
}

describe('Web TradingViewNativeCompareLegendActions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('draws 16px icons, given in pixels because the icon ignores a numeric size', () => {
    const buttons = renderActionButtons(23);

    expect(buttons.map(({ testID }) => testID)).toEqual([
      'trading-view-native-compare-legend-visibility',
      'trading-view-native-compare-legend-mode',
      'trading-view-native-compare-legend-remove',
    ]);
    for (const props of buttons) {
      expect(props.height).toBe(20);
      expect(props.iconSize).toBeUndefined();
      expect(props.iconProps).toEqual({ width: 16, height: 16 });
    }
  });

  it('keeps the icons within the buttons of a short row', () => {
    const buttons = renderActionButtons(13);

    expect(buttons).toHaveLength(3);
    for (const props of buttons) {
      expect(props.height).toBe(11);
      expect(props.iconProps).toEqual({ width: 11, height: 11 });
    }
  });
});
