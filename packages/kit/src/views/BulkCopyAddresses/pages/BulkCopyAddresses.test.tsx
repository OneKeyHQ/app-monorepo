/** @jest-environment jsdom */
import type { ComponentProps, ReactNode } from 'react';

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

import { Toast } from '@onekeyhq/components';
import { getDeactivatedWalletReasonForWalletId } from '@onekeyhq/kit/src/utils/botWalletAccountUtils';
import { showBotWalletDisabledToast } from '@onekeyhq/kit/src/utils/botWalletDisabledToast';
import { ETranslations } from '@onekeyhq/shared/src/locale/enum/translations';
import { EModalBulkCopyAddressesRoutes } from '@onekeyhq/shared/src/routes/bulkCopyAddresses';
import type { INetworkAccount } from '@onekeyhq/shared/types/account';
import { EKeylessSunsetPhase } from '@onekeyhq/shared/types/setting';

import { BulkCopyAddressesTestIDs as ids } from '../testIDs';

import BulkCopyAddresses from './BulkCopyAddresses';
import ExportAddresses from './ExportAddresses';

const { Active, RecoveryOnly, Retired } = EKeylessSunsetPhase;
const keyless = {
  id: 'hd-keyless-1',
  name: 'Keyless',
  dbIndexedAccounts: [{ id: 'keyless-index' }],
};
const regular = {
  id: 'hd-1',
  name: 'Regular',
  dbIndexedAccounts: [{ id: 'regular-index' }],
};
const bot = { id: 'hd-bot--hd-keyless-1--0', name: 'Bot' };
const networkId = 'evm--1';
const mockAccounts: ComponentProps<
  typeof ExportAddresses
>['route']['params']['networkAccountsByDeriveType'][string] = [
  {
    account: { address: 'test-recipient' } as INetworkAccount,
    deriveType: 'default',
    deriveInfo: {
      label: 'Default',
      namePrefix: 'EVM',
      template: '',
      coinType: '60',
    },
  },
];
const mockGetWallets = jest.fn<
  Promise<{ wallets: { id: string; name: string }[] }>,
  []
>();
const mockEnumerate = jest.fn<
  Promise<{ networkAccounts: typeof mockAccounts }>,
  [unknown]
>();
const mockQuery = jest.fn<Promise<object>, []>();
const mockReadPhase = jest.fn<Promise<{ phase?: string } | undefined>, []>();
const mockCopy = jest.fn();
const mockCSV = jest.fn<void, unknown[]>();
const mockPush = jest.fn();
const mockNavigation = { push: mockPush, pop: jest.fn() };
const mockStartUsage = jest.fn();
const mockFormSelection = jest.fn<void, [string | undefined]>();
const mockWalletSnapshot = jest.fn<
  { data: { id: string }[] } | undefined,
  []
