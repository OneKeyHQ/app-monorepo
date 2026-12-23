/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IUniversalSearchV2MarketToken } from '@onekeyhq/shared/types/search';
import { EUniversalSearchType } from '@onekeyhq/shared/types/search';

import { UniversalSearchTestIDs } from '../testIDs';

import { UniversalSearchTokenCard } from './UniversalSearchTokenCard';

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    onPress,
    testID,
  }: {
    children?: ReactNode;
    onPress?: () => void;
    testID?: string;
  }) => (
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
    <div data-testid={testID} onClick={onPress}>
      {children}
    </div>
  );
  return {
    Stack: Box,
    XStack: Box,
    YStack: Box,
    SizableText: Box,
    NumberSizeableText: Box,
    Button: ({
      children,
      onPress,
      testID,
    }: {
      children?: ReactNode;
      onPress?: () => void;
      testID?: string;
    }) => (
      <button
        type="button"
        data-testid={testID}
        onClick={(event) => {
          // The shared Button keeps its press from the card around it.
          event.stopPropagation();
          onPress?.();
        }}
      >
        {children}
      </button>
    ),
  };
});
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('@onekeyhq/kit/src/views/Market/components/TokenTagsPopover', () => ({
  TokenTagsPopover: () => null,
}));
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/TokenSelector/selectorTable',
  () => ({
    SelectorAmountCell: ({ value }: { value?: number }) => (
      <span data-testid="amount">{value || '--'}</span>
    ),
  }),
);

function renderCard(
  payload: Partial<IUniversalSearchV2MarketToken['payload']>,
) {
  const item = {
    type: EUniversalSearchType.V2MarketToken,
    payload: {
      network: 'evm--1',
      address: '0x6982508145454Ce325dDbE47a25d4ec3d2311933',
      symbol: 'PEPE',
      ...payload,
    },
  } as IUniversalSearchV2MarketToken;
  const onPress = jest.fn();
  render(<UniversalSearchTokenCard item={item} onPress={onPress} />);
  return { item, onPress };
}

const getAmounts = () =>
  screen.getAllByTestId('amount').map((node) => node.textContent);

it('shows the figures and opens the token once from the button or the card', () => {
  const { item, onPress } = renderCard({
    price: '0.000004',
    priceChange24hPercent: '-1.5',
    marketCap: '100',
    liquidity: '20',
    volume_24h: '3',
  });
  expect(getAmounts()).toEqual(['100', '20', '3']);
  const button = screen.getByTestId(UniversalSearchTestIDs.tokenCardBtn);
  expect(button.textContent).toBe(ETranslations.global_trade);
  fireEvent.click(button);
  expect(onPress).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByTestId(UniversalSearchTestIDs.tokenCard));
  expect(onPress).toHaveBeenCalledTimes(2);
  expect(onPress).toHaveBeenLastCalledWith(item);
});

it.each([
  ['absent', {}],
  ['empty', { price: '', priceChange24hPercent: '-', marketCap: '' }],
  ['zero', { liquidity: '0' }],
])('dashes %s figures and offers a look, not a trade', (_name, payload) => {
  renderCard(payload);
  expect(getAmounts()).toEqual(['--', '--', '--']);
  // Price and 24h change.
  expect(screen.getAllByText('--')).toHaveLength(5);
  expect(
    screen.getByTestId(UniversalSearchTestIDs.tokenCardBtn).textContent,
  ).toBe(ETranslations.global_view);
});
