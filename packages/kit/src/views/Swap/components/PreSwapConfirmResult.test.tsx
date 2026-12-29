/** @jest-environment jsdom */
import type { PropsWithChildren } from 'react';

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { opensSupportInPanel } from '@onekeyhq/kit/src/views/Intercom/client';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';
import type { ISwapStep } from '@onekeyhq/shared/types/swap/types';
import {
  ESwapStepStatus,
  ESwapStepType,
} from '@onekeyhq/shared/types/swap/types';

import PreSwapConfirmResult, {
  SwapTransactionResultStatus,
} from './PreSwapConfirmResult';

const mockLottiePause = jest.fn();
const mockLottieResume = jest.fn();
const mockCallOrder: string[] = [];
const mockDialogClose = jest.fn(async () => {
  mockCallOrder.push('close');
});

jest.mock('@onekeyhq/components', () => {
  function MockStack({
    children,
    testID,
    onPress,
  }: PropsWithChildren<{ testID?: string; onPress?: () => void }>) {
    return onPress ? (
      <button type="button" data-testid={testID} onClick={onPress}>
        {children}
      </button>
    ) : (
      <div data-testid={testID}>{children}</div>
    );
  }
  return {
    AnimatePresence: MockStack,
    Button: MockStack,
    Icon: ({ name }: { name: string }) => (
      <span data-testid="result-icon">{name}</span>
    ),
    Illustration: ({ name }: { name: string }) => (
      <span data-testid="result-illustration">{name}</span>
    ),
    LottieView: jest
      .requireActual<typeof import('react')>('react')
      .forwardRef(function MockLottie(_props, ref) {
        jest
          .requireActual<typeof import('react')>('react')
          .useImperativeHandle(ref, () => ({
            play: jest.fn(),
            pause: mockLottiePause,
            resume: mockLottieResume,
            reset: jest.fn(),
          }));
        return <span data-testid="result-lottie" />;
      }),
    SizableText: MockStack,
    XStack: MockStack,
    YStack: MockStack,
    useDialogInstance: () => ({ close: mockDialogClose }),
    useMedia: () => ({ md: false }),
  };
});
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceExplorer: { buildExplorerUrl: jest.fn().mockResolvedValue('') },
  },
}));
jest.mock('@onekeyhq/shared/src/config/appConfig', () => ({
  SUPPORT_URL: 'https://help.onekey.so',
}));
jest.mock('@onekeyhq/kit/src/views/Intercom/client', () => ({
  opensSupportInPanel: jest.fn(() => false),
  showIntercom: jest.fn(async () => {
    mockCallOrder.push('support');
  }),
}));
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openUrlExternal: jest.fn(),
}));
jest.mock('../utils/utils', () => ({
  truncateMiddle: (value: string) => value,
}));

const failedStep: ISwapStep = {
  type: ESwapStepType.SEND_TX,
  status: ESwapStepStatus.FAILED,
  errorMessage: 'rpc timeout',
};

