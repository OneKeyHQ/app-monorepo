/** @jest-environment jsdom */

import type { ComponentType, ReactNode } from 'react';

import { act, render, screen, within } from '@testing-library/react';

import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  EOnChainHistoryTxType,
  type IAccountHistoryTx,
} from '@onekeyhq/shared/types/history';
import {
  EDecodedTxActionType,
  EDecodedTxStatus,
} from '@onekeyhq/shared/types/tx';

import HistoryDetails from './HistoryDetails';

// OK-69498 and its review on #15268: the redesigned details name the address a Bitcoin transaction used on the
// wallet's own row, but only one the wallet itself vouches for. A history server marks which side is the account's,
// and a notification can open the page with an account address of its own.

const mockWalletAddress = 'bc1q-fresh-29';
const USED_ADDRESS = 'bc1q-spent-28';
let mockRouteAccountAddress: string | undefined;
let mockRouteAccountId = 'hd-1--btc';
let mockNotificationAccountId: string | undefined;
// What useAccountData holds: it keeps the previous account until the new one is read.
let mockHeldAccount: { id: string; address: string } | undefined = {
  id: 'hd-1--btc',
  address: mockWalletAddress,
};
// What the ownership read was given and what it threw; usePromiseResult rethrows a failed read.
let mockOwnershipOptions: Record<string, unknown> | undefined;
const mockOwnershipErrors: unknown[] = [];
const mockIsBtcAccountAddress = jest.fn<
  Promise<boolean>,
  [{ accountId: string; networkId: string; address: string }]
>();

const mockHistory: IAccountHistoryTx = {
  id: 'btc-history',
  decodedTx: {
    txid: 'btc-tx',
    owner: mockWalletAddress,
    signer: USED_ADDRESS,
    nonce: 0,
    status: EDecodedTxStatus.Confirmed,
    networkId: 'btc--0',
    accountId: 'hd-1--btc',
    extraInfo: null,
    nativeAmount: '0.0001',
    payload: {
      type: EOnChainHistoryTxType.Send,
      value: '0.0001',
      label: 'Send',
    },
    actions: [
      {
        type: EDecodedTxActionType.ASSET_TRANSFER,
        assetTransfer: {
          from: USED_ADDRESS,
          to: 'bc1q-payee',
          receives: [],
          sends: [
            {
              from: USED_ADDRESS,
              to: 'bc1q-payee',
              amount: '0.0001',
              tokenIdOnNetwork: '',
              icon: '',
              name: 'Bitcoin',
              symbol: 'BTC',
              isNative: true,
              isNFT: false,
              isOwn: true,
              price: '1',
            },
          ],
        },
      },
    ],
  },
};

const [mockSend] = mockHistory.decodedTx.actions[0].assetTransfer?.sends ?? [];
// The same payment as the account it reached sees it.
const mockReceivedHistory: IAccountHistoryTx = {
  ...mockHistory,
  decodedTx: {
    ...mockHistory.decodedTx,
    actions: [
      {
        type: EDecodedTxActionType.ASSET_TRANSFER,
        assetTransfer: {
          from: USED_ADDRESS,
          to: 'bc1q-payee',
          receives: [mockSend],
          sends: [],
        },
      },
    ],
  },
};
let mockIsReceived = false;

