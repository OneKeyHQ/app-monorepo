/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { render, screen, waitFor } from '@testing-library/react';

import {
  NetworkRouteValue,
  SignatureConfirmTags,
  shortenLightningInvoice,
} from './SignatureConfirmValues';

const mockQueryAddress = jest.fn<Promise<unknown>, [unknown]>();

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('react-intl', () => ({
  ...jest.requireActual<typeof import('react-intl')>('react-intl'),
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));
jest.mock('@onekeyhq/components', () => ({
  Icon: ({ name }: { name: string }) => <i data-icon={name} />,
  Badge: ({
    badgeType,
    children,
  }: {
    badgeType?: string;
    children?: ReactNode;
  }) => <span data-badge={badgeType}>{children}</span>,
  SizableText: ({ children }: { children?: ReactNode }) => (
    <span>{children}</span>
  ),
  XStack: ({
    children,
    role,
    testID,
    'aria-label': label,
  }: {
    children?: ReactNode;
    role?: string;
    testID?: string;
    'aria-label'?: string;
  }) => (
    <div data-testid={testID ?? 'tags'} role={role} aria-label={label}>
      {children}
    </div>
  ),
  YStack: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccountProfile: {
      queryAddress: (params: unknown) => mockQueryAddress(params),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/components/NetworkAvatar', () => ({
  NetworkAvatar: ({ networkId }: { networkId: string }) => (
    <i data-network={networkId} />
  ),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAccountData', () => {
  const networks: Partial<Record<string, { name: string }>> = {
    'evm--56': { name: 'BNB Chain' },
    'evm--1': { name: 'Ethereum' },
  };
  return {
    useAccountData: ({ networkId }: { networkId?: string }) => ({
      network: networkId ? networks[networkId] : undefined,
    }),
  };
});
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    usePromiseResult: <T,>(run: () => Promise<T>, deps: unknown[]) => {
      const [result, setResult] = React.useState<T>();
      React.useEffect(() => {
        let isCurrent = true;
        void run().then((value) => {
          if (isCurrent) setResult(value);
        });
        return () => {
          isCurrent = false;
        };
        // oxlint-disable-next-line react-hooks/exhaustive-deps -- The caller's own dependencies.
      }, deps);
      return { result };
    },
  };
});
jest.mock('../ConfirmSheet/ConfirmModalSize', () => ({
  useIsConfirmWide: () => false,
  useConfirmValueSize: () => '$bodyLg',
}));
jest.mock('./SignatureConfirmRow', () => ({
  SignatureConfirmValueText: ({ children }: { children?: ReactNode }) => (
    <span>{children}</span>
  ),
  useSignatureConfirmValueAlign: () => ({ items: 'flex-end', text: 'right' }),
}));

const local = {
  accountId: 'hd-1--0',
  networkId: 'evm--1',
  address: '0xCD824b5C22F7501c645aa5abb5424576Dc568619',
};

