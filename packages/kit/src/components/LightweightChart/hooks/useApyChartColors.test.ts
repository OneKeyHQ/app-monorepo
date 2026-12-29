/** @jest-environment jsdom */
import { renderHook } from '@testing-library/react';

import { useApyChartColors } from './useApyChartColors';

let mockIsDesktopDesign = true;
let mockThemeVariant: 'light' | 'dark' = 'dark';

jest.mock('@onekeyhq/components', () => ({
  useIsWebHorizontalLayout: () => mockIsDesktopDesign,
}));
jest.mock('@onekeyhq/kit/src/hooks/useThemeVariant', () => ({
  useThemeVariant: () => mockThemeVariant,
}));

const linesOf = () => {
  const { supply, borrow } = renderHook(() => useApyChartColors()).result
    .current;
  return { supply: supply.line, borrow: borrow.line };
};

// OK-70463: a reserve page showed two oranges, one per chart
describe('useApyChartColors', () => {
  it('has one green per theme and one orange on the desktop design', () => {
    mockIsDesktopDesign = true;
    mockThemeVariant = 'dark';
    expect(linesOf()).toEqual({ supply: '#43FEA4AB', borrow: '#DA8A00C9' });
    mockThemeVariant = 'light';
    expect(linesOf()).toEqual({ supply: '#008647D4', borrow: '#DA8A00C9' });
  });

  it("keeps the orange of the phone's reserve page", () => {
    mockIsDesktopDesign = false;
    mockThemeVariant = 'dark';
    expect(linesOf()).toEqual({ supply: '#43FEA4AB', borrow: '#BF7000A3' });
    mockThemeVariant = 'light';
    expect(linesOf()).toEqual({ supply: '#008647D4', borrow: '#BF7000A3' });
  });
});