beforeEach(() => {
  mockRouteAccountAddress = undefined;
  mockRouteAccountId = 'hd-1--btc';
  mockNotificationAccountId = undefined;
  mockIsReceived = false;
  mockHeldAccount = { id: 'hd-1--btc', address: mockWalletAddress };
  mockIsBtcAccountAddress.mockReset();
  mockOwnershipOptions = undefined;
  mockOwnershipErrors.length = 0;
});

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));
jest.mock('react-native', () => ({
  ...jest.requireActual<Record<string, unknown>>('react-native'),
  StyleSheet: { hairlineWidth: 1 },
}));
jest.mock('@react-navigation/core', () => ({
  useRoute: () => ({
    params: {
      accountId: mockRouteAccountId,
      networkId: 'btc--0',
      accountAddress: mockRouteAccountAddress,
      notificationAccountId: mockNotificationAccountId,
      historyTx: mockIsReceived ? mockReceivedHistory : mockHistory,
    },
  }),
}));
jest.mock('@onekeyhq/components', () => {
  const container = ({
    children,
    testID,
    role,
  }: {
    children?: ReactNode;
    testID?: string;
    role?: string;
  }) => (
    <div data-testid={testID} role={role}>
      {children}
    </div>
  );
  return {
    Badge: container,
    Button: container,
    Divider: () => null,
    HeightTransition: container,
    Icon: () => null,
    IconButton: ({ title }: { title?: string }) => <button>{title}</button>,
    Page: Object.assign(container, {
      Header: () => null,
      Body: container,
      Footer: container,
    }),
    SizableText: container,
    Spinner: () => null,
    Stack: container,
    Tooltip: ({ renderTrigger }: { renderTrigger?: ReactNode }) =>
      renderTrigger,
    XStack: container,
    YStack: container,
    preloadLazyTooltip: () => Promise.resolve(),
    useClipboard: () => ({ copyText: jest.fn() }),
    // The desktop modal: nothing folds under Show more.
    useMedia: () => ({ gtMd: true }),
  };
});
jest.mock('@onekeyhq/kit/src/components/ListItem', () => ({
  ListItem: Object.assign(
    ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    { Text: () => null },
  ),
}));
jest.mock('@onekeyhq/kit/src/components/NumberSizeableTextWrapper', () => ({
  __esModule: true,
  default: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('@onekeyhq/kit/src/components/NetworkAvatar', () => ({
  NetworkAvatar: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/AddressInfo', () => ({
  AddressInfo: () => null,
}));
jest.mock(
  '@onekeyhq/kit/src/components/TxHistoryListView/SpeedUpAction',
  () => ({ SpeedUpAction: () => null }),
);
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceFreshAddress: {
      isBtcAccountAddress: (params: {
        accountId: string;
        networkId: string;
        address: string;
      }) => mockIsBtcAccountAddress(params),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/hooks/useReplaceTx', () => ({
  useReplaceTx: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/utils/explorerUtils', () => ({
  openExplorerAddressUrl: jest.fn(),
  openTransactionDetailsUrl: jest.fn(),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAccountData', () => ({
  useAccountData: () => ({
    account: mockHeldAccount,
    network: { id: 'btc--0', impl: 'btc', symbol: 'BTC', name: 'Bitcoin' },
    vaultSettings: { isUtxo: true },
  }),
}));
// The ownership check runs for real; the page's other reads come back empty. The check is the read with five deps:
// the address, its key, the wallet's own address, the account and the network.
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => {
  const { useCallback, useEffect, useState } =
    jest.requireActual<typeof import('react')>('react');
  return {
    usePromiseResult: (
      request: () => Promise<unknown>,
      deps: unknown[],
      options?: Record<string, unknown>,
    ) => {
      const isOwnershipCheck = deps.length === 5;
      if (isOwnershipCheck) mockOwnershipOptions = options;
      const [result, setResult] = useState<unknown>();
      const run = useCallback(async () => {
        try {
          setResult(await request());
        } catch (error) {
          mockOwnershipErrors.push(error);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [JSON.stringify(deps)]);
      useEffect(() => {
        if (isOwnershipCheck) void run();
      }, [isOwnershipCheck, run]);
      if (isOwnershipCheck) return { result, run, isLoading: false };
      return {
        result:
          deps.length === 2
            ? { networkId: 'btc--0', symbol: 'BTC' }
            : { txDetails: undefined, decodedOnChainTx: undefined },
        run: async () => {},
        isLoading: false,
      };
    },
  };
});
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  getDevSettingsNewConfirmLayout: () => true,
  useSettingsPersistAtom: () => [{ currencyInfo: { id: 'usd', symbol: '$' } }],
  useCurrencyPersistAtom: () => [{ currencyMap: { usd: { value: '1' } } }],
  useDevSettingsPersistAtom: () => [{ enabled: false, settings: {} }],
  useSettingsValuePersistAtom: () => [{ hideValue: false }],
}));
jest.mock(
  '@onekeyhq/kit/src/views/Discovery/pages/Browser/WithBrowserProvider',
  () => ({
    withBrowserProvider: (component: ComponentType) => component,
  }),
);
jest.mock('@onekeyhq/kit/src/views/Swap/utils/privateSendHistory', () => ({
  isPrivateSendHistoryTx: () => false,
  maybeOpenPrivateSendHistoryDetail: async () => false,
}));
jest.mock('@onekeyhq/shared/src/utils/swrCacheUtils', () => ({
  swrCacheNamespaces: { historyTxDetail: 'detail' },
  swrCacheUtils: { removeByPrefix: jest.fn(), flushNow: jest.fn() },
  swrKeys: { historyTxDetail: () => 'test-detail' },
}));
jest.mock('@onekeyhq/shared/src/utils/historyUtils', () => ({
  ...jest.requireActual<Record<string, unknown>>(
    '@onekeyhq/shared/src/utils/historyUtils',
  ),
  getHistoryTxDetailInfo: () => ({}),
}));
jest.mock('../../utils', () => ({ getHistoryTxMeta: () => undefined }));
jest.mock('./components/TxKYTRiskCheck', () => ({
  TxKYTRiskCheck: () => null,
}));
// The row itself is covered in SignatureConfirmAddressZoom.test.tsx; here only what the page hands it.
jest.mock(
  '@onekeyhq/kit/src/views/SignatureConfirm/components/SignatureConfirmPage/SignatureConfirmAddressZoom',
  () => ({
    ...jest.requireActual<Record<string, unknown>>(
      '@onekeyhq/kit/src/views/SignatureConfirm/components/SignatureConfirmPage/SignatureConfirmAddressZoom',
    ),
    SignatureConfirmAccountValue: ({
      label,
      usedAddress,
    }: {
      label: string;
      usedAddress?: string | null;
    }) => (
      <div
        data-testid="own-account-value"
        data-label={label}
        data-used-address={String(usedAddress)}
      />
    ),
  }),
);