>();
let mockPhase = Active;
let mockBackgroundPhase = Active;

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-native', () => ({ StyleSheet: { hairlineWidth: 1 } }));
jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: { children: ReactNode }) => children;
  const Empty = () => null;
  const Form = ({
    form,
    children,
  }: {
    form: { getValues: (name: string) => string | undefined };
    children: ReactNode;
  }) => {
    mockFormSelection(form.getValues('selectedWalletId'));
    return children;
  };
  return {
    Page: Object.assign(Box, { Body: Box, Header: Empty, Footer: Box }),
    Form: Object.assign(Form, { Field: Box }),
    Stack: Box,
    XStack: Box,
    YStack: Box,
    ScrollView: Box,
    SizableText: ({ children }: { children: ReactNode }) => (
      <span>{children}</span>
    ),
    Button: ({
      testID,
      disabled,
      onPress,
    }: {
      testID: string;
      disabled?: boolean;
      onPress: () => void;
    }) => (
      <button disabled={disabled} data-testid={testID} onClick={onPress}>
        {testID}
      </button>
    ),
    Select: ({ items }: { items?: { label: string; value: string }[] }) => (
      <div>
        {items?.map(({ label, value }) => (
          <span key={value}>{label}</span>
        ))}
      </div>
    ),
    SegmentControl: Empty,
    Empty,
    Skeleton: { Group: Empty, BodyLg: Empty, BodyMd: Empty },
    useForm:
      jest.requireActual<typeof import('react-hook-form')>('react-hook-form')
        .useForm,
    getSharedInputStyles: () => ({}),
    useClipboard: () => ({ copyText: mockCopy }),
    Toast: { error: jest.fn() },
    useMedia: () => ({}),
    useNetInfo: () => ({}),
    useDeferredPromise: () => ({ resolve: jest.fn(), reset: jest.fn() }),
    getCurrentVisibilityState: () => true,
    onVisibilityStateChange: () => () => {},
  };
});
jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccount: {
      getWallets: () => mockGetWallets(),
      isBotWalletDeactivated: async () => true,
      getNetworkAccountsInSameIndexedAccountIdWithDeriveTypes: (
        params: unknown,
      ) => mockEnumerate(params),
    },
    serviceAccountProfile: { queryAddress: () => mockQuery() },
    serviceSetting: {
      getEffectiveKeylessSunsetConfig: () => mockReadPhase(),
    },
    serviceNetwork: {
      getAllNetworks: async () => ({ networks: [] }),
      getNetworkIdsCompatibleWithWalletId: async () => ({
        networkIdsCompatible: [],
      }),
      getGlobalDeriveTypeOfNetwork: async () => 'default',
    },
  },
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsPersistAtom: () => [{ keylessSunsetConfig: { phase: mockPhase } }],
  useDevSettingsPersistAtom: () => [{}],
}));
jest.mock('@onekeyhq/shared/src/utils/swrCacheUtils', () => ({
  swrCacheUtils: {
    getWithTimestamp: (key: string) =>
      key === 'wallets' ? mockWalletSnapshot() : undefined,
    set: jest.fn(),
  },
  swrKeys: {
    bulkCopyAddressesWallets: () => 'wallets',
    bulkCopyAddressesNetworkIds: () => 'networks',
    bulkCopyAddressesAccounts: ({ walletId }: { walletId: string }) => walletId,
  },
}));
jest.mock('@onekeyhq/shared/src/utils/csvExporterUtils', () => ({
  __esModule: true,
  default: { exportCSV: (...args: unknown[]) => mockCSV(...args) },
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: { prime: { usage: { bulkCopyAddressSuccess: jest.fn() } } },
}));
jest.mock('../../../hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => true,
  useRouteIsFocusedWhenEnabled: () => true,
}));
jest.mock('../../../hooks/useAppNavigation', () => () => mockNavigation);
jest.mock('../../../hooks/useAccountData', () => ({
  useAccountData: () => ({ network: { name: 'Ethereum' } }),
}));
jest.mock('../../../utils/botWalletDisabledToast', () => ({
  showBotWalletDisabledToast: jest.fn(),
}));
jest.mock('../../../components/AccountSelector', () => ({
  ControlledNetworkSelectorTrigger: () => null,
}));
jest.mock('../../../components/ListItem', () => ({
  ListItem: Object.assign(() => null, { Text: () => null }),
}));
jest.mock('../../../components/WalletAvatar', () => ({
  WalletAvatar: () => null,
}));
jest.mock(
  '../../AccountManagerStacks/pages/AccountSelectorStack/WalletDetails/EmptyView',
  () => ({
    EmptyNoWalletView: () => <span>No wallets</span>,
  }),
);
jest.mock(
  '../../AccountManagerStacks/pages/BatchCreateAccount/BatchCreateAccountFormBase',
  () => ({}),
);
jest.mock(
  '../../AccountManagerStacks/pages/BatchCreateAccount/ProcessingDialog',
  () => ({}),
);
jest.mock('../../Prime/components/PrimeFreeTrialRemainingHint', () => ({
  PrimeFreeTrialRemainingHint: () => null,
}));
jest.mock('../../Prime/hooks/usePrimeFreeTrialUsage', () => ({
  usePrimeFreeTrialUsage: () => ({
    startUsage: mockStartUsage,
    markUsageSuccess: jest.fn(),
    settleUsage: jest.fn(),
  }),
}));

