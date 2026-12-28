/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import SwapRecentTokenPairsGroup from './SwapRecentTokenPairsGroup';

import type { ISwapRecentTokenPair } from '../utils/swapMarketHistory';

type IMockLayoutHandler = (event: {
  nativeEvent: {
    layout: { x: number; y: number; width: number; height: number };
  };
}) => void;

// Each stack's onLayout, by its DOM node, so a test can report where a pair
// landed in the wrapping row
const mockLayoutHandlers = new WeakMap<Element, IMockLayoutHandler>();

jest.mock('react-native', () => ({ StyleSheet: { hairlineWidth: 1 } }));
jest.mock('@onekeyhq/components', () => {
  const Stack = ({
    children,
    role,
    onPress,
    onLayout,
    'aria-hidden': ariaHidden,
  }: {
    children?: ReactNode;
    role?: 'button';
    onPress?: () => void;
    onLayout?: IMockLayoutHandler;
    'aria-hidden'?: boolean;
  }) => {
    const ref = (node: HTMLElement | null) => {
      if (node && onLayout) mockLayoutHandlers.set(node, onLayout);
    };
    // The role the component asks for goes to data-role: a <button> is
    // already one, and the component drops it for pairs that are cut off
    return onPress ? (
      <button
        type="button"
        data-role={role}
        aria-hidden={ariaHidden}
        onClick={onPress}
        ref={ref}
      >
        {children}
      </button>
    ) : (
      <div aria-hidden={ariaHidden} ref={ref}>
        {children}
      </div>
    );
  };
  return {
    XStack: Stack,
    YStack: Stack,
    SizableText: ({ children }: { children?: ReactNode }) => (
      <span>{children}</span>
    ),
  };
});
jest.mock('../../../components/Token', () => ({ Token: () => null }));
jest.mock('../../../states/jotai/contexts/swap', () => ({
  useSwapTypeSwitchAtom: () => ['swap'],
}));
jest.mock('../hooks/useSwapLocalDataVisibility', () => ({
  useShouldShowSwapLocalData: () => true,
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

const token = (symbol: string): ISwapToken => ({
  networkId: 'evm--1',
  contractAddress: `0x${symbol.toLowerCase()}`,
  symbol,
  decimals: 18,
});
const pair = (from: string, to: string): ISwapRecentTokenPair => ({
  fromToken: token(from),
  toToken: token(to),
});
const pairs = [
  pair('USDT', 'USDC'),
  pair('BEAT', 'USDT'),
  pair('ETH', 'USDC'),
  pair('BNB', 'SOL'),
  pair('ETH', 'USDT'),
  pair('WETH', 'USDC'),
];

// Pairs that answer a press, in order; the unseen copy sizing the row has no
// press handler, so it is left out
const pressablePairs = (container: HTMLElement) => [
  ...container.querySelectorAll<HTMLElement>('button'),
];

// A pair's element, found afresh by its label: the mock swaps a <button> for
// a <div> when a pair loses its press handler
const pairElement = (label: string): HTMLElement => {
  const element = screen.getByText(label).parentElement;
  expect(element).not.toBeNull();
  return element as HTMLElement;
};

const layOut = (element: HTMLElement, y: number) => {
  const onLayout = mockLayoutHandlers.get(element);
  expect(onLayout).toBeDefined();
  act(() => {
    onLayout?.({
      nativeEvent: { layout: { x: 0, y, width: 100, height: 30 } },
    });
  });
};

describe('SwapRecentTokenPairsGroup', () => {
  it('shows at most the four most recent pairs', () => {
    const { container } = render(
      <SwapRecentTokenPairsGroup
        tokenPairs={pairs}
        onSelectTokenPairs={jest.fn()}
      />,
    );

    expect(pressablePairs(container).map((el) => el.textContent)).toEqual([
      'USDT → USDC',
      'BEAT → USDT',
      'ETH → USDC',
      'BNB → SOL',
    ]);
  });

  it('keeps a pair pressable while its layout still says it is cut off', () => {
    const onSelectTokenPairs = jest.fn();
    const { container } = render(
      <SwapRecentTokenPairsGroup
        tokenPairs={pairs}
        onSelectTokenPairs={onSelectTokenPairs}
      />,
    );
    const shown = pressablePairs(container);

    // Wide row: all four on the first line
    shown.forEach((el) => layOut(el, 4));
    expect(screen.getAllByRole('button')).toHaveLength(4);

    // Narrowed: the last two wrap to the clipped second line
    layOut(shown[2], 40);
    layOut(shown[3], 40);
    expect(screen.getAllByRole('button')).toHaveLength(2);
    const cutOff = pairElement('ETH → USDC');
    expect(cutOff.getAttribute('aria-hidden')).toBe('true');
    expect(cutOff.dataset.role).toBeUndefined();

    // Widened again: the third pair is back in view before its next layout
    // report arrives. A press then must still select it, exactly once.
    fireEvent.click(cutOff);
    expect(onSelectTokenPairs).toHaveBeenCalledTimes(1);
    expect(onSelectTokenPairs).toHaveBeenCalledWith(pairs[2]);

    // Once layout catches up it is a button again
    layOut(pairElement('ETH → USDC'), 4);
    const backInView = pairElement('ETH → USDC');
    expect(backInView.dataset.role).toBe('button');
    expect(backInView.hasAttribute('aria-hidden')).toBe(false);
  });
});
