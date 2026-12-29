/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { EarnEmptyState } from '.';

import { act, fireEvent, render, screen } from '@testing-library/react';

jest.mock('@onekeyhq/components', () => ({
  Stack: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  // The product's empty state, showing what it was given
  Empty: ({
    testID,
    illustration,
    title,
    description,
    buttonProps,
  }: {
    testID?: string;
    illustration?: string;
    title?: ReactNode;
    description?: ReactNode;
    buttonProps?: {
      testID?: string;
      variant?: string;
      size?: string;
      loading?: boolean;
      onPress?: () => void;
      children?: ReactNode;
    };
  }) => (
    <div data-testid={testID} data-illustration={illustration}>
      <span>{title}</span>
      {description ? <p>{description}</p> : null}
      {buttonProps ? (
        <button
          type="button"
          data-testid={buttonProps.testID}
          data-variant={buttonProps.variant ?? 'its own'}
          data-size={buttonProps.size ?? 'its own'}
          data-loading={buttonProps.loading ? 'yes' : 'no'}
          onClick={buttonProps.onPress}
        >
          {buttonProps.children}
        </button>
      ) : null}
    </div>
  ),
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

describe('EarnEmptyState', () => {
  it("shows My portfolio's empty list as the product's empty state, with nothing to press (P157)", () => {
    render(
      <EarnEmptyState title="No positions yet" testID="portfolio-empty" />,
    );
    const empty = screen.getByTestId('portfolio-empty');
    expect(empty.dataset.illustration).toBe('BlockCoins');
    expect(screen.getByText('No positions yet')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    // No outlines of the list's rows: those read as a list still loading
    expect(screen.queryByTestId('earn-empty-ghost')).toBeNull();
    expect(empty.children).toHaveLength(1);
  });

  it("shows a miss under the searches' own picture", () => {
    render(<EarnEmptyState kind="miss" title="No results" testID="miss" />);
    expect(screen.getByTestId('miss').dataset.illustration).toBe(
      'QuestionMark',
    );
  });

  it('keeps its button waiting while what it started runs', async () => {
    const clearing = Promise.withResolvers<void>();
    const onClear = jest.fn(() => clearing.promise);
    render(
      <EarnEmptyState
        kind="miss"
        title="No results"
        action={{ label: 'Clear', onPress: onClear, testID: 'clear' }}
      />,
    );
    const button = screen.getByTestId('clear');
    expect(button.dataset.loading).toBe('no');
    fireEvent.click(button);
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('clear').dataset.loading).toBe('yes');
    await act(async () => {
      clearing.resolve();
      await clearing.promise;
    });
    expect(screen.getByTestId('clear').dataset.loading).toBe('no');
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
});
