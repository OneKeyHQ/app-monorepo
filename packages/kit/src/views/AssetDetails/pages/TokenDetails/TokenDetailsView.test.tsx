import { useMemo, useState } from 'react';

import { act, render } from '@testing-library/react-native';

import {
  TokenDetailsContext,
  useTokenDetailsContext,
} from './TokenDetailsContext';
import TokenDetailsView from './TokenDetailsView';

import type { IProps } from '.';

const mockCreateDone: Record<string, (params: object) => void> = {};
const mockPager = jest.fn<null, [unknown]>(() => null);
const mockHistory = jest.fn<null, [unknown]>(() => null);
jest.mock('./TokenDetailsPager', () => ({
  TokenDetailsPager: (props: unknown) => mockPager(props),
}));
jest.mock('./TokenDetailsHistory', () => ({
  __esModule: true,
  default: (props: unknown) => mockHistory(props),
}));
jest.mock('./TokenDetailsHeader', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('@onekeyhq/components', () => ({
  Empty: ({ button }: { button: unknown }) => button,
}));
jest.mock(
  '@onekeyhq/kit/src/components/AccountSelector/AccountSelectorCreateAddressButton',
  () => ({
    AccountSelectorCreateAddressButton: (button: {
      account: { deriveType: string };
      onCreateDone: (params: object) => void;
    }) => {
      mockCreateDone[button.account.deriveType] = button.onCreateDone;
      return null;
    },
  }),
);
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
const props = {
  networkId: 'starknet--mainnet',
  tokenInfo: { address: '0x1', symbol: 'STRK' },
  deriveType: 'default',
  deriveInfo: {},
} as IProps;

beforeEach(() => jest.clearAllMocks());

it.each(['watching', 'external'])(
  'opens %s accounts on public history without a private tab',
  (walletId) => {
    render(
      <TokenDetailsView
        {...props}
        walletId={walletId}
        accountId={`${walletId}--starknet--0x1`}
      />,
    );
    expect(mockPager).not.toHaveBeenCalled();
    expect(mockHistory).toHaveBeenCalledWith(
      expect.objectContaining({ starknetPrivacyMode: 'public' }),
    );
  },
);

it.each(['hd-1', 'imported', 'hw-1'])(
  'keeps both tabs for %s accounts',
  (walletId) => {
    render(
      <TokenDetailsView
        {...props}
        walletId={walletId}
        accountId={`${walletId}--starknet--0x1`}
      />,
    );
    expect(mockPager).toHaveBeenCalledWith(
      expect.objectContaining({
        pages: [
          expect.objectContaining({ key: 'public' }),
          expect.objectContaining({ key: 'private' }),
        ],
      }),
    );
  },
);

it('uses ordinary history outside Starknet', () => {
  render(
    <TokenDetailsView
      {...props}
      networkId="aptos--1"
      walletId="watching"
      accountId="watching--aptos--0x1"
    />,
  );
  expect(mockPager).not.toHaveBeenCalled();
  expect(mockHistory).toHaveBeenCalledWith(
    expect.not.objectContaining({ starknetPrivacyMode: expect.anything() }),
  );
});

it('keeps an address created in one address-type tab out of the others', async () => {
  let tokenAccountMap: Record<string, string> = {};
  const Tabs = () => {
    const context = useTokenDetailsContext();
    const [map, setTokenAccountMap] = useState<Record<string, string>>({});
    tokenAccountMap = map;
    const value = useMemo(
      () => ({ ...context, tokenAccountMap: map, setTokenAccountMap }),
      [context, map],
    );
    return (
      <TokenDetailsContext.Provider value={value}>
        {(['BIP84', 'BIP44'] as const).map((deriveType) => (
          <TokenDetailsView
            key={deriveType}
            {...props}
            networkId="ltc--0"
            walletId="hd-1"
            deriveType={deriveType}
            accountId=""
          />
        ))}
      </TokenDetailsContext.Provider>
    );
  };
  render(<Tabs />);
  expect(mockHistory).not.toHaveBeenCalled();

  await act(async () => {
    mockCreateDone.BIP84({ accounts: [{ id: 'native-segwit' }] });
  });
  expect(tokenAccountMap).toEqual({ 'ltc--0_0x1': 'native-segwit' });
  expect(mockHistory).toHaveBeenCalledWith(
    expect.objectContaining({
      deriveType: 'BIP84',
      accountId: 'native-segwit',
    }),
  );
  expect(mockHistory).not.toHaveBeenCalledWith(
    expect.objectContaining({ deriveType: 'BIP44' }),
  );
});
