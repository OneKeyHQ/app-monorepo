/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { ERevokeTxStatus } from '@onekeyhq/shared/types/approval';

import { ApprovalManagementTestIDs } from '../testIDs';

import BulkRevoke from './BulkRevoke';

import type { usePrimeFreeTrialUsage } from '../../Prime/hooks/usePrimeFreeTrialUsage';

type IUsageHook = ReturnType<typeof usePrimeFreeTrialUsage>;
const mockStartUsage = jest.fn<
  ReturnType<IUsageHook['startUsage']>,
  Parameters<IUsageHook['startUsage']>
>();
const mockSettleUsage = jest.fn<
  ReturnType<IUsageHook['settleUsage']>,
  Parameters<IUsageHook['settleUsage']>
>();
const mockPrepareRetryUsage = jest.fn<
  ReturnType<IUsageHook['prepareRetryUsage']>,
  Parameters<IUsageHook['prepareRetryUsage']>
>();

jest.mock('../../Prime/hooks/usePrimeFreeTrialUsage', () => ({
  usePrimeFreeTrialUsage: () => ({
    startUsage: mockStartUsage,
    settleUsage: mockSettleUsage,
    prepareRetryUsage: mockPrepareRetryUsage,
  }),
  isPrimeFreeTrialUserCancelError: (error: { code?: number }) =>
    error?.code === 822,
}));
jest.mock('../../Prime/components/PrimeFreeTrialRemainingHint', () => ({
  PrimeFreeTrialRemainingHint: () => null,
}));

const mockPopStack = jest.fn();
const mockBatchSignAndSendTransaction = jest.fn<Promise<unknown>, unknown[]>();
const mockGetNextNonce = jest.fn<Promise<number>, unknown[]>(async () => 1);
type IRefreshTxParams = {
  accountId: string;
  networkId: string;
  unsignedTx: IUnsignedTxPro;
};
// As most networks answer: the tx as it is.
const mockKeepTx = async ({ unsignedTx }: IRefreshTxParams) => unsignedTx;
const mockRefreshExpiringUnsignedTx = jest.fn<
  Promise<IUnsignedTxPro>,
  [IRefreshTxParams]
>(mockKeepTx);
const mockBuildEstimateFeeParams = jest.fn(
  async ({ encodedTx }: { encodedTx: unknown }) => ({
    encodedTx,
    estimateFeeParams: undefined,
  }),
);
const mockTronNetworkId = 'tron--0x2b6653dc';
// The native balance of each network, and what each tx pays, by the id of
// its encoded tx. A tx that is not listed pays nothing.
let mockNativeBalances: Record<string, string> = {};
let mockFeeNativeByTx: Record<string, string> = {};
type IEstimateFeeParams = {
  networkId: string;
  encodedTx: { to?: string; txID?: string };
};
const mockEstimateFeeResult = async ({
  networkId,
  encodedTx,
}: IEstimateFeeParams) => {
  const symbol = networkId === mockTronNetworkId ? 'TRX' : 'ETH';
  return {
    common: {
      baseFee: '0',
      feeDecimals: 18,
      feeSymbol: symbol,
      nativeDecimals: 18,
      nativeSymbol: symbol,
      nativeTokenPrice: 1,
    },
    gas: [
      {
        gasPrice:
          mockFeeNativeByTx[encodedTx.txID ?? encodedTx.to ?? ''] ?? '0',
        gasLimit: '1',
      },
    ],
  };
};
const mockEstimateFee = jest.fn<
  ReturnType<typeof mockEstimateFeeResult>,
  [IEstimateFeeParams]
>(mockEstimateFeeResult);
const mockUpdateUnsignedTx = jest.fn(
  async ({
    unsignedTx,
  }: {
    unsignedTx: IUnsignedTxPro;
    nonceInfo?: { nonce: number };
  }) => unsignedTx,
);
const mockFormatMessage = jest.fn(
  ({ id }: { id: string }, _values?: Record<string, unknown>) => id,
);
// Every string rendered through SizableText, so a test can assert on frames
// that are already gone by the time waitFor settles (e.g. a stale progress
// index painted for one render).
const mockRenderedTexts: string[] = [];
let mockRouteParams: {
  unsignedTxs: IUnsignedTxPro[];
  contractMap: Record<string, unknown>;
} = { unsignedTxs: [], contractMap: {} };

jest.mock('react-intl', () => {
  // Stable like the real hook's return value: the page keys its revoke loop
  // on `intl`, so a fresh object per render would restart the loop.
  const intl = {
    formatMessage: (...args: Parameters<typeof mockFormatMessage>) =>
      mockFormatMessage(...args),
  };
  return { useIntl: () => intl };
});

jest.mock('@react-navigation/core', () => ({
  useRoute: () => ({ params: mockRouteParams }),
}));

jest.mock('../../../hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ popStack: mockPopStack }),
}));

jest.mock('../../../hooks/usePromiseResult', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    usePromiseResult: (method: () => Promise<unknown>, deps: unknown[]) => {
      React.useEffect(() => {
        void method();
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, deps);
      return { result: undefined, isLoading: false, run: method };
    },
  };
});

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsPersistAtom: () => [{ currencyInfo: { symbol: '$' } }],
}));

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    prime: { usage: { bulkRevokeSuccess: jest.fn() } },
  },
}));

