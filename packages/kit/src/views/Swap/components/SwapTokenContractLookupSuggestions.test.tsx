/** @jest-environment jsdom */
import type { PropsWithChildren, ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';

import { SwapTokenContractLookupSuggestions } from './SwapTokenContractLookupSuggestions';

/*
yarn jest packages/kit/src/views/Swap/components/SwapTokenContractLookupSuggestions.test.tsx
*/

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => ({
  SizableText: ({ children }: PropsWithChildren) => (
    <span data-testid="caption">{children}</span>
  ),
  Spinner: () => <span data-testid="spinner" />,
  YStack: ({ children, testID }: PropsWithChildren<{ testID?: string }>) => (
    <div data-testid={testID}>{children}</div>
  ),
}));
jest.mock('@onekeyhq/kit/src/components/TokenListItem', () => ({
  TokenListItem: ({
    testID,
    tokenImageSrc,
    tokenSymbol,
    tokenName,
    moreComponent,
    onPress,
  }: {
    testID?: string;
    tokenImageSrc?: string;
    tokenSymbol?: string;
    tokenName?: string;
    moreComponent?: ReactNode;
    onPress?: () => void;
  }) => (
    <button type="button" data-testid={testID} onClick={onPress}>
      <img alt="" src={tokenImageSrc} />
      <span data-testid="title">{tokenSymbol}</span>
      <span data-testid="subtitle">{tokenName}</span>
      {moreComponent}
    </button>
  ),
}));

// secp256k1 private key 1: as text it has the form of a token contract.
const contract = `0x${'0'.repeat(63)}1`;
const aptos = {
  networkId: 'aptos--1',
  name: 'Aptos',
  logoURI: 'aptos-logo',
  isLookingUp: false,
};
const starknet = {
  networkId: 'starknet--mainnet',
  name: 'Starknet',
  logoURI: 'starknet-logo',
  isLookingUp: false,
};

describe('SwapTokenContractLookupSuggestions', () => {
  it('shows why nothing was searched, and a row per network', () => {
    render(
      <SwapTokenContractLookupSuggestions
        contractAddress={contract}
        suggestions={[aptos, starknet]}
        onLookUp={jest.fn()}
      />,
    );

    expect(screen.getByTestId('caption').textContent).toBe(
      ETranslations.token_selector_not_searched__desc,
    );
    const rows = screen.getAllByRole('button');
    expect(rows.map((row) => row.getAttribute('data-testid'))).toEqual([
      'swap-token-selector-contract-lookup-aptos--1',
      'swap-token-selector-contract-lookup-starknet--mainnet',
    ]);
    expect(
      screen.getAllByTestId('title').map((title) => title.textContent),
    ).toEqual([
      ETranslations.token_selector_look_up_by_contract__action,
      ETranslations.token_selector_look_up_by_contract__action,
    ]);
    // The network and the shortened text, never the whole text
    expect(
      screen.getAllByTestId('subtitle').map((subtitle) => subtitle.textContent),
    ).toEqual(['Aptos · 0x000000...000001', 'Starknet · 0x000000...000001']);
    expect(rows[0].querySelector('img')?.getAttribute('src')).toBe(
      'aptos-logo',
    );
  });

  it('looks up on the network of the row that was pressed', () => {
    const onLookUp = jest.fn();
    render(
      <SwapTokenContractLookupSuggestions
        contractAddress={contract}
        suggestions={[aptos, starknet]}
        onLookUp={onLookUp}
      />,
    );

    fireEvent.click(
      screen.getByTestId(
        'swap-token-selector-contract-lookup-starknet--mainnet',
      ),
    );
    expect(onLookUp).toHaveBeenCalledTimes(1);
    expect(onLookUp).toHaveBeenCalledWith('starknet--mainnet');
  });

  it('shows a row as loading while its lookup runs, and asks no second time', () => {
    const onLookUp = jest.fn();
    render(
      <SwapTokenContractLookupSuggestions
        contractAddress={contract}
        suggestions={[{ ...aptos, isLookingUp: true }]}
        onLookUp={onLookUp}
      />,
    );

    expect(screen.getByTestId('spinner')).toBeTruthy();
    fireEvent.click(
      screen.getByTestId('swap-token-selector-contract-lookup-aptos--1'),
    );
    expect(onLookUp).not.toHaveBeenCalled();
  });
});
