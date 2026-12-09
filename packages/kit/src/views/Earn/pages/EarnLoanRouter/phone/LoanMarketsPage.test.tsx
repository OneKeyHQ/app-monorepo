/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import LoanMarketsPage from './LoanMarketsPage';
import {
  clearLoanMarketsSheet,
  publishLoanMarketsSheet,
} from './loanMarketsSheetStore';

import type { ILoanMarketsSheet } from './loanMarketsSheetStore';
import type { ILoanRouteItem } from '../LoanRouterParts';

const mockPop = jest.fn();
const SHEET_ID = 'sheet-1';

jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
  }: {
    children?: ReactNode;
    testID?: string;
  }) => <div data-testid={testID}>{children}</div>;
  return {
    Page: Object.assign(Box, { Header: () => null, Body: Box }),
    XStack: Box,
    YStack: Box,
  };
});
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ pop: mockPop }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppRoute', () => ({
  useAppRoute: () => ({ params: { sheetId: 'sheet-1' } }),
}));
jest.mock('../../EarnRouter/phone/EarnSheetPhoneLayout', () => ({
  EarnPhoneContent: ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  ),
}));
jest.mock('../LoanRouterParts', () => ({
  LoanRouteList: ({
    items,
    selectedKey,
    onSelect,
  }: {
    items: { route: { key: string } }[];
    selectedKey?: string;
    onSelect: (key: string) => void;
  }) => (
    <div>
      {items.map(({ route }) => (
        <button
          key={route.key}
          type="button"
          aria-label={route.key}
          data-testid={`market-${route.key}`}
          aria-pressed={route.key === selectedKey}
          onClick={() => onSelect(route.key)}
        />
      ))}
    </div>
  ),
}));

const items = ['aave', 'spark'].map((key) => ({
  route: { key },
})) as unknown as ILoanRouteItem[];

function publish(overrides: Partial<ILoanMarketsSheet> = {}) {
  const sheet: ILoanMarketsSheet = {
    items,
    selectedKey: 'aave',
    isLoading: false,
    isSettled: true,
    currency: '$',
    emptyText: '',
    netApyLabel: 'Net APY',
    disabled: false,
    onSelect: jest.fn(),
    ...overrides,
  };
  publishLoanMarketsSheet(SHEET_ID, sheet);
  return sheet;
}

beforeEach(() => {
  mockPop.mockClear();
});

afterEach(() => {
  clearLoanMarketsSheet(SHEET_ID);
});

describe('LoanMarketsPage', () => {
  it('lists the markets the Loans panel publishes, the one it is on checked, and a pick goes back to the form once (P432, P433)', () => {
    const sheet = publish();
    render(<LoanMarketsPage />);
    expect(screen.getByTestId('market-aave').getAttribute('aria-pressed')).toBe(
      'true',
    );
    fireEvent.click(screen.getByTestId('market-spark'));
    expect(sheet.onSelect).toHaveBeenCalledWith('spark');
    expect(mockPop).toHaveBeenCalledTimes(1);
    // A second press while the page leaves pops nothing more: the form
    // under it would go with it
    fireEvent.click(screen.getByTestId('market-aave'));
    expect(sheet.onSelect).toHaveBeenCalledTimes(1);
    expect(mockPop).toHaveBeenCalledTimes(1);
  });

  it('follows the panel as its pick and figures change', () => {
    publish();
    render(<LoanMarketsPage />);
    act(() => {
      publish({ selectedKey: 'spark' });
    });
    expect(
      screen.getByTestId('market-spark').getAttribute('aria-pressed'),
    ).toBe('true');
    expect(mockPop).not.toHaveBeenCalled();
  });

  it('takes no pick while a press runs', () => {
    const sheet = publish({ disabled: true });
    render(<LoanMarketsPage />);
    fireEvent.click(screen.getByTestId('market-spark'));
    expect(sheet.onSelect).not.toHaveBeenCalled();
    expect(mockPop).not.toHaveBeenCalled();
  });

  it('leaves once the panel under it has closed', () => {
    publish();
    render(<LoanMarketsPage />);
    act(() => {
      clearLoanMarketsSheet(SHEET_ID);
    });
    expect(mockPop).toHaveBeenCalledTimes(1);
  });
});
