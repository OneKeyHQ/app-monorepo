/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { render, waitFor } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type { IEarnSwapRecovery } from '@onekeyhq/shared/types/earn/funding';
import { EProtocolOfExchange } from '@onekeyhq/shared/types/swap/types';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';
import type { ISendTxOnSuccessData } from '@onekeyhq/shared/types/tx';

import SendConfirmFromSwap from '../../../Send/pages/SendConfirmFromSwap/SendConfirmFromSwap';
import { isTaskAccountCurrent } from '../../tasks/taskAccount';

import { getEarnFunding } from './earnFundingRegistry';
import { confirmEarnSwap } from './earnRouterSwap';

import type { IEarnSwapPrepared } from './earnRouterSwap';

type INavigate = Parameters<typeof confirmEarnSwap>[0]['navigateToConfirm'];
type IConfirm = Parameters<INavigate>[0];
type ISendGuard = NonNullable<IConfirm['onBeforeSend']>;
type IUnsignedTx = NonNullable<
  NonNullable<Parameters<ISendGuard>[0]>['unsignedTxs']
>[number];
// What a confirm page is opened with
type IPageParams = {
  accountId: string;
  networkId: string;
  unsignedTxs: IUnsignedTx[];
  popStack?: boolean;
  onSuccess?: (data: ISendTxOnSuccessData[]) => void;
  onFail?: (error: Error) => void;
  onSafePreSendFail?: (error: Error) => void;
  onCancel?: () => void;
  onBeforeSend?: ISendGuard;
  onBeforePreActions?: IConfirm['onBeforePreActions'];
};

const mockRoute: { params?: IPageParams } = {};
const mockPush = jest.fn<void, [string, IPageParams]>();
const mockPop = jest.fn<void, []>();
const mockDispatch = jest.fn<void, [{ payload: { params: IPageParams } }]>();
const mockAppNavigation = { push: mockPush, pop: mockPop };
const mockNavigation = { dispatch: mockDispatch };
const mockGetVaultSettings = jest.fn<Promise<unknown>, [unknown]>();
const mockBatchEstimateFee = jest.fn<Promise<unknown>, [unknown]>();

