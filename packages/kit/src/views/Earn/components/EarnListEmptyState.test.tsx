/** @jest-environment jsdom */
import type { CSSProperties, ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';

import { EarnListEmptyState } from './EarnListEmptyState';

const mockPlatformEnv = { isNative: false };

jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
    style,
    opacity,
  }: {
    children?: ReactNode;
    testID?: string;
    style?: CSSProperties;
    opacity?: number;
  }) => (
    <div
      data-testid={testID}
      data-masked={style?.maskImage ? 'yes' : 'no'}
      data-opacity={opacity}
    >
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
      onPress,
    }: {
      children?: ReactNode;
      testID?: string;
      onPress?: () => void;
    }) => (
      <button type="button" data-testid={testID} onClick={onPress}>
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

describe('EarnListEmptyState', () => {
  it("draws the list's rows as faded outlines over one line, with nothing to press when nothing is filtered", () => {
    render(<EarnListEmptyState isFiltered={false} onReset={jest.fn()} />);
    const ghost = screen.getByTestId('earn-empty-ghost');
    expect(ghost.children).toHaveLength(3);
    expect(ghost.dataset.masked).toBe('yes');
    expect(screen.getByText(ETranslations.global_no_data)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('offers Reset only for a filtered miss it can clear', () => {
    const onReset = jest.fn();
    const view = render(
      <EarnListEmptyState
        isFiltered
        onReset={onReset}
        resetTestID="earn-list-reset"
      />,
    );
    expect(
      screen.getByText(ETranslations.global_search_no_results_title),
    ).toBeTruthy();
    fireEvent.click(screen.getByTestId('earn-list-reset'));
    expect(onReset).toHaveBeenCalledTimes(1);

    view.rerender(<EarnListEmptyState isFiltered />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it("takes the list's own row shape and title", () => {
    render(
      <EarnListEmptyState
        isFiltered={false}
        title="No deposits yet"
        ghost={[0, 1].map((index) => (
          <span key={index} data-testid="own-ghost" />
        ))}
      />,
    );
    expect(screen.getAllByTestId('own-ghost')).toHaveLength(2);
    expect(screen.getByTestId('earn-empty-ghost').children).toHaveLength(2);
    expect(screen.getByText('No deposits yet')).toBeTruthy();
  });

  it('fades the rows in steps on native, which has no mask', () => {
    mockPlatformEnv.isNative = true;
    render(<EarnListEmptyState isFiltered={false} />);
    const ghost = screen.getByTestId('earn-empty-ghost');
    expect(ghost.dataset.masked).toBe('no');
    const opacities = Array.from(ghost.children).map(
      (row) => (row as HTMLElement).dataset.opacity,
    );
    expect(opacities).toEqual(['0.8', '0.45', '0.15']);
  });
});