jest.mock('@onekeyhq/shared/src/utils/feeUtils', () => ({
  calculateFeeForSend: ({
    feeInfo,
  }: {
    feeInfo: { gas?: { gasPrice: string } };
  }) => {
    const feeNative = feeInfo.gas?.gasPrice ?? '0';
    return {
      total: feeNative,
      totalNative: feeNative,
      totalFiat: '0',
      totalNativeForDisplay: feeNative,
      totalFiatForDisplay: '0',
    };
  },
}));

jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceToken: {
      getNativeTokenAddress: jest.fn(async () => ''),
      fetchTokensDetails: jest.fn(
        async ({ networkId }: { networkId: string }) => [
          {
            balanceParsed: mockNativeBalances[networkId] ?? '1',
            info: {
              symbol: networkId === mockTronNetworkId ? 'TRX' : 'ETH',
            },
          },
        ],
      ),
    },
    serviceNetwork: {
      getVaultSettings: jest.fn(
        async ({ networkId }: { networkId: string }) => ({
          nonceRequired: networkId !== mockTronNetworkId,
        }),
      ),
    },
    serviceAccount: {
      getAccountAddressForApi: jest.fn(async () => '0xaccount'),
    },
    serviceGas: {
      buildEstimateFeeParams: (
        ...args: Parameters<typeof mockBuildEstimateFeeParams>
      ) => mockBuildEstimateFeeParams(...args),
      estimateFee: (params: IEstimateFeeParams) => mockEstimateFee(params),
    },
    serviceSend: {
      preCheckIsFeeInfoOverflow: jest.fn(async () => false),
      getNextNonce: (...args: unknown[]) => mockGetNextNonce(...args),
      updateUnsignedTx: (...args: Parameters<typeof mockUpdateUnsignedTx>) =>
        mockUpdateUnsignedTx(...args),
      batchSignAndSendTransaction: (...args: unknown[]) =>
        mockBatchSignAndSendTransaction(...args),
      refreshExpiringUnsignedTx: (params: IRefreshTxParams) =>
        mockRefreshExpiringUnsignedTx(params),
    },
  },
}));

jest.mock('../components/BulkRevokeItem', () => ({
  __esModule: true,
  default: ({
    unsignedTx,
    revokeTxsStatusMap,
  }: {
    unsignedTx: { uuid?: string };
    revokeTxsStatusMap: Record<
      string,
      { status: string; skippedReason?: string }
    >;
  }) => (
    <div
      data-reason={revokeTxsStatusMap[unsignedTx.uuid ?? '']?.skippedReason}
      data-testid={`revoke-item-${unsignedTx.uuid ?? ''}`}
    >
      {revokeTxsStatusMap[unsignedTx.uuid ?? '']?.status ?? 'Pending'}
    </div>
  ),
}));

jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  // The real Page fires onClose from its unmount cleanup (PageLifeCycle).
  const Page = ({
    children,
    onClose,
  }: {
    children?: ReactNode;
    onClose?: () => void;
  }) => {
    const onCloseRef = React.useRef(onClose);
    onCloseRef.current = onClose;
    React.useEffect(() => () => onCloseRef.current?.(), []);
    return <div data-testid="page">{children}</div>;
  };
  Page.Header = ({ title }: { title?: string }) => <h1>{title}</h1>;
  Page.Body = Box;
  Page.Footer = Box;
  Page.FooterActions = ({
    cancelButton,
    children,
    onConfirm,
    onConfirmText,
  }: {
    cancelButton?: ReactNode;
    children?: ReactNode;
    onConfirm?: () => void;
    onConfirmText?: string;
  }) => (
    <div>
      {children}
      {cancelButton}
      <button
        data-testid="page-footer-confirm"
        onClick={() => onConfirm?.()}
        type="button"
      >
        {onConfirmText}
      </button>
    </div>
  );
  return {
    Accordion: Box,
    Notice: ({ title }: { title?: string }) => <div>{title}</div>,
    Button: ({
      children,
      onPress,
      testID,
    }: {
      children?: ReactNode;
      onPress?: () => void;
      testID?: string;
    }) => (
      <button data-testid={testID} onClick={() => onPress?.()} type="button">
        {children}
      </button>
    ),
    Dialog: { show: jest.fn() },
    NumberSizeableText: ({ children }: { children?: ReactNode }) => (
      <span>{children}</span>
    ),
    Page,
    SizableText: ({ children }: { children?: ReactNode }) => {
      if (typeof children === 'string') {
        mockRenderedTexts.push(children);
      }
      return <span>{children}</span>;
    },
    Stack: Box,
    XStack: Box,
    YStack: Box,
    getCurrentVisibilityState: () => true,
    onVisibilityStateChange: () => () => {},
  };
});

function createTx(uuid: string): IUnsignedTxPro {
  return {
    uuid,
    accountId: "hd-1--m/44'/60'/0'/0/0",
    networkId: 'evm--1',
    encodedTx: { to: uuid, data: '0x' },
  } as unknown as IUnsignedTxPro;
}

const TRON = mockTronNetworkId;
const TRON_ACCOUNT = "hd-1--m/44'/195'/0'/0/0";

// A revoke on TRON as it is queued: built before the page opened.
function createTronTx(uuid: string): IUnsignedTxPro {
  return {
    uuid,
    accountId: TRON_ACCOUNT,
    networkId: TRON,
    encodedTx: { txID: `stale-${uuid}` },
    approveInfo: { spender: 'TSpender', amount: '0' },
  } as unknown as IUnsignedTxPro;
}

