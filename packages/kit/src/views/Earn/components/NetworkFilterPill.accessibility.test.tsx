/** @jest-environment jsdom */
import React, { useState } from 'react';
import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IServerNetwork } from '@onekeyhq/shared/types';

import { NetworkFilterPill } from './NetworkFilterPill';

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => false }));
jest.mock('@onekeyhq/kit/src/components/NetworkAvatar', () => ({
  NetworkAvatar: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/NetworkAvatar/NetworkAvatar', () => ({
  NetworkAvatarBase: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('@onekeyhq/kit/src/components/Token/tokenSize', () => ({
  TOKEN_SIZE_MAP: {},
}));
jest.mock('./desktopHome/useEarnDesktopSurfaces', () => ({
  useEarnDesktopSurfaces: () => ({}),
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    Icon: () => null,
    Image: () => null,
    SizableText: Box,
    Stack: Box,
    XStack: Box,
    YStack: Box,
    Tooltip: ({ renderTrigger }: { renderTrigger: ReactNode }) => renderTrigger,
    Popover: ({ renderContent }: { renderContent: ReactNode }) => renderContent,
  };
});
jest.mock('@onekeyhq/kit/src/components/ListItem', () => {
  const Item = ({
    children,
    title,
    role,
    testID,
    tabIndex,
    onKeyDown,
    onPress,
    'aria-checked': checked,
    'aria-pressed': pressed,
  }: {
    children?: ReactNode;
    title: string;
    role?: string;
    testID?: string;
    tabIndex?: number;
    onKeyDown?: React.KeyboardEventHandler<HTMLDivElement>;
    onPress?: () => void;
    'aria-checked'?: boolean;
    'aria-pressed'?: boolean;
  }) =>
    React.createElement(
      'div',
      {
        'data-testid': testID,
        role,
        tabIndex,
        'aria-checked': checked,
        'aria-pressed': pressed,
        onKeyDown,
        onClick: onPress,
      },
      title,
      children,
    );
  return { ListItem: Object.assign(Item, { CheckMark: () => null }) };
});

const networks = [
  { id: 'evm--1', name: 'Ethereum', logoURI: '' },
  { id: 'evm--10', name: 'Optimism', logoURI: '' },
] as IServerNetwork[];

it('allows desktop keyboard selection, deselection and reset', () => {
  const wasDesktop = platformEnv.isDesktop;
  const wasBrowser = platformEnv.isRuntimeBrowser;
  platformEnv.isDesktop = true;
  platformEnv.isRuntimeBrowser = true;
  const onToggle = jest.fn();
  const onReset = jest.fn();
  function Example() {
    const [selected, setSelected] = useState<string[]>([]);
    return (
      <NetworkFilterPill
        networks={networks}
        selectedNetworkIds={selected}
        networkAssetCounts={{ 'evm--1': 4, 'evm--10': 2 }}
        isOpen
        onOpenChange={() => undefined}
        onToggle={(id) => {
          onToggle(id);
          setSelected((previous) =>
            previous.includes(id)
              ? previous.filter((item) => item !== id)
              : [...previous, id],
          );
        }}
        onReset={() => {
          onReset();
          setSelected([]);
        }}
      />
    );
  }
  try {
    render(<Example />);
    const all = screen.getByTestId('earn-network-pill-option-all');
    const ethereum = screen.getByTestId('earn-network-pill-option-evm--1');
    const optimism = screen.getByTestId('earn-network-pill-option-evm--10');
    expect(all.getAttribute('aria-pressed')).toBe('true');
    expect(ethereum.getAttribute('role')).toBe('checkbox');
    expect(ethereum.getAttribute('aria-checked')).toBe('false');
    expect(ethereum.tabIndex).toBe(0);
    fireEvent.keyDown(ethereum, { key: ' ' });
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(ethereum.getAttribute('aria-checked')).toBe('true');
    expect(all.getAttribute('aria-pressed')).toBe('false');
    fireEvent.keyDown(optimism, { key: 'Enter' });
    expect(onToggle).toHaveBeenCalledTimes(2);
    expect(optimism.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(ethereum);
    expect(onToggle).toHaveBeenCalledTimes(3);
    expect(ethereum.getAttribute('aria-checked')).toBe('false');
    fireEvent.keyDown(all, { key: ' ' });
    expect(onReset).toHaveBeenCalledTimes(1);
    expect(all.getAttribute('aria-pressed')).toBe('true');
    expect(optimism.getAttribute('aria-checked')).toBe('false');
  } finally {
    platformEnv.isDesktop = wasDesktop;
    platformEnv.isRuntimeBrowser = wasBrowser;
  }
});

it('keeps the existing non-desktop row behavior', () => {
  const wasDesktop = platformEnv.isDesktop;
  platformEnv.isDesktop = false;
  const onToggle = jest.fn();
  try {
    render(
      <NetworkFilterPill
        networks={networks}
        selectedNetworkIds={[]}
        networkAssetCounts={{}}
        isOpen
        onOpenChange={() => undefined}
        onToggle={onToggle}
        onReset={() => undefined}
      />,
    );
    const ethereum = screen.getByTestId('earn-network-pill-option-evm--1');
    expect(ethereum.getAttribute('role')).toBeNull();
    expect(ethereum.getAttribute('aria-checked')).toBeNull();
    fireEvent.click(ethereum);
    expect(onToggle).toHaveBeenCalledWith('evm--1');
  } finally {
    platformEnv.isDesktop = wasDesktop;
  }
});
