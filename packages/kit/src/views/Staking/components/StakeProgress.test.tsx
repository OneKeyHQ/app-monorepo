/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, render, screen, within } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import { StakeTaskProgress } from './StakeProgress';

import type { IStakeTaskProgressStep } from './StakeProgress';

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) =>
      id === 'feedback.transaction_submitted' ? 'Transaksi telah dikirim' : id,
  }),
}));

jest.mock('react-native-svg', () => ({
  __esModule: true,
  default: ({ children }: { children?: ReactNode }) => <svg>{children}</svg>,
  Line: () => <line />,
}));

type IMockStackProps = {
  children?: ReactNode;
  testID?: string;
  flex?: number;
  flexBasis?: number | string;
  position?: string;
  overflow?: string;
  onLayout?: (event: { nativeEvent: { layout: { width: number } } }) => void;
};

const stepLineLayoutHandlers: Array<NonNullable<IMockStackProps['onLayout']>> =
  [];

jest.mock('@onekeyhq/components', () => ({
  XStack: ({
    children,
    testID,
    role,
    'aria-live': live,
  }: {
    children: ReactNode;
    testID?: string;
    role?: string;
    'aria-live'?: 'polite';
  }) => (
    <div data-testid={testID} role={role} aria-live={live}>
      {children}
    </div>
  ),
  Stack: ({
    children,
    testID,
    flex,
    flexBasis,
    position,
    overflow,
    onLayout,
  }: IMockStackProps) => {
    if (testID === 'earn-step-line' && onLayout) {
      stepLineLayoutHandlers.push(onLayout);
    }
    return (
      <div
        data-testid={testID}
        data-flex={flex}
        data-flex-basis={flexBasis}
        data-position={position}
        data-overflow={overflow}
      >
        {children}
      </div>
    );
  },
  Spinner: () => <span aria-label="Running" />,
  useTheme: () => ({ borderStrong: { val: '#000' } }),
  SizableText: ({
    children,
    color,
    'aria-label': ariaLabel,
  }: {
    children: ReactNode;
    color?: string;
    'aria-label'?: string;
  }) => (
    <span
      data-testid={color ? 'task-step-label' : undefined}
      data-color={color}
      aria-label={ariaLabel}
    >
      {children}
    </span>
  ),
  Icon: ({ name }: { name: string }) =>
    name === 'CheckRadioSolid' ? <span aria-label="Completed" /> : null,
}));

function stepContainer(text: string) {
  const container = screen.getByText(text).parentElement;
  if (!container) throw new OneKeyLocalError('Missing task step container');
  return container;
}

function labels() {
  return screen
    .getAllByTestId('task-step-label')
    .map((item) => item.textContent);
}