const usedAddressOnRow = () =>
  screen.getByTestId('own-account-value').getAttribute('data-used-address');

it('names the account alone while the wallet is still checking the address', () => {
  mockIsBtcAccountAddress.mockImplementation(() => new Promise(() => {}));
  render(<HistoryDetails />);
  expect(usedAddressOnRow()).toBe('null');
});

it('names the account alone when the wallet does not vouch for the address', async () => {
  mockIsBtcAccountAddress.mockResolvedValue(false);
  render(<HistoryDetails />);
  await act(async () => {});
  expect(usedAddressOnRow()).toBe('null');
});

it('shows the address the transaction used once the wallet vouches for it', async () => {
  mockIsBtcAccountAddress.mockResolvedValue(true);
  render(<HistoryDetails />);
  await act(async () => {});
  expect(usedAddressOnRow()).toBe(USED_ADDRESS);
  expect(mockIsBtcAccountAddress).toHaveBeenCalledWith(
    expect.objectContaining({ networkId: 'btc--0', address: USED_ADDRESS }),
  );
});

// Copilot review on #15268: a check that fails says no, and does not surface as an unhandled rejection.
it('names the account alone when the check fails', async () => {
  mockIsBtcAccountAddress.mockRejectedValue(new Error('account lookup failed'));
  render(<HistoryDetails />);
  await act(async () => {});
  expect(usedAddressOnRow()).toBe('null');
  expect(mockOwnershipErrors).toEqual([]);
});