const signResultOf = (uuid: string) => [{ signedTx: { txid: `txid-${uuid}` } }];

const ETH = 'evm--1';

// What each revoke pays, by its uuid.
function setFees(fees: Record<string, string>) {
  mockFeeNativeByTx = {};
  Object.entries(fees).forEach(([uuid, feeNative]) => {
    // An EVM tx is told by its target, a TRON tx by its id.
    mockFeeNativeByTx[uuid] = feeNative;
    mockFeeNativeByTx[`stale-${uuid}`] = feeNative;
  });
}

// Every revoke that reaches signing is signed.
function signEveryTx() {
  mockBatchSignAndSendTransaction.mockImplementation(async (params) =>
    signResultOf(
      (params as { unsignedTxs: IUnsignedTxPro[] }).unsignedTxs[0].uuid ?? '',
    ),
  );
}

function statusOf(uuid: string) {
  return screen.getByTestId(`revoke-item-${uuid}`).textContent;
}

function reasonOf(uuid: string) {
  return screen.getByTestId(`revoke-item-${uuid}`).getAttribute('data-reason');
}

function estimatedNetworks() {
  return mockEstimateFee.mock.calls.map(([params]) => params.networkId);
}

async function startAndWaitUntilFinished() {
  render(<BulkRevoke />);
  fireEvent.click(getConfirmButton());
  await waitFor(() =>
    expect(getConfirmButton().textContent).toBe(ETranslations.global_finish),
  );
}

// The txs handed to signing, in the order they were handed.
function signedUnsignedTxs() {
  return mockBatchSignAndSendTransaction.mock.calls.map(
    ([params]) => (params as { unsignedTxs: IUnsignedTxPro[] }).unsignedTxs[0],
  );
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

// Mirrors the hardware SDK's "Action cancelled by user on call queue" (822),
// which the page treats as a plain failure rather than an interrupt.
const cancelledError = {
  code: 822,
  message: 'Action cancelled by user on call queue',
};

async function flushAsyncWork() {
  await act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });
  });
}

function getCancelRetryButton() {
  return screen.getByTestId(ApprovalManagementTestIDs.bulkRevokeCancelRetryBtn);
}

function getConfirmButton() {
  return screen.getByTestId('page-footer-confirm');
}

beforeEach(() => {
  jest.clearAllMocks();
  mockStartUsage
    .mockReset()
    .mockResolvedValue({ status: 'granted', usageId: 'trial-1' });
  mockSettleUsage.mockReset().mockResolvedValue(undefined);
  mockPrepareRetryUsage.mockReset().mockResolvedValue({
    proceed: true,
    usageId: 'trial-1',
    isNewUsage: false,
  });
  mockBatchSignAndSendTransaction.mockReset();
  mockGetNextNonce.mockReset().mockResolvedValue(1);
  mockRefreshExpiringUnsignedTx.mockReset().mockImplementation(mockKeepTx);
  mockEstimateFee.mockReset().mockImplementation(mockEstimateFeeResult);
  mockNativeBalances = {};
  mockFeeNativeByTx = {};
  mockRenderedTexts.length = 0;
});