function picker(walletId?: string) {
  type IProps = ComponentProps<typeof BulkCopyAddresses>;
  const props: IProps = {
    navigation: {} as IProps['navigation'],
    route: {
      key: 'picker',
      name: EModalBulkCopyAddressesRoutes.BulkCopyAddressesModal,
      params: { walletId, networkId },
    },
  };
  return <BulkCopyAddresses {...props} />;
}

function resultPage(walletId: string) {
  type IProps = ComponentProps<typeof ExportAddresses>;
  const props: IProps = {
    navigation: {} as IProps['navigation'],
    route: {
      key: 'result',
      name: EModalBulkCopyAddressesRoutes.ExportAddressesModal,
      params: {
        walletId,
        networkId,
        networkAccountsByDeriveType: { default: mockAccounts },
      },
    },
  };
  return <ExportAddresses {...props} />;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockPhase = Active;
  mockBackgroundPhase = Active;
  mockReadPhase
    .mockReset()
    .mockImplementation(async () => ({ phase: mockBackgroundPhase }));
  mockGetWallets.mockResolvedValue({ wallets: [keyless, bot, regular] });
  mockWalletSnapshot.mockReturnValue(undefined);
  mockEnumerate.mockResolvedValue({ networkAccounts: mockAccounts });
  mockStartUsage.mockResolvedValue({ status: 'granted', usageId: 'test' });
  mockQuery.mockResolvedValue({});
});

async function press(testID: string) {
  await act(async () => {
    fireEvent.click(screen.getByTestId(testID));
  });
}

