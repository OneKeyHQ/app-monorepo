/** @jest-environment jsdom */

import type { ComponentType, ReactNode } from 'react';

import { render, within } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { setHistoryNativeSymbol } from '@onekeyhq/shared/src/utils/historyUtils';
import {
  buildLocalWalletHistoryAddressGate,
  gateLocalWalletHistoryDetail,
  gateLocalWalletHistoryTx,
} from '@onekeyhq/shared/src/utils/privacyChainHistoryAddressGate';
import {
  EOnChainHistoryTransferType,
  EOnChainHistoryTxStatus,
  EOnChainHistoryTxType,
  type IAccountHistoryTx,
  type IOnChainHistoryTx,
  type IOnChainHistoryTxTransfer,
} from '@onekeyhq/shared/types/history';
import {
  EApproveType,
  EDecodedTxActionType,
  EDecodedTxStatus,
} from '@onekeyhq/shared/types/tx';

import HistoryDetails from './HistoryDetails';

let mockHistory: IAccountHistoryTx;
let mockTxDetails: Partial<IOnChainHistoryTx> | undefined;
let mockAccountAddresses:
  | { publicAddress?: string; privateAddress?: string }
  | undefined;

function mockGate() {
  const isZcash = mockHistory.decodedTx.networkId === 'zec--0';
  return buildLocalWalletHistoryAddressGate({
    localWallet: {
      pools: [{ id: 0, kind: 'public' }],
      publicAddressPattern: isZcash
        ? '^t[13][1-9A-HJ-NP-Za-km-z]{33}$'
        : '(?!)',
      addressForms: isZcash ? { publicLabel: 'transparent' } : undefined,
    },
    addresses: mockAccountAddresses,
  });
}

function mockGatedHistory() {
  return /^(btc|evm)--/.test(mockHistory.decodedTx.networkId)
    ? mockHistory
    : gateLocalWalletHistoryTx(mockGate(), mockHistory);
}

function mockGatedDetails() {
  return mockTxDetails && !mockHistory.decodedTx.networkId.startsWith('btc')
    ? gateLocalWalletHistoryDetail(
        mockGate(),
        mockTxDetails as IOnChainHistoryTx,
      )
    : mockTxDetails;
}

let mockCurrency = 'usd';
let mockDetailKey: string | undefined;
let mockDeepLink = false;
let mockNotificationAccountId: string | undefined;
let mockRefreshedHistory: IAccountHistoryTx | undefined;
let mockNativeSymbol: string | undefined;

beforeEach(() => {
  mockTxDetails = undefined;
  mockAccountAddresses = undefined;
  mockCurrency = 'usd';
  mockDeepLink = false;
  mockNotificationAccountId = undefined;
  mockRefreshedHistory = undefined;
  mockNativeSymbol = 'XMR';
});