describe('BulkRevoke cancel / retry', () => {
  it('aborts and leaves the page when cancel is pressed while a run is still in progress', async () => {
    const pendingSign = createDeferred<unknown>();
    mockBatchSignAndSendTransaction
      .mockRejectedValueOnce(cancelledError)
      .mockReturnValueOnce(pendingSign.promise);
    mockRouteParams = {
      unsignedTxs: [createTx('tx-1'), createTx('tx-2')],
      contractMap: {},
    };

    render(<BulkRevoke />);
    expect(mockBatchSignAndSendTransaction).not.toHaveBeenCalled();
    fireEvent.click(getConfirmButton());

    await waitFor(() =>
      expect(mockBatchSignAndSendTransaction).toHaveBeenCalledTimes(2),
    );
    expect(screen.getByTestId('revoke-item-tx-1').textContent).toBe(
      ERevokeTxStatus.Failed,
    );
    const cancelButton = getCancelRetryButton();
    expect(cancelButton.textContent).toBe(ETranslations.global_close);

    fireEvent.click(cancelButton);

    expect(mockPopStack).toHaveBeenCalledTimes(1);

    // The device call that was in flight settles later; the aborted run must
    // neither restart nor sign anything else.
    await act(async () => {
      pendingSign.reject(cancelledError);
    });
    await flushAsyncWork();
    expect(mockBatchSignAndSendTransaction).toHaveBeenCalledTimes(2);
    expect(mockStartUsage).toHaveBeenCalledTimes(1);
    expect(mockPrepareRetryUsage).not.toHaveBeenCalled();
    expect(mockSettleUsage).toHaveBeenCalledWith(
      'trial-1',
      'cancelled',
      undefined,
    );
  });

  it('aborts when cancel is pressed while the run is paused', async () => {
    const pendingSign = createDeferred<unknown>();
    mockBatchSignAndSendTransaction
      .mockRejectedValueOnce(cancelledError)
      .mockReturnValueOnce(pendingSign.promise);
    mockRouteParams = {
      unsignedTxs: [createTx('tx-1'), createTx('tx-2')],
      contractMap: {},
    };

    render(<BulkRevoke />);
    expect(mockBatchSignAndSendTransaction).not.toHaveBeenCalled();
    fireEvent.click(getConfirmButton());

    await waitFor(() =>
      expect(mockBatchSignAndSendTransaction).toHaveBeenCalledTimes(2),
    );
    fireEvent.click(getConfirmButton());
    expect(getConfirmButton().textContent).toBe(ETranslations.global_resume);

    fireEvent.click(getCancelRetryButton());

    expect(mockPopStack).toHaveBeenCalledTimes(1);
    await act(async () => {
      pendingSign.reject(cancelledError);
    });
    await flushAsyncWork();
    expect(mockBatchSignAndSendTransaction).toHaveBeenCalledTimes(2);
    expect(mockStartUsage).toHaveBeenCalledTimes(1);
    expect(mockPrepareRetryUsage).not.toHaveBeenCalled();
    expect(mockSettleUsage).toHaveBeenCalledWith(
      'trial-1',
      'cancelled',
      undefined,
    );
  });

  it('aborts without signing when cancel is pressed while paused right before the sign call', async () => {
    const pendingNonce = createDeferred<number>();
    mockGetNextNonce.mockReturnValueOnce(pendingNonce.promise);
    mockRouteParams = {
      unsignedTxs: [createTx('tx-1')],
      contractMap: {},
    };

    render(<BulkRevoke />);
    expect(mockBatchSignAndSendTransaction).not.toHaveBeenCalled();
    fireEvent.click(getConfirmButton());

    await waitFor(() => expect(mockGetNextNonce).toHaveBeenCalledTimes(1));
    // Pause lands while the nonce fetch is pending, so once it resolves the
    // loop parks in waitUntilInProgress() immediately before the sign call.
    fireEvent.click(getConfirmButton());
    expect(getConfirmButton().textContent).toBe(ETranslations.global_resume);
    await act(async () => {
      pendingNonce.resolve(1);
    });
    await flushAsyncWork();
    expect(mockBatchSignAndSendTransaction).not.toHaveBeenCalled();

    fireEvent.click(getCancelRetryButton());

    expect(mockPopStack).toHaveBeenCalledTimes(1);
    // The parked wait polls once a second; the loop only exits (and marks the
    // run finished) after it observes the abort.
    await waitFor(
      () =>
        expect(getConfirmButton().textContent).toBe(
          ETranslations.global_finish,
        ),
      { timeout: 3000 },
    );
    expect(mockBatchSignAndSendTransaction).not.toHaveBeenCalled();
    expect(mockPrepareRetryUsage).not.toHaveBeenCalled();
    expect(mockSettleUsage).toHaveBeenCalledWith(
      'trial-1',
      'cancelled',
      undefined,
    );
  });

  it('retries only the unfinished txs once the run has finished', async () => {
    const retrySign = createDeferred<unknown>();
    mockBatchSignAndSendTransaction
      .mockResolvedValueOnce([{ signedTx: { txid: '0xtx1' } }])
      .mockRejectedValueOnce(cancelledError)
      .mockReturnValueOnce(retrySign.promise);
    mockRouteParams = {
      unsignedTxs: [createTx('tx-1'), createTx('tx-2')],
      contractMap: {},
    };

    render(<BulkRevoke />);
    expect(mockBatchSignAndSendTransaction).not.toHaveBeenCalled();
    fireEvent.click(getConfirmButton());

    const retryLabel = `${ETranslations.global_retry} (1)`;
    await waitFor(() =>
      expect(getCancelRetryButton().textContent).toBe(retryLabel),
    );
    expect(screen.getByTestId('revoke-item-tx-1').textContent).toBe(
      ERevokeTxStatus.Succeeded,
    );

    fireEvent.click(getCancelRetryButton());

    await waitFor(() =>
      expect(mockBatchSignAndSendTransaction).toHaveBeenCalledTimes(3),
    );
    const retryParams = mockBatchSignAndSendTransaction.mock.calls[2][0] as {
      unsignedTxs: IUnsignedTxPro[];
    };
    expect(retryParams.unsignedTxs.map((tx) => tx.uuid)).toEqual(['tx-2']);
    expect(mockStartUsage).toHaveBeenCalledTimes(1);
    expect(mockPrepareRetryUsage).toHaveBeenCalledWith(
      expect.objectContaining({ usageId: 'trial-1', succeededLocally: true }),
    );
    expect(mockBatchSignAndSendTransaction.mock.calls[2][0]).toMatchObject({
      freeTrialUsage: { usageId: 'trial-1' },
    });
    expect(mockPopStack).not.toHaveBeenCalled();
    expect(screen.queryByTestId('revoke-item-tx-1')).toBeNull();
    // Progress restarts from the first remaining tx. The previous run ended
    // on index 1, so without the reset the first frame after Retry reads
    // "2/1" over the shortened list; waitFor above has already moved past
    // that frame, hence the check over every rendered frame.
    expect(mockRenderedTexts.some((text) => text.startsWith('2/1 '))).toBe(
      false,
    );
    expect(
      screen.getByText((content) => content.startsWith('1/1 ')),
    ).toBeTruthy();

    await act(async () => {
      retrySign.resolve([{ signedTx: { txid: '0xtx2' } }]);
    });
    await flushAsyncWork();
    expect(getConfirmButton().textContent).toBe(ETranslations.global_finish);
  });

  it('keeps the start gate closed when trial access is rejected', async () => {
    mockStartUsage.mockResolvedValueOnce({ status: 'rejected' });
    mockRouteParams = { unsignedTxs: [createTx('tx-1')], contractMap: {} };
    render(<BulkRevoke />);
    fireEvent.click(getConfirmButton());
    await flushAsyncWork();
    expect(mockStartUsage).toHaveBeenCalledTimes(1);
    expect(mockGetNextNonce).not.toHaveBeenCalled();
    expect(mockBatchSignAndSendTransaction).not.toHaveBeenCalled();
    expect(mockSettleUsage).not.toHaveBeenCalled();
  });

  it('uses the new trial reservation on retry after a round with no broadcast', async () => {
    mockRouteParams = { unsignedTxs: [createTx('tx-1')], contractMap: {} };
    mockBatchSignAndSendTransaction
      .mockRejectedValueOnce(cancelledError)
      .mockResolvedValueOnce([{ signedTx: { txid: '0xretry' } }]);
    mockPrepareRetryUsage.mockResolvedValueOnce({
      proceed: true,
      usageId: 'trial-2',
      isNewUsage: true,
    });
    render(<BulkRevoke />);
    fireEvent.click(getConfirmButton());
    await waitFor(() =>
      expect(getCancelRetryButton().textContent).toBe(
        `${ETranslations.global_retry} (1)`,
      ),
    );
    expect(mockSettleUsage).toHaveBeenCalledWith(
      'trial-1',
      'cancelled',
      undefined,
    );
    fireEvent.click(getCancelRetryButton());
    await waitFor(() =>
      expect(mockBatchSignAndSendTransaction).toHaveBeenCalledTimes(2),
    );
    expect(mockPrepareRetryUsage).toHaveBeenCalledWith(
      expect.objectContaining({ usageId: 'trial-1', succeededLocally: false }),
    );
    expect(mockBatchSignAndSendTransaction.mock.calls[1][0]).toMatchObject({
      freeTrialUsage: { usageId: 'trial-2' },
    });
    await flushAsyncWork();
    expect(getConfirmButton().textContent).toBe(ETranslations.global_finish);
  });

  it('keeps the finished result intact when retry access is rejected', async () => {
    mockRouteParams = { unsignedTxs: [createTx('tx-1')], contractMap: {} };
    mockBatchSignAndSendTransaction.mockRejectedValueOnce(cancelledError);
    mockPrepareRetryUsage.mockResolvedValueOnce({
      proceed: false,
      usageId: 'trial-1',
      isNewUsage: false,
    });
    render(<BulkRevoke />);
    fireEvent.click(getConfirmButton());
    const retryLabel = `${ETranslations.global_retry} (1)`;
    await waitFor(() =>
      expect(getCancelRetryButton().textContent).toBe(retryLabel),
    );
    fireEvent.click(getCancelRetryButton());
    await flushAsyncWork();
    expect(mockPrepareRetryUsage).toHaveBeenCalledTimes(1);
    expect(mockBatchSignAndSendTransaction).toHaveBeenCalledTimes(1);
    expect(getCancelRetryButton().textContent).toBe(retryLabel);
    expect(getConfirmButton().textContent).toBe(ETranslations.global_finish);
    expect(screen.getByTestId('revoke-item-tx-1').textContent).toBe(
      ERevokeTxStatus.Failed,
    );
  });
});