describe('Bulk copy wallet selection', () => {
  it.each([RecoveryOnly, Retired])(
    'withholds a cached Keyless route while the foreground is active and the background is %s',
    async (phase) => {
      mockBackgroundPhase = phase;
      const pending =
        Promise.withResolvers<Awaited<ReturnType<typeof mockGetWallets>>>();
      mockGetWallets.mockReturnValue(pending.promise);
      mockWalletSnapshot.mockReturnValue({ data: [keyless, regular] });
      render(picker(keyless.id));
      expect(screen.queryByText(keyless.name)).toBeNull();
      expect(screen.getByText(regular.name)).toBeTruthy();
      expect(mockFormSelection).not.toHaveBeenCalledWith(keyless.id);
      expect(mockEnumerate).not.toHaveBeenCalled();
      await waitFor(() => expect(mockGetWallets).toHaveBeenCalled());
      expect(screen.queryByText(keyless.name)).toBeNull();
      expect(screen.getByTestId(ids.exportBtn).hasAttribute('disabled')).toBe(
        true,
      );
      expect(mockEnumerate).not.toHaveBeenCalled();
      await act(async () => {
        pending.resolve({ wallets: [keyless, regular] });
      });
      expect(screen.queryByText(keyless.name)).toBeNull();
      expect(mockFormSelection).not.toHaveBeenCalledWith(keyless.id);
      expect(mockEnumerate).not.toHaveBeenCalledWith(
        expect.objectContaining({ indexedAccountId: 'keyless-index' }),
      );
    },
  );

  it('keeps a Keyless-only snapshot pending until a failed check excludes it', async () => {
    const pending = Promise.withResolvers<{ phase: string }>();
    mockReadPhase.mockReturnValue(pending.promise);
    mockGetWallets.mockResolvedValue({ wallets: [keyless] });
    mockWalletSnapshot.mockReturnValue({ data: [keyless] });
    render(picker(keyless.id));
    await waitFor(() => expect(mockReadPhase).toHaveBeenCalled());
    expect(screen.queryByText('No wallets')).toBeNull();
    expect(screen.queryByText(keyless.name)).toBeNull();
    await act(async () => {
      pending.reject(new Error('unavailable'));
    });
    expect(await screen.findByText('No wallets')).toBeTruthy();
    expect(mockFormSelection).not.toHaveBeenCalledWith(keyless.id);
    expect(mockEnumerate).not.toHaveBeenCalled();
  });

  it('retains a Keyless route until a fresh active check permits enumeration', async () => {
    const pending = Promise.withResolvers<{ phase: string }>();
    mockReadPhase.mockReturnValue(pending.promise);
    mockWalletSnapshot.mockReturnValue({ data: [regular, keyless] });
    render(picker(keyless.id));
    await waitFor(() => expect(mockReadPhase).toHaveBeenCalled());
    expect(screen.queryByText(keyless.name)).toBeNull();
    expect(mockEnumerate).not.toHaveBeenCalled();
    await act(async () => {
      pending.resolve({ phase: Active });
    });
    expect(await screen.findByText(keyless.name)).toBeTruthy();
    expect(mockFormSelection).toHaveBeenCalledWith(keyless.id);
    expect(mockEnumerate).toHaveBeenCalledWith(
      expect.objectContaining({ indexedAccountId: 'keyless-index' }),
    );
  });

  it('keeps an ordinary cached selection usable before the wallet refresh finishes', async () => {
    const pending =
      Promise.withResolvers<Awaited<ReturnType<typeof mockGetWallets>>>();
    mockGetWallets.mockReturnValue(pending.promise);
    mockWalletSnapshot.mockReturnValue({ data: [keyless, regular] });
    render(picker(regular.id));
    expect(screen.getByText(regular.name)).toBeTruthy();
    expect(mockFormSelection).toHaveBeenCalledWith(regular.id);
    await waitFor(() =>
      expect(mockEnumerate).toHaveBeenCalledWith(
        expect.objectContaining({ indexedAccountId: 'regular-index' }),
      ),
    );
    await act(async () => {
      pending.resolve({ wallets: [keyless, regular] });
    });
  });

  it.each([RecoveryOnly, Retired])(
    'filters cached and refreshed wallets, including a %s route selection',
    async (phase) => {
      mockPhase = phase;
      mockBackgroundPhase = phase;
      mockWalletSnapshot.mockReturnValue({ data: [keyless, regular] });
      render(picker(keyless.id));
      expect(screen.queryByText(keyless.name)).toBeNull();
      await waitFor(() => expect(mockEnumerate).toHaveBeenCalled());
      expect(mockEnumerate).not.toHaveBeenCalledWith(
        expect.objectContaining({ indexedAccountId: 'keyless-index' }),
      );
      expect(screen.queryByText(keyless.name)).toBeNull();
      expect(screen.queryByText(bot.name)).toBeNull();
      expect(screen.getByText(regular.name)).toBeTruthy();
      await press(ids.exportBtn);
      expect(mockPush).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ walletId: regular.id }),
      );
    },
  );

  it('drops the selected wallet when it becomes restricted and no alternative exists', async () => {
    mockGetWallets.mockResolvedValue({ wallets: [keyless] });
    const view = render(picker(keyless.id));
    expect(await screen.findByText(keyless.name)).toBeTruthy();
    mockPhase = Retired;
    mockBackgroundPhase = Retired;
    view.rerender(picker(keyless.id));
    expect(screen.queryByText(keyless.name)).toBeNull();
    expect(await screen.findByText('No wallets')).toBeTruthy();
    expect(screen.queryByTestId(ids.exportBtn)).toBeNull();

    mockPhase = Active;
    mockBackgroundPhase = Active;
    view.rerender(picker());
    expect(await screen.findByText(keyless.name)).toBeTruthy();
  });

  it('filters a restricted wallet before the foreground phase catches up', async () => {
    mockBackgroundPhase = Retired;
    render(picker());
    expect(await screen.findByText(regular.name)).toBeTruthy();
    expect(screen.queryByText(keyless.name)).toBeNull();
    expect(screen.queryByText(bot.name)).toBeNull();
  });

  it('checks the background before using a Prime trial for a stale selection', async () => {
    render(picker(keyless.id));
    await waitFor(() =>
      expect(screen.getByTestId(ids.exportBtn).hasAttribute('disabled')).toBe(
        false,
      ),
    );
    mockBackgroundPhase = RecoveryOnly;
    await press(ids.exportBtn);
    expect(showBotWalletDisabledToast).toHaveBeenCalledWith(
      'bulkCopy',
      'keylessSunset',
    );
    expect(mockStartUsage).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('allows a retry without starting a Prime trial if the phase read fails', async () => {
    render(picker(keyless.id));
    await waitFor(() =>
      expect(screen.getByTestId(ids.exportBtn).hasAttribute('disabled')).toBe(
        false,
      ),
    );
    mockReadPhase.mockRejectedValueOnce(new Error('unavailable'));
    await press(ids.exportBtn);
    expect(Toast.error).toHaveBeenCalledWith({
      title: ETranslations.global_unknown_error_retry_message,
    });
    expect(mockStartUsage).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
    await press(ids.exportBtn);
    expect(mockStartUsage).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ walletId: keyless.id }),
    );
  });
});