describe('StakeTaskProgress', () => {
  beforeEach(() => {
    stepLineLayoutHandlers.length = 0;
  });

  it('shows a completed wrap, current approval and waiting deposit in order', () => {
    const steps: IStakeTaskProgressStep[] = [
      { id: 'wrap', label: 'Wrap', status: 'completed' },
      { id: 'approve', label: 'Approve', status: 'current' },
      { id: 'deposit', label: 'Deposit', status: 'waiting' },
    ];
    render(<StakeTaskProgress steps={steps} />);

    expect(labels()).toEqual(['Wrap', 'Approve', 'Deposit']);
    expect(
      within(stepContainer('Wrap')).getByLabelText('Completed'),
    ).toBeTruthy();
    expect(
      within(stepContainer('Approve')).queryByLabelText('Completed'),
    ).toBeNull();
    expect(
      within(stepContainer('Deposit')).queryByLabelText('Completed'),
    ).toBeNull();
    expect(screen.getByText('Deposit').getAttribute('data-color')).toBe(
      '$textSubdued',
    );
  });

  it('keeps the submitted status accessible without extending the label or showing confirmation', () => {
    const steps: IStakeTaskProgressStep[] = [
      { id: 'wrap', label: 'Wrap', status: 'completed' },
      { id: 'approve', label: 'Approve', status: 'completed' },
      { id: 'deposit', label: 'Deposit', status: 'submitted' },
    ];
    const { rerender } = render(
      <StakeTaskProgress
        steps={[
          ...steps.slice(0, 2),
          { id: 'deposit', label: 'Deposit', status: 'current' },
        ]}
      />,
    );
    const live = within(stepContainer('Deposit')).getByRole('status');
    expect(live.textContent).not.toContain('Transaksi');
    rerender(<StakeTaskProgress steps={steps} />);
    expect(labels()).toEqual(['Wrap', 'Approve', 'Deposit']);
    expect(live.textContent).toContain('Transaksi telah dikirim');
    expect(screen.getAllByLabelText('Completed')).toHaveLength(2);
    expect(
      within(stepContainer('Deposit')).queryByLabelText('Completed'),
    ).toBeNull();
  });

  it('keeps reset, approval and deposit in their supplied order when reset is inserted', () => {
    const withoutReset: IStakeTaskProgressStep[] = [
      { id: 'approve', label: 'Approve', status: 'current' },
      { id: 'deposit', label: 'Deposit', status: 'waiting' },
    ];
    const { rerender } = render(<StakeTaskProgress steps={withoutReset} />);
    expect(labels()).toEqual(['Approve', 'Deposit']);

    rerender(
      <StakeTaskProgress
        steps={[
          { id: 'resetApproval', label: 'Reset approval', status: 'current' },
          { id: 'approve', label: 'Approve', status: 'waiting' },
          { id: 'deposit', label: 'Deposit', status: 'waiting' },
        ]}
      />,
    );

    expect(labels()).toEqual(['Reset approval', 'Approve', 'Deposit']);
    expect(screen.queryByLabelText('Completed')).toBeNull();
  });

  it('shows a spinner only while the current task is running', () => {
    const { rerender } = render(
      <StakeTaskProgress
        steps={[
          {
            id: 'approve',
            label: 'Approve',
            status: 'current',
            isRunning: true,
          },
        ]}
      />,
    );
    expect(screen.getByLabelText('Running')).toBeTruthy();
    rerender(
      <StakeTaskProgress
        steps={[{ id: 'approve', label: 'Approve', status: 'current' }]}
      />,
    );
    expect(screen.queryByLabelText('Running')).toBeNull();
  });

  it('keeps equal zero-basis flex sizing across traveled and dashed connectors after reset insertion', () => {
    const { rerender } = render(
      <StakeTaskProgress
        steps={[
          { id: 'approve', label: 'Approve', status: 'current' },
          { id: 'deposit', label: 'Deposit', status: 'waiting' },
        ]}
      />,
    );

    act(() => {
      for (const handler of stepLineLayoutHandlers) {
        handler({ nativeEvent: { layout: { width: 360 } } });
      }
    });

    rerender(
      <StakeTaskProgress
        steps={[
          {
            id: 'resetApproval',
            label: 'Revoke USDT',
            status: 'completed',
          },
          {
            id: 'approve',
            label: 'Approve',
            status: 'current',
            isRunning: true,
          },
          { id: 'deposit', label: 'Subscribe', status: 'waiting' },
        ]}
      />,
    );

    const lines = screen.getAllByTestId('earn-step-line');
    expect(lines).toHaveLength(2);
    for (const line of lines) {
      expect(line.getAttribute('data-flex')).toBe('1');
      expect(line.getAttribute('data-flex-basis')).toBe('0');
      expect(line.getAttribute('data-overflow')).toBe('hidden');
    }
    const dashedTrack = screen.getByTestId('earn-step-line-dashed-track');
    expect(dashedTrack.getAttribute('data-position')).toBe('absolute');
    expect(dashedTrack.getAttribute('data-overflow')).toBe('hidden');
  });
});