// The txs are built together before the page opens and signed one after
// another. A TRON tx is refused by the node ten minutes after it was built, so
// each is refreshed when its turn comes.
describe('BulkRevoke: a tx that expires', () => {
  it('signs each TRON revoke as it was refreshed at its own turn, under the same uuid', async () => {
    mockRefreshExpiringUnsignedTx.mockImplementation(
      async ({ unsignedTx }) =>
        ({
          ...unsignedTx,
          encodedTx: { txID: `fresh-${unsignedTx.uuid ?? ''}` },
        }) as unknown as IUnsignedTxPro,
    );
    const firstSign = createDeferred<unknown>();
    mockBatchSignAndSendTransaction
      .mockReturnValueOnce(firstSign.promise)
      .mockResolvedValueOnce(signResultOf('tx-2'));
    mockRouteParams = {
      unsignedTxs: [createTronTx('tx-1'), createTronTx('tx-2')],
      contractMap: {},
    };

    render(<BulkRevoke />);
    fireEvent.click(getConfirmButton());

    await waitFor(() =>
      expect(mockBatchSignAndSendTransaction).toHaveBeenCalledTimes(1),
    );
    // The second tx waits for its turn: refreshing it now would start its ten
    // minutes while the first one is still being signed.
    expect(mockRefreshExpiringUnsignedTx).toHaveBeenCalledTimes(1);
    expect(mockRefreshExpiringUnsignedTx).toHaveBeenCalledWith({
      accountId: TRON_ACCOUNT,
      networkId: TRON,
      unsignedTx: expect.objectContaining({
        uuid: 'tx-1',
        encodedTx: { txID: 'stale-tx-1' },
      }),
    });

    await act(async () => {
      firstSign.resolve(signResultOf('tx-1'));
    });
    await waitFor(() =>
      expect(mockBatchSignAndSendTransaction).toHaveBeenCalledTimes(2),
    );

    expect(signedUnsignedTxs().map((tx) => [tx.uuid, tx.encodedTx])).toEqual([
      ['tx-1', { txID: 'fresh-tx-1' }],
      ['tx-2', { txID: 'fresh-tx-2' }],
    ]);
    // The group is checked as it was built. The fee a revoke pays is then
    // asked for the tx that is signed.
    expect(
      mockBuildEstimateFeeParams.mock.calls.map(([params]) => params.encodedTx),
    ).toEqual([
      { txID: 'stale-tx-1' },
      { txID: 'stale-tx-2' },
      { txID: 'fresh-tx-1' },
      { txID: 'fresh-tx-2' },
    ]);
    await waitFor(() =>
      expect(screen.getByTestId('revoke-item-tx-2').textContent).toBe(
        ERevokeTxStatus.Succeeded,
      ),
    );
    expect(screen.getByTestId('revoke-item-tx-1').textContent).toBe(
      ERevokeTxStatus.Succeeded,
    );
  });

  it('goes on with the tx as it was built when it cannot be refreshed', async () => {
    mockRefreshExpiringUnsignedTx.mockRejectedValue(new Error('network'));
    mockBatchSignAndSendTransaction.mockResolvedValue(signResultOf('tx-1'));
    mockRouteParams = {
      unsignedTxs: [createTronTx('tx-1')],
      contractMap: {},
    };

    render(<BulkRevoke />);
    fireEvent.click(getConfirmButton());

    await waitFor(() =>
      expect(screen.getByTestId('revoke-item-tx-1').textContent).toBe(
        ERevokeTxStatus.Succeeded,
      ),
    );
    expect(signedUnsignedTxs()[0].encodedTx).toEqual({ txID: 'stale-tx-1' });
  });

  it('signs an EVM revoke exactly as it was queued', async () => {
    mockBatchSignAndSendTransaction.mockResolvedValue(signResultOf('tx-1'));
    const queuedTx = createTx('tx-1');
    mockRouteParams = { unsignedTxs: [queuedTx], contractMap: {} };

    render(<BulkRevoke />);
    fireEvent.click(getConfirmButton());

    await waitFor(() =>
      expect(screen.getByTestId('revoke-item-tx-1').textContent).toBe(
        ERevokeTxStatus.Succeeded,
      ),
    );
    expect(signedUnsignedTxs()).toEqual([queuedTx]);
    expect(signedUnsignedTxs()[0]).toBe(queuedTx);
  });

  it('does not refresh a tx that is not signed', async () => {
    mockRouteParams = {
      unsignedTxs: [
        { ...createTronTx('tx-1'), accountId: 'watching--195--placeholder' },
      ],
      contractMap: {},
    };

    render(<BulkRevoke />);
    fireEvent.click(getConfirmButton());

    await waitFor(() =>
      expect(screen.getByTestId('revoke-item-tx-1').textContent).toBe(
        ERevokeTxStatus.Skipped,
      ),
    );
    expect(mockRefreshExpiringUnsignedTx).not.toHaveBeenCalled();
    expect(mockBatchSignAndSendTransaction).not.toHaveBeenCalled();
  });
});

