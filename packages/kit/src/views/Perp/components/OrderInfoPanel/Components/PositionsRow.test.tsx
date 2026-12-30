/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { act, fireEvent, render } from '@testing-library/react';
import { getDefaultStore } from 'jotai';

import {
  type IPerpsCustomSettings,
  perpsCustomSettingsAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { showClosePositionDialog } from '../ClosePositionModal';

import { PositionRow } from './PositionsRow';

import type { IPositionRowItem } from './PositionsRow';

function setSettings(
  positionActionVisibility: IPerpsCustomSettings['positionActionVisibility'],
  showTradeMarks = true,
) {
  getDefaultStore().set(perpsCustomSettingsAtom.atom(), (settings) => ({
    ...settings,
    positionActionVisibility,
    showTradeMarks,
  }));
}

const mockActionRender = jest.fn();
let mockOrder: { orderType: string; reduceOnly: boolean } | undefined;
const mockShowTpsl = jest.fn();
const mockViewOrders = jest.fn();

jest.mock('@onekeyhq/components', () => {
  const Stack = ({
    children,
    onPress,
    testID,
    disabled,
  }: {
    children?: ReactNode;
    onPress?: () => void;
    testID?: string;
    disabled?: boolean;
  }) => {
    if (testID === 'perp-position-set-tpsl-button') mockActionRender();
    const Element = onPress || disabled ? 'button' : 'div';
    return (
      <Element
        data-testid={testID}
        onClick={onPress}
        type={Element === 'button' ? 'button' : undefined}
        disabled={disabled}
      >
        {children}
      </Element>
    );
  };
  return {
    XStack: Stack,
    YStack: Stack,
    SizableText: Stack,
    DashText: Stack,
    DebugRenderTracker: Stack,
    Button: Stack,
    Icon: () => null,
    IconButton: ({ icon, disabled }: { icon: string; disabled?: boolean }) => (
      <span aria-label={icon} aria-disabled={disabled} />
    ),
    Divider: () => null,
    Tooltip: ({ renderTrigger }: { renderTrigger: ReactNode }) => renderTrigger,
    useInPageDialog: () => ({ show: jest.fn() }),
  };
});
jest.mock('@onekeyhq/kit/src/components/ListItem', () => ({
  ListItem: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid', () => ({
  useHyperliquidActions: () => ({
    current: { showSetPositionTpslUI: mockShowTpsl },
  }),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => {
  const { atom, useAtomValue } =
    jest.requireActual<typeof import('jotai')>('jotai');
  const settings = atom({});
  return {
    usePerpsActiveAccountAtom: () => [{ accountAddress: '0x1111' }],
    perpsCustomSettingsAtom: { atom: () => settings },
    usePerpsCustomSettingsAtom: () => [useAtomValue(settings)],
  };
});
jest.mock('../../../hooks/usePerpsAccountScopedOpenOrdersByCoin', () => ({
  usePerpsAccountScopedOpenOrdersByCoin: () =>
    mockOrder ? [{ ...mockOrder, isPositionTpsl: false }] : [],
}));
jest.mock('../../../hooks/usePerpsMidPrice', () => ({
  usePerpsMidPrice: () => ({ midFormattedByDecimals: '2000' }),
}));
jest.mock('../../../hooks/useShowPositionShare', () => ({
  useShowPositionShare: () => ({ showPositionShare: jest.fn() }),
}));
jest.mock('../AddPositionDialog', () => ({ showAddPositionDialog: jest.fn() }));
jest.mock('../AdjustPositionMarginModal', () => ({
  showAdjustPositionMarginDialog: jest.fn(),
}));
jest.mock('../ClosePositionModal', () => ({
  showClosePositionDialog: jest.fn(),
}));
jest.mock('../ReversePositionModal', () => ({
  showReversePositionDialog: jest.fn(),
}));
jest.mock('../SetTpslModal', () => ({ showSetTpslDialog: jest.fn() }));
jest.mock('./PositionFundingDetails', () => ({
  PositionFundingDetails: () => null,
  showPositionFundingDetailsDialog: jest.fn(),
}));

const row: IPositionRowItem = {
  accountAddress: '0x1111',
  index: 0,
  activePosition: {
    type: 'oneWay',
    position: {
      coin: 'ETH',
      szi: '1',
      leverage: { type: 'cross', value: 10 },
      entryPx: '2000',
      positionValue: '2000',
      unrealizedPnl: '0',
      returnOnEquity: '0',
      marginUsed: '200',
      liquidationPx: '1000',
      maxLeverage: 20,
      cumFunding: { allTime: '0', sinceOpen: '0', sinceChange: '0' },
    },
  },
};
const columns = Array.from({ length: 10 }, (_, index) => ({
  key: String(index),
  title: String(index),
}));

function positionElement(
  isMobile = false,
  isResuming = false,
  mockedPosition = row,
) {
  return (
    <PositionRow
      isMobile={isMobile}
      mockedPosition={mockedPosition}
      isResuming={isResuming}
      cellMinWidth={900}
      columnConfigs={columns}
      handleViewTpslOrders={mockViewOrders}
      fundingHistory={[]}
      isFundingHistoryLoading={false}
      isFundingHistoryError={false}
    />
  );
}

function renderPosition(isMobile = false) {
  return render(positionElement(isMobile));
}

describe('desktop position action visibility', () => {
  beforeEach(() => {
    setSettings({});
    mockOrder = undefined;
    jest.clearAllMocks();
  });

  it('shows existing controls when no visibility preference is saved', () => {
    const view = renderPosition();
    expect(view.getByTestId('perp-position-add-button')).toBeTruthy();
    expect(view.getByTestId('perp-position-reverse-button')).toBeTruthy();
    expect(view.getByText(ETranslations.perp_position_market)).toBeTruthy();
    expect(view.getByText(ETranslations.perp_position_limit)).toBeTruthy();
    expect(view.getByLabelText('HighlightOutline')).toBeTruthy();
    fireEvent.click(view.getByText('--/--'));
    expect(mockShowTpsl).toHaveBeenCalledTimes(1);
  });

  it('hides disabled desktop actions and keeps the TP/SL value read-only', () => {
    setSettings({ add: false, reverse: false, close: false, tpsl: false });
    const view = renderPosition();
    expect(view.queryByTestId('perp-position-add-button')).toBeNull();
    expect(view.queryByTestId('perp-position-reverse-button')).toBeNull();
    expect(view.queryByText(ETranslations.perp_position_market)).toBeNull();
    expect(view.queryByText(ETranslations.perp_position_limit)).toBeNull();
    expect(view.queryByLabelText('HighlightOutline')).toBeNull();
    fireEvent.click(view.getByText('--/--'));
    expect(mockShowTpsl).not.toHaveBeenCalled();
  });

  it('hides only the disabled action', () => {
    setSettings({ reverse: false });
    const view = renderPosition();
    expect(view.queryByTestId('perp-position-reverse-button')).toBeNull();
    expect(view.getByTestId('perp-position-add-button')).toBeTruthy();
    expect(view.getByText(ETranslations.perp_position_market)).toBeTruthy();
    expect(view.getByText(ETranslations.perp_position_limit)).toBeTruthy();
    expect(view.getByLabelText('HighlightOutline')).toBeTruthy();
  });

  it.each([
    { orderType: 'Limit', reduceOnly: false },
    { orderType: 'Limit', reduceOnly: true },
    { orderType: 'Stop Market', reduceOnly: false },
  ])(
    'does not show TP/SL orders for $orderType reduceOnly=$reduceOnly',
    (order) => {
      mockOrder = order;
      const view = renderPosition();
      expect(
        view.queryByText(ETranslations.perp_position_view_orders),
      ).toBeNull();
      expect(view.getByText('--/--')).toBeTruthy();
    },
  );

  it.each(['Take Profit Market', 'Stop Market'])(
    'keeps viewing %s orders available when TP/SL editing is hidden',
    (orderType) => {
      setSettings({ tpsl: false });
      mockOrder = { orderType, reduceOnly: true };
      const view = renderPosition();
      expect(view.queryByLabelText('HighlightOutline')).toBeNull();
      fireEvent.click(view.getByText(ETranslations.perp_position_view_orders));
      expect(mockViewOrders).toHaveBeenCalledTimes(1);
      expect(mockShowTpsl).not.toHaveBeenCalled();
    },
  );
});

it('skips mobile action renders for chart changes but applies visibility changes', () => {
  setSettings({});
  const view = renderPosition(true);
  expect(view.getByTestId('perp-position-set-tpsl-button')).toBeTruthy();
  mockActionRender.mockClear();

  act(() => setSettings({}, false));
  expect(mockActionRender).not.toHaveBeenCalled();

  act(() => setSettings({ tpsl: false }, false));
  expect(view.queryByTestId('perp-position-set-tpsl-button')).toBeNull();
  expect(view.getByTestId('perp-position-add-button')).toBeTruthy();
});

it('keeps the same controls but disables position actions until live data returns', () => {
  setSettings({});
  const position = {
    ...row.activePosition.position,
    entryPx: '1900',
    szi: '-2',
    positionValue: '4200',
    leverage: { type: 'isolated' as const, value: 10, rawUsd: '200' },
  };
  const retained = {
    ...row,
    activePosition: { ...row.activePosition, position },
  };
  const view = render(positionElement(true, false, retained));
  const liveText = view.container.textContent;
  view.rerender(positionElement(true, true, retained));
  expect(view.container.textContent).toBe(liveText);
  for (const icon of ['ShareOutline', 'PencilOutline']) {
    expect(view.getByLabelText(icon).getAttribute('aria-disabled')).toBe(
      'true',
    );
  }
  for (const action of ['add', 'reverse', 'set-tpsl', 'close-market']) {
    expect(
      view
        .getByTestId(`perp-position-${action}-button`)
        .hasAttribute('disabled'),
    ).toBe(true);
  }
  fireEvent.click(view.getByTestId('perp-position-close-market-button'));
  expect(showClosePositionDialog).not.toHaveBeenCalled();

  view.rerender(positionElement(true));
  fireEvent.click(view.getByTestId('perp-position-close-market-button'));
  expect(showClosePositionDialog).toHaveBeenCalledWith(
    expect.objectContaining({
      expectedAccountAddress: row.accountAddress,
      position: row.activePosition.position,
      type: 'market',
    }),
  );
});
