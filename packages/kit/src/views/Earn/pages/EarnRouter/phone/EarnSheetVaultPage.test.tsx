/** @jest-environment jsdom */
import { render, screen } from '@testing-library/react';

import { ETabEarnRoutes } from '@onekeyhq/shared/src/routes';

import EarnSheetVaultPage from './EarnSheetVaultPage';

const mockGoBack = jest.fn();
let mockCanGoBack = true;
let mockIsFocused = true;
let mockIsPhoneSheet = true;
const mockNavigation = {
  goBack: (): unknown => mockGoBack(),
  canGoBack: () => mockCanGoBack,
};

jest.mock('@react-navigation/core', () => ({
  useIsFocused: () => mockIsFocused,
  useNavigation: () => mockNavigation,
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppRoute', () => ({
  useAppRoute: () => ({
    key: 'vault-1',
    params: { networkId: 'evm--1', symbol: 'USDC', provider: 'morpho' },
  }),
}));
jest.mock('../../../earnPhoneRollout', () => ({
  useIsEarnPhoneSheet: () => mockIsPhoneSheet,
}));
jest.mock('../../EarnProtocolDetails', () => ({
  __esModule: true,
  default: ({ route }: { route: { name: string } }) => (
    <div data-testid="vault-page">{route.name}</div>
  ),
}));

beforeEach(() => {
  mockGoBack.mockReset();
  mockCanGoBack = true;
  mockIsFocused = true;
  mockIsPhoneSheet = true;
});

it('shows the vault page in the phone panel', () => {
  render(<EarnSheetVaultPage />);
  expect(screen.getByTestId('vault-page').textContent).toBe(
    ETabEarnRoutes.EarnProtocolDetails,
  );
  expect(mockGoBack).not.toHaveBeenCalled();
});

// P490 on web: a window widened past 768 px has the desktop panel, which
// holds no page, and the page's wide layout brings a deposit form of its own
it('gives the form back once the window leaves the phone design', () => {
  const view = render(<EarnSheetVaultPage />);
  mockIsPhoneSheet = false;
  view.rerender(<EarnSheetVaultPage />);
  expect(screen.queryByTestId('vault-page')).toBeNull();
  expect(mockGoBack).toHaveBeenCalledTimes(1);
});

it('goes back only once it is the page on top', () => {
  mockIsPhoneSheet = false;
  mockIsFocused = false;
  const view = render(<EarnSheetVaultPage />);
  expect(mockGoBack).not.toHaveBeenCalled();
  mockIsFocused = true;
  view.rerender(<EarnSheetVaultPage />);
  expect(mockGoBack).toHaveBeenCalledTimes(1);
});

it('keeps the page where there is nothing to go back to', () => {
  mockIsPhoneSheet = false;
  mockCanGoBack = false;
  render(<EarnSheetVaultPage />);
  expect(screen.getByTestId('vault-page')).toBeTruthy();
  expect(mockGoBack).not.toHaveBeenCalled();
});