describe('BulkRevoke: a network without a nonce', () => {
  it('signs a TRON revoke without asking for a nonce', async () => {
    signEveryTx();
    mockRouteParams = { unsignedTxs: [createTronTx('tx-1')], contractMap: {} };

    await startAndWaitUntilFinished();

    expect(statusOf('tx-1')).toBe(ERevokeTxStatus.Succeeded);
    expect(mockGetNextNonce).not.toHaveBeenCalled();
    // The fee is still handed to the tx.
    expect(mockUpdateUnsignedTx).toHaveBeenCalledTimes(1);
    expect(mockUpdateUnsignedTx.mock.calls[0][0]).toMatchObject({
      accountId: TRON_ACCOUNT,
      networkId: TRON,
      nonceInfo: undefined,
      feeInfo: { common: { nativeSymbol: 'TRX' } },
    });
  });

  it('asks for the nonce of an EVM revoke as before', async () => {
    signEveryTx();
    mockGetNextNonce.mockResolvedValue(7);
    mockRouteParams = { unsignedTxs: [createTx('tx-1')], contractMap: {} };

    await startAndWaitUntilFinished();

    expect(statusOf('tx-1')).toBe(ERevokeTxStatus.Succeeded);
    expect(mockGetNextNonce).toHaveBeenCalledTimes(1);
    expect(mockGetNextNonce).toHaveBeenCalledWith({
      accountId: "hd-1--m/44'/60'/0'/0/0",
      networkId: ETH,
      accountAddress: '0xaccount',
    });
    expect(mockUpdateUnsignedTx.mock.calls[0][0]).toMatchObject({
      nonceInfo: { nonce: 7 },
    });
  });
});