describe('PreSwapConfirmResult', () => {
  it('closes the review dialog before opening support', async () => {
    mockCallOrder.length = 0;
    render(
      <PreSwapConfirmResult
        lastStep={failedStep}
        supportUrl="https://help.onekey.so/articles/1"
      />,
    );

    fireEvent.click(screen.getByText(ETranslations.swap_review_tx_failed_2));
    await waitFor(() => expect(mockCallOrder).toEqual(['close', 'support']));
  });

  it('keeps the review dialog beside the support panel', () => {
    mockCallOrder.length = 0;
    jest.mocked(opensSupportInPanel).mockReturnValueOnce(true);
    render(
      <PreSwapConfirmResult
        lastStep={failedStep}
        supportUrl="https://help.onekey.so/articles/1"
      />,
    );

    fireEvent.click(screen.getByText(ETranslations.swap_review_tx_failed_2));
    expect(mockCallOrder).toEqual(['support']);
  });

  it('offers Retry for an ordinary failed step', () => {
    const onConfirm = jest.fn();
    render(
      <PreSwapConfirmResult lastStep={failedStep} onConfirm={onConfirm} />,
    );

    expect(
      screen.getByText(ETranslations.swap_review_transaction_failed),
    ).toBeTruthy();
    expect(screen.getByText('rpc timeout')).toBeTruthy();
    expect(screen.getByTestId('result-illustration').textContent).toBe('XMark');
    const button = screen.getByText(ETranslations.global_retry);
    fireEvent.click(button);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('shows the check-activity state with Done after a result-unknown send', () => {
    // OK-64746: the tx may already be on chain, so the page must not read as
    // a plain failure nor invite a retry of the same swap.
    const onConfirm = jest.fn();
    render(
      <PreSwapConfirmResult
        lastStep={{
          ...failedStep,
          canRetry: false,
          submitResultUnknown: true,
          errorMessage:
            ETranslations.wallet_transaction_maybe_already_submitted_check_activity__msg,
        }}
        onConfirm={onConfirm}
      />,
    );

    expect(
      screen.getByText(
        ETranslations.wallet_transaction_maybe_already_submitted_check_activity__msg,
      ),
    ).toBeTruthy();
    expect(
      screen.queryByText(ETranslations.swap_review_transaction_failed),
    ).toBeNull();
    expect(screen.queryByText(ETranslations.global_retry)).toBeNull();
    expect(screen.queryByTestId('result-illustration')).toBeNull();
    expect(screen.getByTestId('result-lottie')).toBeTruthy();
    fireEvent.click(screen.getByText(ETranslations.global_done));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('opens only the explorer URL for the displayed network and transaction', async () => {
    const buildUrl = jest.spyOn(
      backgroundApiProxy.serviceExplorer,
      'buildExplorerUrl',
    );
    const first = Promise.withResolvers<string>();
    const second = Promise.withResolvers<string>();
    buildUrl
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const receipt = (networkId: string, txHash: string) => (
      <PreSwapConfirmResult
        lastStep={{
          type: ESwapStepType.SEND_TX,
          status: ESwapStepStatus.PENDING,
          txHash,
        }}
        fromToken={{ networkId, contractAddress: '', symbol: '', decimals: 0 }}
      />
    );
    const view = render(receipt('evm--1', '0xfirst'));
    view.rerender(receipt('evm--56', '0xsecond'));
    expect(buildUrl).toHaveBeenLastCalledWith({
      networkId: 'evm--56',
      type: 'transaction',
      param: '0xsecond',
    });
    fireEvent.click(screen.getByTestId('transaction-result-explorer'));
    expect(openUrlExternal).not.toHaveBeenCalled();
    await act(async () => second.resolve('https://example.org/tx/second'));
    await act(async () => first.resolve('https://example.org/tx/first'));
    fireEvent.click(screen.getByTestId('transaction-result-explorer'));
    expect(openUrlExternal).toHaveBeenCalledWith(
      'https://example.org/tx/second',
    );
  });

  it('shows processing before an order has a transaction hash', () => {
    render(
      <PreSwapConfirmResult
        lastStep={{
          type: ESwapStepType.SEND_TX,
          status: ESwapStepStatus.PENDING,
        }}
        pendingTitle={ETranslations.global_processing}
        showPendingHistoryHint={false}
      />,
    );
    expect(screen.getByText(ETranslations.global_processing)).toBeTruthy();
    expect(
      screen.queryByText(ETranslations.feedback_transaction_submitted),
    ).toBeNull();
    expect(screen.queryByText(ETranslations.swap_review_tx_pending)).toBeNull();
  });

  it('stacks primary and secondary actions vertically when actionsLayout is column', () => {
    const onConfirm = jest.fn();
    const onSecondary = jest.fn();
    render(
      <PreSwapConfirmResult
        lastStep={{
          type: ESwapStepType.SEND_TX,
          status: ESwapStepStatus.SUCCESS,
        }}
        actionsLayout="column"
        confirmButtonTestID="earn-deposit-done"
        successTitle={ETranslations.feedback_transaction_submitted}
        showSuccessHistoryHint={false}
        onConfirm={onConfirm}
        secondaryAction={{
          label: ETranslations.earn_my_portfolio__title,
          onPress: onSecondary,
          testID: 'earn-deposit-done-portfolio',
        }}
      >
        <div>Unitas USDu Vault</div>
      </PreSwapConfirmResult>,
    );

    expect(
      screen.getByText(ETranslations.feedback_transaction_submitted),
    ).toBeTruthy();
    expect(screen.queryByText(ETranslations.swap_review_tx_success)).toBeNull();
    expect(screen.getByText('Unitas USDu Vault')).toBeTruthy();

    const buttons = screen.getAllByRole('button');
    expect(buttons[0]?.getAttribute('data-testid')).toBe('earn-deposit-done');
    expect(buttons[1]?.getAttribute('data-testid')).toBe(
      'earn-deposit-done-portfolio',
    );

    fireEvent.click(buttons[0]);
    fireEvent.click(buttons[1]);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onSecondary).toHaveBeenCalledTimes(1);
  });
});

describe('SwapTransactionResultStatus', () => {
  beforeEach(() => {
    mockLottiePause.mockClear();
    mockLottieResume.mockClear();
  });

  it('holds the pending hourglass while paused and resumes it after', () => {
    const { rerender } = render(
      <SwapTransactionResultStatus status="pending" />,
    );
    expect(mockLottiePause).not.toHaveBeenCalled();
    expect(mockLottieResume).not.toHaveBeenCalled();

    rerender(<SwapTransactionResultStatus status="pending" paused />);
    expect(mockLottiePause).toHaveBeenCalledTimes(1);

    rerender(<SwapTransactionResultStatus status="pending" />);
    expect(mockLottieResume).toHaveBeenCalledTimes(1);
  });

  it('starts held when it mounts paused', () => {
    render(<SwapTransactionResultStatus status="pending" paused />);
    expect(mockLottiePause).toHaveBeenCalledTimes(1);
  });
});
