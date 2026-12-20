/** @jest-environment jsdom */

import type { ComponentType, ReactNode } from 'react';

import { render, screen, within } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  buildLocalWalletHistoryAddressGate,
  gateLocalWalletHistoryDetail,
  gateLocalWalletHistoryTx,
} from '@onekeyhq/shared/src/utils/privacyChainHistoryAddressGate';
import type { IAddressInfo } from '@onekeyhq/shared/types/address';
import {
  EOnChainHistoryTransferType,
  type IAccountHistoryTx,
  type IOnChainHistoryTx,
  type IOnChainHistoryTxTransfer,
} from '@onekeyhq/shared/types/history';
import {
  EDecodedTxActionType,
  EDecodedTxStatus,
} from '@onekeyhq/shared/types/tx';

import HistoryDetails from './HistoryDetails';

// The new history detail on a privacy chain: the same sides as today's page names them, split the way every chain's
// are, the other side among the rows and the wallet's own under Show more. A pool goes by its kind (Private, Public).

let mockHistory: IAccountHistoryTx;
let mockTxDetails: Partial<IOnChainHistoryTx> | undefined;
let mockAccountAddresses:
  | { publicAddress?: string; privateAddress?: string }
  | undefined;
// The window is a desktop's, where the page lays out across the desktop modal.
let mockIsWide = false;
// A chain the wallet doesn't scan itself, as most are.
let mockIsPlainChain = false;
// What the server calls the addresses in the transaction.
let mockAddressMap: Record<string, IAddressInfo> | undefined;

function mockGate() {
  return buildLocalWalletHistoryAddressGate({
    localWallet: {
      pools: [{ id: 0, kind: 'public' }],
      publicAddressPattern: '^t[13][1-9A-HJ-NP-Za-km-z]{33}$',
      addressForms: { publicLabel: 'transparent' },
    },
    addresses: mockAccountAddresses,
  });
}

