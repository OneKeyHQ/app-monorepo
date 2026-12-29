/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { render, screen, within } from '@testing-library/react';

import { SurfaceNetworkLogos } from './earnDesktopPressable';

let mockReduceMotion = true;
jest.mock('react-native-reanimated', () => ({
  useReducedMotion: () => mockReduceMotion,
}));
jest.mock('@onekeyhq/components', () => {
  const Box = (props: {
    children?: ReactNode;
    testID?: string;
    gap?: string;
    ml?: string;
    p?: string | number;
    transition?: string;
  }) => {
    const { children, testID, gap, ml, p, transition } = props;
    return (
      <div
        data-testid={testID}
        data-gap={gap}
        data-margin-left={ml}
        data-padding={p}
        // Given at all, whatever its value: what the view's hooks turn on
        data-has-transition={String('transition' in props)}
        data-transition={transition}
      >
        {children}
      </div>
    );
  };
  return { XStack: Box, Stack: Box, SizableText: Box };
});
jest.mock('@onekeyhq/kit/src/components/NetworkAvatar', () => ({
  NetworkAvatar: ({ networkId }: { networkId: string }) => (
    <span data-testid="network-logo">{networkId}</span>
  ),
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('@onekeyhq/kit/src/components/Token/tokenSize', () => ({
  TOKEN_SIZE_MAP: {},
}));
jest.mock('./useEarnDesktopSurfaces', () => ({
  useEarnDesktopSurfaces: () => ({ rest: '$bgApp' }),
}));

it('shows desktop holding networks in order with a separate overflow count', () => {
  render(
    <SurfaceNetworkLogos
      testID="networks"
      networkIds={['one', 'two', 'three', 'four', 'five']}
      spread
    />,
  );
  const group = screen.getByTestId('networks');
  expect(group.getAttribute('data-gap')).toBe('$1');
  const logos = within(group).getAllByTestId('network-logo');
  expect(logos.map((logo) => logo.textContent)).toEqual([
    'one',
    'two',
    'three',
    'four',
  ]);
  expect(logos[1].parentElement?.getAttribute('data-margin-left')).toBeNull();
  expect(logos[1].parentElement?.getAttribute('data-padding')).toBe('0');
  expect(within(group).getByText('+1')).toBeTruthy();
});

it('preserves the overlapping layout by default', () => {
  render(<SurfaceNetworkLogos networkIds={['one', 'two']} />);
  const logos = screen.getAllByTestId('network-logo');
  expect(logos[1].parentElement?.getAttribute('data-margin-left')).toBe(
    '$-1.5',
  );
  expect(logos[1].parentElement?.getAttribute('data-padding')).toBe('$0.5');
});

// A view that takes its first transition after it has drawn adds hooks, and
// React takes the whole screen down ("Rendered more hooks"). Narrowing the
// window past 1024 px did it: the list stopped spreading its logos out
it('gives each logo its transition prop from the first render, eased or not', () => {
  mockReduceMotion = false;
  const ring = () => screen.getAllByTestId('network-logo')[1].parentElement;
  const view = render(
    <SurfaceNetworkLogos networkIds={['one', 'two']} spread />,
  );
  expect(ring()?.getAttribute('data-has-transition')).toBe('true');
  expect(ring()?.getAttribute('data-transition')).toBeNull();
  view.rerender(<SurfaceNetworkLogos networkIds={['one', 'two']} />);
  expect(ring()?.getAttribute('data-has-transition')).toBe('true');
  expect(ring()?.getAttribute('data-transition')).toBe('quick');
  mockReduceMotion = true;
  view.rerender(<SurfaceNetworkLogos networkIds={['one', 'two']} />);
  expect(ring()?.getAttribute('data-has-transition')).toBe('true');
  expect(ring()?.getAttribute('data-transition')).toBeNull();
});
