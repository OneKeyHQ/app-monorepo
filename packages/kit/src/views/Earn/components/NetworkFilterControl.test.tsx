/** @jest-environment jsdom */
import React, { useState } from 'react';
import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IServerNetwork } from '@onekeyhq/shared/types';

import { NetworkFilterControl } from './NetworkFilterControl';

const mockNetworks = [
  { id: 'evm--1', name: 'Ethereum', logoURI: '' },
  { id: 'evm--10', name: 'Optimism', logoURI: '' },
] as IServerNetwork[];

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => false }));
jest.mock(
  '@onekeyhq/kit/src/background/instance/backgroundApiProxy',
  () => ({}),
);
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({ result: mockNetworks }),
}));
jest.mock('@onekeyhq/kit/src/components/NetworkAvatar', () => ({
  NetworkAvatar: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/NetworkAvatar/NetworkAvatar', () => ({
  NetworkAvatar: () => null,
  NetworkAvatarBase: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('@onekeyhq/kit/src/components/Token/tokenSize', () => ({
  TOKEN_SIZE_MAP: {},
}));
jest.mock('./desktopHome/useEarnDesktopSurfaces', () => ({
  useEarnDesktopSurfaces: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/components/ListItem', () => ({
  ListItem: {
    CheckMark: () => <i data-testid="row-check" />,
  },
}));
jest.mock('@onekeyhq/components', () => {
  type IBoxProps = {
    children?: ReactNode;
    testID?: string;
    role?: string;
    onPress?: () => void;
    onKeyDown?: React.KeyboardEventHandler<HTMLDivElement>;
    tabIndex?: number;
    'aria-checked'?: boolean;
    'aria-expanded'?: boolean;
  };
  const Box = ({
    children,
    testID,
    role,
    onPress,
    onKeyDown,
    tabIndex,
    'aria-checked': checked,
    'aria-expanded': expanded,
  }: IBoxProps) =>
    React.createElement(
      'div',
      {
        'data-testid': testID,
        role,
        tabIndex,
        'aria-checked': checked,
        'aria-expanded': expanded,
        onKeyDown,
        onClick: onPress,
      },
      children,
    );
  return {
    Badge: Box,
    Button: Box,
    Icon: () => null,
    SizableText: ({ children }: { children?: ReactNode }) => (
      <span>{children}</span>
    ),
    Stack: Box,
    XStack: Box,
    YStack: Box,
    Popover: ({
      open,
      onOpenChange,
      renderTrigger,
      renderContent,
    }: {
      open: boolean;
      onOpenChange: (open: boolean) => void;
      renderTrigger: ReactNode;
      renderContent: ReactNode;
    }) => (
      <div>
        {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions */}
        <div data-testid="trigger" onClick={() => onOpenChange(!open)}>
          {renderTrigger}
        </div>
        {open ? <div data-testid="list">{renderContent}</div> : null}
      </div>
    ),
  };
});

function Example({
  initial = [],
  onChange,
}: {
  initial?: string[];
  onChange: (networkIds: string[]) => void;
}) {
  const [selected, setSelected] = useState<string[]>(initial);
  return (
    <NetworkFilterControl
      availableNetworkIds={mockNetworks.map((network) => network.id)}
      selectedNetworkIds={selected}
      networkAssetCounts={{ 'evm--1': 3, 'evm--10': 1 }}
      onSelectionChange={(networkIds) => {
        onChange(networkIds);
        setSelected(networkIds);
      }}
      testID="filter"
    />
  );
}

let wasBrowser: boolean | undefined;
beforeEach(() => {
  wasBrowser = platformEnv.isRuntimeBrowser;
  platformEnv.isRuntimeBrowser = true;
});
afterEach(() => {
  platformEnv.isRuntimeBrowser = wasBrowser;
});

describe('NetworkFilterControl', () => {
  it('picks one network, names it and closes the list', () => {
    const onChange = jest.fn();
    render(<Example onChange={onChange} />);
    fireEvent.click(screen.getByTestId('trigger'));
    expect(screen.getByRole('radiogroup')).toBeTruthy();
    expect(
      screen.getByTestId('earn-network-filter-checkbox-evm--1').textContent,
    ).toBe('Ethereum');
    fireEvent.click(screen.getByTestId('earn-network-filter-checkbox-evm--1'));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith(['evm--1']);
    expect(screen.queryByTestId('list')).toBeNull();
    expect(screen.getByText('Ethereum')).toBeTruthy();
  });

  it('replaces the picked network instead of adding to it', () => {
    const onChange = jest.fn();
    render(<Example initial={['evm--1']} onChange={onChange} />);
    fireEvent.click(screen.getByTestId('trigger'));
    const ethereum = screen.getByTestId('earn-network-filter-checkbox-evm--1');
    expect(ethereum.getAttribute('aria-checked')).toBe('true');
    expect(screen.getAllByTestId('row-check')).toHaveLength(1);
    fireEvent.keyDown(
      screen.getByTestId('earn-network-filter-checkbox-evm--10'),
      { key: 'Enter' },
    );
    expect(onChange).toHaveBeenLastCalledWith(['evm--10']);
    expect(screen.queryByTestId('list')).toBeNull();
  });

  it('goes back to All networks from the picked row or the All row, closing each time', () => {
    const onChange = jest.fn();
    render(<Example initial={['evm--1']} onChange={onChange} />);
    fireEvent.click(screen.getByTestId('trigger'));
    fireEvent.click(screen.getByTestId('earn-network-filter-checkbox-evm--1'));
    expect(onChange).toHaveBeenLastCalledWith([]);
    expect(screen.queryByTestId('list')).toBeNull();

    fireEvent.click(screen.getByTestId('trigger'));
    fireEvent.click(screen.getByTestId('earn-network-filter-checkbox-evm--10'));
    fireEvent.click(screen.getByTestId('trigger'));
    fireEvent.click(screen.getByTestId('earn-network-filter-checkbox-all'));
    expect(onChange).toHaveBeenLastCalledWith([]);
    expect(screen.queryByTestId('list')).toBeNull();
    expect(screen.getByText(ETranslations.global_all_networks)).toBeTruthy();
  });

  it('reads a selection of several networks as its first one', () => {
    const onChange = jest.fn();
    render(<Example initial={['evm--10', 'evm--1']} onChange={onChange} />);
    expect(onChange).toHaveBeenCalledWith(['evm--10']);
    expect(screen.getByText('Optimism')).toBeTruthy();
    expect(screen.queryByText(ETranslations.global_count_networks)).toBeNull();
  });
});