describe('Export addresses', () => {
  function expectExportBlocked() {
    expect(screen.queryAllByText('test-recipient')).toHaveLength(0);
    expect(screen.queryByTestId(ids.copyAddressesBtn)).toBeNull();
    expect(screen.queryByTestId(ids.exportCsvBtn)).toBeNull();
    expect(mockCopy).not.toHaveBeenCalled();
    expect(mockCSV).not.toHaveBeenCalled();
    expect(showBotWalletDisabledToast).not.toHaveBeenCalled();
    expect(Toast.error).toHaveBeenCalledTimes(1);
    expect(Toast.error).toHaveBeenCalledWith({
      title: ETranslations.global_unknown_error_retry_message,
    });
    expect(mockNavigation.pop).toHaveBeenCalledTimes(1);
  }

  it.each([RecoveryOnly, Retired])(
    'withholds addresses when the first %s phase read fails',
    async (phase) => {
      mockBackgroundPhase = phase;
      mockReadPhase.mockRejectedValueOnce(new Error('unavailable'));
      await act(async () => {
        render(resultPage(keyless.id));
      });
      expect(mockReadPhase).toHaveBeenCalled();
      expectExportBlocked();
    },
  );

  it.each([undefined, {}, { phase: 'unknown' }])(
    'does not interpret an invalid response %p as active',
    async (config) => {
      mockReadPhase.mockResolvedValueOnce(config);
      await act(async () => {
        render(resultPage(keyless.id));
      });
      expectExportBlocked();
    },
  );

  it('blocks a copy if its final phase read fails', async () => {
    render(resultPage(keyless.id));
    await screen.findByTestId(ids.copyAddressesBtn);
    mockReadPhase.mockRejectedValueOnce(new Error('unavailable'));
    await press(ids.copyAddressesBtn);
    expectExportBlocked();
  });

  it('blocks CSV if the final phase read fails after looking up account names', async () => {
    const pending = Promise.withResolvers<object>();
    mockQuery.mockReturnValue(pending.promise);
    render(resultPage(keyless.id));
    await screen.findByTestId(ids.exportCsvBtn);
    await press(ids.exportCsvBtn);
    expect(mockQuery).toHaveBeenCalledTimes(1);
    mockReadPhase.mockRejectedValueOnce(new Error('unavailable'));
    await act(async () => {
      pending.resolve({});
    });
    expectExportBlocked();
  });

  it('keeps the existing fallback for non-bulk callers and skips phase reads for ordinary exports', async () => {
    mockReadPhase.mockRejectedValue(new Error('unavailable'));
    await expect(
      getDeactivatedWalletReasonForWalletId({ walletId: keyless.id }),
    ).resolves.toBeUndefined();
    mockReadPhase.mockClear();
    render(resultPage(regular.id));
    await screen.findByTestId(ids.copyAddressesBtn);
    await press(ids.copyAddressesBtn);
    await press(ids.exportCsvBtn);
    expect(mockReadPhase).not.toHaveBeenCalled();
    expect(mockCSV).toHaveBeenCalledTimes(1);
    expect(mockCopy).toHaveBeenCalledTimes(1);
  });

  it.each([RecoveryOnly, Retired])(
    'does not expose a directly opened %s wallet even before UI settings update',
    async (phase) => {
      mockBackgroundPhase = phase;
      render(resultPage(keyless.id));
      expect(screen.queryByText('test-recipient')).toBeNull();
      await waitFor(() =>
        expect(showBotWalletDisabledToast).toHaveBeenCalledWith(
          'bulkCopy',
          'keylessSunset',
        ),
      );
      expect(screen.queryByText('test-recipient')).toBeNull();
      expect(mockNavigation.pop).toHaveBeenCalledTimes(1);
      expect(screen.queryByTestId(ids.copyAddressesBtn)).toBeNull();
      expect(screen.queryByTestId(ids.exportCsvBtn)).toBeNull();
    },
  );

  it.each([
    [keyless.id, Active],
    [regular.id, Retired],
  ] as const)(
    'allows display, copy and CSV for %s in %s',
    async (walletId, phase) => {
      mockBackgroundPhase = phase;
      mockPhase = phase;
      render(resultPage(walletId));
      expect(
        (await screen.findAllByText('test-recipient')).length,
      ).toBeGreaterThan(0);
      await press(ids.copyAddressesBtn);
      await press(ids.exportCsvBtn);
      expect(mockCopy).toHaveBeenCalledWith(
        'test-recipient',
        expect.anything(),
      );
      expect(mockCSV).toHaveBeenCalledWith(
        [expect.objectContaining({ 'Ethereum address': 'test-recipient' })],
        expect.any(String),
      );
      expect(showBotWalletDisabledToast).not.toHaveBeenCalled();
    },
  );

  it.each([ids.copyAddressesBtn, ids.exportCsvBtn])(
    'rechecks at %s before accessing data',
    async (button) => {
      render(resultPage(keyless.id));
      await screen.findByTestId(button);
      mockBackgroundPhase = RecoveryOnly;
      await press(button);
      expect(showBotWalletDisabledToast).toHaveBeenCalledWith(
        'bulkCopy',
        'keylessSunset',
      );
      expect(mockQuery).not.toHaveBeenCalled();
      expect(mockCopy).not.toHaveBeenCalled();
      expect(mockCSV).not.toHaveBeenCalled();
    },
  );

  it.each(['background', 'foreground'])(
    'stops an export if %s settings change while querying account names',
    async (source) => {
      const pending = Promise.withResolvers<object>();
      mockQuery.mockReturnValue(pending.promise);
      const view = render(resultPage(keyless.id));
      await screen.findByTestId(ids.exportCsvBtn);
      await press(ids.exportCsvBtn);
      expect(mockQuery).toHaveBeenCalledTimes(1);
      if (source === 'foreground') {
        mockPhase = Retired;
        view.rerender(resultPage(keyless.id));
        expect(screen.queryByText('test-recipient')).toBeNull();
      } else {
        mockBackgroundPhase = Retired;
      }
      await act(async () => {
        pending.resolve({});
      });
      expect(mockCSV).not.toHaveBeenCalled();
      expect(showBotWalletDisabledToast).toHaveBeenCalledTimes(1);
      expect(showBotWalletDisabledToast).toHaveBeenCalledWith(
        'bulkCopy',
        'keylessSunset',
      );
    },
  );
});
