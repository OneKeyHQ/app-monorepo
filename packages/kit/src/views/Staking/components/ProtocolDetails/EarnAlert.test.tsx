/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "node-addons"]}
 */
// oxlint-disable react-perf/jsx-no-new-array-as-prop -- test props capture each case's state
import type { ReactElement, ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { ESpotlightTour } from '@onekeyhq/shared/src/spotlight';
import type { IEarnAlert } from '@onekeyhq/shared/types/staking';

import { EarnAlert } from './EarnAlert';

const mockSpotlight: { data: Partial<Record<ESpotlightTour, number>> } = {
  data: {},
};
const mockUpdateTourTimes = jest.fn();

jest.mock('@onekeyhq/components', () => ({
  Notice: ({
    type,
    title,
    renderTitle,
    onClose,
  }: {
    type: string;
    title?: string;
    renderTitle?: (props: object) => ReactElement;
    onClose?: () => void;
  }) => (
    <div data-testid="alert" data-type={type}>
      {title ?? renderTitle?.({})}
      {onClose ? (
        <button type="button" onClick={onClose}>
          Close
        </button>
      ) : null}
    </div>
  ),
  NoticeGroup: ({ children }: { children?: ReactNode }) => {
    const { Children } = jest.requireActual<typeof import('react')>('react');
    return Children.toArray(children).length ? (
      <div data-testid="group">{children}</div>
    ) : null;
  },
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSpotlight: {
      updateTourTimes: (params: unknown) => {
        mockUpdateTourTimes(params);
      },
    },
  },
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSpotlightPersistAtom: () => [mockSpotlight],
}));
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openUrlExternal: jest.fn(),
}));
jest.mock('@onekeyhq/kit/src/components/HyperlinkText', () => ({
  FormatHyperlinkText: ({ children }: { children?: ReactNode }) => (
    <span>{children}</span>
  ),
}));

const tour = ESpotlightTour.earnRewardAlert;
const plain: IEarnAlert = { alert: 'Plain', badge: 'info' };
const closable: IEarnAlert = { alert: 'Closable', badge: 'warning', key: tour };

beforeEach(() => {
  mockSpotlight.data = {};
  mockUpdateTourTimes.mockClear();
});

describe('EarnAlert', () => {
  it('shows every alert and lets the ones with a key be closed', () => {
    render(<EarnAlert alerts={[plain, closable]} />);
    expect(
      screen.getAllByTestId('alert').map(({ dataset }) => dataset.type),
    ).toEqual(['info', 'warning']);

    fireEvent.click(screen.getByText('Close'));
    expect(mockUpdateTourTimes).toHaveBeenCalledWith({
      tourName: tour,
      manualTimes: 1,
    });
  });

  it('knows the types of the server that an alert has no look of its own for', () => {
    render(
      <EarnAlert
        alerts={['danger', 'critical', 'unheard-of', undefined].map(
          (badge, index) => ({
            alert: String(index),
            badge: badge as IEarnAlert['badge'],
          }),
        )}
      />,
    );
    expect(
      screen.getAllByTestId('alert').map(({ dataset }) => dataset.type),
    ).toEqual(['critical', 'critical', 'default', 'default']);
  });

  it('leaves out the ones that were closed', () => {
    mockSpotlight.data = { [tour]: 1 };
    render(<EarnAlert alerts={[plain, closable]} />);
    expect(screen.getByTestId('group').textContent).toBe('Plain');
  });

  it('takes no room once all of them were closed', () => {
    mockSpotlight.data = { [tour]: 1 };
    const { container } = render(<EarnAlert alerts={[closable]} />);
    expect(container.childElementCount).toBe(0);
  });

  it('takes no room without alerts', () => {
    const { container } = render(<EarnAlert />);
    expect(container.childElementCount).toBe(0);
  });
});