beforeEach(() => {
  mockTxDetails = undefined;
  mockAccountAddresses = undefined;
  mockIsWide = false;
  mockIsPlainChain = false;
  mockAddressMap = undefined;
});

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
// The rows draw hairlines, which this environment's react-native leaves out.
jest.mock('react-native', () => ({
  ...jest.requireActual<Record<string, unknown>>('react-native'),
  StyleSheet: { hairlineWidth: 1 },
}));
jest.mock('@react-navigation/core', () => ({
  useRoute: () => ({
    params: {
      accountId: 'synthetic-account',
      networkId: mockHistory.decodedTx.networkId,
      historyTx: gateLocalWalletHistoryTx(mockGate(), mockHistory),
    },
  }),
}));
jest.mock('@onekeyhq/components', () => {
  const container = ({
    children,
    testID,
    role,
    color,
  }: {
    children?: ReactNode;
    testID?: string;
    role?: string;
    color?: string;
  }) => (
    <div data-testid={testID} role={role} data-color={color}>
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
    useMedia: () => ({ gtMd: mockIsWide }),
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
  default: ({ children }: { children?: ReactNode }) => (
    <span data-testid="formatted-number">{children}</span>
  ),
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
  openExplorerAddressUrl: jest.fn(),
  openTransactionDetailsUrl: jest.fn(),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAccountData', () => ({
  useAccountData: () => ({
    account: { address: 'own' },
    network: { id: 'zec--0', impl: 'zec', symbol: 'ZEC', name: 'Zcash' },
    vaultSettings: mockIsPlainChain
      ? {}
      : {
          isUtxo: true,
          hideTxUtxoListWhenPending: true,
          localWallet: {
            publicAddressPattern: '^t[13][1-9A-HJ-NP-Za-km-z]{33}$',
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
  usePromiseResult: (_request: unknown, deps: unknown[]) => ({
    result:
      deps.length === 2
        ? { networkId: mockHistory.decodedTx.networkId, symbol: 'ZEC' }
        : {
            txDetails: mockTxDetails
              ? gateLocalWalletHistoryDetail(
                  mockGate(),
                  mockTxDetails as IOnChainHistoryTx,
                )
              : undefined,
            decodedOnChainTx: undefined,
            addressMap: mockAddressMap,
          },
    isLoading: false,
  }),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  getDevSettingsNewConfirmLayout: (devSettings: {
    enabled?: boolean;
    settings?: { legacyConfirmLayout?: boolean };
  }) => !(devSettings.enabled && devSettings.settings?.legacyConfirmLayout),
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
  getHistoryTxDetailInfo: () => ({}),
  hasIndexedTokenTransfers: () => false,
  buildAddressMapInfoKey: (key: { networkId: string; address: string }) =>
    `${key.networkId}_${key.address}`,
}));
jest.mock('../../utils', () => ({ getHistoryTxMeta: () => undefined }));
jest.mock('./components/TxKYTRiskCheck', () => ({
  TxKYTRiskCheck: () => null,
}));

const OWN_UA = `u1${'q'.repeat(90)}`;
const OWN_T = `t1${'A'.repeat(33)}`;
const DIVERSIFIED = `u1${'d'.repeat(90)}`;

type IEndpointFixture = {
  address?: string;
  poolId?: number;
  shielded?: boolean;
  own?: boolean;
};

function setZcashEndpoints(from: IEndpointFixture, to: IEndpointFixture) {
  const fromAddress = from.address ?? '';
  const toAddress = to.address ?? '';
  const marker = (side: IEndpointFixture) =>
    side.shielded || side.poolId !== undefined || side.own
      ? { poolId: side.poolId, ...(side.own ? { isOwn: true } : {}) }
      : undefined;
  mockHistory = {
    id: 'synthetic-history',
    decodedTx: {
      txid: 'synthetic-tx',
      owner: 'own',
      signer: 'own',
      nonce: 0,
      status: EDecodedTxStatus.Confirmed,
      networkId: 'zec--0',
      accountId: 'synthetic-account',
      extraInfo: null,
      nativeAmount: '1',
      actions: [
        {
          type: EDecodedTxActionType.ASSET_TRANSFER,
          assetTransfer: {
            from: fromAddress,
            to: toAddress,
            shieldedFrom: marker(from),
            shieldedTo: marker(to),
            receives: [],
            sends: [
              {
                from: fromAddress,
                to: toAddress,
                amount: '1',
                tokenIdOnNetwork: '',
                icon: '',
                name: 'Zcash',
                symbol: 'ZEC',
                isNative: true,
                isNFT: false,
                price: '10',
                shieldedFrom: marker(from),
                shieldedTo: marker(to),
              },
            ],
          },
        },
      ],
    },
  };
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
  return {
    type: EOnChainHistoryTransferType.Shielded,
    from: '',
    to: '',
    address: '',
    amount: '1',
    token: '',
    key: '',
    label: '',
    isOwn: false,
    poolId,
    ...overrides,
  };
}

// The rows outside Show more, and the rows folded under it.
function sides(result: ReturnType<typeof render>) {
  const more = result.getByTestId('history-details-more');
  const inMain = (testID: string) => {
    const node = result.getByTestId(testID);
    expect(more.contains(node)).toBe(false);
    return within(node);
  };
  const inMore = (testID: string) => within(within(more).getByTestId(testID));
  return { more, inMain, inMore };
}

it('keeps the recipient among the rows and our sending pool under Show more', () => {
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
  const { inMain, inMore } = sides(result);
  const to = inMain('history-details-to-recipient');
  expect(to.getByRole('button').textContent).toContain(recipient);
  expect(
    to.getByText(ETranslations.privacy_history_local_recipient__desc),
  ).toBeTruthy();
  const from = inMore('history-details-from-pool');
  expect(
    from.getByText(ETranslations.private_send_private_option),
  ).toBeTruthy();
  expect(from.queryByRole('button')).toBeNull();
  expect(result.container.textContent).not.toContain(OWN_UA);
});

it('writes a dash for an amount not read yet, on the new page as today’s page does', () => {
  mockAccountAddresses = { publicAddress: OWN_T, privateAddress: OWN_UA };
  const recipient = `u1${'z'.repeat(90)}`;
  setZcashEndpoints({ poolId: 4, own: true }, { address: recipient });
  const transfer = mockHistory.decodedTx.actions[0].assetTransfer;
  if (!transfer) throw new OneKeyLocalError('missing transfer fixture');
  transfer.sends[0].amount = '';
  mockTxDetails = {
    sends: [shieldedOutput(4, { isOwn: true })],
    receives: [shieldedOutput(4, { address: recipient, to: recipient })],
  };
  const result = render(<HistoryDetails />);
  expect(result.getByTestId('history-details-more')).toBeTruthy();
  expect(result.getByText('— ZEC')).toBeTruthy();
  expect(result.container.textContent).not.toContain('NaN');
});

it('keeps a hidden sender among the rows and our receiving pool under Show more', () => {
  receiveRow({ shielded: true }, { poolId: 4, own: true });
  mockTxDetails = { receives: [shieldedOutput(4, { isOwn: true })] };
  const result = render(<HistoryDetails />);
  const { inMain, inMore } = sides(result);
  const from = inMain('history-details-from-pool');
  expect(
    from.getByText(ETranslations.private_send_private_option),
  ).toBeTruthy();
  expect(
    from.getByText(ETranslations.privacy_history_sender_unknown__desc),
  ).toBeTruthy();
  expect(
    result.getAllByText(ETranslations.privacy_history_sender_unknown__desc),
  ).toHaveLength(1);
  expect(
    inMore('history-details-to-pool').getByText(
      ETranslations.private_send_private_option,
    ),
  ).toBeTruthy();
});

it('never shows a self-payment or change address that is not the displayed u1', () => {
  mockAccountAddresses = { publicAddress: OWN_T, privateAddress: OWN_UA };
  const change = `u1${'c'.repeat(90)}`;
  setZcashEndpoints({ poolId: 4, own: true }, { address: DIVERSIFIED });
  mockTxDetails = {
    sends: [shieldedOutput(4, { isOwn: true })],
    receives: [
      shieldedOutput(4, { isOwn: true, address: DIVERSIFIED, to: DIVERSIFIED }),
      shieldedOutput(4, {
        isOwn: true,
        isChange: true,
        address: change,
        to: change,
      }),
    ],
  };
  const result = render(<HistoryDetails />);
  const text = result.container.textContent ?? '';
  expect(text).not.toContain(DIVERSIFIED);
  expect(text).not.toContain(change);
  expect(text).not.toContain(OWN_UA);
  const { inMain, inMore } = sides(result);
  expect(inMain('history-details-to-pool').queryByRole('button')).toBeNull();
  expect(inMore('history-details-from-pool').queryByRole('button')).toBeNull();
});

it('shows our displayed receiving address under Show more, with its pool and a menu', () => {
  mockAccountAddresses = { publicAddress: OWN_T, privateAddress: OWN_UA };
  receiveRow({ poolId: 4 }, { poolId: 4, own: true });
  mockTxDetails = {
    receives: [shieldedOutput(4, { isOwn: true, address: OWN_UA, to: OWN_UA })],
  };
  const result = render(<HistoryDetails />);
  const { inMain, inMore } = sides(result);
  expect(
    inMain('history-details-from-pool').getByText(
      ETranslations.private_send_private_option,
    ),
  ).toBeTruthy();
  const to = inMore('history-details-to-own');
  expect(to.getByRole('button').textContent).toContain(OWN_UA);
  expect(to.getByText(ETranslations.private_send_private_option)).toBeTruthy();
});

it('keeps a shielding move to our own pool among the rows, from our transparent address', () => {
  mockAccountAddresses = { publicAddress: OWN_T, privateAddress: OWN_UA };
  setZcashEndpoints({ address: OWN_T }, { poolId: 4, own: true });
  mockHistory.decodedTx.owner = OWN_T;
  mockHistory.decodedTx.signer = OWN_T;
  const result = render(<HistoryDetails />);
  const { inMain, more } = sides(result);
  expect(
    inMain('history-details-to-pool').getByText(
      ETranslations.private_send_private_option,
    ),
  ).toBeTruthy();
  expect(more.textContent).toContain(OWN_T);
  expect(result.container.textContent?.split(OWN_T)).toHaveLength(2);
});

it('writes an unknown sender among the rows when nothing names it', () => {
  receiveRow({}, { poolId: 4, own: true });
  const transfer = mockHistory.decodedTx.actions[0].assetTransfer;
  if (!transfer) throw new OneKeyLocalError('missing transfer fixture');
  transfer.from = '';
  transfer.receives[0].from = '';
  const result = render(<HistoryDetails />);
  const { inMain } = sides(result);
  expect(
    inMain('history-details-from-unknown').getByText(
      ETranslations.global_unknown,
    ),
  ).toBeTruthy();
  expect(
    result.getAllByText(ETranslations.privacy_history_sender_unknown__desc),
  ).toHaveLength(1);
});

it('shows the decrypted memo on the new page', () => {
  setZcashEndpoints({ poolId: 4, own: true }, { shielded: true });
  mockTxDetails = { memo: 'memo text' };
  const result = render(<HistoryDetails />);
  expect(result.getByTestId('history-details-memo').textContent).toBe(
    'memo text',
  );
});

it('shows our sending pool under its own line in the desktop modal, with nothing folded', () => {
  mockIsWide = true;
  mockAccountAddresses = { publicAddress: OWN_T, privateAddress: OWN_UA };
  const recipient = `u1${'z'.repeat(90)}`;
  setZcashEndpoints({ poolId: 4, own: true }, { address: recipient });
  mockTxDetails = {
    sends: [shieldedOutput(4, { isOwn: true })],
    receives: [shieldedOutput(4, { address: recipient, to: recipient })],
  };
  const result = render(<HistoryDetails />);
  const { inMain, inMore } = sides(result);
  expect(inMain('history-details-to-recipient')).toBeTruthy();
  expect(
    inMore('history-details-from-pool').getByText(
      ETranslations.private_send_private_option,
    ),
  ).toBeTruthy();
  expect(result.queryByText(ETranslations.global_show_more)).toBeNull();
});

// Green ends beside a red or amber badge would read as cleared. A swap across networks receives on another one, whose
// name for the address is the one the row shows.
it('keeps the ends of an address plain under a warning badge of its own network', () => {
  mockIsPlainChain = true;
  const paid = `0xPAID${'a'.repeat(30)}1PAID1`;
  const contract = `0xSWAP${'b'.repeat(30)}2SWAP2`;
  const received = `0xRECV${'c'.repeat(30)}3RECV3`;
  setZcashEndpoints({ address: paid }, { address: contract });
  Object.assign(mockHistory.decodedTx.actions[0].assetTransfer ?? {}, {
    isInternalSwap: true,
    swapReceivedAddress: received,
    swapReceivedNetworkId: 'evm--56',
  });
  const badge = (type: IAddressInfo['type']): IAddressInfo => ({
    label: 'Label',
    type,
  });
  const endsOf = (address: string) =>
    within(
      screen
        .getAllByRole('button')
        .find((node) => node.textContent?.includes(address)) as HTMLElement,
    )
      .getAllByText((_, node) => Boolean(node?.getAttribute('data-color')))
      .map((node) => node.getAttribute('data-color'))
      .filter((color) => color !== '$textSubdued');

  mockAddressMap = {
    [`zec--0_${paid}`]: badge('default'),
    [`zec--0_${contract}`]: badge('warning'),
    [`evm--56_${received}`]: badge('critical'),
  };
  const { unmount } = render(<HistoryDetails />);
  expect(new Set(endsOf(paid))).toEqual(new Set(['$textInteractive']));
  expect(new Set(endsOf(contract))).toEqual(new Set(['$text']));
  expect(new Set(endsOf(received))).toEqual(new Set(['$text']));
  unmount();

  // The same address on the network it was paid on is another one.
  mockAddressMap = { [`zec--0_${received}`]: badge('critical') };
  render(<HistoryDetails />);
  expect(new Set(endsOf(received))).toEqual(new Set(['$textInteractive']));
});
