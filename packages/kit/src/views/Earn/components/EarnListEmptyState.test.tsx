/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';

import { EarnEmptyFrame, EarnListEmptyState } from './EarnListEmptyState';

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

describe('EarnListEmptyState', () => {
  it("shows the product's empty state, its picture over one line, with nothing to press when nothing is filtered", () => {
    render(<EarnListEmptyState isFiltered={false} onReset={jest.fn()} />);
    const empty = screen.getByTestId('earn-list-empty');
    expect(empty.dataset.illustration).toBe('BlockCoins');
    expect(screen.getByText(ETranslations.global_no_data)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  // OK-69504, OK-68967: the list's rows were drawn here as faded outlines,
  // and read as a list still loading
  it('draws no rows of its own, filtered or not', () => {
    const view = render(<EarnListEmptyState isFiltered={false} />);
    expect(screen.queryByTestId('earn-empty-ghost')).toBeNull();
    expect(screen.getByTestId('earn-list-empty').children).toHaveLength(1);

    view.rerender(<EarnListEmptyState isFiltered onReset={jest.fn()} />);
    expect(screen.queryByTestId('earn-empty-ghost')).toBeNull();
    // The line and the button, and nothing else
    expect(screen.getByTestId('earn-list-empty').children).toHaveLength(2);
  });

  it("offers Reset only for a filtered miss it can clear, under the searches' own picture", () => {
    const onReset = jest.fn();
    const view = render(
      <EarnListEmptyState
        isFiltered
        onReset={onReset}
        resetTestID="earn-list-reset"
      />,
    );
    expect(screen.getByTestId('earn-list-empty').dataset.illustration).toBe(
      'QuestionMark',
    );
    expect(
      screen.getByText(ETranslations.global_search_no_results_title),
    ).toBeTruthy();
    fireEvent.click(screen.getByTestId('earn-list-reset'));
    expect(onReset).toHaveBeenCalledTimes(1);

    view.rerender(<EarnListEmptyState isFiltered />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it("takes the list's own title", () => {
    render(<EarnListEmptyState isFiltered={false} title="No deposits yet" />);
    expect(screen.getByText('No deposits yet')).toBeTruthy();
    expect(screen.queryByText(ETranslations.global_no_data)).toBeNull();
  });
});

describe('EarnEmptyFrame', () => {
  it("leaves the empty state's button as the product has it", () => {
    render(
      <EarnEmptyFrame
        title="Nothing here"
        action={{ testID: 'clear', label: 'Clear', onPress: jest.fn() }}
      />,
    );
    const button = screen.getByTestId('clear');
    expect(button.textContent).toBe('Clear');
    expect(button.dataset.variant).toBe('its own');
    expect(button.dataset.size).toBe('its own');
  });

  it('says more on a second line where one helps', () => {
    render(
      <EarnEmptyFrame
        title="No rewards paid"
        description="Paid rewards show here"
      />,
    );
    expect(screen.getByText('Paid rewards show here')).toBeTruthy();
  });
});