jest.mock('@react-navigation/core', () => ({ useRoute: () => mockRoute }));
jest.mock('@react-navigation/native', () => ({
  StackActions: jest.requireActual<typeof import('@react-navigation/routers')>(
    '@react-navigation/routers',
  ).StackActions,
  useNavigation: () => mockNavigation,
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    ...jest.requireActual<object>('@onekeyhq/components'),
    Page: Object.assign(Box, { Body: Box }),
    Spinner: () => null,
    Stack: Box,
  };
});
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => mockAppNavigation,
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceNetwork: {
      getVaultSettings: (params: unknown) => mockGetVaultSettings(params),
    },
    serviceGas: {
      batchEstimateFee: (params: unknown) => mockBatchEstimateFee(params),
    },
  },
}));
jest.mock('@onekeyhq/shared/src/utils/promiseUtils', () => ({
  ...jest.requireActual<
    typeof import('@onekeyhq/shared/src/utils/promiseUtils')
  >('@onekeyhq/shared/src/utils/promiseUtils'),
  waitAsync: async () => undefined,
}));
jest.mock(
  '../../../SignatureConfirm/components/ConfirmSheet/ConfirmSheetHeight',
  () => ({ useIsInConfirmSheet: () => false }),
);
jest.mock(
  '../../../SignatureConfirm/components/SignatureConfirmPage/SignatureConfirmOpeningPage',
  () => ({ SignatureConfirmOpeningPage: () => null }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/hooks/marketBuildExecutionUtils',
  () => ({ buildMarketExecutionPayload: jest.fn() }),
);
jest.mock('@onekeyhq/kit/src/views/Swap/utils/swapBalanceUtils', () => ({
  checkSwapLatestBalanceSufficient: jest.fn(),
}));
jest.mock('../../tasks/taskAccount', () => ({
  ...jest.requireActual<typeof import('../../tasks/taskAccount')>(
    '../../tasks/taskAccount',
  ),
  isTaskAccountCurrent: jest.fn(),
}));
jest.mock('./earnFundingRegistry', () => ({ getEarnFunding: jest.fn() }));

const NETWORK_ID = 'evm--1';
const HARDWARE = "hw-1--m/44'/60'/0'/0/0";
const EXTERNAL = 'external--60--0xpayer';
const SOFTWARE = "hd-1--m/44'/60'/0'/0/0";

const fromToken: ISwapToken = {
  contractAddress: '0xpay',
  decimals: 6,
  networkId: NETWORK_ID,
  symbol: 'PAY',
};
const toToken: ISwapToken = {
  ...fromToken,
  contractAddress: `0x${'d'.repeat(40)}`,
  symbol: 'DEPOSIT',
};

function prepareSwap(accountId: string): IEarnSwapPrepared {
  const payer = { accountId, networkId: NETWORK_ID, address: '0xpayer' };
  const buildRes = {
    result: {
      info: { provider: 'fixture', providerName: 'Fixture' },
      fromTokenInfo: fromToken,
      toTokenInfo: toToken,
    },
  };
  return {
    buildRes,
    payer,
    receiver: payer,
    validUntil: Date.now() + 60_000,
    approvesInfo: [{ owner: payer.address, spender: '0xspender', amount: '1' }],
    execution: {
      encodedTx: {
        from: payer.address,
        to: '0xswap',
        value: '0',
        data: '0x02',
      },
      swapInfo: {
        protocol: EProtocolOfExchange.SWAP,
        accountAddress: payer.address,
        receivingAddress: payer.address,
        sender: { token: fromToken, amount: '1', accountInfo: payer },
        receiver: { token: toToken, amount: '4', accountInfo: payer },
        swapBuildResData: buildRes,
      },
      skipSendTransAction: false,
    },
  };
}

/**
 * Opens the swap's confirmation as the form does, on the page the wallet's
 * confirm hook opens for a swap: the approval and the swap as its transactions,
 * and the callbacks as that hook hands them on (a failed send goes to
 * onConfirmationFail).
 */
function openSwapConfirmation(accountId: string) {
  const prepared = prepareSwap(accountId);
  const swapRecovery: IEarnSwapRecovery = {
    sender: { ...prepared.payer, token: fromToken, amount: '1' },
    receiver: { ...prepared.payer, token: toToken, amount: '4' },
    provider: { provider: 'fixture', providerName: 'Fixture' },
    useOrderId: false,
    currency: { id: 'usd', symbol: '$' },
    createdAt: 1,
  };
  const reservation = {
    markUnknown: jest.fn(async (): Promise<void> => undefined),
    markSubmitted: jest.fn(async (txId: string) => {
      jest
        .mocked(getEarnFunding)
        .mockReturnValue({ status: 'submitted', txId });
    }),
    markFunded: jest.fn(async (): Promise<void> => undefined),
    release: jest.fn(async (): Promise<void> => undefined),
    abandon: jest.fn(),
  };
  const onAccepted = jest.fn(async (): Promise<void> => undefined);
  const navigate = jest.fn<ReturnType<INavigate>, Parameters<INavigate>>(
    async (confirm) => {
      mockRoute.params = {
        accountId,
        networkId: NETWORK_ID,
        unsignedTxs: [
          {
            encodedTx: 'approval',
            uuid: 'approval-uuid',
            approveInfo: prepared.approvesInfo[0],
          },
          {
            encodedTx: 'swap',
            uuid: 'swap-uuid',
            swapInfo: prepared.execution.swapInfo,
          },
        ],
        onSuccess: confirm.onSuccess,
        onFail: confirm.onConfirmationFail ?? confirm.onFail,
        onSafePreSendFail: confirm.onSafePreSendFail,
        onCancel: confirm.onCancel,
        onBeforeSend: confirm.onBeforeSend,
        onBeforePreActions: confirm.onBeforePreActions,
      };
    },
  );
  const result = confirmEarnSwap({
    prepared,
    reservation,
    fundingKey: 'funding',
    isCurrent: () => true,
    signal: new AbortController().signal,
    navigateToConfirm: navigate,
    onAccepted,
    swapRecovery,
  });
  const ended = jest.fn();
  void result.then(ended, ended);
  const view = render(<SendConfirmFromSwap />);
  return { result, ended, reservation, onAccepted, swapRecovery, view };
}

// The confirm page's own part of a press on Confirm (TxConfirmActions): the
// guards, then the send's outcome
async function runGuards(page: IPageParams) {
  await page.onBeforePreActions?.();
  await page.onBeforeSend?.({ unsignedTxs: page.unsignedTxs });
}
const sentItems = (page: IPageParams) =>
  page.unsignedTxs.map(
    (tx) =>
      ({
        signedTx: {
          txid: `${tx.uuid ?? ''}-hash`,
          rawTx: '',
          encodedTx: null,
          uuid: tx.uuid,
          swapInfo: tx.swapInfo,
        },
        approveInfo: tx.approveInfo,
        decodedTx: {},
      }) as ISendTxOnSuccessData,
  );
async function confirmAndSend(page: IPageParams) {
  await runGuards(page);
  page.onSuccess?.(sentItems(page));
}

async function pageAt(index: number) {
  await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(index + 1));
  const page = mockPush.mock.calls[index]?.[1];
  if (!page) throw new OneKeyLocalError('The page did not open');
  return page;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockRoute.params = undefined;
  jest.mocked(isTaskAccountCurrent).mockResolvedValue(true);
  jest.mocked(getEarnFunding).mockReturnValue(undefined);
  mockGetVaultSettings.mockResolvedValue({
    supportBatchEstimateFee: { [NETWORK_ID]: true },
  });
  mockBatchEstimateFee.mockResolvedValue({
    common: {},
    txFees: [
      { gas: [], gasEIP1559: [] },
      { gas: [], gasEIP1559: [] },
    ],
  });
});

