/** @jest-environment jsdom */

import { render } from '@testing-library/react';

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {},
}));

let mockIsTabletWindow = false;
const mockStack = jest.fn((_props: Record<string, unknown>) => undefined);
jest.mock('@onekeyhq/components', () => ({
  useIsTabletWindow: () => mockIsTabletWindow,
  Button: ({ children }: { children: React.ReactNode }) => (
    <button type="button">{children}</button>
  ),
  Illustration: () => null,
  SizableText: ({ children }: { children: React.ReactNode }) => children,
  YStack: ({ children, ...props }: { children: React.ReactNode }) => {
    mockStack(props);
    return children;
  },
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/kit/src/components/WalletBackup', () => ({
  WalletBackupActions: ({ children }: { children: React.ReactNode }) =>
    children,
}));
jest.mock('@onekeyhq/kit/src/hooks/useBackUpWallet', () => ({
  useBackUpWallet: () => ({ supportCloudBackup: false }),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountOverview', () => ({
  useAccountOverviewActions: () => ({
    current: { updateAccountOverviewState: jest.fn() },
  }),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({ activeAccount: {} }),
}));
jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  EAppEventBusNames: {},
  appEventBus: { emit: jest.fn() },
}));
jest.mock('@onekeyhq/shared/src/utils/accountUtils', () => ({
  __esModule: true,
  default: { isHdWallet: () => false },
}));

const NotBackedUpEmpty = (
  require('./NotBackedUpEmpty') as typeof import('./NotBackedUpEmpty')
).default;

const buttonsStack = ({ isTablet }: { isTablet: boolean }) => {
  mockIsTabletWindow = isTablet;
  render(<NotBackedUpEmpty />);
  return mockStack.mock.calls.find(([props]) => props.gap === '$4')?.[0];
};

describe('NotBackedUpEmpty', () => {
  beforeEach(() => mockStack.mockClear());

  it('fills a phone and narrows on a wide desktop window', () => {
    expect(buttonsStack({ isTablet: false })).toMatchObject({
      w: '100%',
      $gtMd: { w: 280 },
    });
  });

  it('keeps the buttons narrow on a tablet, where $gtMd never matches', () => {
    expect(buttonsStack({ isTablet: true })).toMatchObject({ w: 280 });
  });
});
