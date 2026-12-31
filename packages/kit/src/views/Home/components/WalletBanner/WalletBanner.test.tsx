/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { Toast } from '@onekeyhq/components';
import { getBotWalletDisabledMessage } from '@onekeyhq/kit/src/utils/botWalletDisabledToast';
import { EKeylessSunsetPhase } from '@onekeyhq/shared/types/setting';

import WalletBanner from './WalletBanner';

const { Active, RecoveryOnly, Retired } = EKeylessSunsetPhase;
const keyless = 'hd-keyless-1';
const bot = 'hd-bot--hd-keyless-1--0';
let mockWalletId = keyless;
let mockPhase = Active;
let mockHref = '';
const mockOpen = jest.fn<void, [string]>();
const mockParse = jest.fn(
  async (
    href: string,
    { defaultHandler }: { defaultHandler: (url: string) => void },
  ) => defaultHandler(href),
);
const mockUpdate = jest.fn();

jest.mock('react-intl', () => ({ useIntl: () => ({}) }));
jest.mock('react-native', () => ({ StyleSheet: { hairlineWidth: 1 } }));
jest.mock('react-native-gesture-handler', () => ({}));
jest.mock('react-native-reanimated', () => ({}));
jest.mock('../HomeHeaderGesture', () => ({}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: { children: ReactNode }) => children;
  return {
    Stack: Box,
    IconButton: () => null,
    YStack: Box,
    ScrollView: Box,
    SizableText: Box,
    XStack: ({
      children,
      onPress,
    }: {
      children: ReactNode;
      onPress?: () => void;
    }) => (onPress ? <button onClick={onPress}>{children}</button> : children),
    Toast: { error: jest.fn() },
  };
});
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: { simpleDb: { walletBanner: { getRawData: async () => ({}) } } },
}));
jest.mock('@onekeyhq/kit/src/components/Resource', () => ({}));
jest.mock('@onekeyhq/kit/src/utils/coldStartImagePreload', () => ({}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => () => ({}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: (
    _fn: unknown,
    _deps: unknown,
    options?: { initResult?: unknown; checkIsFocused?: boolean },
  ) => ({
    result:
      options?.checkIsFocused === false
        ? mockWalletId === bot
        : options?.initResult,
    run: jest.fn(),
  }),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsPersistAtom: () => [{ keylessSunsetConfig: { phase: mockPhase } }],
  useDevSettingsPersistAtom: () => [{}],
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({ activeAccount: { wallet: { id: mockWalletId } } }),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountOverview', () => ({
  useWalletTopBannersAtom: () => [
    { banners: [{ id: 'promo', title: 'Promotion', href: mockHref }] },
  ],
  useAccountOverviewActions: () => ({
    current: { updateWalletTopBanners: mockUpdate },
  }),
}));
jest.mock('@onekeyhq/kit/src/views/Earn/earnUtils', () => ({}));
jest.mock(
  '@onekeyhq/kit/src/views/ScanQrCode/hooks/useParseQRCodeLazy',
  () => () => ({ parse: mockParse }),
);
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    wallet: { walletBanner: { walletBannerClicked: jest.fn() } },
  },
}));
jest.mock('@onekeyhq/shared/src/utils/notificationsUtils', () => ({}));
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openUrlExternal: (url: string) => mockOpen(url),
}));

async function clickBanner(
  walletId: string,
  phase: EKeylessSunsetPhase,
  target: string,
) {
  mockWalletId = walletId;
  mockPhase = phase;
  mockHref = `https://example.com/${target}`;
  render(<WalletBanner />);
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Promotion' }));
  });
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe.each([RecoveryOnly, Retired])('Keyless in %s', (phase) => {
  it.each(['receive', 'deposit', 'buy', 'fund'])(
    'blocks %s before parsing or opening the link',
    async (target) => {
      await clickBanner(keyless, phase, target);
      expect(mockParse).not.toHaveBeenCalled();
      expect(mockOpen).not.toHaveBeenCalled();
      expect(Toast.error).toHaveBeenCalledTimes(1);
      expect(Toast.error).toHaveBeenCalledWith({
        title: getBotWalletDisabledMessage('receive', 'keylessSunset'),
      });
    },
  );
});

it.each([
  [keyless, Active, 'receive'],
  ['hd-1', Retired, 'deposit'],
  [keyless, Retired, 'help'],
] as const)('opens %s in %s for %s', async (walletId, phase, target) => {
  await clickBanner(walletId, phase, target);
  expect(mockParse).toHaveBeenCalledTimes(1);
  expect(mockOpen).toHaveBeenCalledWith(mockHref);
  expect(Toast.error).not.toHaveBeenCalled();
});

it('keeps the deactivated Bot deposit warning', async () => {
  await clickBanner(bot, Active, 'fund');
  expect(mockParse).not.toHaveBeenCalled();
  expect(mockOpen).not.toHaveBeenCalled();
  expect(Toast.error).toHaveBeenCalledWith({
    title: getBotWalletDisabledMessage('receive', 'bot'),
  });
});
