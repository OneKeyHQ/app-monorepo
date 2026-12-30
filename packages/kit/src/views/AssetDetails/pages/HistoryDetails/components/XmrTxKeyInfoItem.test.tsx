/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { XmrTxKeyInfoItem, useXmrSentTxKeys } from './TxDetailsInfoItem';

const mockStatus = jest.fn<Promise<unknown>, unknown[]>();
const mockReveal = jest.fn<Promise<unknown>, unknown[]>();
const mockCopy = jest.fn();

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    servicePrivacyChain: {
      getXmrSentTxKeyStatus: (...args: unknown[]) => mockStatus(...args),
      revealXmrHardwareTxKeys: (...args: unknown[]) => mockReveal(...args),
    },
  },
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => ({
  Button: ({
    children,
    onPress,
    testID,
  }: {
    children?: ReactNode;
    onPress?: () => void;
    testID?: string;
  }) => (
    <button type="button" data-testid={testID} onClick={onPress}>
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
  useClipboard: () => ({ copyText: mockCopy }),
}));

function Harness(props: {
  enabled?: boolean;
  accountId?: string;
  txid?: string;
  fallbackTxid?: string;
}) {
  const xmrTxKeys = useXmrSentTxKeys({
    enabled: props.enabled ?? true,
    networkId: 'xmr--0',
    accountId: props.accountId ?? "hd-1--m/44'/128'/0'",
    txid: props.txid ?? 'aa'.repeat(32),
    fallbackTxid: props.fallbackTxid,
  });
  return <XmrTxKeyInfoItem xmrTxKeys={xmrTxKeys} testID="xmr-tx-key-row" />;
}

describe('XmrTxKeyInfoItem & useXmrSentTxKeys', () => {
  beforeEach(() => {
    mockStatus.mockReset();
    mockReveal.mockReset();
    mockCopy.mockReset();
  });

  it('hides when disabled or absent, and shows/copies concatenated software tx key', async () => {
    mockStatus.mockResolvedValueOnce({ status: 'none' });
    const { rerender } = render(<Harness enabled={false} />);
    expect(screen.queryByTestId('xmr-tx-key-row')).toBeNull();
    expect(mockStatus).not.toHaveBeenCalled();

    rerender(<Harness enabled />);
    await waitFor(() => expect(mockStatus).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('xmr-tx-key-row')).toBeNull();

    const fullKey = `${'22'.repeat(32)}${'33'.repeat(32)}`;
    mockStatus.mockResolvedValueOnce({
      status: 'available',
      txKey: '22'.repeat(32),
      additionalTxKeys: ['33'.repeat(32)],
    });
    rerender(<Harness enabled txid={'bb'.repeat(32)} />);
    await waitFor(() => expect(screen.getByText(fullKey)).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'global.copy' }));
    expect(mockCopy).toHaveBeenCalledWith(fullKey);
  });

  it('reveals hardware key via fallbackTxid, clears on tx change, and ignores post-unmount reveal', async () => {
    const txKey = '99'.repeat(32);
    const fallbackTxid = 'cd'.repeat(32);
    mockStatus
      .mockResolvedValueOnce({ status: 'none' })
      .mockResolvedValueOnce({ status: 'requiresDevice' })
      .mockResolvedValueOnce({ status: 'none' });
    mockReveal.mockResolvedValueOnce({ txKey, additionalTxKeys: [] });

    const { rerender } = render(
      <Harness
        accountId="hw-1--m/44'/128'/0'"
        txid={'ab'.repeat(32)}
        fallbackTxid={fallbackTxid}
      />,
    );
    fireEvent.click(await screen.findByTestId('xmr-tx-key-row-reveal'));
    await waitFor(() => {
      expect(mockReveal).toHaveBeenCalledWith({
        networkId: 'xmr--0',
        accountId: "hw-1--m/44'/128'/0'",
        txid: fallbackTxid,
      });
      expect(screen.getByText(txKey)).toBeTruthy();
    });
    fireEvent.click(screen.getByRole('button', { name: 'global.copy' }));
    expect(mockCopy).toHaveBeenCalledWith(txKey);

    rerender(
      <Harness accountId="hw-1--m/44'/128'/0'" txid={'ef'.repeat(32)} />,
    );
    await waitFor(() => expect(screen.queryByText(txKey)).toBeNull());

    let settle:
      | ((v: { txKey: string; additionalTxKeys: string[] }) => void)
      | undefined;
    mockStatus.mockResolvedValueOnce({ status: 'requiresDevice' });
    mockReveal.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          settle = resolve;
        }),
    );
    const { unmount } = render(<Harness accountId="hw-1--m/44'/128'/0'" />);
    fireEvent.click(await screen.findByTestId('xmr-tx-key-row-reveal'));
    unmount();
    settle?.({ txKey: '88'.repeat(32), additionalTxKeys: [] });
    await Promise.resolve();
    expect(screen.queryByText('88'.repeat(32))).toBeNull();
  });
});
