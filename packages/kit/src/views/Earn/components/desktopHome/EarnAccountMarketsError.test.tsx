/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { EarnAccountMarketsError } from './EarnAccountMarketsError';

jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    XStack: Box,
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
jest.mock('./earnDesktopHomeCopy', () => ({
  useEarnDesktopHomeCopy: () => ({ loadFailed: 'Unable to load' }),
}));

// OK-69806: one page said "Failed" over its tabs and "Unable to load" in its
// list, the second over the list's rows drawn as grey outlines
it('says a read that failed in one line, the same wherever it stands', () => {
  const { container } = render(
    <EarnAccountMarketsError onRetry={jest.fn(async () => undefined)} />,
  );
  expect(container.textContent).toBe('Unable to loadglobal.retry');
  // The line and its button, and nothing drawn beside them
  expect(container.querySelectorAll('span')).toHaveLength(1);
  expect(container.querySelectorAll('button')).toHaveLength(1);
  expect(screen.queryByTestId('earn-empty-ghost')).toBeNull();
});

it('names what failed where the place does not', () => {
  const view = render(
    <EarnAccountMarketsError
      details="Aave Core"
      onRetry={jest.fn(async () => undefined)}
    />,
  );
  expect(screen.getByText('Unable to load · Aave Core')).toBeTruthy();
  view.rerender(
    <EarnAccountMarketsError
      title="Couldn't load tokens"
      onRetry={jest.fn(async () => undefined)}
    />,
  );
  expect(screen.getByText("Couldn't load tokens")).toBeTruthy();
});

it('keeps Retry waiting while the read runs, and for a read started elsewhere', async () => {
  const reading = Promise.withResolvers<void>();
  const onRetry = jest.fn(() => reading.promise);
  const view = render(
    <EarnAccountMarketsError testID="retry" onRetry={onRetry} />,
  );
  expect(screen.getByTestId('retry').dataset.loading).toBe('no');
  fireEvent.click(screen.getByTestId('retry'));
  expect(onRetry).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId('retry').dataset.loading).toBe('yes');
  await act(async () => {
    reading.resolve();
    await reading.promise;
  });
  expect(screen.getByTestId('retry').dataset.loading).toBe('no');
  view.rerender(
    <EarnAccountMarketsError testID="retry" onRetry={onRetry} isRetrying />,
  );
  expect(screen.getByTestId('retry').dataset.loading).toBe('yes');
});
