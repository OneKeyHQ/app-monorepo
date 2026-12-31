/** @jest-environment jsdom */

import type { ComponentProps, ReactNode } from 'react';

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
import { ETronResourceRentalPayType } from '@onekeyhq/shared/types/fee';

import { ApprovalManagementTestIDs } from '../testIDs';

import BulkRevoke from './BulkRevoke';

import type { usePrimeFreeTrialUsage } from '../../Prime/hooks/usePrimeFreeTrialUsage';
import type BulkRevokeResources from '../components/BulkRevokeResources';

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
// What a TRON group reads when the page opens and when its turn comes: the
// free energy claim, the estimate of the whole group, and the rental order.
const mockPreActionsBeforeConfirm = jest.fn<Promise<unknown>, [unknown]>();
const mockEstimateBatchResourceFee = jest.fn<Promise<unknown>, [unknown]>();
const mockPreActionsBeforeSending = jest.fn<Promise<unknown>, [unknown]>();
// The revokes an earlier attempt already put on the network, by uuid.
const mockGetUuidsOnNetwork = jest.fn<Promise<string[]>, [unknown]>();
const mockStepFailed = jest.fn<void, [unknown]>();
// The fee safety check of a revoke: true holds the revoke back.
const mockPreCheckIsFeeInfoOverflow = jest.fn<Promise<boolean>, [unknown]>();
const mockFetchTokensDetails = jest.fn<Promise<unknown>, [unknown]>();
const mockLoginOneKeyId = jest.fn<Promise<void>, [unknown]>();
const mockToastSuccess = jest.fn<void, unknown[]>();
const mockToastError = jest.fn<void, unknown[]>();
type IResourcesProps = ComponentProps<typeof BulkRevokeResources>;
// What the page last handed to its resource section.
let mockResourcesProps: IResourcesProps | undefined;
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

