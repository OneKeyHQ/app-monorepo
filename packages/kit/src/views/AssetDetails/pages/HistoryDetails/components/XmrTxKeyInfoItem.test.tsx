/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { XmrTxKeyInfoItem, useXmrSentTxKeys } from './TxDetailsInfoItem';

const mockGetXmrSentTxKeyStatus = jest.fn<Promise<unknown>, unknown[]>();
const mockRevealXmrHardwareTxKeys = jest.fn<Promise<unknown>, unknown[]>();
const mockCopyText = jest.fn();

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    servicePrivacyChain: {
      getXmrSentTxKeyStatus: (...args: unknown[]) =>
        mockGetXmrSentTxKeyStatus(...args),
      revealXmrHardwareTxKeys: (...args: unknown[]) =>
        mockRevealXmrHardwareTxKeys(...args),
    },
  },
}));

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));

jest.mock('@onekeyhq/components', () => ({
  Button: ({
    children,
    onPress,
    testID,
    loading,
  }: {
    children?: ReactNode;
    onPress?: () => void;
    testID?: string;
    loading?: boolean;
  }) => (
    <button
      type="button"
      data-testid={testID}
      data-loading={loading ? 'true' : 'false'}
      onClick={onPress}
    >
      {children}
    </button>
  ),
  IconButton: ({
    title,
    onPress,
  }: {
    title?: string;
    onPress?: () => void;
  }) => (
    <button type="button" onClick={onPress}>
      {title}
    </button>
  ),
  SizableText: ({ children }: { children?: ReactNode }) => (
    <span>{children}</span>
  ),
  Stack: ({ children, testID }: { children?: ReactNode; testID?: string }) => (
    <div data-testid={testID}>{children}</div>
  ),
  XStack: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  useClipboard: () => ({ copyText: mockCopyText }),
}));

function Harness({
  enabled = true,
  networkId = 'xmr--0',
  accountId = "hd-1--m/44'/128'/0'",
  txid = 'aa'.repeat(32),
  fallbackTxid,
}: {
  enabled?: boolean;
  networkId?: string;
  accountId?: string;
  txid?: string;
  fallbackTxid?: string;
}) {
  const xmrTxKeys = useXmrSentTxKeys({
    enabled,
    networkId,
    accountId,
    txid,
    fallbackTxid,
  });
  return <XmrTxKeyInfoItem xmrTxKeys={xmrTxKeys} testID="xmr-tx-key-row" />;
}

describe('XmrTxKeyInfoItem & useXmrSentTxKeys', () => {
  beforeEach(() => {
    mockGetXmrSentTxKeyStatus.mockReset();
    mockRevealXmrHardwareTxKeys.mockReset();
    mockCopyText.mockReset();
  });

  it('renders nothing when disabled or when no sent tx key exists', async () => {
    mockGetXmrSentTxKeyStatus.mockResolvedValue({ status: 'none' });
    const { rerender } = render(<Harness enabled={false} />);
    expect(screen.queryByTestId('xmr-tx-key-row')).toBeNull();
    expect(mockGetXmrSentTxKeyStatus).not.toHaveBeenCalled();

    rerender(<Harness enabled />);
    await waitFor(() => {
      expect(mockGetXmrSentTxKeyStatus).toHaveBeenCalledTimes(1);
    });
    expect(screen.queryByTestId('xmr-tx-key-row')).toBeNull();
  });

  it('shows software tx key (concatenating additionalTxKeys per Monero format) and copies the full key on click', async () => {
    const txKey = '22'.repeat(32);
    const additionalTxKey = '33'.repeat(32);
    const expectedExport = `${txKey}${additionalTxKey}`;
    mockGetXmrSentTxKeyStatus.mockResolvedValue({
      status: 'available',
      txKey,
      additionalTxKeys: [additionalTxKey],
    });

    render(<Harness />);

    await waitFor(() => {
      expect(screen.getByText(expectedExport)).toBeTruthy();
    });
    fireEvent.click(screen.getByRole('button', { name: 'global.copy' }));
    expect(mockCopyText).toHaveBeenCalledWith(expectedExport);
  });

  it('discards an in-flight hardware reveal if unmounted before it settles', async () => {
    let resolveReveal:
      | ((value: { txKey: string; additionalTxKeys: string[] }) => void)
      | undefined;
    mockGetXmrSentTxKeyStatus.mockResolvedValue({ status: 'requiresDevice' });
    mockRevealXmrHardwareTxKeys.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveReveal = resolve;
        }),
    );

    const { unmount } = render(<Harness accountId="hw-1--m/44'/128'/0'" />);
    const revealBtn = await screen.findByTestId('xmr-tx-key-row-reveal');
    fireEvent.click(revealBtn);
    unmount();

    resolveReveal?.({ txKey: '88'.repeat(32), additionalTxKeys: [] });
    await Promise.resolve();
    expect(screen.queryByText('88'.repeat(32))).toBeNull();
  });

  it('shows View button for hardware tx, reveals on click, and clears when tx changes', async () => {
    const txKey = '99'.repeat(32);
    const primaryTxid = 'ab'.repeat(32);
    const fallbackTxid = 'cd'.repeat(32);
    mockGetXmrSentTxKeyStatus
      .mockResolvedValueOnce({ status: 'none' })
      .mockResolvedValueOnce({ status: 'requiresDevice' })
      .mockResolvedValueOnce({ status: 'none' });
    mockRevealXmrHardwareTxKeys.mockResolvedValue({
      txKey,
      additionalTxKeys: [],
    });

    const { rerender } = render(
      <Harness
        accountId="hw-1--m/44'/128'/0'"
        txid={primaryTxid}
        fallbackTxid={fallbackTxid}
      />,
    );

    const revealBtn = await screen.findByTestId('xmr-tx-key-row-reveal');
    expect(mockRevealXmrHardwareTxKeys).not.toHaveBeenCalled();

    fireEvent.click(revealBtn);

    await waitFor(() => {
      expect(mockRevealXmrHardwareTxKeys).toHaveBeenCalledWith({
        networkId: 'xmr--0',
        accountId: "hw-1--m/44'/128'/0'",
        txid: fallbackTxid,
      });
      expect(screen.getByText(txKey)).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: 'global.copy' }));
    expect(mockCopyText).toHaveBeenCalledWith(txKey);

    // Navigating to a different tx clears the ephemeral revealed key.
    rerender(
      <Harness accountId="hw-1--m/44'/128'/0'" txid={'ef'.repeat(32)} />,
    );
    await waitFor(() => {
      expect(screen.queryByText(txKey)).toBeNull();
    });
  });
});
