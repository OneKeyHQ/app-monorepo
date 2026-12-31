/** @jest-environment jsdom */
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
} from '@testing-library/react';

import { Toast } from '@onekeyhq/components';
import type { IDBWallet } from '@onekeyhq/kit-bg/src/dbs/local/types';
import { EKeylessSunsetPhase } from '@onekeyhq/shared/types/setting';

import { isAccountIdDeactivatedBotWallet } from '../utils/botWalletAccountUtils';
import { AccountExportPrivateKeyButton } from '../views/AccountManagerStacks/components/AccountEdit/AccountExportPrivateKeyButton';
import { WalletActionExport } from '../views/Home/components/WalletActions/WalletActionExport';

import { useBotWalletDeactivatedStatus } from './useBotWalletDeactivatedStatus';

const keyless = 'hd-keyless-1';
const bot = 'hd-bot--hd-keyless-1--0';
const { Active, RecoveryOnly, Retired } = EKeylessSunsetPhase;
let mockPhase = RecoveryOnly;
let mockDeactivated = false;
let mockWalletId = keyless;
const mockNavigate = jest.fn();
const mockCheckBackup = jest.fn(async () => false);
jest.mock('@onekeyhq/components', () => ({
  ActionList: {
    Item: ({
      disabled,
      onPress,
      label,
    }: {
      disabled: boolean;
      onPress: () => void;
      label: string;
    }) => (
      <button aria-disabled={disabled} onClick={onPress}>
        {label}
      </button>
    ),
  },
  useClipboard: () => ({}),
  Toast: { error: jest.fn() },
}));
jest.mock('../states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({ activeAccount: { wallet: { id: mockWalletId } } }),
}));
jest.mock('../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccount: {
      isBotWalletDeactivated: async () => mockDeactivated,
      checkIsWalletNotBackedUp: () => mockCheckBackup(),
    },
    serviceSetting: {
      getEffectiveKeylessSunsetConfig: async () => ({ phase: mockPhase }),
    },
  },
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsPersistAtom: () => [{ keylessSunsetConfig: { phase: mockPhase } }],
  useDevSettingsPersistAtom: () => [{}],
}));
jest.mock('./useAppNavigation', () => () => ({ pushModal: mockNavigate }));
jest.mock('./usePageNavigation', () => ({}));
jest.mock('./usePromiseResult', () => ({
  usePromiseResult: () => ({ result: mockDeactivated, run: jest.fn() }),
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockPhase = RecoveryOnly;
  mockDeactivated = false;
  mockWalletId = keyless;
});

it.each([RecoveryOnly, Retired])(
  'separates %s from Bot warnings even after a wallet switch',
  (phase) => {
    mockPhase = phase;
    mockDeactivated = true;
    const { result, rerender } = renderHook(useBotWalletDeactivatedStatus, {
      initialProps: { walletId: bot },
    });
    expect(result.current).toEqual({
      isBotWallet: true,
      isBotWalletDeactivated: true,
      blockReason: 'bot',
    });
    rerender({ walletId: keyless });
    expect(result.current).toEqual({
      isBotWallet: false,
      isBotWalletDeactivated: false,
      blockReason: 'keylessSunset',
    });
    rerender({ walletId: 'hd-1' });
    expect(result.current).toEqual({
      isBotWallet: false,
      isBotWalletDeactivated: false,
      blockReason: undefined,
    });
  },
);

it.each([
  [keyless, true, false],
  [bot, false, false],
  [bot, true, true],
  ['hd-1', true, false],
] as const)(
  'only warns on a deactivated Bot account for %s (deactivated=%s)',
  async (walletId, deactivated, expected) => {
    mockDeactivated = deactivated;
    expect(
      await isAccountIdDeactivatedBotWallet({ accountId: `${walletId}--evm` }),
    ).toBe(expected);
  },
);

it.each([
  [keyless, RecoveryOnly, 'publicKey', true],
  [keyless, Retired, 'publicKey', true],
  [keyless, RecoveryOnly, 'privateKey', false],
  [keyless, Retired, 'mnemonic', false],
  [keyless, Active, 'privateKey', true],
  [bot, Retired, 'publicKey', false],
  [bot, Active, 'privateKey', false],
] as const)(
  'gates %s in %s for %s',
  async (walletId, phase, exportType, allowed) => {
    mockPhase = phase;
    mockDeactivated = walletId === bot;
    render(
      <AccountExportPrivateKeyButton
        wallet={{ id: walletId } as IDBWallet}
        exportType={exportType}
        icon="KeyOutline"
        label={exportType}
        onClose={jest.fn()}
      />,
    );
    const item = screen.getByRole('button');
    expect(item.getAttribute('aria-disabled')).toBe(String(!allowed));
    await act(async () => {
      fireEvent.click(item);
    });
    if (allowed) {
      expect(mockCheckBackup).toHaveBeenCalledTimes(1);
      expect(mockNavigate).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          params: expect.objectContaining({ exportType }),
        }),
      );
      expect(Toast.error).not.toHaveBeenCalled();
    } else {
      expect(Toast.error).toHaveBeenCalledTimes(1);
      expect(mockCheckBackup).not.toHaveBeenCalled();
      expect(mockNavigate).not.toHaveBeenCalled();
    }
  },
);

it.each([keyless, bot])(
  'keeps the Home developer secret export hidden for blocked %s',
  (walletId) => {
    mockWalletId = walletId;
    mockDeactivated = walletId === bot;
    render(<WalletActionExport onClose={jest.fn()} />);
    expect(screen.queryByText('Export Private Key')).toBeNull();
    expect(screen.queryByText('Export xprvt')).toBeNull();
  },
);