jest.mock('../../../components/OneKeyAuth/useOneKeyAuth', () => ({
  useOneKeyAuth: () => ({
    loginOneKeyId: mockLoginOneKeyId,
    isLoggedIn: false,
  }),
}));
jest.mock('../../Prime/components/oneKeyIdLoginToastUtils', () => ({
  showOneKeyIdLoginFailedToast: jest.fn(),
}));
jest.mock(
  '../../SignatureConfirm/components/TxFee/TxFeeSubsidyLoginNotice',
  () => ({ TRON_CLAIM_FAILED_MESSAGE: 'claim failed' }),
);
// The section itself has its own test. Here it shows what the page hands it
// and lets a test press its switch and its sign-in.
jest.mock('../components/BulkRevokeResources', () => ({
  __esModule: true,
  default: (props: IResourcesProps) => {
    mockResourcesProps = props;
    return (
      <div>
        {props.groups.some((group) => group.isLoading) ? (
          <div data-testid="resources-loading" />
        ) : null}
        {props.groups.map((group) => (
          <button
            aria-label="rental switch"
            data-testid={`rental-switch-${group.accountId}`}
            disabled={!props.isEditable}
            key={group.key}
            onClick={() =>
              props.onRentalEnabledChange(group.key, !group.isRentalEnabled)
            }
            type="button"
          />
        ))}
        {props.signIn ? (
          <button
            aria-label="sign in"
            data-testid="resources-sign-in"
            onClick={props.signIn}
            type="button"
          />
        ) : null}
      </div>
    );
  },
}));

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    prime: { usage: { bulkRevokeSuccess: jest.fn() } },
    approval: {
      revoke: { stepFailed: (params: unknown) => mockStepFailed(params) },
    },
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
      fetchTokensDetails: (params: unknown) => mockFetchTokensDetails(params),
    },
    serviceNetwork: {
      getVaultSettings: jest.fn(
        async ({ networkId }: { networkId: string }) => ({
          nonceRequired: networkId !== mockTronNetworkId,
          // The estimate of a group is read once: no test waits for another.
          estimatedFeePollingInterval: 0,
        }),
      ),
    },
    serviceSignatureConfirm: {
      preActionsBeforeConfirm: (params: unknown) =>
        mockPreActionsBeforeConfirm(params),
      preActionsBeforeSending: (params: unknown) =>
        mockPreActionsBeforeSending(params),
    },
    serviceAccount: {
      getAccountAddressForApi: jest.fn(async () => '0xaccount'),
    },
    serviceGas: {
      buildEstimateFeeParams: (
        ...args: Parameters<typeof mockBuildEstimateFeeParams>
      ) => mockBuildEstimateFeeParams(...args),
      estimateFee: (params: IEstimateFeeParams) => mockEstimateFee(params),
      estimateBatchResourceFee: (params: unknown) =>
        mockEstimateBatchResourceFee(params),
    },
    serviceSend: {
      preCheckIsFeeInfoOverflow: (params: unknown) =>
        mockPreCheckIsFeeInfoOverflow(params),
      getNextNonce: (...args: unknown[]) => mockGetNextNonce(...args),
      updateUnsignedTx: (...args: Parameters<typeof mockUpdateUnsignedTx>) =>
        mockUpdateUnsignedTx(...args),
      batchSignAndSendTransaction: (...args: unknown[]) =>
        mockBatchSignAndSendTransaction(...args),
      refreshExpiringUnsignedTx: (params: IRefreshTxParams) =>
        mockRefreshExpiringUnsignedTx(params),
      getUnsignedTxUuidsOnNetwork: (params: unknown) =>
        mockGetUuidsOnNetwork(params),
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
    confirmButtonProps,
    onConfirm,
    onConfirmText,
  }: {
    cancelButton?: ReactNode;
    children?: ReactNode;
    confirmButtonProps?: { disabled?: boolean };
    onConfirm?: () => void;
    onConfirmText?: string;
  }) => (
    <div>
      {children}
      {cancelButton}
      {/* Says whether the page holds it back; a test may press it all the same. */}
      <button
        aria-disabled={Boolean(confirmButtonProps?.disabled)}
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
    Toast: {
      success: (...args: unknown[]) => mockToastSuccess(...args),
      error: (...args: unknown[]) => mockToastError(...args),
    },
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

// The start is held back until what a TRON group reads on opening has
// answered.
async function renderPage() {
  const page = render(<BulkRevoke />);
  await waitFor(() =>
    expect(screen.queryByTestId('resources-loading')).toBeNull(),
  );
  return page;
}

async function startAndWaitUntilFinished() {
  await renderPage();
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
  mockFetchTokensDetails.mockReset().mockImplementation(async (params) => {
    const { networkId } = params as { networkId: string };
    return [
      {
        balanceParsed: mockNativeBalances[networkId] ?? '1',
        info: { symbol: networkId === mockTronNetworkId ? 'TRX' : 'ETH' },
      },
    ];
  });
  // Unless a test says otherwise: no free energy to claim, and a group that
  // cannot be estimated as a whole, so each revoke is estimated on its own.
  mockPreActionsBeforeConfirm.mockReset().mockResolvedValue(undefined);
  mockEstimateBatchResourceFee
    .mockReset()
    .mockRejectedValue(new Error('congested'));
  mockPreActionsBeforeSending.mockReset().mockResolvedValue({
    preSendTx: { txid: 'payment', orderId: 'order-1' },
  });
  mockGetUuidsOnNetwork.mockReset().mockResolvedValue([]);
  mockPreCheckIsFeeInfoOverflow.mockReset().mockResolvedValue(false);
  mockLoginOneKeyId.mockReset().mockResolvedValue(undefined);
  mockResourcesProps = undefined;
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

    await renderPage();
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

    await renderPage();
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

    await renderPage();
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

// A TRON tx the balance can't pay for burns what there is and revokes
// nothing, so none is signed against a balance that is not known.
describe('BulkRevoke: a balance that cannot be read', () => {
  const tryAgain = ETranslations.global_connet_error_try_again;

  it.each([
    ['the read fails', () => Promise.reject(new Error('timeout'))],
    ['the read has no balance', async () => [{ info: { symbol: 'TRX' } }]],
  ])(
    'signs nothing on TRON when %s, also for a single revoke, and reads it again on a retry',
    async (_, read) => {
      // On opening, where it only leaves the page with nothing to say, then
      // at the revoke's turn and at its retry.
      mockFetchTokensDetails.mockImplementationOnce(read);
      mockFetchTokensDetails.mockImplementationOnce(read);
      mockFetchTokensDetails.mockImplementationOnce(read);
      setFees({ 'tx-1': '4' });
      signEveryTx();
      mockRouteParams = {
        unsignedTxs: [createTronTx('tx-1')],
        contractMap: {},
      };

      await startAndWaitUntilFinished();

      expect(mockBatchSignAndSendTransaction).not.toHaveBeenCalled();
      expect(mockEstimateFee).not.toHaveBeenCalled();
      expect(statusOf('tx-1')).toBe(ERevokeTxStatus.Failed);
      expect(reasonOf('tx-1')).toBe(tryAgain);

      // Still not there: the revoke stays failed and can be tried again.
      fireEvent.click(getCancelRetryButton());
      await waitFor(() =>
        expect(mockFetchTokensDetails).toHaveBeenCalledTimes(3),
      );
      await waitFor(() => expect(reasonOf('tx-1')).toBe(tryAgain));
      expect(mockBatchSignAndSendTransaction).not.toHaveBeenCalled();

      // Read at last.
      mockNativeBalances = { [TRON]: '20' };
      fireEvent.click(getCancelRetryButton());
      await waitFor(() =>
        expect(statusOf('tx-1')).toBe(ERevokeTxStatus.Succeeded),
      );
    },
  );

  it('stops each revoke of a TRON group until the balance is read', async () => {
    // On opening, and at the first revoke's turn.
    mockFetchTokensDetails
      .mockRejectedValueOnce(new Error('timeout'))
      .mockRejectedValueOnce(new Error('timeout'));
    mockNativeBalances = { [TRON]: '20' };
    signEveryTx();
    mockRouteParams = {
      unsignedTxs: [createTronTx('tx-1'), createTronTx('tx-2')],
      contractMap: {},
    };

    await startAndWaitUntilFinished();

    expect(statusOf('tx-1')).toBe(ERevokeTxStatus.Failed);
    expect(reasonOf('tx-1')).toBe(tryAgain);
    // Read again for the next revoke, which goes ahead.
    expect(statusOf('tx-2')).toBe(ERevokeTxStatus.Succeeded);
    expect(signedUnsignedTxs().map(({ uuid }) => uuid)).toEqual(['tx-2']);
    expect(mockStepFailed).toHaveBeenCalledWith(
      expect.objectContaining({ step: 'nativeBalance', networkId: TRON }),
    );
  });

  it('signs an EVM revoke as before', async () => {
    mockFetchTokensDetails.mockRejectedValue(new Error('timeout'));
    signEveryTx();
    mockRouteParams = { unsignedTxs: [createTx('evm-1')], contractMap: {} };

    await startAndWaitUntilFinished();

    expect(statusOf('evm-1')).toBe(ERevokeTxStatus.Succeeded);
  });
});

describe('BulkRevoke: the energy of a TRON group', () => {
  const rentalInfo = {
    payType: ETronResourceRentalPayType.Native,
    isResourceRentalNeeded: true,
    isResourceRentalEnabled: true,
    isSwapTrxEnabled: false,
    resourcePrice: { price: 80, minutes: 10 },
  };
  // An order of 5 TRX, with 0.3 TRX still burning and 0.35 TRX kept for the
  // payment itself.
  const trxRental = {
    rentalInfo,
    payAmount: '5',
    paySymbol: 'TRX',
    payPrice: '0.25',
    feeAfterRental: '0.3',
    paymentReserve: '0.35',
  };
  // What the revokes of the group take together: they burn 10 TRX, or a
  // rental pays for them.
  const resourceFeeOf = (rental?: typeof trxRental) => ({
    nativeSymbol: 'TRX',
    nativeTokenPrice: 0.25,
    requiredEnergy: 90_000,
    requiredBandwidth: 1035,
    selfPaidFee: '10',
    rental,
  });
  const tronGroup = (...uuids: string[]) => uuids.map(createTronTx);
  const rentalsSignedWith = () =>
    mockBatchSignAndSendTransaction.mock.calls.map(
      ([params]) =>
        (params as { tronResourceRentalInfo?: unknown }).tronResourceRentalInfo,
    );
  const pressRentalSwitch = () =>
    fireEvent.click(screen.getByTestId(`rental-switch-${TRON_ACCOUNT}`));
  // What the page shows for the group now.
  const shownGroup = () => mockResourcesProps?.groups[0];
  const quoteExpired = ETranslations.buy_error_quote_expired__msg;
  const retryAndWaitUntilFinished = async () => {
    fireEvent.click(getCancelRetryButton());
    await waitFor(() =>
      expect(getConfirmButton().textContent).not.toBe(
        ETranslations.global_finish,
      ),
    );
    await waitFor(() =>
      expect(getConfirmButton().textContent).toBe(ETranslations.global_finish),
    );
  };
  // Moves the time the page reads on, as when a run is left waiting.
  let clock: jest.SpyInstance<number, []> | undefined;
  const passMinutes = (minutes: number) => {
    const later = Date.now() + minutes * 60 * 1000;
    clock?.mockRestore();
    clock = jest.spyOn(Date, 'now').mockReturnValue(later);
  };
  afterEach(() => {
    clock?.mockRestore();
    clock = undefined;
  });
  const topUpMessage = (amount: string) => [
    {
      id: ETranslations.msg__str_is_required_for_network_fees_top_up_str_to_make_tx,
    },
    { symbol: 'TRX', amount },
  ];

  it('claims the free energy of a group once, on opening, for all its revokes', async () => {
    mockBatchSignAndSendTransaction
      .mockResolvedValueOnce(signResultOf('evm-1'))
      .mockResolvedValueOnce(signResultOf('tron-1'))
      .mockRejectedValueOnce(cancelledError)
      .mockResolvedValueOnce(signResultOf('tron-2'));
    const tronTxs = tronGroup('tron-1', 'tron-2');
    mockRouteParams = {
      unsignedTxs: [createTx('evm-1'), ...tronTxs],
      contractMap: {},
    };

    await renderPage();

    expect(mockPreActionsBeforeConfirm).toHaveBeenCalledTimes(1);
    expect(mockPreActionsBeforeConfirm).toHaveBeenCalledWith({
      accountId: TRON_ACCOUNT,
      networkId: TRON,
      unsignedTxs: tronTxs,
      estimateAsBatch: true,
    });
    // Opening the page signs and orders nothing.
    expect(mockBatchSignAndSendTransaction).not.toHaveBeenCalled();
    expect(mockPreActionsBeforeSending).not.toHaveBeenCalled();

    fireEvent.click(getConfirmButton());
    await waitFor(() =>
      expect(getConfirmButton().textContent).toBe(ETranslations.global_finish),
    );
    fireEvent.click(getCancelRetryButton());
    await waitFor(() =>
      expect(statusOf('tron-2')).toBe(ERevokeTxStatus.Succeeded),
    );
    // Neither the run nor its retry claims again.
    expect(mockPreActionsBeforeConfirm).toHaveBeenCalledTimes(1);
  });

  it('holds the start back until the free energy has answered', async () => {
    signEveryTx();
    const claim = createDeferred<unknown>();
    mockPreActionsBeforeConfirm.mockReturnValueOnce(claim.promise);
    mockRouteParams = { unsignedTxs: tronGroup('tx-1'), contractMap: {} };

    render(<BulkRevoke />);
    fireEvent.click(getConfirmButton());
    await flushAsyncWork();
    expect(mockStartUsage).not.toHaveBeenCalled();

    await act(async () => {
      claim.resolve(undefined);
    });
    await waitFor(() =>
      expect(screen.queryByTestId('resources-loading')).toBeNull(),
    );
    fireEvent.click(getConfirmButton());
    await waitFor(() =>
      expect(statusOf('tx-1')).toBe(ERevokeTxStatus.Succeeded),
    );
  });

  it('rents once for the group before its first revoke, and signs every revoke with the rental', async () => {
    mockEstimateBatchResourceFee.mockResolvedValue(resourceFeeOf(trxRental));
    // Covers the rental (5 + 0.3 + 0.35), not what the revokes would burn.
    mockNativeBalances = { [TRON]: '6' };
    // What each revoke would burn by its own estimate, which does not see
    // the energy that is about to be rented: more than the account holds.
    setFees({ 'tx-1': '7', 'tx-2': '7', 'tx-3': '7' });
    signEveryTx();
    const unsignedTxs = tronGroup('tx-1', 'tx-2', 'tx-3');
    mockRouteParams = { unsignedTxs, contractMap: {} };

    await startAndWaitUntilFinished();

    expect(mockPreActionsBeforeSending).toHaveBeenCalledTimes(1);
    expect(mockPreActionsBeforeSending).toHaveBeenCalledWith({
      accountId: TRON_ACCOUNT,
      networkId: TRON,
      unsignedTxs,
      tronResourceRentalInfo: rentalInfo,
    });
    expect(
      mockPreActionsBeforeSending.mock.invocationCallOrder[0],
    ).toBeLessThan(mockBatchSignAndSendTransaction.mock.invocationCallOrder[0]);
    expect(rentalsSignedWith()).toEqual([rentalInfo, rentalInfo, rentalInfo]);
    ['tx-1', 'tx-2', 'tx-3'].forEach((uuid) =>
      expect(statusOf(uuid)).toBe(ERevokeTxStatus.Succeeded),
    );
    // The group is estimated as a whole on opening and when its turn comes.
    expect(mockEstimateBatchResourceFee).toHaveBeenCalledTimes(2);
    // The rental is counted once: 5 TRX, and 0.1 TRX for each revoke.
    expect(screen.getByText('1.325')).toBeTruthy();
  });

  it('signs nothing of a group that cannot pay for its rental', async () => {
    mockEstimateBatchResourceFee.mockResolvedValue(resourceFeeOf(trxRental));
    mockNativeBalances = { [TRON]: '5' };
    signEveryTx();
    mockRouteParams = {
      unsignedTxs: tronGroup('tx-1', 'tx-2'),
      contractMap: {},
    };

    await startAndWaitUntilFinished();

    expect(statusOf('tx-1')).toBe(ERevokeTxStatus.Failed);
    expect(statusOf('tx-2')).toBe(ERevokeTxStatus.Skipped);
    expect(mockFormatMessage).toHaveBeenCalledWith(...topUpMessage('0.65'));
    expect(mockPreActionsBeforeSending).not.toHaveBeenCalled();
    expect(mockBatchSignAndSendTransaction).not.toHaveBeenCalled();
  });

  it('stops the whole group when its rental cannot be ordered', async () => {
    mockEstimateBatchResourceFee.mockResolvedValue(resourceFeeOf(trxRental));
    mockPreActionsBeforeSending.mockRejectedValue(new Error('Order failed'));
    mockNativeBalances = { [TRON]: '6' };
    signEveryTx();
    mockRouteParams = {
      unsignedTxs: [...tronGroup('tron-1', 'tron-2'), createTx('evm-1')],
      contractMap: {},
    };

    await startAndWaitUntilFinished();

    expect(statusOf('tron-1')).toBe(ERevokeTxStatus.Failed);
    expect(reasonOf('tron-1')).toBe('Order failed');
    // Not signed to burn what the rental was to save.
    expect(statusOf('tron-2')).toBe(ERevokeTxStatus.Skipped);
    expect(reasonOf('tron-2')).toBe('Order failed');
    expect(mockPreActionsBeforeSending).toHaveBeenCalledTimes(1);
    // The other group goes on.
    expect(statusOf('evm-1')).toBe(ERevokeTxStatus.Succeeded);
    expect(signedUnsignedTxs().map((tx) => tx.uuid)).toEqual(['evm-1']);
  });

  it('orders nothing with the rental switched off, and checks what the whole group burns', async () => {
    mockEstimateBatchResourceFee.mockResolvedValue(resourceFeeOf(trxRental));
    mockNativeBalances = { [TRON]: '12' };
    setFees({ 'tx-1': '3', 'tx-2': '3' });
    signEveryTx();
    mockRouteParams = {
      unsignedTxs: tronGroup('tx-1', 'tx-2'),
      contractMap: {},
    };

    await renderPage();
    pressRentalSwitch();
    fireEvent.click(getConfirmButton());
    await waitFor(() =>
      expect(getConfirmButton().textContent).toBe(ETranslations.global_finish),
    );

    expect(mockPreActionsBeforeSending).not.toHaveBeenCalled();
    expect(rentalsSignedWith()).toEqual([undefined, undefined]);
    expect(statusOf('tx-2')).toBe(ERevokeTxStatus.Succeeded);
  });

  it('holds a group back that cannot burn for itself with the rental switched off', async () => {
    mockEstimateBatchResourceFee.mockResolvedValue(resourceFeeOf(trxRental));
    // Would cover the rental.
    mockNativeBalances = { [TRON]: '6' };
    signEveryTx();
    mockRouteParams = {
      unsignedTxs: tronGroup('tx-1', 'tx-2'),
      contractMap: {},
    };

    await renderPage();
    pressRentalSwitch();
    fireEvent.click(getConfirmButton());
    await waitFor(() =>
      expect(getConfirmButton().textContent).toBe(ETranslations.global_finish),
    );

    expect(statusOf('tx-1')).toBe(ERevokeTxStatus.Failed);
    expect(statusOf('tx-2')).toBe(ERevokeTxStatus.Skipped);
    expect(mockFormatMessage).toHaveBeenCalledWith(...topUpMessage('4'));
    expect(mockBatchSignAndSendTransaction).not.toHaveBeenCalled();
  });

  it('orders nothing when the page is left while the group is estimated', async () => {
    signEveryTx();
    mockNativeBalances = { [TRON]: '6' };
    const pendingEstimate = createDeferred<unknown>();
    mockEstimateBatchResourceFee
      .mockResolvedValueOnce(resourceFeeOf(trxRental))
      .mockReturnValueOnce(pendingEstimate.promise);
    mockRouteParams = { unsignedTxs: tronGroup('tx-1'), contractMap: {} };

    await renderPage();
    fireEvent.click(getConfirmButton());
    await waitFor(() =>
      expect(mockEstimateBatchResourceFee).toHaveBeenCalledTimes(2),
    );
    fireEvent.click(getCancelRetryButton());
    await act(async () => {
      pendingEstimate.resolve(resourceFeeOf(trxRental));
    });
    await flushAsyncWork();

    expect(mockPreActionsBeforeSending).not.toHaveBeenCalled();
    expect(mockBatchSignAndSendTransaction).not.toHaveBeenCalled();
  });

  it('orders only once a run that was paused while the group was estimated goes on', async () => {
    signEveryTx();
    mockNativeBalances = { [TRON]: '6' };
    const pendingEstimate = createDeferred<unknown>();
    mockEstimateBatchResourceFee
      .mockResolvedValueOnce(resourceFeeOf(trxRental))
      .mockReturnValueOnce(pendingEstimate.promise);
    mockRouteParams = { unsignedTxs: tronGroup('tx-1'), contractMap: {} };

    await renderPage();
    fireEvent.click(getConfirmButton());
    await waitFor(() =>
      expect(mockEstimateBatchResourceFee).toHaveBeenCalledTimes(2),
    );
    // Pause.
    fireEvent.click(getConfirmButton());
    await act(async () => {
      pendingEstimate.resolve(resourceFeeOf(trxRental));
    });
    await flushAsyncWork();
    expect(mockPreActionsBeforeSending).not.toHaveBeenCalled();

    // Resume.
    fireEvent.click(getConfirmButton());
    await waitFor(
      () => expect(statusOf('tx-1')).toBe(ERevokeTxStatus.Succeeded),
      { timeout: 3000 },
    );
    expect(mockPreActionsBeforeSending).toHaveBeenCalledTimes(1);
    expect(rentalsSignedWith()).toEqual([rentalInfo]);
  });

  it('prepares the group again when the device is interrupted while the rental is paid', async () => {
    mockEstimateBatchResourceFee.mockResolvedValue(resourceFeeOf(trxRental));
    mockPreActionsBeforeSending.mockRejectedValueOnce({
      className: 'OneKeyHardwareError',
      code: 817,
      message: 'Device disconnected',
    });
    mockNativeBalances = { [TRON]: '6' };
    signEveryTx();
    mockRouteParams = {
      unsignedTxs: tronGroup('tx-1', 'tx-2'),
      contractMap: {},
    };

    await renderPage();
    fireEvent.click(getConfirmButton());
    await waitFor(() =>
      expect(getConfirmButton().textContent).toBe(ETranslations.global_resume),
    );
    expect(statusOf('tx-1')).toBe(ERevokeTxStatus.Paused);
    expect(mockBatchSignAndSendTransaction).not.toHaveBeenCalled();

    fireEvent.click(getConfirmButton());
    await waitFor(
      () =>
        expect(getConfirmButton().textContent).toBe(
          ETranslations.global_finish,
        ),
      { timeout: 3000 },
    );
    // Estimated on opening, and each time the rental was to be ordered.
    expect(mockEstimateBatchResourceFee).toHaveBeenCalledTimes(3);
    expect(mockPreActionsBeforeSending).toHaveBeenCalledTimes(2);
    expect(rentalsSignedWith()).toEqual([rentalInfo, rentalInfo]);
    // Only the order that was paid is counted: 5 TRX and 0.15 TRX twice.
    expect(screen.getByText('1.325')).toBeTruthy();
  });

  it('lets the revokes that come after the rented time pay for themselves', async () => {
    mockEstimateBatchResourceFee.mockResolvedValue(resourceFeeOf(trxRental));
    mockNativeBalances = { [TRON]: '6' };
    setFees({ 'tx-1': '4', 'tx-2': '2', 'tx-3': '4' });
    mockBatchSignAndSendTransaction.mockImplementation(async (params) => {
      // What the account is left with once the rental is paid, and the ten
      // minutes it was rented for are over.
      mockNativeBalances = { [TRON]: '3' };
      passMinutes(10);
      return signResultOf(
        (params as { unsignedTxs: IUnsignedTxPro[] }).unsignedTxs[0].uuid ?? '',
      );
    });
    mockRouteParams = {
      unsignedTxs: tronGroup('tx-1', 'tx-2', 'tx-3'),
      contractMap: {},
    };

    await startAndWaitUntilFinished();

    // No second order in the run.
    expect(mockPreActionsBeforeSending).toHaveBeenCalledTimes(1);
    expect(rentalsSignedWith()).toEqual([rentalInfo, undefined]);
    // The balance is read again, and each revoke is checked against its own
    // fee: 3 covers the 2 of the second revoke, the 1 left not the third.
    // (The first of the three reads is the one on opening.)
    expect(mockFetchTokensDetails).toHaveBeenCalledTimes(3);
    expect(statusOf('tx-2')).toBe(ERevokeTxStatus.Succeeded);
    expect(statusOf('tx-3')).toBe(ERevokeTxStatus.Failed);
    expect(mockFormatMessage).toHaveBeenCalledWith(...topUpMessage('3'));
  });

  // The payment of the rental is confirmed on a device, and the run can be
  // paused meanwhile and left that way.
  const pauseDuringRentalPaymentFor = async (minutes: number) => {
    const payment = createDeferred<unknown>();
    mockPreActionsBeforeSending.mockReturnValueOnce(payment.promise);
    await renderPage();
    fireEvent.click(getConfirmButton());
    await waitFor(() =>
      expect(mockPreActionsBeforeSending).toHaveBeenCalledTimes(1),
    );
    // Pause.
    fireEvent.click(getConfirmButton());
    await act(async () => {
      payment.resolve({ preSendTx: { txid: 'payment', orderId: 'order-1' } });
    });
    await flushAsyncWork();
    expect(mockBatchSignAndSendTransaction).not.toHaveBeenCalled();
    passMinutes(minutes);
    // Resume.
    fireEvent.click(getConfirmButton());
    await waitFor(
      () =>
        expect(getConfirmButton().textContent).toBe(
          ETranslations.global_finish,
        ),
      { timeout: 3000 },
    );
  };

  it('does not sign with a rental that ran out while the run was paused after its payment', async () => {
    mockEstimateBatchResourceFee.mockResolvedValue(resourceFeeOf(trxRental));
    mockNativeBalances = { [TRON]: '6' };
    setFees({ 'tx-1': '4' });
    signEveryTx();
    mockRouteParams = { unsignedTxs: tronGroup('tx-1'), contractMap: {} };
    mockFetchTokensDetails
      // On opening, and at the group's turn.
      .mockResolvedValueOnce([{ balanceParsed: '6', info: { symbol: 'TRX' } }])
      .mockResolvedValueOnce([{ balanceParsed: '6', info: { symbol: 'TRX' } }])
      // What the account is left with once the rental is paid.
      .mockResolvedValueOnce([{ balanceParsed: '3', info: { symbol: 'TRX' } }]);

    await pauseDuringRentalPaymentFor(10);

    // Checked again as a revoke that burns for itself, against the balance
    // as it is now: 3 does not cover its 4.
    expect(mockFetchTokensDetails).toHaveBeenCalledTimes(3);
    expect(mockBatchSignAndSendTransaction).not.toHaveBeenCalled();
    expect(statusOf('tx-1')).toBe(ERevokeTxStatus.Failed);
    expect(mockFormatMessage).toHaveBeenCalledWith(...topUpMessage('1'));
    expect(mockPreActionsBeforeSending).toHaveBeenCalledTimes(1);
  });

  it('signs a revoke without the rental that ran out when the balance pays for it', async () => {
    mockEstimateBatchResourceFee.mockResolvedValue(resourceFeeOf(trxRental));
    mockNativeBalances = { [TRON]: '20' };
    setFees({ 'tx-1': '4' });
    signEveryTx();
    mockRouteParams = { unsignedTxs: tronGroup('tx-1'), contractMap: {} };

    await pauseDuringRentalPaymentFor(10);

    expect(rentalsSignedWith()).toEqual([undefined]);
    expect(statusOf('tx-1')).toBe(ERevokeTxStatus.Succeeded);
    expect(mockPreActionsBeforeSending).toHaveBeenCalledTimes(1);
  });

  it('signs with the rental after a pause that it outlasts', async () => {
    mockEstimateBatchResourceFee.mockResolvedValue(resourceFeeOf(trxRental));
    mockNativeBalances = { [TRON]: '6' };
    setFees({ 'tx-1': '7' });
    signEveryTx();
    mockRouteParams = { unsignedTxs: tronGroup('tx-1'), contractMap: {} };

    await pauseDuringRentalPaymentFor(8);

    expect(rentalsSignedWith()).toEqual([rentalInfo]);
    expect(statusOf('tx-1')).toBe(ERevokeTxStatus.Succeeded);
  });

  // A revoke is built again at its turn, and its tx only lasts some minutes
  // from then: one that waited through a pause is past them, or close.
  const buildAnewEachTime = () => {
    let builds = 0;
    mockRefreshExpiringUnsignedTx.mockImplementation(async ({ unsignedTx }) => {
      builds += 1;
      return {
        ...unsignedTx,
        encodedTx: { txID: `build-${builds}` },
      } as unknown as IUnsignedTxPro;
    });
  };
  const builtTxsSigned = () =>
    signedUnsignedTxs().map(
      (tx) => (tx.encodedTx as unknown as { txID: string }).txID,
    );

  it('orders and signs nothing for a revoke built before a pause, and builds it again once the run goes on', async () => {
    mockEstimateBatchResourceFee.mockResolvedValue(resourceFeeOf(trxRental));
    mockNativeBalances = { [TRON]: '6' };
    signEveryTx();
    buildAnewEachTime();
    // The fee of a revoke is asked for right after it is built.
    const pendingFee = createDeferred<void>();
    mockEstimateFee.mockImplementationOnce(async (params) => {
      await pendingFee.promise;
      return mockEstimateFeeResult(params);
    });
    mockRouteParams = { unsignedTxs: tronGroup('tx-1'), contractMap: {} };

    await renderPage();
    fireEvent.click(getConfirmButton());
    await waitFor(() => expect(mockEstimateFee).toHaveBeenCalledTimes(1));
    // Pause.
    fireEvent.click(getConfirmButton());
    await act(async () => {
      pendingFee.resolve();
    });
    await flushAsyncWork();
    expect(mockPreActionsBeforeSending).not.toHaveBeenCalled();

    // Resume.
    fireEvent.click(getConfirmButton());
    await waitFor(
      () => expect(statusOf('tx-1')).toBe(ERevokeTxStatus.Succeeded),
      { timeout: 3000 },
    );
    expect(builtTxsSigned()).toEqual(['build-2']);
    expect(mockPreActionsBeforeSending).toHaveBeenCalledTimes(1);
    expect(rentalsSignedWith()).toEqual([rentalInfo]);
  });

  it('builds a revoke again after a pause that followed the payment of its rental, and orders nothing again', async () => {
    mockEstimateBatchResourceFee.mockResolvedValue(resourceFeeOf(trxRental));
    mockNativeBalances = { [TRON]: '6' };
    signEveryTx();
    buildAnewEachTime();
    mockRouteParams = { unsignedTxs: tronGroup('tx-1'), contractMap: {} };

    await pauseDuringRentalPaymentFor(8);

    expect(builtTxsSigned()).toEqual(['build-2']);
    expect(mockPreActionsBeforeSending).toHaveBeenCalledTimes(1);
    expect(rentalsSignedWith()).toEqual([rentalInfo]);
  });

  it('lets each revoke pay for itself when an earlier order already settles them', async () => {
    mockEstimateBatchResourceFee.mockResolvedValue(resourceFeeOf(trxRental));
    mockPreActionsBeforeSending.mockResolvedValue({
      preActionsOutcome: 'unknown',
    });
    mockNativeBalances = { [TRON]: '6' };
    setFees({ 'tx-1': '4', 'tx-2': '4' });
    signEveryTx();
    mockRouteParams = {
      unsignedTxs: tronGroup('tx-1', 'tx-2'),
      contractMap: {},
    };

    await startAndWaitUntilFinished();

    expect(rentalsSignedWith()).toEqual([undefined]);
    expect(statusOf('tx-1')).toBe(ERevokeTxStatus.Succeeded);
    expect(statusOf('tx-2')).toBe(ERevokeTxStatus.Failed);
  });

  it('orders again for the revokes that are retried, and counts that order only', async () => {
    mockEstimateBatchResourceFee.mockResolvedValue(resourceFeeOf(trxRental));
    mockNativeBalances = { [TRON]: '20' };
    mockBatchSignAndSendTransaction
      .mockResolvedValueOnce(signResultOf('tx-1'))
      .mockRejectedValueOnce(cancelledError)
      .mockResolvedValueOnce(signResultOf('tx-2'));
    const [first, second] = tronGroup('tx-1', 'tx-2');
    mockRouteParams = { unsignedTxs: [first, second], contractMap: {} };

    await startAndWaitUntilFinished();
    // 5 TRX for the order and 0.15 TRX for the revoke that went through.
    expect(screen.getByText('1.2875')).toBeTruthy();

    fireEvent.click(getCancelRetryButton());
    await waitFor(() =>
      expect(statusOf('tx-2')).toBe(ERevokeTxStatus.Succeeded),
    );
    await waitFor(() =>
      expect(getConfirmButton().textContent).toBe(ETranslations.global_finish),
    );

    expect(mockPreActionsBeforeSending).toHaveBeenCalledTimes(2);
    expect(mockPreActionsBeforeSending).toHaveBeenLastCalledWith(
      expect.objectContaining({ unsignedTxs: [second] }),
    );
    // The retry's order and its one revoke, which takes all that still burns.
    expect(screen.getByText('1.325')).toBeTruthy();
  });

  it('shows what the group is signed with once it has started, and takes a rental that got cheaper', async () => {
    const onOpening = resourceFeeOf(trxRental);
    const atItsTurn = resourceFeeOf({ ...trxRental, payAmount: '4.5' });
    mockEstimateBatchResourceFee
      .mockResolvedValueOnce(onOpening)
      .mockResolvedValueOnce(atItsTurn);
    mockNativeBalances = { [TRON]: '20' };
    signEveryTx();
    mockRouteParams = { unsignedTxs: tronGroup('tx-1'), contractMap: {} };

    await renderPage();
    expect(mockResourcesProps).toMatchObject({
      isEditable: true,
      groups: [
        {
          accountId: TRON_ACCOUNT,
          networkId: TRON,
          resourceFee: onOpening,
          isRentalEnabled: true,
          isLoading: false,
        },
      ],
    });

    fireEvent.click(getConfirmButton());
    await waitFor(() =>
      expect(getConfirmButton().textContent).toBe(ETranslations.global_finish),
    );
    expect(mockResourcesProps).toMatchObject({
      isEditable: false,
      groups: [{ resourceFee: atItsTurn }],
    });
    // 4.5 TRX for the order and the 0.3 TRX that still burns.
    expect(screen.getByText('1.2')).toBeTruthy();
  });

  // The quote is read again when the turn of the group comes, which can be
  // minutes after the start in a long run.
  it.each([
    ['costs more', { ...trxRental, payAmount: '5.5' }],
    [
      'is paid with another token',
      { ...trxRental, paySymbol: 'USDT', payAmount: '1.5', payPrice: '1' },
    ],
  ])(
    'orders and signs nothing when the rental %s than at the start, and a retry accepts what is shown then',
    async (_, rental) => {
      const atItsTurn = resourceFeeOf(rental);
      mockEstimateBatchResourceFee
        .mockResolvedValueOnce(resourceFeeOf(trxRental))
        .mockResolvedValue(atItsTurn);
      mockNativeBalances = { [TRON]: '20' };
      signEveryTx();
      mockRouteParams = {
        unsignedTxs: tronGroup('tx-1', 'tx-2'),
        contractMap: {},
      };

      await startAndWaitUntilFinished();

      expect(mockPreActionsBeforeSending).not.toHaveBeenCalled();
      expect(mockBatchSignAndSendTransaction).not.toHaveBeenCalled();
      expect(statusOf('tx-1')).toBe(ERevokeTxStatus.Failed);
      expect(statusOf('tx-2')).toBe(ERevokeTxStatus.Skipped);
      expect(reasonOf('tx-1')).toBe(quoteExpired);
      expect(reasonOf('tx-2')).toBe(quoteExpired);
      // What is on offer now is on the page for the user to accept.
      expect(shownGroup()).toMatchObject({
        resourceFee: atItsTurn,
        isRentalEnabled: true,
      });

      await retryAndWaitUntilFinished();

      expect(mockPreActionsBeforeSending).toHaveBeenCalledTimes(1);
      expect(mockPreActionsBeforeSending).toHaveBeenCalledWith(
        expect.objectContaining({ tronResourceRentalInfo: rentalInfo }),
      );
      expect(rentalsSignedWith()).toEqual([rentalInfo, rentalInfo]);
      expect(statusOf('tx-1')).toBe(ERevokeTxStatus.Succeeded);
      expect(statusOf('tx-2')).toBe(ERevokeTxStatus.Succeeded);
    },
  );

  it('orders nothing for a group that was shown no rental at the start, though one is on offer at its turn', async () => {
    mockEstimateBatchResourceFee
      .mockResolvedValueOnce(resourceFeeOf())
      .mockResolvedValue(resourceFeeOf(trxRental));
    mockNativeBalances = { [TRON]: '20' };
    signEveryTx();
    mockRouteParams = {
      unsignedTxs: tronGroup('tx-1', 'tx-2'),
      contractMap: {},
    };

    await startAndWaitUntilFinished();

    expect(mockPreActionsBeforeSending).not.toHaveBeenCalled();
    expect(rentalsSignedWith()).toEqual([undefined, undefined]);
    expect(statusOf('tx-2')).toBe(ERevokeTxStatus.Succeeded);
    // The offer is not shown as taken: the page says what the revokes burn.
    expect(shownGroup()?.resourceFee).toEqual(resourceFeeOf());
  });

  it('stops a group started with a rental when it cannot be estimated at its turn, and keeps the offer for a retry', async () => {
    const onOpening = resourceFeeOf(trxRental);
    mockEstimateBatchResourceFee
      .mockResolvedValueOnce(onOpening)
      .mockRejectedValueOnce(new Error('congested'))
      .mockResolvedValue(onOpening);
    mockNativeBalances = { [TRON]: '20' };
    setFees({ 'tx-1': '4', 'tx-2': '4' });
    signEveryTx();
    mockRouteParams = {
      unsignedTxs: tronGroup('tx-1', 'tx-2'),
      contractMap: {},
    };

    await startAndWaitUntilFinished();

    // It does not go on with revokes that burn for themselves, which would
    // cost more than the rental the user accepted.
    expect(mockBatchSignAndSendTransaction).not.toHaveBeenCalled();
    expect(mockPreActionsBeforeSending).not.toHaveBeenCalled();
    expect(mockEstimateFee).not.toHaveBeenCalled();
    expect(reasonOf('tx-1')).toBe(quoteExpired);
    expect(statusOf('tx-2')).toBe(ERevokeTxStatus.Skipped);
    expect(shownGroup()?.resourceFee).toEqual(onOpening);

    await retryAndWaitUntilFinished();

    expect(mockPreActionsBeforeSending).toHaveBeenCalledTimes(1);
    expect(rentalsSignedWith()).toEqual([rentalInfo, rentalInfo]);
  });

  it('stops a group started with a rental when none is on offer at its turn and the burn would cost more', async () => {
    const atItsTurn = resourceFeeOf();
    mockEstimateBatchResourceFee
      .mockResolvedValueOnce(resourceFeeOf(trxRental))
      .mockResolvedValue(atItsTurn);
    mockNativeBalances = { [TRON]: '20' };
    signEveryTx();
    mockRouteParams = { unsignedTxs: tronGroup('tx-1'), contractMap: {} };

    await startAndWaitUntilFinished();

    // 10 TRX to burn against the 5.3 TRX the rental was to take.
    expect(mockBatchSignAndSendTransaction).not.toHaveBeenCalled();
    expect(reasonOf('tx-1')).toBe(quoteExpired);
    expect(shownGroup()?.resourceFee).toEqual(atItsTurn);

    // The page now shows the burn, and a retry goes on with that.
    await retryAndWaitUntilFinished();
    expect(mockPreActionsBeforeSending).not.toHaveBeenCalled();
    expect(rentalsSignedWith()).toEqual([undefined]);
    expect(statusOf('tx-1')).toBe(ERevokeTxStatus.Succeeded);
  });

  it('takes the stale estimate of a group without a rental off the page when it goes on revoke by revoke', async () => {
    mockEstimateBatchResourceFee.mockResolvedValueOnce(resourceFeeOf());
    mockNativeBalances = { [TRON]: '20' };
    setFees({ 'tx-1': '4', 'tx-2': '4' });
    signEveryTx();
    mockRouteParams = {
      unsignedTxs: tronGroup('tx-1', 'tx-2'),
      contractMap: {},
    };

    await renderPage();
    expect(shownGroup()?.resourceFee).toEqual(resourceFeeOf());
    fireEvent.click(getConfirmButton());
    await waitFor(() =>
      expect(getConfirmButton().textContent).toBe(ETranslations.global_finish),
    );

    expect(shownGroup()?.resourceFee).toBeUndefined();
    expect(statusOf('tx-1')).toBe(ERevokeTxStatus.Succeeded);
    expect(statusOf('tx-2')).toBe(ERevokeTxStatus.Succeeded);
    expect(mockStepFailed).toHaveBeenCalledWith(
      expect.objectContaining({ step: 'groupEstimate', networkId: TRON }),
    );
  });

  // In a mixed run a TRON group can be a single revoke: a rental paid before
  // that revoke is known to go ahead would be paid for nothing.
  it('pays for no rental when the only revoke of its group is held back by the fee check', async () => {
    mockEstimateBatchResourceFee.mockResolvedValue(resourceFeeOf(trxRental));
    mockPreCheckIsFeeInfoOverflow.mockResolvedValue(true);
    mockNativeBalances = { [TRON]: '20', [ETH]: '20' };
    signEveryTx();
    mockRouteParams = {
      unsignedTxs: [createTx('evm-1'), createTronTx('tx-1')],
      contractMap: {},
    };

    await startAndWaitUntilFinished();

    expect(statusOf('tx-1')).toBe(ERevokeTxStatus.Skipped);
    expect(mockPreActionsBeforeSending).not.toHaveBeenCalled();
    expect(mockBatchSignAndSendTransaction).not.toHaveBeenCalled();
  });

  it('rents for the revokes that go ahead only, once the first of them has passed its checks', async () => {
    mockEstimateBatchResourceFee.mockResolvedValue(resourceFeeOf(trxRental));
    mockPreCheckIsFeeInfoOverflow.mockResolvedValueOnce(true);
    mockNativeBalances = { [TRON]: '6' };
    signEveryTx();
    const [first, second, third] = tronGroup('tx-1', 'tx-2', 'tx-3');
    mockRouteParams = {
      unsignedTxs: [first, second, third],
      contractMap: {},
    };

    await startAndWaitUntilFinished();

    expect(statusOf('tx-1')).toBe(ERevokeTxStatus.Skipped);
    // The group is priced again without the revoke that was held back: on
    // opening, at the first revoke and at the second.
    expect(mockEstimateBatchResourceFee).toHaveBeenCalledTimes(3);
    expect(mockEstimateBatchResourceFee).toHaveBeenLastCalledWith(
      expect.objectContaining({ unsignedTxs: [second, third] }),
    );
    expect(mockPreActionsBeforeSending).toHaveBeenCalledTimes(1);
    expect(mockPreActionsBeforeSending).toHaveBeenCalledWith(
      expect.objectContaining({ unsignedTxs: [second, third] }),
    );
    expect(rentalsSignedWith()).toEqual([rentalInfo, rentalInfo]);
    // The order comes after the fee check of the revoke it is first for.
    expect(
      mockPreCheckIsFeeInfoOverflow.mock.invocationCallOrder[1],
    ).toBeLessThan(mockPreActionsBeforeSending.mock.invocationCallOrder[0]);
  });

  // A revoke can reach the network and still fail on the page, at the
  // response or when it is put into the history. A retry lists it again and
  // the send only replays it.
  it('leaves a revoke that is already on the network out of the quote and the order, and still replays it', async () => {
    mockEstimateBatchResourceFee.mockResolvedValue(resourceFeeOf(trxRental));
    mockGetUuidsOnNetwork.mockResolvedValue(['tx-1']);
    mockNativeBalances = { [TRON]: '6' };
    // Its own estimate does not hold it back: it pays nothing again.
    setFees({ 'tx-1': '50', 'tx-2': '7' });
    signEveryTx();
    const [first, second] = tronGroup('tx-1', 'tx-2');
    mockRouteParams = { unsignedTxs: [first, second], contractMap: {} };

    await startAndWaitUntilFinished();

    expect(mockEstimateBatchResourceFee).toHaveBeenLastCalledWith(
      expect.objectContaining({ unsignedTxs: [second] }),
    );
    expect(mockPreActionsBeforeSending).toHaveBeenCalledTimes(1);
    expect(mockPreActionsBeforeSending).toHaveBeenCalledWith(
      expect.objectContaining({ unsignedTxs: [second] }),
    );
    expect(signedUnsignedTxs().map(({ uuid }) => uuid)).toEqual([
      'tx-1',
      'tx-2',
    ]);
    expect(rentalsSignedWith()).toEqual([undefined, rentalInfo]);
    // The rental is paid when the revoke it is for goes ahead, not before
    // the one that is only replayed.
    expect(
      mockBatchSignAndSendTransaction.mock.invocationCallOrder[0],
    ).toBeLessThan(mockPreActionsBeforeSending.mock.invocationCallOrder[0]);
    expect(statusOf('tx-1')).toBe(ERevokeTxStatus.Succeeded);
    expect(statusOf('tx-2')).toBe(ERevokeTxStatus.Succeeded);
  });

  it('prices and orders nothing when every revoke of the group is already on the network', async () => {
    mockEstimateBatchResourceFee.mockResolvedValue(resourceFeeOf(trxRental));
    mockGetUuidsOnNetwork.mockResolvedValue(['tx-1', 'tx-2']);
    mockNativeBalances = { [TRON]: '6' };
    signEveryTx();
    mockRouteParams = {
      unsignedTxs: tronGroup('tx-1', 'tx-2'),
      contractMap: {},
    };

    await startAndWaitUntilFinished();

    // On opening only.
    expect(mockEstimateBatchResourceFee).toHaveBeenCalledTimes(1);
    expect(mockPreActionsBeforeSending).not.toHaveBeenCalled();
    expect(rentalsSignedWith()).toEqual([undefined, undefined]);
    expect(statusOf('tx-2')).toBe(ERevokeTxStatus.Succeeded);
  });

  it('stops showing what free energy saved once the group is priced for fewer revokes', async () => {
    mockPreActionsBeforeConfirm.mockResolvedValue({
      isTronResourceAutoClaimed: true,
      txOriginalFee: { totalNative: '13.5', totalFiat: '3.375' },
    });
    mockEstimateBatchResourceFee.mockResolvedValue(resourceFeeOf());
    mockNativeBalances = { [TRON]: '20' };
    mockBatchSignAndSendTransaction
      .mockResolvedValueOnce(signResultOf('tx-1'))
      .mockRejectedValueOnce(cancelledError)
      .mockResolvedValueOnce(signResultOf('tx-2'));
    mockRouteParams = {
      unsignedTxs: tronGroup('tx-1', 'tx-2'),
      contractMap: {},
    };

    await startAndWaitUntilFinished();
    // Priced at its turn for the revokes the claim was made for.
    expect(shownGroup()?.claimedOriginalFee).toBe('13.5');

    await retryAndWaitUntilFinished();

    // The fee of the one revoke left is not set against what both would
    // have burnt, and nothing is claimed again.
    expect(shownGroup()?.claimedOriginalFee).toBeUndefined();
    expect(mockPreActionsBeforeConfirm).toHaveBeenCalledTimes(1);
    expect(statusOf('tx-2')).toBe(ERevokeTxStatus.Succeeded);
  });

  it('holds the start back while the claim after a sign-in is on its way', async () => {
    const claim = createDeferred<unknown>();
    mockPreActionsBeforeConfirm
      .mockResolvedValueOnce({ tronResourceLoginTxUuid: 'tx-1' })
      .mockReturnValueOnce(claim.promise);
    mockEstimateBatchResourceFee.mockResolvedValue(resourceFeeOf(trxRental));
    mockNativeBalances = { [TRON]: '20' };
    signEveryTx();
    mockRouteParams = { unsignedTxs: tronGroup('tx-1'), contractMap: {} };

    await renderPage();
    fireEvent.click(screen.getByTestId('resources-sign-in'));
    await waitFor(() =>
      expect(mockPreActionsBeforeConfirm).toHaveBeenCalledTimes(2),
    );

    // A start now would rent the energy that is being delivered.
    fireEvent.click(getConfirmButton());
    await flushAsyncWork();
    expect(mockStartUsage).not.toHaveBeenCalled();
    expect(mockPreActionsBeforeSending).not.toHaveBeenCalled();

    // Delivered: the revoke needs no rental any more.
    mockEstimateBatchResourceFee.mockResolvedValue({
      ...resourceFeeOf(),
      selfPaidFee: '0.3',
    });
    await act(async () => {
      claim.resolve({ isTronResourceAutoClaimed: true });
    });
    await waitFor(() => expect(mockToastSuccess).toHaveBeenCalledTimes(1));
    fireEvent.click(getConfirmButton());
    await waitFor(() =>
      expect(statusOf('tx-1')).toBe(ERevokeTxStatus.Succeeded),
    );
    expect(mockPreActionsBeforeSending).not.toHaveBeenCalled();
  });

  it('offers a guest the sign-in for free energy, and claims again after it', async () => {
    const claimed = {
      isTronResourceAutoClaimed: true,
      txOriginalFee: { totalNative: '13.5', totalFiat: '3.375' },
    };
    mockPreActionsBeforeConfirm
      .mockResolvedValueOnce({ tronResourceLoginTxUuid: 'tx-1' })
      .mockResolvedValueOnce(claimed);
    mockEstimateBatchResourceFee.mockResolvedValue(resourceFeeOf());
    const unsignedTxs = tronGroup('tx-1', 'tx-2');
    mockRouteParams = { unsignedTxs, contractMap: {} };

    await renderPage();
    fireEvent.click(screen.getByTestId('resources-sign-in'));
    await waitFor(() => expect(mockToastSuccess).toHaveBeenCalledTimes(1));

    expect(mockLoginOneKeyId).toHaveBeenCalledTimes(1);
    expect(mockPreActionsBeforeConfirm).toHaveBeenCalledTimes(2);
    expect(mockPreActionsBeforeConfirm).toHaveBeenLastCalledWith({
      accountId: TRON_ACCOUNT,
      networkId: TRON,
      unsignedTxs,
      estimateAsBatch: true,
    });
    expect(mockToastSuccess).toHaveBeenCalledWith({
      title: ETranslations.subsidy_claimed__title,
      message: ETranslations.subsidy_history_location__msg,
    });
    // The fee is read again with the energy delivered, and says what it
    // stands in for.
    expect(mockEstimateBatchResourceFee).toHaveBeenCalledTimes(2);
    expect(mockResourcesProps?.groups[0].claimedOriginalFee).toBe('13.5');
    expect(screen.queryByTestId('resources-sign-in')).toBeNull();
  });

  it('says so when the claim after the sign-in is turned down', async () => {
    mockPreActionsBeforeConfirm
      .mockResolvedValueOnce({ tronResourceLoginTxUuid: 'tx-1' })
      .mockResolvedValueOnce({ isTronResourceAutoClaimed: false });
    mockEstimateBatchResourceFee.mockResolvedValue(resourceFeeOf());
    mockRouteParams = { unsignedTxs: tronGroup('tx-1'), contractMap: {} };

    await renderPage();
    fireEvent.click(screen.getByTestId('resources-sign-in'));
    await waitFor(() =>
      expect(mockToastError).toHaveBeenCalledWith({ title: 'claim failed' }),
    );
    expect(mockToastSuccess).not.toHaveBeenCalled();
    expect(mockResourcesProps?.groups[0].claimedOriginalFee).toBeUndefined();
  });

  it('claims nothing when the sign-in does not go through', async () => {
    mockPreActionsBeforeConfirm.mockResolvedValue({
      tronResourceLoginTxUuid: 'tx-1',
    });
    mockLoginOneKeyId.mockRejectedValue(new Error('cancelled'));
    mockEstimateBatchResourceFee.mockResolvedValue(resourceFeeOf());
    mockRouteParams = { unsignedTxs: tronGroup('tx-1'), contractMap: {} };

    await renderPage();
    fireEvent.click(screen.getByTestId('resources-sign-in'));
    await flushAsyncWork();

    expect(mockPreActionsBeforeConfirm).toHaveBeenCalledTimes(1);
    expect(mockToastError).not.toHaveBeenCalled();
    // Still on offer.
    expect(screen.getByTestId('resources-sign-in')).toBeTruthy();
  });

  it('reads none of it for EVM revokes or for a watched TRON account', async () => {
    signEveryTx();
    mockRouteParams = {
      unsignedTxs: [
        createTx('evm-1'),
        { ...createTronTx('tron-1'), accountId: 'watching--195--placeholder' },
      ],
      contractMap: {},
    };

    await startAndWaitUntilFinished();

    expect(mockResourcesProps?.groups).toEqual([]);
    expect(mockPreActionsBeforeConfirm).not.toHaveBeenCalled();
    expect(mockEstimateBatchResourceFee).not.toHaveBeenCalled();
    expect(mockPreActionsBeforeSending).not.toHaveBeenCalled();
    expect(rentalsSignedWith()).toEqual([undefined]);
    expect(statusOf('evm-1')).toBe(ERevokeTxStatus.Succeeded);
    expect(statusOf('tron-1')).toBe(ERevokeTxStatus.Skipped);
  });

  // What a group burns is known on opening, so a balance that cannot pay for
  // it is said before the start. The checks at its turn are as they were.
  describe('a balance that is short before the start', () => {
    const isStartHeld = () =>
      getConfirmButton().getAttribute('aria-disabled') === 'true';
    const SHORT_BY_7_76 = { fillUpAmount: '7.76', symbol: 'TRX' };
    beforeEach(() => {
      mockEstimateBatchResourceFee.mockResolvedValue(resourceFeeOf());
      mockNativeBalances = { [TRON]: '2.24', [ETH]: '1' };
    });

    it('holds the start, and says so on it, when no revoke of the batch can be paid for', async () => {
      mockRouteParams = {
        unsignedTxs: tronGroup('tx-1', 'tx-2'),
        contractMap: {},
      };

      await renderPage();
      await waitFor(() => expect(isStartHeld()).toBe(true));

      expect(shownGroup()?.shortfall).toEqual(SHORT_BY_7_76);
      expect(getConfirmButton().textContent).toBe(
        ETranslations.send_error_insufficient_balance,
      );
      expect(mockFormatMessage).toHaveBeenCalledWith(
        { id: ETranslations.send_error_insufficient_balance },
        { token: 'TRX' },
      );
      expect(mockStartUsage).not.toHaveBeenCalled();
    });

    it('leaves the start open when another revoke of the batch may go ahead', async () => {
      mockRouteParams = {
        unsignedTxs: [createTx('evm-1'), ...tronGroup('tx-1', 'tx-2')],
        contractMap: {},
      };

      await renderPage();
      await waitFor(() =>
        expect(shownGroup()?.shortfall).toEqual(SHORT_BY_7_76),
      );

      expect(isStartHeld()).toBe(false);
      expect(getConfirmButton().textContent).toBe(
        ETranslations.global_bulk_revoke,
      );
    });

    it('leaves the start open for a group that can pay', async () => {
      mockNativeBalances = { [TRON]: '20' };
      mockRouteParams = {
        unsignedTxs: tronGroup('tx-1', 'tx-2'),
        contractMap: {},
      };

      await renderPage();
      await waitFor(() => expect(shownGroup()?.resourceFee).toBeDefined());

      expect(shownGroup()?.shortfall).toBeUndefined();
      expect(isStartHeld()).toBe(false);
      expect(getConfirmButton().textContent).toBe(
        ETranslations.global_bulk_revoke,
      );
    });
  });
});
