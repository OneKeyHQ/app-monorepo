/** @jest-environment jsdom */
import type { PropsWithChildren } from 'react';

import { act, render, screen } from '@testing-library/react';

import { EUSMarketStatusVariant } from '@onekeyhq/shared/src/utils/tradingHoursUtils';
import type { IMarketStockInfo } from '@onekeyhq/shared/types/marketV2';

import { StockIsOpenBadge } from './PerpsBadges';

type ILayoutHandler = (event: {
  nativeEvent: { layout: { width: number } };
}) => void;

const mockVariant = EUSMarketStatusVariant.Closed;
let mockTextLayouts: ILayoutHandler[] = [];
let mockIconLayouts: ILayoutHandler[] = [];

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }, values?: object) =>
      [id, ...Object.values(values ?? {})].join(' '),
  }),
}));
jest.mock('@onekeyhq/components', () => ({
  Icon: () => null,
  SizableText: ({ children }: PropsWithChildren) => <span>{children}</span>,
  Stack: ({
    children,
    onLayout,
  }: PropsWithChildren<{ onLayout?: ILayoutHandler }>) => {
    if (onLayout) mockIconLayouts.push(onLayout);
    return <div>{children}</div>;
  },
  XStack: ({
    children,
    onLayout,
    opacity,
  }: PropsWithChildren<{ onLayout?: ILayoutHandler; opacity?: number }>) => {
    if (onLayout) mockTextLayouts.push(onLayout);
    return <div style={{ opacity }}>{children}</div>;
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useInterval', () => ({
  useInterval: () => undefined,
}));
let mockDuration = '30 minutes';
jest.mock('@onekeyhq/kit/src/hooks/useFormatDate', () => ({
  __esModule: true,
  default: () => ({ formatDate: () => '', formatDuration: () => mockDuration }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useUSMarketStatus', () => ({
  useUSMarketStatus: () => undefined,
}));
jest.mock('@onekeyhq/kit/src/hooks/useUSMarketTradingHours', () => ({
  useUSMarketTradingHours: () => ({ tradingHours: undefined }),
}));
jest.mock('@onekeyhq/shared/src/utils/tradingHoursUtils', () => ({
  ...jest.requireActual<
    typeof import('@onekeyhq/shared/src/utils/tradingHoursUtils')
  >('@onekeyhq/shared/src/utils/tradingHoursUtils'),
  resolveUSMarketStatusVariant: () => mockVariant,
}));

const badge = (nextOpenMinutes: number, availableWidth: number) => {
  const stock: IMarketStockInfo = {
    title: 'AAPL',
    subtitle: 'Apple',
    sourceLogoUri: '',
    source: 'ondo',
    isOpen: false,
    nextOpenMinutes,
  };
  return (
    <StockIsOpenBadge
      stock={stock}
      disableTooltip
      variant="inline"
      showLastUpdate={false}
      availableWidth={availableWidth}
    />
  );
};

const report = (handlers: ILayoutHandler[], width: number) =>
  handlers.forEach((handler) =>
    handler({ nativeEvent: { layout: { width } } }),
  );

const countdownOpacity = () =>
  screen.getByText(new RegExp(mockDuration)).parentElement?.style.opacity;

function renderMeasured(availableWidth: number) {
  mockTextLayouts = [];
  mockIconLayouts = [];
  mockDuration = '30 minutes';
  const view = render(badge(30, availableWidth));
  act(() => {
    report(mockIconLayouts, 16);
    report(mockTextLayouts, 200);
  });
  return view;
}

it('keeps the countdown when its next wording is equally wide', () => {
  const { rerender } = renderMeasured(300);
  expect(countdownOpacity()).toBe('1');

  // The layout is unchanged, so no new width is ever reported.
  mockDuration = '29 minutes';
  rerender(badge(29, 300));
  expect(countdownOpacity()).toBe('1');
});

it('measures a countdown again after one that did not fit', () => {
  const { rerender } = renderMeasured(100);
  expect(screen.queryByText(/30 minutes/)).toBeNull();

  mockDuration = '9 minutes';
  rerender(badge(9, 100));
  // Laid out but hidden until its own width is known.
  expect(countdownOpacity()).toBe('0');
});