describe.each([
  ['a hardware wallet', HARDWARE],
  ['an external wallet', EXTERNAL],
])('an approval and a swap confirmed by %s', (_wallet, accountId) => {
  it('confirms each on a page of its own, and funds the deposit with the swap', async () => {
    const { result, ended, reservation, onAccepted, swapRecovery } =
      openSwapConfirmation(accountId);

    const approvalPage = await pageAt(0);
    expect(approvalPage.unsignedTxs.map((tx) => tx.uuid)).toEqual([
      'approval-uuid',
    ]);
    expect(approvalPage.popStack).toBe(false);
    await confirmAndSend(approvalPage);
    // The approval claims nothing and ends nothing
    expect(reservation.markUnknown).not.toHaveBeenCalled();

    const swapPage = await pageAt(1);
    expect(swapPage.unsignedTxs.map((tx) => tx.uuid)).toEqual(['swap-uuid']);
    expect(ended).not.toHaveBeenCalled();
    await confirmAndSend(swapPage);

    const sent = await result;
    expect(sent?.signedTx.txid).toBe('swap-uuid-hash');
    expect(reservation.markUnknown).toHaveBeenCalledTimes(1);
    expect(reservation.markUnknown).toHaveBeenCalledWith(
      swapRecovery,
      'swap-uuid',
    );
    expect(reservation.markSubmitted).toHaveBeenCalledWith('swap-uuid-hash');
    expect(onAccepted).toHaveBeenCalledWith('swap-uuid-hash', sent);
    expect(reservation.release).not.toHaveBeenCalled();
    expect(reservation.abandon).not.toHaveBeenCalled();
    // Never the two in one batch page
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it('takes another Confirm on either page after an attempt that sent nothing', async () => {
    const { result, ended, reservation } = openSwapConfirmation(accountId);
    const rejected = new Error('Rejected on the device');

    const approvalPage = await pageAt(0);
    await runGuards(approvalPage);
    approvalPage.onSafePreSendFail?.(rejected);
    await confirmAndSend(approvalPage);

    const swapPage = await pageAt(1);
    await runGuards(swapPage);
    swapPage.onSafePreSendFail?.(rejected);
    expect(ended).not.toHaveBeenCalled();
    await confirmAndSend(swapPage);

    await expect(result).resolves.toMatchObject({
      signedTx: { txid: 'swap-uuid-hash' },
    });
    expect(reservation.markUnknown).toHaveBeenCalledTimes(1);
    expect(reservation.release).not.toHaveBeenCalled();
  });

  it('frees the form when the approval page is cancelled', async () => {
    const { result, reservation } = openSwapConfirmation(accountId);
    const approvalPage = await pageAt(0);
    await runGuards(approvalPage);
    approvalPage.onSafePreSendFail?.(new Error('Rejected on the device'));
    approvalPage.onCancel?.();
    await expect(result).resolves.toBeUndefined();
    expect(reservation.markUnknown).not.toHaveBeenCalled();
    expect(reservation.release).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledTimes(1);
  });

  it('lets go of a swap that may be out when a failed send closes its page', async () => {
    const { result, reservation } = openSwapConfirmation(accountId);
    await confirmAndSend(await pageAt(0));
    const swapPage = await pageAt(1);
    await runGuards(swapPage);
    // The stack pops the page of a failed send, and its unmount reports the
    // cancel
    swapPage.onFail?.(new Error('RPC error'));
    swapPage.onCancel?.();
    await expect(result).resolves.toBeUndefined();
    expect(reservation.abandon).toHaveBeenCalledTimes(1);
    expect(reservation.release).not.toHaveBeenCalled();
  });
});

it('confirms the approval and the swap of a software wallet in one batch page', async () => {
  const { result, reservation, swapRecovery } = openSwapConfirmation(SOFTWARE);
  await waitFor(() => expect(mockDispatch).toHaveBeenCalledTimes(1));
  expect(mockPush).not.toHaveBeenCalled();
  const batchPage = mockDispatch.mock.calls[0]?.[0].payload.params;
  if (!batchPage) throw new OneKeyLocalError('The page did not open');
  expect(batchPage.unsignedTxs.map((tx) => tx.uuid)).toEqual([
    'approval-uuid',
    'swap-uuid',
  ]);
  await confirmAndSend(batchPage);
  await expect(result).resolves.toMatchObject({
    signedTx: { txid: 'swap-uuid-hash' },
  });
  expect(reservation.markUnknown).toHaveBeenCalledTimes(1);
  expect(reservation.markUnknown).toHaveBeenCalledWith(
    swapRecovery,
    'swap-uuid',
  );
});
