/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { EarnEmptyState } from '.';

import { act, fireEvent, render, screen } from '@testing-library/react';

const mockPlatformEnv = { isNative: false };

jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
    w,
    h,
    opacity,
  }: {
    children?: ReactNode;
    testID?: string;
    w?: number;
    h?: number;
    opacity?: number;
  }) => (
    <div data-testid={testID} data-w={w} data-h={h} data-opacity={opacity}>
      {children}
    </div>
  );
  return {
    Stack: Box,
    XStack: Box,
    YStack: Box,
    SizableText: ({ children }: { children?: ReactNode }) => (
      <span>{children}</span>
    ),
    Button: ({
      children,
      testID,
      loading,
      onPress,
    }: {
      children?: ReactNode;
      testID?: string;
      loading?: boolean;
      onPress?: () => void;
    }) => (
      <button
        type="button"
        data-testid={testID}
        data-loading={loading ? 'yes' : 'no'}
        onClick={onPress}
      >
        {children}
      </button>
    ),
  };
});
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  get default() {
    return mockPlatformEnv;
  },
}));

beforeEach(() => {
  mockPlatformEnv.isNative = false;
});

function ghostRows() {
  return screen.getByTestId('earn-empty-ghost').children;
}

describe('EarnEmptyState', () => {
  it("draws My portfolio's group rows as outlines over the title, with nothing to press (P157)", () => {
    render(
      <EarnEmptyState
        ghost="group"
        title="No positions yet"
        testID="portfolio-empty"
      />,
    );
    expect(screen.getByTestId('portfolio-empty')).toBeTruthy();
    expect(screen.getByText('No positions yet')).toBeTruthy();
    expect(ghostRows()).toHaveLength(3);
    // Each group row: a 24 logo, its name, its figure and the chevron
    const firstRow = ghostRows()[0];
    expect(firstRow.querySelector('[data-w="24"][data-h="24"]')).toBeTruthy();
    expect(firstRow.querySelector('[data-w="72"]')).toBeTruthy();
    expect(firstRow.querySelector('[data-w="12"][data-h="12"]')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('varies the rows as the design does, a little longer or shorter each', () => {
    render(<EarnEmptyState ghost="token" rows={2} title="Nothing here" />);
    expect(ghostRows()).toHaveLength(2);
    // Names 60 and 47 (x0.78), figures 72 (x0.78) and 83 (x0.9)
    expect(ghostRows()[0].querySelector('[data-w="60"]')).toBeTruthy();
    expect(ghostRows()[1].querySelector('[data-w="47"]')).toBeTruthy();
    expect(ghostRows()[0].querySelector('[data-w="72"]')).toBeTruthy();
    expect(ghostRows()[1].querySelector('[data-w="83"]')).toBeTruthy();
  });

  it("draws a failed loan card's own cards and retries from its button (P190)", async () => {
    const retry = Promise.withResolvers<void>();
    const onRetry = jest.fn(() => retry.promise);
    render(
      <EarnEmptyState
        ghost="card"
        title="Unable to load"
        action={{ label: 'Retry', onPress: onRetry, testID: 'retry' }}
      />,
    );
    expect(ghostRows()).toHaveLength(2);
    const button = screen.getByTestId('retry');
    expect(button.dataset.loading).toBe('no');
    fireEvent.click(button);
    expect(onRetry).toHaveBeenCalledTimes(1);
    // The button waits while the read runs
    expect(screen.getByTestId('retry').dataset.loading).toBe('yes');
    await act(async () => {
      retry.resolve();
      await retry.promise;
    });
    expect(screen.getByTestId('retry').dataset.loading).toBe('no');
  });

  it('says more on a second line where one helps', () => {
    render(
      <EarnEmptyState
        title="No rewards paid"
        description="Paid rewards show here"
      />,
    );
    expect(screen.getByText('Paid rewards show here')).toBeTruthy();
  });

  it('fades the outlines in steps on the apps, which have no CSS mask', () => {
    mockPlatformEnv.isNative = true;
    render(<EarnEmptyState ghost="protocol" title="Nothing here" />);
    expect(
      Array.from(ghostRows()).map((row) => row.getAttribute('data-opacity')),
    ).toEqual(['0.8', '0.45', '0.15']);
  });
});
