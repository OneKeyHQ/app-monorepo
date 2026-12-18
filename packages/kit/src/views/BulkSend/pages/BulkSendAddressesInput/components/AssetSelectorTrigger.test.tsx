/** @jest-environment jsdom */
/* eslint-disable import/first */

import type { ReactNode } from 'react';
import { useContext, useMemo } from 'react';

import { act, render } from '@testing-library/react';

import { EChainSelectorPages } from '@onekeyhq/shared/src/routes';
import { EBulkSendMode } from '@onekeyhq/shared/types/bulkSend';

type IChainSelectorParams = {
  onSelect: (network: { id: string }) => Promise<void>;
};
type ITokenSelectorParams = {
  accountId: string;
  indexedAccountId: string;
  networkId: string;
};

const mockPush = jest.fn();
const mockPopStack = jest.fn();
const mockOpenChainSelector = jest.fn();
const mockListItemProps: { onPress?: () => void } = {};
const mockLocalValidateAddress = jest.fn();
const mockGetAccountNameFromAddress = jest.fn();
const mockGetNetworkAccounts = jest.fn();

jest.mock('@onekeyhq/components', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const box = ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children);
  const empty = () => null;
  return {
    Button: empty,
    SizableText: empty,
    Skeleton: Object.assign(empty, { BodyLg: empty, BodyMd: empty }),
    YStack: box,
    useMedia: () => ({ gtMd: true, md: false }),
  };
});
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceValidator: {
      localValidateAddress: (params: unknown) =>
        mockLocalValidateAddress(params) as unknown,
    },
    serviceAccount: {
      getAccountNameFromAddress: (params: unknown) =>
        mockGetAccountNameFromAddress(params) as unknown,
      getNetworkAccountsInSameIndexedAccountId: (params: unknown) =>
        mockGetNetworkAccounts(params) as unknown,
    },
    serviceNetwork: {
      getVaultSettings: async () => ({ isSingleToken: false }),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/components/ListItem', () => ({
  ListItem: (props: { onPress?: () => void }) => {
    mockListItemProps.onPress = props.onPress;
    return null;
  },
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({
  Token: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/Token/tokenSize', () => ({
  TOKEN_SIZE_MAP: { lg: { tokenImageSize: 40 } },
}));
jest.mock('@onekeyhq/kit/src/hooks/useAccountData', () => ({
  useAccountData: () => ({ network: undefined }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ push: mockPush, popStack: mockPopStack }),
}));
// The network list and the multi-token flag only shape the pickers; their
// initial values are enough to reach the network callback.
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: (
    _method: unknown,
    _deps: unknown,
    options?: { initResult?: unknown },
  ) => ({ result: options?.initResult }),
}));
jest.mock(
  '@onekeyhq/kit/src/views/ChainSelector/hooks/useChainSelector',
  () => ({
    __esModule: true,
    default: () => mockOpenChainSelector,
  }),
);
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

import AssetSelectorTrigger from './AssetSelectorTrigger';
import {
  BulkSendAddressesInputContext,
  type IBulkSendAddressesInputContext,
} from './Context';

const SENDER_ADDRESS = '0x5618207d27D78F09f61A5D92190d58c453feB4b7';
const EVM_PATH = "m/44'/60'/0'/0/0";

// Two hardware wallets restored from the same recovery phrase own the same
// address; the address index lists the one added first ahead of the other.
const EARLIER_WALLET_ID = 'hw-earlier';
const SENDER_WALLET_ID = 'hw-sender';
const HOME_WALLET_ID = 'hd-1';
const QR_WALLET_ID = 'qr-sender';

const getWalletType = (walletId: string) => {
  if (walletId.startsWith('hw-')) return 'hw';
  return walletId.startsWith('qr-') ? 'qr' : 'hd';
};

const addressOwner = (walletId: string) => ({
  walletName: walletId,
  accountName: 'Account #1',
  accountId: `${walletId}--0`,
  walletId,
  walletType: getWalletType(walletId),
});

const buildNetworkAccountId = (indexedAccountId: string, networkId: string) =>
  `${indexedAccountId}@${networkId}`;

function Harness({
  overrides,
  homeWalletId,
}: {
  overrides: Partial<IBulkSendAddressesInputContext>;
  homeWalletId: string;
}) {
  // Outside a provider this reads the context's default value.
  const defaults = useContext(BulkSendAddressesInputContext);
  const value = useMemo(
    () => ({ ...defaults, ...overrides }),
    [defaults, overrides],
  );
  return (
    <BulkSendAddressesInputContext.Provider value={value}>
      <AssetSelectorTrigger
        getSenderAddresses={() => SENDER_ADDRESS}
        activeAccountId={`${homeWalletId}--${EVM_PATH}`}
        activeIndexedAccountId={`${homeWalletId}--0`}
      />
    </BulkSendAddressesInputContext.Provider>
  );
}

