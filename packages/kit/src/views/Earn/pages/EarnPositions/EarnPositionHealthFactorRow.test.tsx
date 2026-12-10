/** @jest-environment jsdom */

import { render, screen } from '@testing-library/react';

import type { IBadgeType } from '@onekeyhq/components';

import { EarnPositionHealthFactorRow } from './EarnPositionHealthFactorRow';

import type { IEarnPositionMeta } from './mobile/earnPositionModel';

jest.mock(
  '@onekeyhq/kit/src/components/DeFi/DeFiPositionHealthFactorRow',
  () => ({
    DeFiPositionHealthFactorRow: ({
      valueText,
      valueColor,
      status,
    }: {
      valueText?: string;
      valueColor?: string;
      status?: { tag: string; badge: string };
    }) => (
      <div>
        <span data-testid="hf-value" data-color={valueColor}>
          {valueText}
        </span>
        {status ? <span data-testid="hf-status">{status.tag}</span> : null}
      </div>
    ),
  }),
);
jest.mock('../EarnLoanRouter/loanRouter.utils', () => ({
  LOAN_HEALTH_TEXT_COLOR: { healthy: '$textSuccess' },
  getLoanHealthTone: () => 'healthy',
}));

function metaOf(badge: IBadgeType, tag: string): IEarnPositionMeta {
  return {
    kind: 'healthFactor',
    healthFactor: 1.78,
    detail: {
      index: '1.78',
      liquidationAtIndex: '1',
      value: '1.78',
      valueColor: undefined as unknown as '$textSuccess',
      lowerLimit: '1',
      upperLimit: '3',
      status: { tag, badge },
      statusDescription: { text: '' },
      liquidationAt: { description: { text: '' } },
      liquidationAtDescription: { text: '' },
    },
  };
}

describe('EarnPositionHealthFactorRow', () => {
  it('drops the status tag of a healthy loan but keeps its green figure', () => {
    render(<EarnPositionHealthFactorRow meta={metaOf('success', 'Healthy')} />);
    expect(screen.queryByTestId('hf-status')).toBeNull();
    expect(screen.queryByText('Healthy')).toBeNull();
    expect(screen.getByTestId('hf-value').dataset.color).toBe('$textSuccess');
  });

  it.each([
    ['warning', 'Caution', '$textCaution'],
    ['critical', 'Risky', '$textCritical'],
  ] as const)('keeps the %s tag beside the figure', (badge, tag, color) => {
    render(<EarnPositionHealthFactorRow meta={metaOf(badge, tag)} />);
    expect(screen.getByTestId('hf-status').textContent).toBe(tag);
    expect(screen.getByTestId('hf-value').dataset.color).toBe(color);
  });
});