describe('SignatureConfirmTags', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockQueryAddress.mockResolvedValue({});
  });

  it('names an address from the address book and the wallet’s own accounts, ahead of the server’s tags', async () => {
    mockQueryAddress.mockResolvedValue({
      walletAccountName: 'Wallet 1 / Account #2',
      addressBookName: 'Exchange deposit',
    });
    render(
      <SignatureConfirmTags
        tags={[{ text: 'Initial transfer', tone: 'neutral' }]}
        local={local}
      />,
    );
    await waitFor(() =>
      expect(screen.getByText('Exchange deposit')).toBeTruthy(),
    );
    expect(
      Array.from(
        screen.getByTestId('tags').children,
        (node) => node.textContent,
      ),
    ).toEqual([
      'Wallet 1 / Account #2',
      'Exchange deposit',
      'Initial transfer',
    ]);
    // Read on the device only: no address check goes to the server for it.
    expect(mockQueryAddress).toHaveBeenCalledWith({
      ...local,
      enableAddressBook: true,
      enableWalletName: true,
      skipValidateAddress: true,
    });
  });

  it('shows nothing for an address nobody has named', async () => {
    const { container } = render(
      <SignatureConfirmTags tags={[]} local={local} />,
    );
    await waitFor(() => expect(mockQueryAddress).toHaveBeenCalledTimes(1));
    expect(container.textContent).toBe('');
    expect(screen.queryByTestId('tags')).toBeNull();
  });

  it.each([
    ['on another network', { networkId: 'evm--56' }],
    ['for another account', { accountId: 'hd-1--1' }],
  ])(
    'drops a name read %s while the same address is read again',
    async (_name, next) => {
      mockQueryAddress.mockResolvedValueOnce({
        addressBookName: 'Exchange deposit',
      });
      const { rerender } = render(
        <SignatureConfirmTags tags={[]} local={local} />,
      );
      await waitFor(() =>
        expect(screen.getByText('Exchange deposit')).toBeTruthy(),
      );
      // The same address text again: its own read hasn't come back yet.
      mockQueryAddress.mockReturnValueOnce(new Promise(() => {}));
      rerender(
        <SignatureConfirmTags tags={[]} local={{ ...local, ...next }} />,
      );
      expect(screen.queryByText('Exchange deposit')).toBeNull();
    },
  );

  it('keeps the server’s tags alone where no address is given', () => {
    render(<SignatureConfirmTags tags={[{ text: 'Scam', tone: 'risk' }]} />);
    expect(screen.getByText('Scam').getAttribute('data-badge')).toBe(
      'critical',
    );
    expect(mockQueryAddress).not.toHaveBeenCalled();
  });
});

describe('NetworkRouteValue', () => {
  it('draws a bridge as the mark it is signed on, an arrow, and the mark it is received on, and names both to a screen reader', () => {
    render(<NetworkRouteValue fromNetworkId="evm--56" toNetworkId="evm--1" />);
    const route = screen.getByTestId('signature-confirm-network-route');
    expect(
      Array.from(
        route.children,
        (node) =>
          node.getAttribute('data-network') ?? node.getAttribute('data-icon'),
      ),
    ).toEqual(['evm--56', 'ArrowRightOutline', 'evm--1']);
    // The marks alone say nothing to a screen reader: the names do.
    expect(route.textContent).toBe('');
    expect(route.getAttribute('aria-label')).toBe(
      'global.from BNB Chain, global.to Ethereum',
    );
  });
});

describe('shortenLightningInvoice', () => {
  // oxlint-disable-next-line @cspell/spellchecker
  const invoice = `lnbc10n1${'q'.repeat(268)}kvxh`;

  it('shows an invoice by its two ends, the whole of it left to be copied', () => {
    const shown = shortenLightningInvoice({
      address: invoice,
      networkId: 'lightning--0',
    });
    expect(shown).toBe(`${invoice.slice(0, 44)}...${invoice.slice(-33)}`);
    expect(
      shortenLightningInvoice({ address: invoice, networkId: 'tlightning--0' }),
    ).toBe(shown);
  });

  it('leaves what already fits a row as it is: a Lightning address, or an address on another network', () => {
    expect(
      shortenLightningInvoice({
        address: 'alice@example.com',
        networkId: 'lightning--0',
      }),
    ).toBeUndefined();
    // No shorter than its two ends and the mark between them.
    expect(
      shortenLightningInvoice({
        address: invoice.slice(0, 80),
        networkId: 'lightning--0',
      }),
    ).toBeUndefined();
    expect(
      shortenLightningInvoice({ address: invoice, networkId: 'btc--0' }),
    ).toBeUndefined();
  });

  it('never takes a Lightning address for an invoice, however long it runs', () => {
    const longAddress = `${'a'.repeat(70)}@pay.example-wallet.com`;
    expect(longAddress.length).toBeGreaterThan(80);
    expect(
      shortenLightningInvoice({
        address: longAddress,
        networkId: 'lightning--0',
      }),
    ).toBeUndefined();
  });
});
