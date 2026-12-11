/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { render, screen, waitFor } from '@testing-library/react';

import { SignatureConfirmTags } from './SignatureConfirmValues';

const mockQueryAddress = jest.fn<Promise<unknown>, [unknown]>();

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('@onekeyhq/components', () => ({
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
  XStack: ({ children }: { children?: ReactNode }) => (
    <div data-testid="tags">{children}</div>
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
  NetworkAvatar: () => null,
}));
jest.mock('@onekeyhq/kit/src/hooks/useAccountData', () => ({
  useAccountData: () => ({}),
}));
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

  it('keeps the server’s tags alone where no address is given', () => {
    render(<SignatureConfirmTags tags={[{ text: 'Scam', tone: 'risk' }]} />);
    expect(screen.getByText('Scam').getAttribute('data-badge')).toBe(
      'critical',
    );
    expect(mockQueryAddress).not.toHaveBeenCalled();
  });
});
