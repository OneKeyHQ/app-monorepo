/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { EarnHeaderNetworkMenu } from './EarnHeaderNetworkMenu';
import { EarnHeaderPickCell } from './EarnHeaderPick';

jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
    role,
    opacity,
    cursor,
    hoverStyle,
    onPress,
    'aria-disabled': ariaDisabled,
    'data-keyboard': keyboard,
  }: {
    children?: ReactNode;
    testID?: string;
    role?: string;
    opacity?: number;
    cursor?: string;
    hoverStyle?: object;
    onPress?: () => void;
    'aria-disabled'?: boolean;
    'data-keyboard'?: boolean;
  }) => {
    const attributes = {
      'data-testid': testID,
      role,
      'aria-disabled': ariaDisabled,
      'data-opacity': opacity,
      'data-cursor': cursor,
      'data-hover': hoverStyle ? 'yes' : 'no',
      'data-keyboard': keyboard ? 'yes' : 'no',
    };
    // A press handler makes it a button
    return onPress ? (
      <button type="button" {...attributes} onClick={onPress}>
        {children}
      </button>
    ) : (
      <div {...attributes}>{children}</div>
    );
  };
  return {
    Stack: Box,
    XStack: Box,
    YStack: Box,
    Icon: () => null,
    Spinner: () => null,
    SizableText: ({ children }: { children?: ReactNode }) => (
      <span>{children}</span>
    ),
    Popover: ({
      open,
      renderTrigger,
      renderContent,
    }: {
      open?: boolean;
      renderTrigger: ReactNode;
      renderContent: ReactNode;
    }) => (
      <>
        {renderTrigger}
        {open ? <div data-testid="menu-panel">{renderContent}</div> : null}
      </>
    ),
  };
});
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/kit/src/components/NetworkAvatar', () => ({
  NetworkAvatarBase: () => null,
}));
jest.mock('./earnDesktopPressable', () => ({
  buildKeyboardPressProps: (onPress?: () => void) =>
    onPress ? { 'data-keyboard': true } : undefined,
}));

describe('EarnHeaderPickCell', () => {
  it('keeps its look while a form runs, but takes no press', () => {
    const onPress = jest.fn();
    render(
      <EarnHeaderPickCell
        testID="pick"
        label="Supply"
        value="ETH"
        onPress={onPress}
        locked
      />,
    );
    const cell = screen.getByTestId('pick');
    fireEvent.click(cell);
    expect(onPress).not.toHaveBeenCalled();
    expect(cell.getAttribute('aria-disabled')).toBe('true');
    expect(cell.dataset.opacity).toBe('1');
    expect(cell.dataset.cursor).toBe('default');
    expect(cell.dataset.hover).toBe('no');
    expect(cell.dataset.keyboard).toBe('no');
  });

  it('dims only when disabled, and presses otherwise', () => {
    const onPress = jest.fn();
    const view = render(
      <EarnHeaderPickCell
        testID="pick"
        label="Supply"
        value="ETH"
        onPress={onPress}
        disabled
      />,
    );
    expect(screen.getByTestId('pick').dataset.opacity).toBe('0.5');

    view.rerender(
      <EarnHeaderPickCell
        testID="pick"
        label="Supply"
        value="ETH"
        onPress={onPress}
      />,
    );
    const cell = screen.getByTestId('pick');
    expect(cell.dataset.opacity).toBe('1');
    expect(cell.dataset.cursor).toBe('pointer');
    expect(cell.dataset.hover).toBe('yes');
    expect(cell.dataset.keyboard).toBe('yes');
    fireEvent.click(cell);
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});

describe('EarnHeaderNetworkMenu', () => {
  const networks = [{ id: 'evm--1', name: 'Ethereum', logoURI: '' }];

  it('closes and opens nothing while a form runs, at full strength', () => {
    const onSelect = jest.fn();
    const view = render(
      <EarnHeaderNetworkMenu
        testID="net"
        networks={networks}
        onSelect={onSelect}
      />,
    );
    fireEvent.click(screen.getByTestId('net'));
    expect(screen.getByTestId('menu-panel')).toBeTruthy();

    view.rerender(
      <EarnHeaderNetworkMenu
        testID="net"
        networks={networks}
        onSelect={onSelect}
        locked
      />,
    );
    expect(screen.queryByTestId('menu-panel')).toBeNull();
    const trigger = screen.getByTestId('net');
    expect(trigger.dataset.opacity).toBe('1');
    expect(trigger.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(trigger);
    expect(screen.queryByTestId('menu-panel')).toBeNull();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('dims when there is nothing to pick', () => {
    render(
      <EarnHeaderNetworkMenu
        testID="net"
        networks={networks}
        onSelect={jest.fn()}
        disabled
      />,
    );
    expect(screen.getByTestId('net').dataset.opacity).toBe('0.5');
  });
});
