/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { act, render, screen } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';

import { buildUSDaiProgressSteps } from './usdAiFundingStore';
import {
  USDaiNetworkFees,
  USDaiStepProgress,
  estimateUSDaiSingleRowMinWidth,
} from './USDaiNetworkFees';

let mockGtMd = false;
let mockLastLayout:
  | ((event: { nativeEvent: { layout: { width: number } } }) => void)
  | undefined;

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('../components/StakeProgress', () => ({
  StakeTaskProgress: ({
    steps,
  }: {
    steps: Array<{ id: string; label: string }>;
  }) => (
    <div data-testid="inline-stake-progress">
      {steps.map((s) => s.label).join(' | ')}
    </div>
  ),
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
    flexWrap,
    onLayout,
  }: {
    children?: ReactNode;
    testID?: string;
    flexWrap?: string;
    onLayout?: (event: { nativeEvent: { layout: { width: number } } }) => void;
  }) => {
    if (onLayout) mockLastLayout = onLayout;
    return (
      <div data-testid={testID} data-flex-wrap={flexWrap}>
        {children}
      </div>
    );
  };
  return {
    Icon: () => <span data-testid="step-icon" />,
    NumberSizeableText: Box,
    SizableText: Box,
    Spinner: () => <span data-testid="step-spinner" />,
    Stack: Box,
    XStack: Box,
    YStack: Box,
    useMedia: () => ({ gtMd: mockGtMd }),
  };
});

beforeEach(() => {
  mockGtMd = false;
  mockLastLayout = undefined;
});

it('labels a sponsored swap separately from unquoted approval, mint and stake fees', () => {
  const props = {
    swapFee: 0,
    currency: '$',
    needsSwapApproval: false,
    mintLabel: 'Mint',
  };
  const { container, rerender } = render(
    <USDaiNetworkFees {...props} route="route_c_pyusd_mint" />,
  );
  expect(container.textContent).toContain(
    `${ETranslations.global_swap} · ${ETranslations.global_est_network_fee}0`,
  );
  expect(container.textContent).toContain(
    `${ETranslations.global_approve} · Mint · ${ETranslations.earn_deposit} · ${ETranslations.tx_confirm_fee_unavailable__title}`,
  );
  rerender(
    <USDaiNetworkFees
      {...props}
      route="route_c_pyusd_mint"
      resumeFrom="USDai"
    />,
  );
  expect(container.textContent).not.toContain(ETranslations.global_swap);
  expect(container.textContent).not.toContain('Mint');
  expect(container.textContent).toContain(ETranslations.earn_deposit);
  rerender(<USDaiNetworkFees {...props} route="route_a_direct_susdai" />);
  expect(container.textContent).not.toContain(
    ETranslations.tx_confirm_fee_unavailable__title,
  );
});

it.each([
  {
    localeName: 'English',
    labels: {
      approve: 'Approve',
      approveSwap: 'Approve and Swap',
      swap: 'Swap',
      mint: 'Mint',
      deposit: 'Deposit',
    },
  },
  {
    localeName: 'Chinese',
    labels: {
      approve: '授权',
      approveSwap: '授权并交易',
      swap: '兑换',
      mint: 'Mint',
      deposit: '认购',
    },
  },
])(
  'renders compact wrapped progress on 375pt/390pt/modal viewports for 4- and 5-step $localeName flows and inline when 3-step fits (OK-69512)',
  ({ labels }) => {
    const fiveSteps = buildUSDaiProgressSteps({
      route: 'route_c_pyusd_mint',
      isRunning: false,
      needsSwapApproval: true,
      approvals: { pyusd: 'required', usdAi: 'required' },
      labels,
    });
    expect(fiveSteps).toHaveLength(5);
    expect(estimateUSDaiSingleRowMinWidth(fiveSteps)).toBeGreaterThan(307);

    const view = render(<USDaiStepProgress steps={fiveSteps} />);
    [307, 322, 380].forEach((innerWidth) => {
      act(() => {
        mockLastLayout?.({ nativeEvent: { layout: { width: innerWidth } } });
      });
      expect(screen.queryByTestId('inline-stake-progress')).toBeNull();
      expect(screen.getByTestId('usdai-step-counter').textContent).toBe('1/5');
      expect(screen.getByTestId('usdai-step-active-label').textContent).toBe(
        `1. ${labels.approveSwap}`,
      );
      expect(screen.getByTestId('usdai-step-trail').dataset.flexWrap).toBe(
        'wrap',
      );
      expect(screen.getByTestId('earn-task-step-stake-waiting')).toBeTruthy();
    });

    // 4-step flow also uses compact wrapped view so every step remains visible
    const fourSteps = buildUSDaiProgressSteps({
      route: 'route_c_pyusd_mint',
      isRunning: false,
      approvals: { pyusd: 'satisfied', usdAi: 'required' },
      labels,
    });
    expect(fourSteps).toHaveLength(4);
    view.rerender(<USDaiStepProgress steps={fourSteps} />);
    expect(screen.getByTestId('usdai-step-counter').textContent).toBe('1/4');

    // Short 3-step flow fits inline on 307pt (375pt screen) and 380pt modal
    const threeSteps = buildUSDaiProgressSteps({
      route: 'route_c_pyusd_mint',
      isRunning: false,
      approvals: { pyusd: 'satisfied', usdAi: 'satisfied' },
      labels,
    });
    expect(threeSteps).toHaveLength(3);
    view.rerender(<USDaiStepProgress steps={threeSteps} />);
    act(() => {
      mockLastLayout?.({ nativeEvent: { layout: { width: 307 } } });
    });
    expect(screen.getByTestId('inline-stake-progress')).toBeTruthy();

    // Long 3-step flow with "Approve and Swap" uses compact on 307pt and 322pt; English also stays compact at 380pt modal width
    const longThreeSteps = buildUSDaiProgressSteps({
      route: 'route_c_pyusd_mint',
      isRunning: false,
      needsSwapApproval: true,
      approvals: { pyusd: 'satisfied', usdAi: 'satisfied' },
      labels,
    });
    view.rerender(<USDaiStepProgress steps={longThreeSteps} />);
    [307, 322].forEach((narrowWidth) => {
      act(() => {
        mockLastLayout?.({ nativeEvent: { layout: { width: narrowWidth } } });
      });
      expect(screen.queryByTestId('inline-stake-progress')).toBeNull();
      expect(screen.getByTestId('usdai-step-counter').textContent).toBe('1/3');
    });
    act(() => {
      mockLastLayout?.({ nativeEvent: { layout: { width: 380 } } });
    });
    if (labels.approveSwap === 'Approve and Swap') {
      expect(screen.queryByTestId('inline-stake-progress')).toBeNull();
      expect(screen.getByTestId('usdai-step-counter').textContent).toBe('1/3');
    } else {
      expect(screen.getByTestId('inline-stake-progress')).toBeTruthy();
    }
  },
);