it('checks an address the page was opened with like any other', async () => {
  mockRouteAccountAddress = USED_ADDRESS;
  mockIsBtcAccountAddress.mockResolvedValue(false);
  render(<HistoryDetails />);
  await act(async () => {});
  expect(usedAddressOnRow()).toBe('null');
});

// Copilot review on #15268: a details page reused for another account must not carry the last account's answer.
it('does not carry a check over to another account', async () => {
  mockIsBtcAccountAddress.mockResolvedValue(true);
  const view = render(<HistoryDetails />);
  await act(async () => {});
  expect(usedAddressOnRow()).toBe(USED_ADDRESS);

  mockIsBtcAccountAddress.mockImplementation(() => new Promise(() => {}));
  mockRouteAccountId = 'hd-2--btc';
  view.rerender(<HistoryDetails />);
  await act(async () => {});
  expect(usedAddressOnRow()).toBe('null');
});

it('does not trust account data still held for another account', async () => {
  mockIsBtcAccountAddress.mockImplementation(() => new Promise(() => {}));
  mockHeldAccount = { id: 'hd-1--btc', address: USED_ADDRESS };
  mockRouteAccountId = 'hd-2--btc';
  render(<HistoryDetails />);
  await act(async () => {});
  expect(usedAddressOnRow()).toBe('null');
});

// Copilot review on #15268: a check asked for while the page is hidden or locked does not run then
// (usePromiseResult skips it), so the page asks for one when it comes back.
it('checks again when the page comes back', () => {
  mockIsBtcAccountAddress.mockImplementation(() => new Promise(() => {}));
  render(<HistoryDetails />);
  expect(mockOwnershipOptions).toEqual(
    expect.objectContaining({ revalidateOnFocus: true }),
  );
});

it('checks again once the fresh addresses sync', async () => {
  mockIsBtcAccountAddress.mockResolvedValue(false);
  render(<HistoryDetails />);
  await act(async () => {});
  expect(usedAddressOnRow()).toBe('null');

  mockIsBtcAccountAddress.mockResolvedValue(true);
  await act(async () => {
    appEventBus.emit(EAppEventBusNames.BtcFreshAddressUpdated, undefined);
  });
  expect(usedAddressOnRow()).toBe(USED_ADDRESS);
});

// A notification can be about any of the wallet's accounts, not only the one in use, so the page it opens says which one
// among the rows. "Notification received by" said it before, on a payment sent as well as on one received, and read as a
// third address beside From and To.
describe('opened from a notification', () => {
  const ownInMore = () =>
    within(screen.getByTestId('history-details-more')).queryByTestId(
      'own-account-value',
    );

  beforeEach(() => {
    mockIsBtcAccountAddress.mockResolvedValue(true);
  });

  it.each([
    ['sent', false, ETranslations.global_from],
    ['received', true, ETranslations.global_to],
  ])(
    'names the account of a payment it %s among the rows, From above To',
    async (_name, isReceived, ownLabel) => {
      mockIsReceived = isReceived;
      mockNotificationAccountId = mockRouteAccountId;
      render(<HistoryDetails />);
      await act(async () => {});

      expect(
        screen.getByTestId('own-account-value').getAttribute('data-label'),
      ).toBe(ownLabel);
      expect(ownInMore()).toBeNull();
      const from = screen.getByText(ETranslations.global_from);
      const to = screen.getByText(ETranslations.global_to);
      expect(
        from.compareDocumentPosition(to) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    },
  );

  it('keeps the account under Show more when the history opened the page', async () => {
    render(<HistoryDetails />);
    await act(async () => {});
    expect(ownInMore()).not.toBeNull();
  });

  it('leaves an account since removed under Show more', async () => {
    mockNotificationAccountId = mockRouteAccountId;
    mockHeldAccount = undefined;
    render(<HistoryDetails />);
    await act(async () => {});
    expect(ownInMore()).not.toBeNull();
  });
});
