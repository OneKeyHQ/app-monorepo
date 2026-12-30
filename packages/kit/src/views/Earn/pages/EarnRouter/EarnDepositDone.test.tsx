/** @jest-environment jsdom */

import type { PropsWithChildren, ReactNode } from 'react';
import { isValidElement } from 'react';

import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';

import { Dialog } from '@onekeyhq/components';
import { waitForTxFinalStatus } from '@onekeyhq/kit/src/utils/waitForTxFinalStatus';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { EarnDepositDone, showEarnDepositDoneDialog } from './EarnDepositDone';

const mockDialogClose = jest.fn();

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => true }));
jest.mock('@onekeyhq/shared/src/utils/numberUtils', () => ({
  numberFormat: (value: string) => value,
}));
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openUrlExternal: jest.fn(),
}));
jest.mock('@onekeyhq/kit/src/views/Intercom/client', () => ({
  opensSupportInPanel: jest.fn(() => false),
  showIntercom: jest.fn(),
}));
jest.mock('@onekeyhq/kit/src/utils/waitForTxFinalStatus', () => ({
  waitForTxFinalStatus: jest.fn(() => new Promise(() => undefined)),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceExplorer: {
      buildExplorerUrl: jest.fn().mockResolvedValue('https://scan.test/tx/0x1'),
    },
  },
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
    role,
    'aria-label': label,
    onPress,
  }: PropsWithChildren<{
    testID?: string;
    role?: string;
    'aria-label'?: string;
    onPress?: () => void;
  }>) =>
    onPress ? (
      <button
        type="button"
        data-testid={testID}
        role={role}
        aria-label={label}
        onClick={onPress}
      >
        {children}
      </button>
    ) : (
      <div data-testid={testID} role={role} aria-label={label}>
        {children}
      </div>
    );
  return {
    AnimatePresence: Box,
    Button: Box,
    Dialog: {
      show: jest.fn(() => ({ close: mockDialogClose })),
    },
    Icon: () => null,
    Illustration: () => null,
    Image: ({ source }: { source: { uri: string } }) => (
      <img alt="" src={source.uri} />
    ),
    LottieView: jest
      .requireActual<typeof import('react')>('react')
      .forwardRef(function MockLottie() {
        return <span data-testid="result-lottie" />;
      }),
    SizableText: Box,
    XStack: Box,
    YStack: Box,
    useDialogInstance: () => ({ close: mockDialogClose }),
    useMedia: () => ({ md: false }),
  };
});
jest.mock('../../../Staking/components/UniversalStake/EarnFormSummary', () => ({
  EarnOutcomeRow: ({ outcome }: { outcome: { label: string } }) => (
    <div>{outcome.label}</div>
  ),
}));
jest.mock('../../components/desktopHome/earnDesktopHomeCopy', () => ({
  useEarnDesktopHomeCopy: () => ({
    depositedTo: (amount: string, target: string) => `${amount} to ${target}`,
  }),
}));

const info = {
  amount: '1.9727',
  symbol: 'USDC',
  target: 'Morpho Pangolins USDC',
  targetLogoURI: 'https://example.test/morpho.png',
  outcome: { label: 'Est. annual earnings', values: [{ main: '0.074 USDC' }] },
};

beforeEach(() => {
  jest.clearAllMocks();
  platformEnv.isNative = false;
});

it('renders the compact result receipt with vertically stacked Done and My portfolio actions', () => {
  const portfolio = jest.fn();
  const done = jest.fn();
  render(<EarnDepositDone info={info} onPortfolio={portfolio} onDone={done} />);

  expect(
    screen.getByText(ETranslations.feedback_transaction_submitted),
  ).toBeTruthy();
  const row = screen.getByRole('group', {
    name: '1.9727 USDC to Morpho Pangolins USDC',
  });
  expect(within(row).getByText('Morpho Pangolins USDC')).toBeTruthy();
  expect(within(row).getByText('1.9727 USDC')).toBeTruthy();
  expect(within(row).getByRole('presentation').getAttribute('src')).toBe(
    'https://example.test/morpho.png',
  );
  expect(screen.getByText('Est. annual earnings')).toBeTruthy();

  const buttons = screen.getAllByRole('button');
  expect(buttons[0]?.getAttribute('data-testid')).toBe('earn-deposit-done');
  expect(buttons[1]?.getAttribute('data-testid')).toBe(
    'earn-deposit-done-portfolio',
  );

  fireEvent.click(screen.getByTestId('earn-deposit-done'));
  fireEvent.click(screen.getByTestId('earn-deposit-done-portfolio'));
  expect(done).toHaveBeenCalledTimes(1);
  expect(portfolio).toHaveBeenCalledTimes(1);
});

it('tracks on-chain status and renders the explorer link when txid context is present', async () => {
  render(
    <EarnDepositDone
      info={{
        ...info,
        txid: '0x1234567890abcdef',
        networkId: 'evm--56',
        accountId: 'hd-1--0',
      }}
      onPortfolio={jest.fn()}
      onDone={jest.fn()}
    />,
  );

  expect(waitForTxFinalStatus).toHaveBeenCalledWith(
    expect.objectContaining({
      accountId: 'hd-1--0',
      networkId: 'evm--56',
      txid: '0x1234567890abcdef',
    }),
  );
  await waitFor(() =>
    expect(
      screen
        .getByTestId('transaction-result-explorer')
        .hasAttribute('disabled'),
    ).toBe(false),
  );
});

it('opens the compact dialog and closes it when My portfolio is pressed', () => {
  const portfolio = jest.fn();
  void showEarnDepositDoneDialog({
    info,
    portfolioLabel: ETranslations.earn_my_portfolio__title,
    onPortfolio: portfolio,
  });

  const dialogConfig = jest.mocked(Dialog.show).mock.calls[0]?.[0];
  expect(dialogConfig?.showFooter).toBe(false);
  const content: ReactNode = dialogConfig?.renderContent;
  if (!isValidElement(content)) {
    throw new OneKeyLocalError('Expected dialog content element');
  }
  render(content);
  fireEvent.click(screen.getByTestId('earn-deposit-done-portfolio'));
  expect(mockDialogClose).toHaveBeenCalledTimes(1);
  expect(portfolio).toHaveBeenCalledTimes(1);
});