// The revokes of one account on one network pay from the same balance. They
// are signed one after another, and the balance is checked for all of them
// before the first one.
describe('BulkRevoke: the revokes of one account on one network', () => {
  it('signs them next to each other, in the order the groups first appear', async () => {
    signEveryTx();
    mockRouteParams = {
      unsignedTxs: [
        createTx('evm-1'),
        createTronTx('tron-1'),
        createTx('evm-2'),
        createTronTx('tron-2'),
      ],
      contractMap: {},
    };

    await startAndWaitUntilFinished();

    const order = ['evm-1', 'evm-2', 'tron-1', 'tron-2'];
    expect(signedUnsignedTxs().map((tx) => tx.uuid)).toEqual(order);
    // The list shows them in the order they are signed.
    expect(
      screen
        .getAllByTestId(/^revoke-item-/)
        .map((item) => item.getAttribute('data-testid')),
    ).toEqual(order.map((uuid) => `revoke-item-${uuid}`));
  });

  it('signs a TRON group that the balance covers, after one check of the whole group', async () => {
    signEveryTx();
    mockNativeBalances = { [TRON]: '10' };
    setFees({ 'tx-1': '2', 'tx-2': '2', 'tx-3': '2' });
    mockRouteParams = {
      unsignedTxs: [
        createTronTx('tx-1'),
        createTronTx('tx-2'),
        createTronTx('tx-3'),
      ],
      contractMap: {},
    };

    await startAndWaitUntilFinished();

    expect(signedUnsignedTxs().map((tx) => tx.uuid)).toEqual([
      'tx-1',
      'tx-2',
      'tx-3',
    ]);
    // Three for the group, then one for each revoke at its own turn.
    expect(
      mockEstimateFee.mock.calls.map(([params]) => params.encodedTx.txID),
    ).toEqual([
      'stale-tx-1',
      'stale-tx-2',
      'stale-tx-3',
      'stale-tx-1',
      'stale-tx-2',
      'stale-tx-3',
    ]);
    // The group is checked before anything of it is signed.
    expect(mockEstimateFee.mock.invocationCallOrder[2]).toBeLessThan(
      mockBatchSignAndSendTransaction.mock.invocationCallOrder[0],
    );
  });

  it('signs nothing of a TRON group that the balance cannot cover', async () => {
    signEveryTx();
    // Each revoke alone could be paid for; the three together could not.
    mockNativeBalances = { [TRON]: '10' };
    setFees({ 'tx-1': '4', 'tx-2': '4', 'tx-3': '4' });
    mockRouteParams = {
      unsignedTxs: [
        createTronTx('tx-1'),
        createTronTx('tx-2'),
        createTronTx('tx-3'),
      ],
      contractMap: {},
    };

    await startAndWaitUntilFinished();

    expect(mockBatchSignAndSendTransaction).not.toHaveBeenCalled();
    expect(mockRefreshExpiringUnsignedTx).not.toHaveBeenCalled();
    expect(statusOf('tx-1')).toBe(ERevokeTxStatus.Failed);
    expect(reasonOf('tx-1')).toBe(
      ETranslations.msg__str_is_required_for_network_fees_top_up_str_to_make_tx,
    );
    // What is missing for the whole group, not for its first revoke.
    expect(mockFormatMessage).toHaveBeenCalledWith(
      {
        id: ETranslations.msg__str_is_required_for_network_fees_top_up_str_to_make_tx,
      },
      { symbol: 'TRX', amount: '2' },
    );
    ['tx-2', 'tx-3'].forEach((uuid) => {
      expect(statusOf(uuid)).toBe(ERevokeTxStatus.Skipped);
      expect(reasonOf(uuid)).toBe(
        ETranslations.wallet_approval_bulk_revoke_status_skipped_reason_insufficient_gas,
      );
    });
  });

  it('checks a single TRON revoke at its own turn only', async () => {
    signEveryTx();
    mockNativeBalances = { [TRON]: '3' };
    setFees({ 'tx-1': '4' });
    mockRouteParams = { unsignedTxs: [createTronTx('tx-1')], contractMap: {} };

    await startAndWaitUntilFinished();

    expect(mockEstimateFee).toHaveBeenCalledTimes(1);
    expect(mockBatchSignAndSendTransaction).not.toHaveBeenCalled();
    expect(statusOf('tx-1')).toBe(ERevokeTxStatus.Failed);
    expect(mockFormatMessage).toHaveBeenCalledWith(expect.anything(), {
      symbol: 'TRX',
      amount: '1',
    });
  });

  it('still checks each revoke of a group that passed at its own turn', async () => {
    signEveryTx();
    mockNativeBalances = { [TRON]: '5' };
    // The group passes as it was built: 2 + 2. Built again at its turn, the
    // second revoke costs more than what the first one left.
    setFees({ 'tx-1': '2', 'tx-2': '2' });
    mockFeeNativeByTx['fresh-tx-1'] = '2';
    mockFeeNativeByTx['fresh-tx-2'] = '4';
    mockRefreshExpiringUnsignedTx.mockImplementation(
      async ({ unsignedTx }) =>
        ({
          ...unsignedTx,
          encodedTx: { txID: `fresh-${unsignedTx.uuid ?? ''}` },
        }) as unknown as IUnsignedTxPro,
    );
    mockRouteParams = {
      unsignedTxs: [createTronTx('tx-1'), createTronTx('tx-2')],
      contractMap: {},
    };

    await startAndWaitUntilFinished();

    expect(signedUnsignedTxs().map((tx) => tx.uuid)).toEqual(['tx-1']);
    expect(statusOf('tx-1')).toBe(ERevokeTxStatus.Succeeded);
    expect(statusOf('tx-2')).toBe(ERevokeTxStatus.Failed);
    // 4 for the revoke, 3 left of the balance.
    expect(mockFormatMessage).toHaveBeenCalledWith(expect.anything(), {
      symbol: 'TRX',
      amount: '1',
    });
  });

  it('holds back only the TRON group when EVM and TRON revokes are mixed', async () => {
    signEveryTx();
    mockNativeBalances = { [TRON]: '5', [ETH]: '1' };
    setFees({ 'tron-1': '4', 'tron-2': '4' });
    mockRouteParams = {
      unsignedTxs: [
        createTx('evm-1'),
        createTronTx('tron-1'),
        createTx('evm-2'),
        createTronTx('tron-2'),
      ],
      contractMap: {},
    };

    await startAndWaitUntilFinished();

    expect(signedUnsignedTxs().map((tx) => tx.uuid)).toEqual([
      'evm-1',
      'evm-2',
    ]);
    expect(statusOf('evm-1')).toBe(ERevokeTxStatus.Succeeded);
    expect(statusOf('evm-2')).toBe(ERevokeTxStatus.Succeeded);
    expect(statusOf('tron-1')).toBe(ERevokeTxStatus.Failed);
    expect(statusOf('tron-2')).toBe(ERevokeTxStatus.Skipped);
    expect(mockFormatMessage).toHaveBeenCalledWith(expect.anything(), {
      symbol: 'TRX',
      amount: '3',
    });
    // An EVM revoke is estimated once, at its own turn. The TRON group is
    // estimated once as a whole and never reaches a turn.
    expect(estimatedNetworks()).toEqual([ETH, ETH, TRON, TRON]);
    expect(mockGetNextNonce).toHaveBeenCalledTimes(2);
  });

  it('signs the TRON group when it is the EVM revokes that cannot be paid for', async () => {
    signEveryTx();
    mockNativeBalances = { [TRON]: '10', [ETH]: '5' };
    setFees({ 'evm-1': '4', 'evm-2': '4', 'tron-1': '4', 'tron-2': '4' });
    mockRouteParams = {
      unsignedTxs: [
        createTx('evm-1'),
        createTx('evm-2'),
        createTronTx('tron-1'),
        createTronTx('tron-2'),
      ],
      contractMap: {},
    };

    await startAndWaitUntilFinished();

    // An EVM group is checked revoke by revoke, as before: the first one is
    // signed and the second one fails for what it is short of itself.
    expect(signedUnsignedTxs().map((tx) => tx.uuid)).toEqual([
      'evm-1',
      'tron-1',
      'tron-2',
    ]);
    expect(statusOf('evm-2')).toBe(ERevokeTxStatus.Failed);
    expect(mockFormatMessage).toHaveBeenCalledWith(expect.anything(), {
      symbol: 'ETH',
      amount: '3',
    });
    expect(estimatedNetworks()).toEqual([ETH, ETH, TRON, TRON, TRON, TRON]);
  });

  it('goes on revoke by revoke when the fees of the group cannot be read', async () => {
    signEveryTx();
    mockNativeBalances = { [TRON]: '10' };
    setFees({ 'tx-1': '4', 'tx-2': '4' });
    mockEstimateFee.mockRejectedValueOnce(new Error('network'));
    mockRouteParams = {
      unsignedTxs: [createTronTx('tx-1'), createTronTx('tx-2')],
      contractMap: {},
    };

    await startAndWaitUntilFinished();

    expect(signedUnsignedTxs().map((tx) => tx.uuid)).toEqual(['tx-1', 'tx-2']);
  });

  it('checks the group again when it is retried', async () => {
    signEveryTx();
    mockNativeBalances = { [TRON]: '5' };
    setFees({ 'tx-1': '4', 'tx-2': '4' });
    mockRouteParams = {
      unsignedTxs: [createTronTx('tx-1'), createTronTx('tx-2')],
      contractMap: {},
    };

    await startAndWaitUntilFinished();
    expect(mockBatchSignAndSendTransaction).not.toHaveBeenCalled();

    // Topped up in the meantime.
    mockNativeBalances = { [TRON]: '10' };
    fireEvent.click(getCancelRetryButton());

    await waitFor(() =>
      expect(signedUnsignedTxs().map((tx) => tx.uuid)).toEqual([
        'tx-1',
        'tx-2',
      ]),
    );
    await waitFor(() =>
      expect(statusOf('tx-2')).toBe(ERevokeTxStatus.Succeeded),
    );
    expect(statusOf('tx-1')).toBe(ERevokeTxStatus.Succeeded);
  });

  it('signs nothing when the page is left while the group is checked', async () => {
    signEveryTx();
    mockNativeBalances = { [TRON]: '10' };
    const pendingEstimate = createDeferred<never>();
    mockEstimateFee.mockReturnValueOnce(pendingEstimate.promise);
    mockRouteParams = {
      unsignedTxs: [createTronTx('tx-1'), createTronTx('tx-2')],
      contractMap: {},
    };

    render(<BulkRevoke />);
    fireEvent.click(getConfirmButton());
    await waitFor(() => expect(mockEstimateFee).toHaveBeenCalled());

    fireEvent.click(getCancelRetryButton());
    expect(mockPopStack).toHaveBeenCalledTimes(1);
    await act(async () => {
      pendingEstimate.reject(new Error('network'));
    });
    await flushAsyncWork();

    expect(mockRefreshExpiringUnsignedTx).not.toHaveBeenCalled();
    expect(mockBatchSignAndSendTransaction).not.toHaveBeenCalled();
  });
});