// Messages with values render from the English catalog; others stay ids.
jest.mock('react-intl', () => {
  const en = jest.requireActual<Record<string, string>>(
    '@onekeyhq/shared/src/locale/json/en_US.json',
  );
  return {
    useIntl: () => ({
      formatMessage: (
        { id, defaultMessage }: { id: string; defaultMessage?: string },
        values?: Record<string, string>,
      ) => {
        const message = defaultMessage ?? (values ? en[id] : undefined);
        return message
          ? message.replace(/\{(\w+)\}/g, (_, key: string) =>
              String(values?.[key]),
            )
          : id;
      },
    }),
  };
});
jest.mock('@react-navigation/core', () => ({
  useRoute: () => ({
    params: {
      accountId: 'synthetic-account',
      networkId: mockHistory.decodedTx.networkId,
      historyTx: mockDeepLink ? undefined : mockGatedHistory(),
      notificationAccountId: mockNotificationAccountId,
    },
  }),
}));
jest.mock('@onekeyhq/components', () => {
  const container = ({
    children,
    testID,
  }: {
    children?: ReactNode;
    testID?: string;
  }) => <div data-testid={testID}>{children}</div>;
  return {
    Badge: container,
    Button: container,
    Divider: () => null,
    Icon: () => null,
    IconButton: ({ title }: { title?: string }) => <button>{title}</button>,
    Page: Object.assign(container, {
      Header: ({ headerTitle }: { headerTitle: string }) => (
        <h1>{headerTitle}</h1>
      ),
      Body: container,
    }),
    SizableText: container,
    Spinner: () => null,
    Stack: container,
    XStack: container,
    YStack: container,
    useClipboard: () => ({ copyText: jest.fn() }),
    useMedia: () => ({ gtMd: false }),
  };
});
jest.mock('@onekeyhq/kit/src/components/ListItem', () => ({
  ListItem: Object.assign(
    ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    {
      Text: ({
        primary,
        secondary,
      }: {
        primary?: ReactNode;
        secondary?: ReactNode;
      }) => (
        <div>
          {primary}
          {secondary}
        </div>
      ),
    },
  ),
}));
jest.mock('@onekeyhq/kit/src/components/NumberSizeableTextWrapper', () => ({
  __esModule: true,
  default: ({
    children,
    formatterOptions,
  }: {
    children?: ReactNode;
    formatterOptions?: { tokenSymbol?: string };
  }) => (
    <span
      data-testid="formatted-number"
      data-unit={formatterOptions?.tokenSymbol}
    >
      {children}
    </span>
  ),
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('@onekeyhq/kit/src/components/AddressInfo', () => ({
  AddressInfo: () => null,
}));
jest.mock(
  '@onekeyhq/kit/src/components/TxHistoryListView/SpeedUpAction',
  () => ({ SpeedUpAction: () => null }),
);
jest.mock('@onekeyhq/kit/src/components/ZcashMemo', () => ({
  ZcashMemo: ({ text }: { text?: string }) => (
    <div data-testid="history-details-memo">{text}</div>
  ),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/hooks/useReplaceTx', () => ({
  useReplaceTx: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/utils/explorerUtils', () => ({
  openTransactionDetailsUrl: jest.fn(),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAccountData', () => ({
  useAccountData: () => ({
    account: { address: 'own' },
    network: {
      id: mockHistory.decodedTx.networkId,
      impl: mockHistory.decodedTx.networkId === 'zec--0' ? 'zec' : 'xmr',
      symbol: 'XMR',
      name: 'Monero',
    },
    vaultSettings: /^(btc|evm)--/.test(mockHistory.decodedTx.networkId)
      ? { isUtxo: mockHistory.decodedTx.networkId.startsWith('btc') }
      : {
          localWallet: {
            publicAddressPattern:
              mockHistory.decodedTx.networkId === 'zec--0'
                ? '^t[13][1-9A-HJ-NP-Za-km-z]{33}$'
                : '(?!)',
            privateAddressPattern: '^u1[02-9ac-hj-np-z]+$',
            pools: [
              {
                id: 0,
                label: 'Transparent',
                kind: 'public',
                source: 'backend',
              },
              {
                id: 3,
                label: 'Orchard',
                kind: 'private',
                source: 'localScan',
                receivesFunds: false,
              },
              {
                id: 4,
                label: 'Ironwood',
                kind: 'private',
                source: 'localScan',
              },
            ],
            historyOnlyPools: [{ id: 2, label: 'Sapling' }],
          },
        },
  }),
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: (
    _request: unknown,
    deps: unknown[],
    options?: { swrKey?: string },
  ) => {
    if (options?.swrKey) mockDetailKey = options.swrKey;
    return {
      result:
        deps.length === 2
          ? {
              networkId: mockHistory.decodedTx.networkId,
              symbol: mockNativeSymbol,
            }
          : {
              txDetails: mockGatedDetails(),
              decodedOnChainTx:
                mockRefreshedHistory ??
                (mockDeepLink ? mockHistory : undefined),
            },
      isLoading: false,
    };
  },
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  getDevSettingsNewConfirmLayout: (devSettings: {
    enabled?: boolean;
    settings?: { legacyConfirmLayout?: boolean };
  }) => !(devSettings.enabled && devSettings.settings?.legacyConfirmLayout),
  useSettingsPersistAtom: () => [
    {
      currencyInfo: {
        id: mockCurrency,
        symbol: mockCurrency === 'usd' ? '$' : '€',
      },
    },
  ],
  useCurrencyPersistAtom: () => [
    { currencyMap: { usd: { value: '1' }, eur: { value: '0.8' } } },
  ],
  // Today's page: the new one is behind the dev setting.
  // These cases cover the page from before the redesign, which only the dev
  // setting brings back.
  useDevSettingsPersistAtom: () => [
    { enabled: true, settings: { legacyConfirmLayout: true } },
  ],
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
  swrKeys: jest.requireActual('@onekeyhq/shared/src/utils/swrCacheUtils')
    .swrKeys,
}));
jest.mock('../../utils', () => ({ getHistoryTxMeta: () => undefined }));
jest.mock('./components/TxKYTRiskCheck', () => ({
  TxKYTRiskCheck: () => null,
}));

function history(networkId: string, amount: string): IAccountHistoryTx {
  return {
    id: 'synthetic-history',
    decodedTx: {
      txid: 'synthetic-tx',
      owner: 'own',
      signer: 'own',
      nonce: 0,
      status: EDecodedTxStatus.Confirmed,
      networkId,
      accountId: 'synthetic-account',
      extraInfo: null,
      nativeAmount: amount,
      actions: [
        {
          type: EDecodedTxActionType.ASSET_TRANSFER,
          assetTransfer: {
            from: 'own',
            to: 'recipient',
            receives: [],
            sends: [
              {
                from: 'own',
                to: 'recipient',
                amount,
                tokenIdOnNetwork: '',
                icon: '',
                name: 'Native',
                symbol: 'XMR',
                isNative: true,
                isNFT: false,
                price: '10',
              },
            ],
          },
        },
      ],
    },
  };
}

it.each([
  ['', '合约交互', ETranslations.transaction__contract_interaction],
  ['Transfer', '合约交互', ETranslations.transaction__contract_interaction],
  [EOnChainHistoryTxType.Send, '发送', ETranslations.global_send],
  [EOnChainHistoryTxType.Receive, '接收', ETranslations.global_receive],
  ['Deposit', 'Deposit', 'Deposit'],
])(
  'localizes cached generic headers and preserves named operations (%s)',
  (type, label, expected) => {
    mockHistory = history('evm--1', '0');
    mockHistory.isLocalCreated = false;
    const { decodedTx } = mockHistory;
    decodedTx.payload = {
      type: type as EOnChainHistoryTxType,
      label,
      value: '0',
    };
    decodedTx.actions = [
      type
        ? {
            type: EDecodedTxActionType.FUNCTION_CALL,
            functionCall: { from: 'a', to: 'b', functionName: label, args: [] },
          }
        : {
            type: EDecodedTxActionType.UNKNOWN,
            unknownAction: { from: 'a', to: 'b', label },
          },
    ];
    const result = render(<HistoryDetails />);
    expect(result.getByRole('heading').textContent).toBe(expected);
  },
);

it.each([
  ['1', EApproveType.Approve, 'Approve'],
  ['0', EApproveType.Approve, 'Revoke ABC allowance'],
  ['0', EApproveType.IncreaseAllowance, 'Increase ABC allowance'],
] as const)(
  'localizes the cached approval header for %s (%s)',
  (amount, approveType, expected) => {
    mockHistory = history('evm--1', '0');
    mockHistory.isLocalCreated = false;
    const { decodedTx } = mockHistory;
    const label = '授权';
    decodedTx.payload = {
      type: EOnChainHistoryTxType.Approve,
      label,
      value: '0',
    };
    decodedTx.actions = [
      {
        type: EDecodedTxActionType.TOKEN_APPROVE,
        tokenApprove: {
          label,
          amount,
          approveType,
          from: 'a',
          to: 'b',
          spender: 'b',
          symbol: 'ABC',
          name: 'ABC',
          decimals: 18,
          tokenIdOnNetwork: 'abc',
          isInfiniteAmount: false,
        },
      },
    ];
    const result = render(<HistoryDetails />);
    expect(result.getByRole('heading').textContent).toBe(expected);
  },
);

// This page also stands in when a notification's transaction can't be loaded.
it('names the account a notification is about as the account', () => {
  mockHistory = history('evm--1', '1');
  mockNotificationAccountId = 'synthetic-account';
  const result = render(<HistoryDetails />);
  expect(result.getByText(ETranslations.global_account)).toBeTruthy();
});

it('continues to show an exact known payment and its fiat value', () => {
  mockHistory = history('xmr--0', '1');
  const result = render(<HistoryDetails />);
  const assets = within(
    result.getByTestId('history-details-what-assets-change'),
  );
  expect(assets.getByText('-1')).toBeTruthy();
  expect(assets.getByText('10')).toBeTruthy();
});

function setZcashFlow(from: string, to: string) {
  mockHistory = history('zec--0', '1');
  const transfer = mockHistory.decodedTx.actions[0].assetTransfer;
  if (!transfer) throw new OneKeyLocalError('missing transfer fixture');
  transfer.from = from;
  transfer.to = to;
  transfer.sends[0].from = from;
  transfer.sends[0].to = to;
}

function poolOutput(
  label: string,
  overrides: Partial<IOnChainHistoryTxTransfer> = {},
): IOnChainHistoryTxTransfer {
  return {
    type: EOnChainHistoryTransferType.Shielded,
    from: '',
    to: '',
    address: '',
    amount: '1',
    token: '',
    key: '',
    label,
    isOwn: false,
    ...overrides,
  };
}

type IEndpointFixture = {
  address?: string;
  poolId?: number;
  shielded?: boolean;
  own?: boolean;
};

const OWN_UA = `u1${'q'.repeat(90)}`;
// Pools go by their kind; the intl mock renders these ids as-is.
const PRIVATE = ETranslations.private_send_private_option;
const OWN_T = `t1${'A'.repeat(33)}`;

function setZcashEndpoints(from: IEndpointFixture, to: IEndpointFixture) {
  setZcashFlow(from.address ?? '', to.address ?? '');
  const transfer = mockHistory.decodedTx.actions[0].assetTransfer;
  if (!transfer) throw new OneKeyLocalError('missing transfer fixture');
  const marker = (side: IEndpointFixture) =>
    side.shielded || side.poolId !== undefined || side.own
      ? { poolId: side.poolId, ...(side.own ? { isOwn: true } : {}) }
      : undefined;
  transfer.shieldedFrom = marker(from);
  transfer.shieldedTo = marker(to);
  transfer.sends[0].shieldedFrom = marker(from);
  transfer.sends[0].shieldedTo = marker(to);
}

function receiveRow(from: IEndpointFixture, to: IEndpointFixture) {
  setZcashEndpoints(from, to);
  mockHistory.decodedTx.signer = '';
  const transfer = mockHistory.decodedTx.actions[0].assetTransfer;
  if (!transfer) throw new OneKeyLocalError('missing transfer fixture');
  transfer.receives = transfer.sends;
  transfer.sends = [];
}

function shieldedOutput(
  poolId: number | undefined,
  overrides: Partial<IOnChainHistoryTxTransfer> = {},
): IOnChainHistoryTxTransfer {
  return poolOutput('', { poolId, ...overrides });
}

const DIVERSIFIED = `u1${'d'.repeat(90)}`;

it('labels private source and destination without exposing pool names', () => {
  setZcashEndpoints({ poolId: 3, own: true }, { shielded: true });
  mockTxDetails = {
    sends: [shieldedOutput(3, { isOwn: true })],
    receives: [
      shieldedOutput(4),
      shieldedOutput(3, { isOwn: true, isChange: true }),
    ],
  };
  const result = render(<HistoryDetails />);
  const from = within(result.getByTestId('history-details-from-pool'));
  const to = within(result.getByTestId('history-details-to-pool'));
  expect(from.getByText(PRIVATE)).toBeTruthy();
  // The change is not a second destination.
  expect(to.getAllByText(PRIVATE)).toHaveLength(1);
  expect(to.queryByText('Orchard pool')).toBeNull();
  expect(from.queryByRole('button')).toBeNull();
  expect(to.queryByRole('button')).toBeNull();
});

it('shows an exactly known recipient instead of its pool', () => {
  const recipient = `u1${'a'.repeat(90)}`;
  setZcashEndpoints({ poolId: 3, own: true }, { address: recipient });
  mockTxDetails = {
    receives: [shieldedOutput(4, { address: recipient, to: recipient })],
  };
  const result = render(<HistoryDetails />);
  expect(
    within(result.getByTestId('history-details-to-recipient')).getByText(
      recipient,
    ),
  ).toBeTruthy();
  expect(result.queryByTestId('history-details-to-pool')).toBeNull();
});

it('names the pool of a hidden sender', () => {
  receiveRow({ shielded: true }, { poolId: 4, own: true });
  mockTxDetails = {
    receives: [shieldedOutput(4, { isOwn: true })],
  };
  const result = render(<HistoryDetails />);
  const from = within(result.getByTestId('history-details-from-pool'));
  expect(from.getByText(PRIVATE)).toBeTruthy();
  expect(
    from.getByText(ETranslations.privacy_history_sender_unknown__desc),
  ).toBeTruthy();
  expect(
    result.getAllByText(ETranslations.privacy_history_sender_unknown__desc),
  ).toHaveLength(1);
  expect(
    within(result.getByTestId('history-details-to-pool')).getByText(PRIVATE),
  ).toBeTruthy();
});

it.each([
  [1, false],
  [2, true],
])(
  'shows %s outside public sender(s) as a count only when there are several',
  (count, collapsed) => {
    const senders = [`t1${'S'.repeat(33)}`, `t1${'R'.repeat(33)}`].slice(
      0,
      count,
    );
    mockAccountAddresses = { publicAddress: OWN_T };
    setZcashFlow(senders[0], OWN_T);
    mockHistory.decodedTx.signer = '';
    const transfer = mockHistory.decodedTx.actions[0].assetTransfer;
    if (!transfer) throw new OneKeyLocalError('missing transfer fixture');
    transfer.receives = senders.map((from) => ({
      ...transfer.sends[0],
      from,
      to: OWN_T,
    }));
    transfer.sends = [];
    const result = render(<HistoryDetails />);
    if (collapsed) {
      const countRow = within(
        result.getByTestId('history-details-from-addresses'),
      );
      expect(countRow.getByText('2 addresses')).toBeTruthy();
      senders.forEach((sender) => {
        expect(result.queryByText(sender)).toBeNull();
      });
    } else {
      expect(result.queryByTestId('history-details-from-addresses')).toBeNull();
      expect(result.getAllByText(senders[0])).toHaveLength(1);
    }
    expect(result.getAllByText(OWN_T)).toHaveLength(1);
  },
);

it('does not infer a destination pool from change alone', () => {
  setZcashEndpoints({ poolId: 3, own: true }, { shielded: true });
  mockTxDetails = {
    receives: [shieldedOutput(3, { isOwn: true, isChange: true })],
  };
  const result = render(<HistoryDetails />);
  const to = within(result.getByTestId('history-details-to-pool'));
  expect(to.getAllByText(PRIVATE)).toHaveLength(1);
  expect(to.queryByText('Orchard pool')).toBeNull();
});

it.each([
  [OWN_UA, true],
  [DIVERSIFIED, false],
  [null, false],
])(
  'shows our receiving side (note reached %s) as the displayed u1 only when equal',
  (receivedAt, shown) => {
    mockAccountAddresses = { publicAddress: OWN_T, privateAddress: OWN_UA };
    receiveRow({ poolId: 4 }, { poolId: 4, own: true });
    mockTxDetails = {
      receives: [
        shieldedOutput(4, {
          isOwn: true,
          address: receivedAt ?? '',
          to: receivedAt ?? '',
        }),
      ],
    };
    const result = render(<HistoryDetails />);
    const from = within(result.getByTestId('history-details-from-pool'));
    expect(from.getByText(PRIVATE)).toBeTruthy();
    expect(from.queryByRole('button')).toBeNull();
    expect(result.queryByText(DIVERSIFIED)).toBeNull();
    if (shown) {
      const to = within(result.getByTestId('history-details-to-own'));
      expect(to.getByText(OWN_UA)).toBeTruthy();
      expect(to.getByRole('button')).toBeTruthy();
      expect(result.queryByTestId('history-details-to-pool')).toBeNull();
    } else {
      const to = within(result.getByTestId('history-details-to-pool'));
      expect(to.getByText(PRIVATE)).toBeTruthy();
      expect(to.queryByRole('button')).toBeNull();
      expect(result.queryByText(OWN_UA)).toBeNull();
    }
  },
);

it('shows the pool name for our side while no private address is displayed', () => {
  mockAccountAddresses = { publicAddress: OWN_T };
  receiveRow({ poolId: 4 }, { poolId: 4, own: true });
  mockTxDetails = {
    receives: [shieldedOutput(4, { isOwn: true, address: OWN_UA, to: OWN_UA })],
  };
  const result = render(<HistoryDetails />);
  expect(
    within(result.getByTestId('history-details-to-pool')).getByText(PRIVATE),
  ).toBeTruthy();
  expect(result.queryByTestId('history-details-to-own')).toBeNull();
});

it('never shows a self-payment or change address that is not the displayed u1', () => {
  mockAccountAddresses = { publicAddress: OWN_T, privateAddress: OWN_UA };
  setZcashEndpoints({ poolId: 4, own: true }, { address: DIVERSIFIED });
  mockTxDetails = {
    sends: [shieldedOutput(4, { isOwn: true })],
    receives: [
      shieldedOutput(4, {
        isOwn: true,
        address: DIVERSIFIED,
        to: DIVERSIFIED,
      }),
      shieldedOutput(4, {
        isOwn: true,
        isChange: true,
        address: `u1${'c'.repeat(90)}`,
        to: `u1${'c'.repeat(90)}`,
      }),
    ],
  };
  const result = render(<HistoryDetails />);
  expect(result.queryByText(DIVERSIFIED)).toBeNull();
  expect(result.queryByText(`u1${'c'.repeat(90)}`)).toBeNull();
  const to = within(result.getByTestId('history-details-to-pool'));
  expect(to.getByText(PRIVATE)).toBeTruthy();
  expect(to.queryByRole('button')).toBeNull();
  const from = within(result.getByTestId('history-details-from-pool'));
  expect(from.getByText(PRIVATE)).toBeTruthy();
  expect(from.queryByRole('button')).toBeNull();
  expect(result.queryByText(OWN_UA)).toBeNull();
});

// Our transparent address is public on chain and shows as it is, as on BTC.
it.each([[OWN_T], [`t1${'C'.repeat(33)}`], [undefined]])(
  'shows our transparent address whatever Receive displays (%s)',
  (displayed) => {
    mockAccountAddresses = displayed
      ? { publicAddress: displayed, privateAddress: OWN_UA }
      : undefined;
    setZcashEndpoints({ address: OWN_T }, { poolId: 4, own: true });
    mockHistory.decodedTx.owner = OWN_T;
    mockHistory.decodedTx.signer = OWN_T;
    const result = render(<HistoryDetails />);
    expect(result.getAllByText(OWN_T)).toHaveLength(1);
  },
);

it('names our sending side by pool and shows the recipient we recorded', () => {
  mockAccountAddresses = { publicAddress: OWN_T, privateAddress: OWN_UA };
  const recipient = `u1${'z'.repeat(90)}`;
  setZcashEndpoints({ poolId: 4, own: true }, { address: recipient });
  mockTxDetails = {
    sends: [shieldedOutput(4, { isOwn: true })],
    receives: [
      shieldedOutput(4, { address: recipient, to: recipient }),
      shieldedOutput(4, { isOwn: true, isChange: true }),
    ],
  };
  const result = render(<HistoryDetails />);
  const from = within(result.getByTestId('history-details-from-pool'));
  expect(from.getByText(PRIVATE)).toBeTruthy();
  expect(from.queryByRole('button')).toBeNull();
  expect(result.queryByText(OWN_UA)).toBeNull();
  expect(
    within(result.getByTestId('history-details-to-recipient')).getByText(
      recipient,
    ),
  ).toBeTruthy();
  expect(result.queryByTestId('history-details-to-pool')).toBeNull();
});

it('names the recipient pool when the recipient is unknown', () => {
  mockAccountAddresses = { publicAddress: OWN_T, privateAddress: OWN_UA };
  setZcashEndpoints({ poolId: 4, own: true }, { shielded: true });
  mockTxDetails = { receives: [shieldedOutput(4)] };
  const result = render(<HistoryDetails />);
  const to = within(result.getByTestId('history-details-to-pool'));
  expect(to.getAllByText(PRIVATE)).toHaveLength(1);
  expect(
    to.queryByText(ETranslations.privacy_history_shielded__title),
  ).toBeNull();
});

it.each([
  [{ address: OWN_T }, { poolId: 4, own: true }, [OWN_T, PRIVATE]],
  [{ poolId: 4, own: true }, { address: OWN_T }, [PRIVATE, OWN_T]],
  [{ poolId: 3, own: true }, { poolId: 4, own: true }, [PRIVATE, PRIVATE]],
])('shows both sides of an internal move %j -> %j', (from, to, texts) => {
  mockAccountAddresses = { publicAddress: OWN_T, privateAddress: OWN_UA };
  setZcashEndpoints(from, to);
  mockHistory.decodedTx.owner = OWN_T;
  mockHistory.decodedTx.signer = OWN_T;
  const result = render(<HistoryDetails />);
  for (const text of new Set(texts)) {
    expect(result.getAllByText(text)).toHaveLength(
      texts.filter((item) => item === text).length,
    );
  }
});

it('labels a legacy private output without exposing its pool name', () => {
  setZcashEndpoints({ poolId: 4, own: true }, { shielded: true });
  mockTxDetails = { receives: [shieldedOutput(2)] };
  const result = render(<HistoryDetails />);
  expect(
    within(result.getByTestId('history-details-to-pool')).getByText(PRIVATE),
  ).toBeTruthy();
});

it('shows our transparent change address beside the displayed t1', () => {
  const change = `t1${'H'.repeat(33)}`;
  const external = `t1${'E'.repeat(33)}`;
  mockAccountAddresses = { publicAddress: OWN_T, privateAddress: OWN_UA };
  setZcashFlow(OWN_T, external);
  mockHistory.decodedTx.owner = OWN_T;
  mockHistory.decodedTx.signer = OWN_T;
  const transfer = mockHistory.decodedTx.actions[0].assetTransfer;
  if (!transfer) throw new OneKeyLocalError('missing transfer fixture');
  transfer.sends = [{ ...transfer.sends[0], from: OWN_T, to: '', isOwn: true }];
  transfer.receives = [
    { ...transfer.sends[0], from: '', to: external, isOwn: false },
    { ...transfer.sends[0], from: '', to: change, isOwn: true },
  ];
  const result = render(<HistoryDetails />);
  expect(result.getAllByText(change)).toHaveLength(1);
  expect(result.queryByTestId('history-details-to-pool')).toBeNull();
  expect(result.getAllByText(OWN_T)).toHaveLength(1);
  expect(result.getAllByText(external)).toHaveLength(1);
});

it('replaces a legacy route amount when the decoded detail arrives', () => {
  mockHistory = history('evm--56', '2');
  mockHistory.isLocalCreated = false;
  mockHistory.decodedTx.isFinal = true;
  const transfer = mockHistory.decodedTx.actions[0].assetTransfer;
  if (!transfer) throw new OneKeyLocalError('missing asset transfer fixture');
  Object.assign(transfer.sends[0], {
    tokenIdOnNetwork: 'stock',
    isNative: false,
    symbol: 'SNDKB',
  });
  mockRefreshedHistory = {
    ...mockHistory,
    decodedTx: {
      ...mockHistory.decodedTx,
      actions: [
        {
          type: EDecodedTxActionType.ASSET_TRANSFER,
          assetTransfer: {
            ...transfer,
            sends: [
              { ...transfer.sends[0], amount: '16', balanceMultiplier: '8' },
            ],
          },
        },
      ],
    },
  };
  const result = render(<HistoryDetails />);
  const assets = within(
    result.getByTestId('history-details-what-assets-change'),
  );
  expect(assets.getByText('-16')).toBeTruthy();
  expect(assets.queryByText('-2')).toBeNull();
});

it('converts a local USD fee without a transfer currency to EUR', () => {
  mockHistory = history('xmr--0', '2');
  mockHistory.feeFiatCurrency = 'usd';
  mockHistory.decodedTx.totalFeeInNative = '0.01';
  mockHistory.decodedTx.totalFeeFiatValue = '5';
  mockCurrency = 'eur';
  const result = render(<HistoryDetails />);
  expect(result.getByText('4')).toBeTruthy();
  expect(result.queryByText('5')).toBeNull();
});

it('reopens a USD receipt in EUR with a separate cache entry and converted transfer and fee', () => {
  mockHistory = history('evm--1', '2');
  mockHistory.fiatCurrency = 'usd';
  mockHistory.decodedTx.totalFeeInNative = '0.01';
  mockHistory.decodedTx.totalFeeFiatValue = '5';
  const usd = render(<HistoryDetails />);
  expect(usd.getByText('20')).toBeTruthy();
  expect(usd.getByText('5')).toBeTruthy();
  const usdKey = mockDetailKey;
  usd.unmount();
  mockCurrency = 'eur';
  const eur = render(<HistoryDetails />);
  expect(mockDetailKey).toBeDefined();
  expect(mockDetailKey).not.toBe(usdKey);
  expect(eur.getByText('16')).toBeTruthy();
  expect(eur.getByText('4')).toBeTruthy();
  expect(eur.queryByText('20')).toBeNull();
});

it.each(['evm--1', 'evm--169'])(
  'shows a cached fee in ETH offline on %s',
  (networkId) => {
    mockHistory = history(networkId, '1');
    mockHistory.decodedTx.totalFeeInNative = '0.007';
    mockNativeSymbol = undefined;
    const result = render(<HistoryDetails />);
    expect(result.getByText('0.007').getAttribute('data-unit')).toBe('ETH');
  },
);

// OK-69449: opened from the list, which has read the native asset, the fee shows before the detail's own lookup answers.
it('shows the fee on open with the native asset the history list read', () => {
  mockHistory = history('evm--56', '1');
  mockHistory.decodedTx.totalFeeInNative = '0.007';
  mockNativeSymbol = undefined;
  setHistoryNativeSymbol('evm--56', 'BNB');
  const result = render(<HistoryDetails />);
  expect(result.getByText('0.007').getAttribute('data-unit')).toBe('BNB');
});

it('waits for the native asset on an unknown network', () => {
  mockHistory = history('evm--12345678', '1');
  mockHistory.decodedTx.totalFeeInNative = '0.007';
  mockNativeSymbol = undefined;
  const result = render(<HistoryDetails />);
  expect(result.queryByText('0.007')).toBeNull();
  mockNativeSymbol = 'ETH';
  result.rerender(<HistoryDetails />);
  expect(result.getByText('0.007').getAttribute('data-unit')).toBe('ETH');
});

// A privacy chain cannot always see the fee of a payment someone else funded.
it.each([
  ['zec--0', true],
  ['btc--0', false],
])(
  'names an unknown fee only for local-wallet history (%s)',
  (networkId, shown) => {
    mockHistory = history(networkId, '1');
    mockHistory.decodedTx.totalFeeInNative = undefined;
    mockTxDetails = {};
    const result = render(<HistoryDetails />);
    expect(!!result.queryByText(ETranslations.global_unknown)).toBe(shown);
  },
);

it.each([
  ['zec--0', true],
  ['btc--0', false],
])(
  'renders a decrypted memo only for local-wallet history (%s)',
  (networkId, shown) => {
    mockHistory = history(networkId, '1');
    mockTxDetails = { memo: 'memo text' };
    const result = render(<HistoryDetails />);
    expect(!!result.queryByTestId('history-details-memo')).toBe(shown);
  },
);

it.each([
  ['spent only legacy change', { publicAddress: OWN_T }],
  ['could not read the displayed addresses', undefined],
])(
  'shows the legacy change we spent on a deep link when the send %s',
  (_, displayed) => {
    const legacyChange = `t1${'H'.repeat(33)}`;
    const external = `t1${'E'.repeat(33)}`;
    mockAccountAddresses = displayed;
    mockDeepLink = true;
    setZcashFlow('', external);
    mockHistory.decodedTx.owner = OWN_T;
    mockHistory.decodedTx.signer = '';
    mockTxDetails = {
      sends: [
        {
          type: EOnChainHistoryTransferType.Transfer,
          from: legacyChange,
          to: '',
          address: legacyChange,
          token: '',
          key: '',
          amount: '1',
          label: '',
          isOwn: true,
        },
      ],
      receives: [
        {
          type: EOnChainHistoryTransferType.Transfer,
          from: '',
          to: external,
          address: external,
          token: '',
          key: '',
          amount: '0.9',
          label: '',
        },
      ],
    };
    const result = render(<HistoryDetails />);
    expect(result.getAllByText(legacyChange)).toHaveLength(1);
    expect(
      result.queryByText(ETranslations.privacy_history_sender_unknown__desc),
    ).toBeNull();
    // A transparent address is on chain, unlike a private one.
    expect(
      result.queryByText(ETranslations.privacy_history_local_recipient__desc),
    ).toBeNull();
    expect(result.queryByTestId('history-details-from-pool')).toBeNull();
    expect(result.getAllByText(external)).toHaveLength(1);
  },
);

// History marks a pending tx dropped once its vault verified with the chain
// that it can never land (isFinal), while the detail API keeps answering
// Pending for a hash it does not know (OK-70011).
it.each([
  [
    'Failed for a drop the vault verified',
    EOnChainHistoryTxStatus.Pending,
    true,
    ETranslations.global_failed,
  ],
  [
    'Confirming for a replaced tx nothing verified',
    EOnChainHistoryTxStatus.Pending,
    undefined,
    ETranslations.global_confirming,
  ],
  [
    'the final answer of the chain over a verified drop',
    EOnChainHistoryTxStatus.Success,
    true,
    ETranslations.global_success,
  ],
])(
  'shows %s on a chain without a local wallet',
  (_, detailStatus, isFinal, expected) => {
    mockHistory = history('evm--1', '1');
    mockHistory.decodedTx.status = EDecodedTxStatus.Dropped;
    mockHistory.decodedTx.isFinal = isFinal;
    mockTxDetails = { status: detailStatus };
    const result = render(<HistoryDetails />);
    expect(result.getByText(expected)).toBeTruthy();
  },
);
