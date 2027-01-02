/** @jest-environment jsdom */
import type { ComponentProps, PropsWithChildren, ReactElement } from 'react';

import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
} from '@testing-library/react';

import { Toast } from '@onekeyhq/components';
import type {
  IDBIndexedAccount,
  IDBWallet,
} from '@onekeyhq/kit-bg/src/dbs/local/types';
import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';
import { EKeylessSunsetPhase } from '@onekeyhq/shared/types/setting';

import { getKeylessSunsetDisabledToastText } from '../components/KeylessWallet/keylessSunsetNotice';
import { isAccountIdDeactivatedBotWallet } from '../utils/botWalletAccountUtils';
import { AccountExportPrivateKeyButton } from '../views/AccountManagerStacks/components/AccountEdit/AccountExportPrivateKeyButton';
import ExportPrivateKeys from '../views/AccountManagerStacks/pages/ExportKeys/ExportPrivateKeys';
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
const mockExportPublicKey = jest.fn<Promise<string | undefined>, []>();
const mockShow = jest.fn<void, [{ onConfirm: () => Promise<void> }]>();
const mockCopy = jest.fn();
const keylessExportToast = {
  title: getKeylessSunsetDisabledToastText('export', 'zh-CN'),
};
jest.mock('@onekeyhq/components', () => {
  const { cloneElement } = jest.requireActual<typeof import('react')>('react');
  const Wrapper = ({ children }: PropsWithChildren) => children;
  let readKey: () => string;
  function Form({
    form,
    children,
  }: PropsWithChildren<{ form: { getValues: (name: string) => string } }>) {
    readKey = () => form.getValues('rawKeyContent');
    return children;
  }
  Form.Field = ({
    name,
    children,
  }: {
    name: string;
    children: ReactElement<{ value: string }>;
  }) =>
    name === 'rawKeyContent'
      ? cloneElement(children, { value: readKey() })
      : null;
  return {
    Form,
    Page: Object.assign(Wrapper, {
      Header: () => null,
      Body: Wrapper,
      Footer: () => null,
    }),
    SizableText: Wrapper,
    Stack: Wrapper,
    useMedia: () => ({}),
    useForm:
      jest.requireActual<typeof import('react-hook-form')>('react-hook-form')
        .useForm,
    TextAreaInput: ({
      value,
      addOns,
    }: {
      value: string;
      addOns: { testID: string; onPress: () => void }[];
    }) => (
      <>
        <span>{value}</span>
        {addOns.map(({ testID, onPress }) => (
          <button key={testID} onClick={onPress}>
            {testID}
          </button>
        ))}
      </>
    ),
    ActionList: {
      Item: ({
        disabled,
        allowPressWhenDisabled,
        onPress,
        label,
      }: {
        disabled: boolean;
        allowPressWhenDisabled?: boolean;
        onPress: () => void;
        label: string;
      }) => (
        <button
          aria-disabled={disabled}
          disabled={disabled && !allowPressWhenDisabled}
          onClick={onPress}
        >
          {label}
        </button>
      ),
    },
    Dialog: {
      show: (props: Parameters<typeof mockShow>[0]) => mockShow(props),
    },
    useClipboard: () => ({ copyText: mockCopy }),
    Toast: { error: jest.fn() },
  };
});
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    ui: { button: { click: jest.fn() } },
    wallet: {
      walletActions: {
        actionExportPublicKey: jest.fn(),
        actionExportXpub: jest.fn(),
      },
    },
  },
}));
jest.mock('../components/AccountSelector', () => ({
  AccountSelectorProviderMirror: ({ children }: PropsWithChildren) => children,
  ControlledNetworkSelectorTrigger: () => null,
}));
jest.mock('../components/AccountSelector/DeriveTypeSelectorTrigger', () => ({
  DeriveTypeSelectorFormField: () => null,
}));
jest.mock('./useRecoveryPhraseProtected', () => () => {});
jest.mock('../states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({
    activeAccount: {
      wallet: { id: mockWalletId },
      account: { id: `${mockWalletId}--evm` },
    },
  }),
}));
jest.mock('../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccount: {
      isBotWalletDeactivated: async () => mockDeactivated,
      checkIsWalletNotBackedUp: () => mockCheckBackup(),
      exportAccountPublicKey: () => mockExportPublicKey(),
      exportAccountKeysByType: () => mockExportPublicKey(),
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

async function press(label: string) {
  await act(async () => {
    fireEvent.click(screen.getByText(label));
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(appLocale, 'getLocale').mockReturnValue('zh-CN');
  mockPhase = RecoveryOnly;
  mockDeactivated = false;
  mockWalletId = keyless;
});

afterEach(() => {
  jest.restoreAllMocks();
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
  [keyless, RecoveryOnly, 'publicKey', false],
  [keyless, Retired, 'publicKey', false],
  [keyless, Active, 'publicKey', true],
  ['hd-1', RecoveryOnly, 'publicKey', true],
  ['hw-1', Retired, 'publicKey', true],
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
      if (walletId === keyless) {
        expect(Toast.error).toHaveBeenCalledWith(keylessExportToast);
      }
      expect(mockCheckBackup).not.toHaveBeenCalled();
      expect(mockNavigate).not.toHaveBeenCalled();
    }
  },
);

it.each([RecoveryOnly, Active])(
  'recognizes indexed accounts and rechecks the phase after backup (initially %s)',
  async (phase) => {
    mockPhase = phase;
    if (phase === Active) {
      mockCheckBackup.mockImplementationOnce(async () => {
        mockPhase = Retired;
        return false;
      });
    }
    render(
      <AccountExportPrivateKeyButton
        indexedAccount={{ id: `${keyless}--0` } as IDBIndexedAccount}
        exportType="publicKey"
        icon="KeyOutline"
        label="publicKey"
        onClose={jest.fn()}
      />,
    );
    await press('publicKey');
    expect(Toast.error).toHaveBeenCalledWith(keylessExportToast);
    expect(mockCheckBackup).toHaveBeenCalledTimes(phase === Active ? 1 : 0);
    expect(mockNavigate).not.toHaveBeenCalled();
  },
);

it.each([keyless, bot])(
  'keeps the Home developer secret export hidden for blocked %s',
  (walletId) => {
    mockWalletId = walletId;
    mockDeactivated = walletId === bot;
    render(<WalletActionExport onClose={jest.fn()} />);
    expect(screen.queryByText('Export Public Key')).toBeNull();
    expect(screen.queryByText('Export xpub')).toBeNull();
    expect(screen.queryByText('Export Private Key')).toBeNull();
    expect(screen.queryByText('Export xprvt')).toBeNull();
  },
);

it.each(['Export Public Key', 'Export xpub'])(
  'handles a background denial without opening an empty %s dialog',
  async (label) => {
    mockPhase = Active;
    mockExportPublicKey.mockResolvedValueOnce(undefined);
    render(<WalletActionExport onClose={jest.fn()} />);
    await press(label);
    expect(Toast.error).toHaveBeenCalledWith(keylessExportToast);
    expect(mockShow).not.toHaveBeenCalled();
  },
);

it('blocks copying a public key from a Home dialog opened before sunset', async () => {
  mockPhase = Active;
  mockExportPublicKey.mockResolvedValueOnce('test-public');
  render(<WalletActionExport onClose={jest.fn()} />);
  await press('Export Public Key');
  expect(mockShow).toHaveBeenCalledTimes(1);
  mockPhase = RecoveryOnly;
  await mockShow.mock.calls[0][0].onConfirm();
  expect(Toast.error).toHaveBeenCalledWith(keylessExportToast);
  expect(mockCopy).not.toHaveBeenCalled();
});

function exportPage(walletId: string) {
  const props = {
    route: {
      params: { account: { id: `${walletId}--evm` }, exportType: 'publicKey' },
    },
  } as ComponentProps<typeof ExportPrivateKeys>;
  return <ExportPrivateKeys {...props} />;
}

it.each([RecoveryOnly, Retired])(
  'masks a revealed key and blocks both actions when the open export page enters %s',
  async (phase) => {
    mockPhase = Active;
    mockExportPublicKey.mockResolvedValueOnce('test-public');
    const { rerender } = render(exportPage(keyless));
    await press('account-key-show-btn');
    expect(screen.getByText('test-public')).toBeTruthy();
    mockPhase = phase;
    rerender(exportPage(keyless));
    expect(screen.queryByText('test-public')).toBeNull();
    await press('account-key-copy-btn');
    await press('account-key-show-btn');
    expect(mockCopy).not.toHaveBeenCalled();
    expect(mockExportPublicKey).toHaveBeenCalledTimes(1);
    expect(Toast.error).toHaveBeenCalledTimes(2);
    expect(Toast.error).toHaveBeenCalledWith(keylessExportToast);
  },
);

it.each([
  [keyless, Active],
  ['hd-1', Retired],
] as const)(
  'copies the public key for %s during %s',
  async (walletId, phase) => {
    mockPhase = phase;
    mockExportPublicKey.mockResolvedValueOnce('test-public');
    render(exportPage(walletId));
    await press('account-key-copy-btn');
    expect(mockCopy).toHaveBeenCalledWith('test-public');
    expect(Toast.error).not.toHaveBeenCalled();
  },
);

it('rechecks an already cached key before copying from a stale screen', async () => {
  mockPhase = Active;
  mockExportPublicKey.mockResolvedValueOnce('test-public');
  render(exportPage(keyless));
  await press('account-key-show-btn');
  mockPhase = Retired;
  await press('account-key-copy-btn');
  expect(mockCopy).not.toHaveBeenCalled();
  expect(mockExportPublicKey).toHaveBeenCalledTimes(1);
  expect(Toast.error).toHaveBeenCalledWith(keylessExportToast);
  expect(screen.queryByText('test-public')).toBeNull();
});
