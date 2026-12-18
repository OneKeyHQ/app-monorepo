/** @jest-environment jsdom */

import type { KeyboardEventHandler, ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import SwapPopularTokenGroup from './SwapPopularTokenGroup';

jest.mock('react-native', () => ({ StyleSheet: { hairlineWidth: 1 } }));
jest.mock('@onekeyhq/components', () => ({
  XStack: ({
    children,
    onPress,
    onKeyDown,
    role,
    tabIndex,
  }: {
    children?: ReactNode;
    onPress?: () => void;
    onKeyDown?: KeyboardEventHandler<HTMLDivElement>;
    role?: 'button';
    tabIndex?: number;
  }) => {
    if (!role) return <div>{children}</div>;
    return (
      <div
        role="button"
        tabIndex={tabIndex}
        onClick={onPress}
        onKeyDown={onKeyDown}
      >
        {children}
      </div>
    );
  },
  Image: () => null,
  SizableText: ({ children }: { children?: ReactNode }) => (
    <span>{children}</span>
  ),
}));

const token: ISwapToken = {
  contractAddress: '0xpay',
  decimals: 6,
  networkId: 'evm--1',
  symbol: 'USDC',
};

it('allows desktop Earn popular tokens to be selected by keyboard once', () => {
  const onSelectToken = jest.fn();
  render(
    <SwapPopularTokenGroup
      tokens={[token]}
      onSelectToken={onSelectToken}
      variant="desktop"
      enableKeyboard
    />,
  );
  const button = screen.getByRole('button', { name: 'USDC' });
  expect(button.tabIndex).toBe(0);
  fireEvent.keyDown(button, { key: 'Enter' });
  expect(onSelectToken).toHaveBeenCalledTimes(1);
  expect(onSelectToken).toHaveBeenCalledWith(token);
  fireEvent.keyDown(button, { key: 'Enter', repeat: true });
  expect(onSelectToken).toHaveBeenCalledTimes(1);
  const repeatedSpace = new KeyboardEvent('keydown', {
    key: ' ',
    repeat: true,
    bubbles: true,
    cancelable: true,
  });
  fireEvent(button, repeatedSpace);
  expect(repeatedSpace.defaultPrevented).toBe(true);
  expect(onSelectToken).toHaveBeenCalledTimes(1);
  fireEvent.keyDown(screen.getByText('USDC'), { key: ' ' });
  expect(onSelectToken).toHaveBeenCalledTimes(1);
  fireEvent.keyDown(button, { key: ' ' });
  expect(onSelectToken).toHaveBeenCalledTimes(2);
});

it('keeps the shared desktop variant unchanged', () => {
  const onSelectToken = jest.fn();
  render(
    <SwapPopularTokenGroup
      tokens={[token]}
      onSelectToken={onSelectToken}
      variant="desktop"
    />,
  );
  const button = screen.getByRole('button', { name: 'USDC' });
  expect(button.getAttribute('tabindex')).toBeNull();
  fireEvent.keyDown(button, { key: 'Enter' });
  expect(onSelectToken).not.toHaveBeenCalled();
  fireEvent.click(button);
  expect(onSelectToken).toHaveBeenCalledTimes(1);
});
