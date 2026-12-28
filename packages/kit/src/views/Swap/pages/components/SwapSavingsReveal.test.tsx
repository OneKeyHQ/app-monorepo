/** @jest-environment jsdom */
import type { PropsWithChildren } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { SwapSavingsReveal } from './SwapSavingsReveal';

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false },
}));

jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  type ILayout = {
    height?: number;
    opacity?: number;
    onLayout?: (e: {
      nativeEvent: { layout: { height: number; width: number } };
    }) => void;
  };
  return {
    AnimatePresence: React.Fragment,
    XStack: ({ children }: PropsWithChildren) => <div>{children}</div>,
    Icon: () => null,
    SizableText: ({ children }: PropsWithChildren) => <span>{children}</span>,
    Badge: ({ children, onLayout }: PropsWithChildren<ILayout>) => (
      <button
        onClick={() =>
          onLayout?.({ nativeEvent: { layout: { width: 280, height: 36 } } })
        }
      >
        {children}
      </button>
    ),
    Stack: React.forwardRef<HTMLDivElement, PropsWithChildren<ILayout>>(
      function Stack({ children, height, opacity, onLayout }, ref) {
        if (opacity !== undefined)
          return (
            <div data-testid="reveal" data-height={height} ref={ref}>
              {children}
            </div>
          );
        if (!onLayout) return <div data-testid="spacer" data-height={height} />;
        return (
          <div ref={ref}>
            <button
              type="button"
              onClick={() =>
                onLayout({
                  nativeEvent: { layout: { width: 300, height: 44 } },
                })
              }
            >
              Measure
            </button>
            {children}
          </div>
        );
      },
    ),
  };
});

it.each([false, true])(
  'reserves only the last occupied height during refresh (desktop modal: %s)',
  (desktopModal) => {
    const show = (text?: string, refreshing = false) => (
      <SwapSavingsReveal
        desktopModal={desktopModal}
        text={text}
        refreshing={refreshing}
      />
    );
    const { rerender } = render(show(undefined, true));
    const height = () =>
      screen.getByTestId('reveal').getAttribute('data-height');
    expect(height()).toBe('0');
    rerender(show('first amount'));
    fireEvent.click(screen.getByText('first amount'));
    fireEvent.click(screen.getByText('Measure'));
    expect(height()).toBe('44');
    rerender(show(undefined, true));
    expect(screen.queryByText('first amount')).toBeNull();
    expect(screen.getByTestId('spacer').getAttribute('data-height')).toBe('36');
    expect(height()).toBe('44');
    rerender(show('new amount'));
    expect(screen.getByText('new amount')).toBeTruthy();
    expect(height()).toBe('44');
    rerender(show(undefined, true));
    rerender(show());
    expect(height()).toBe('0');
    expect(screen.queryByText('new amount')).toBeNull();
    // A later refresh without a preceding badge must not create empty space.
    rerender(show(undefined, true));
    expect(height()).toBe('0');
    rerender(show('third amount'));
    expect(height()).toBe('44');
  },
);