// Opens the asset picker, chooses a network and returns the account the
// token list (and, once a token is picked, the page) is opened with.
async function pickNetwork({
  senderWalletId,
  homeWalletId = senderWalletId,
  networkId,
  bulkSendMode = EBulkSendMode.OneToMany,
}: {
  senderWalletId: string;
  homeWalletId?: string;
  networkId: string;
  bulkSendMode?: EBulkSendMode;
}) {
  render(
    <Harness
      homeWalletId={homeWalletId}
      overrides={{
        bulkSendMode,
        currentWalletId: senderWalletId,
        selectedAccountId: `${senderWalletId}--${EVM_PATH}`,
        selectedIndexedAccountId: `${senderWalletId}--0`,
        selectedNetworkId: 'evm--1',
      }}
    />,
  );
  act(() => {
    mockListItemProps.onPress?.();
  });
  expect(mockOpenChainSelector).toHaveBeenCalledTimes(1);
  const { onSelect } = (
    mockOpenChainSelector.mock.calls as [IChainSelectorParams][]
  )[0][0];
  await act(async () => {
    await onSelect({ id: networkId });
  });
  expect(mockPush).toHaveBeenCalledTimes(1);
  const [page, params] = (
    mockPush.mock.calls as [EChainSelectorPages, ITokenSelectorParams][]
  )[0];
  expect(page).toBe(EChainSelectorPages.TokenSelector);
  return {
    accountId: params.accountId,
    indexedAccountId: params.indexedAccountId,
  };
}

describe('AssetSelectorTrigger network pick', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockListItemProps.onPress = undefined;
    mockLocalValidateAddress.mockResolvedValue({ isValid: true });
    mockGetAccountNameFromAddress.mockResolvedValue([
      addressOwner(EARLIER_WALLET_ID),
      addressOwner(SENDER_WALLET_ID),
    ]);
    mockGetNetworkAccounts.mockImplementation(
      async ({
        indexedAccountId,
        networkIds,
      }: {
        indexedAccountId: string;
        networkIds: string[];
      }) => [
        {
          account: {
            id: buildNetworkAccountId(indexedAccountId, networkIds[0]),
          },
        },
      ],
    );
  });

  it('keeps the one-to-many sender wallet when an earlier wallet owns the same address', async () => {
    const account = await pickNetwork({
      senderWalletId: SENDER_WALLET_ID,
      networkId: 'evm--56',
    });

    expect(account).toEqual({
      accountId: buildNetworkAccountId(`${SENDER_WALLET_ID}--0`, 'evm--56'),
      indexedAccountId: `${SENDER_WALLET_ID}--0`,
    });
  });

  it('keeps a one-to-many QR sender wallet when a software wallet owns the same address', async () => {
    mockGetAccountNameFromAddress.mockResolvedValue([
      addressOwner(QR_WALLET_ID),
      addressOwner(HOME_WALLET_ID),
    ]);

    const account = await pickNetwork({
      senderWalletId: QR_WALLET_ID,
      networkId: 'evm--56',
    });

    expect(account).toEqual({
      accountId: buildNetworkAccountId(`${QR_WALLET_ID}--0`, 'evm--56'),
      indexedAccountId: `${QR_WALLET_ID}--0`,
    });
  });

  it('still skips QR owners in multi-sender modes', async () => {
    mockGetAccountNameFromAddress.mockResolvedValue([
      addressOwner(QR_WALLET_ID),
      addressOwner(HOME_WALLET_ID),
    ]);

    const account = await pickNetwork({
      senderWalletId: QR_WALLET_ID,
      networkId: 'evm--56',
      bulkSendMode: EBulkSendMode.ManyToOne,
    });

    expect(account).toEqual({
      accountId: buildNetworkAccountId(`${HOME_WALLET_ID}--0`, 'evm--56'),
      indexedAccountId: `${HOME_WALLET_ID}--0`,
    });
  });

  it('uses the first owner when the sender wallet does not own the address', async () => {
    const account = await pickNetwork({
      senderWalletId: HOME_WALLET_ID,
      networkId: 'evm--56',
    });

    expect(account).toEqual({
      accountId: buildNetworkAccountId(`${EARLIER_WALLET_ID}--0`, 'evm--56'),
      indexedAccountId: `${EARLIER_WALLET_ID}--0`,
    });
  });

  it('keeps the one-to-many sender over the home account when its address is not valid on the network', async () => {
    mockLocalValidateAddress.mockResolvedValue({ isValid: false });

    const account = await pickNetwork({
      senderWalletId: SENDER_WALLET_ID,
      homeWalletId: HOME_WALLET_ID,
      networkId: 'tron--0x2b6653dc',
    });

    expect(account).toEqual({
      accountId: buildNetworkAccountId(
        `${SENDER_WALLET_ID}--0`,
        'tron--0x2b6653dc',
      ),
      indexedAccountId: `${SENDER_WALLET_ID}--0`,
    });
  });

  it('still starts from the home account in multi-sender modes', async () => {
    mockLocalValidateAddress.mockResolvedValue({ isValid: false });

    const account = await pickNetwork({
      senderWalletId: SENDER_WALLET_ID,
      homeWalletId: HOME_WALLET_ID,
      networkId: 'tron--0x2b6653dc',
      bulkSendMode: EBulkSendMode.ManyToOne,
    });

    expect(account).toEqual({
      accountId: buildNetworkAccountId(
        `${HOME_WALLET_ID}--0`,
        'tron--0x2b6653dc',
      ),
      indexedAccountId: `${HOME_WALLET_ID}--0`,
    });
  });
});
