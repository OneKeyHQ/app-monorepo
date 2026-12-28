/** @jest-environment jsdom */

import type { ReactElement, ReactNode } from 'react';

import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import type { IApproval } from '@onekeyhq/shared/types/approval';
import type { IToken } from '@onekeyhq/shared/types/token';

import ApprovalDetails from './ApprovalDetails';

const TRON = 'tron--0x2b6653dc';
const ETH = 'evm--1';
const TRON_ACCOUNT = "hd-1--m/44'/195'/0'/0/0";
const EVM_ACCOUNT = "hd-1--m/44'/60'/0'/0/0";
// Placeholder addresses.
const OWNER = 'TOwnerAddressMixedCase1111111111111';
const SPENDER = 'TSpenderAddressMixedCase1111111111';
const TOKEN = 'TTokenAddressMixedCase111111111111';

const tokenInfo: IToken = {
  address: TOKEN,
  decimals: 6,
  isNative: false,
  name: 'Test Token',
  symbol: 'TT',
};
const tokenApproval = {
  networkId: TRON,
  tokenAddress: TOKEN,
  spenderAddress: SPENDER,
  allowance: '1',
  allowanceParsed: '1',
  isInfiniteAmount: false,
  time: 1,
  riskLevel: 0,
} as unknown as IApproval;

let mockRouteParams: Record<string, unknown> = {};
let mockIsConfirmSheetEnabled = false;
const mockPush = jest.fn<void, unknown[]>();
const mockPushConfirmSheet = jest.fn<void, unknown[]>();
const mockPrepareSendConfirmUnsignedTx = jest.fn<
  Promise<Record<string, unknown>>,
  [{ accountId: string; networkId: string }]
>();
const mockPreActionsBeforeConfirm = jest.fn<Promise<unknown>, unknown[]>();

jest.mock('@react-navigation/core', () => ({
  useRoute: () => ({ params: mockRouteParams }),
}));
jest.mock('react-intl', () => {
  const intl = { formatMessage: ({ id }: { id: string }) => id };
  return { useIntl: () => intl };
});
jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: { children?: ReactNode }) => <>{children}</>;
  return {
    Badge: Object.assign(Box, { Text: Box }),
    Button: Box,
    Divider: () => null,
    IconButton: () => null,
    ListView: ({
      data,
      renderItem,
    }: {
      data: unknown[];
      renderItem: (info: { item: unknown }) => ReactElement;
    }) => (
      <>
        {data.map((item, index) => (
          <div key={index}>{renderItem({ item })}</div>
        ))}
      </>
    ),
    Notice: () => null,
    Page: Object.assign(Box, { Header: () => null, Body: Box }),
    SizableText: Box,
    Stack: Box,
    Toast: { error: jest.fn() },
    XStack: Box,
    YStack: Box,
    useClipboard: () => ({ copyText: jest.fn() }),
  };
});
jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSend: {
      prepareSendConfirmUnsignedTx: (
        ...args: Parameters<typeof mockPrepareSendConfirmUnsignedTx>
      ) => mockPrepareSendConfirmUnsignedTx(...args),
    },
    serviceSignatureConfirm: {
      preActionsBeforeConfirm: (...args: unknown[]) =>
        mockPreActionsBeforeConfirm(...args),
    },
  },
}));
jest.mock('../../../components/Token', () => ({ Token: () => null }));
jest.mock('../../../hooks/useAppNavigation', () => {
  const navigation = {
    push: (...args: unknown[]) => mockPush(...args),
    pushConfirmSheet: (...args: unknown[]) => mockPushConfirmSheet(...args),
    pop: jest.fn(),
  };
  return { __esModule: true, default: () => navigation };
});
jest.mock('../../../hooks/useSignatureConfirm', () => ({
  useIsConfirmSheetEnabled: () => mockIsConfirmSheetEnabled,
}));
jest.mock('../../../states/jotai/contexts/approvalList', () => {
  const actions = {
    current: { updateTokenMap: jest.fn(), updateContractMap: jest.fn() },
  };
  const tokenMapAtom = [{ tokenMap: {} }];
  const contractMapAtom = [{ contractMap: {} }];
  return {
    ProviderJotaiContextApprovalList: ({ children }: { children: ReactNode }) =>
      children,
    useApprovalListActions: () => actions,
    useContractMapAtom: () => contractMapAtom,
    useTokenMapAtom: () => tokenMapAtom,
  };
});
jest.mock('../../../utils/explorerUtils', () => ({
  openExplorerAddressUrl: jest.fn(),
}));
jest.mock('../components/ApprovalActions', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('../components/ApprovedTokenItem', () => ({
  __esModule: true,
  default: ({
    approval,
    onRevoke,
  }: {
    approval: IApproval;
    onRevoke: (params: { approval: IApproval; tokenInfo: IToken }) => void;
  }) => (
    <button
      type="button"
      data-testid="revoke"
      onClick={() => onRevoke({ approval, tokenInfo })}
    >
      revoke
    </button>
  ),
}));
jest.mock('../hooks/useBulkRevoke', () => ({
  useBulkRevoke: () => ({ navigationToBulkRevokeProcess: jest.fn() }),
}));

function openDetails({
  accountId,
  networkId,
}: {
  accountId: string;
  networkId: string;
}) {
  mockRouteParams = {
    approval: {
      accountId,
      networkId,
      owner: OWNER,
      contractAddress: SPENDER,
      approvals: [{ ...tokenApproval, networkId }],
    },
    tokenMap: {},
    contractMap: {},
  };
  return render(<ApprovalDetails />);
}

beforeEach(() => {
  mockPush.mockReset();
  mockPushConfirmSheet.mockReset();
  mockPreActionsBeforeConfirm.mockReset();
  mockPreActionsBeforeConfirm.mockResolvedValue(undefined);
  mockPrepareSendConfirmUnsignedTx.mockReset();
  mockPrepareSendConfirmUnsignedTx.mockImplementation(
    async ({ accountId, networkId }) => ({
      uuid: 'tx-1',
      accountId,
      networkId,
      encodedTx: {},
    }),
  );
  mockIsConfirmSheetEnabled = false;
});

describe('ApprovalDetails: revoking one token', () => {
  it('opens an EVM revoke with the params it always had', async () => {
    openDetails({ accountId: EVM_ACCOUNT, networkId: ETH });

    fireEvent.click(screen.getByTestId('revoke'));

    await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(1));
    const params = mockPush.mock.calls[0][1] as Record<string, unknown>;
    expect(params).toEqual({
      accountId: EVM_ACCOUNT,
      networkId: ETH,
      unsignedTxs: [
        { uuid: 'tx-1', accountId: EVM_ACCOUNT, networkId: ETH, encodedTx: {} },
      ],
    });
    expect('transferPayload' in params).toBe(false);
  });

  // A guest gets no claim: the vault answers with the tx its sign-in offer is
  // for, and the confirm page shows the offer for the tx with that uuid.
  it('hands the sign-in offer of a guest to the confirm page of a TRON revoke', async () => {
    mockPreActionsBeforeConfirm.mockResolvedValue({
      tronResourceLoginTxUuid: 'tx-1',
    });
    openDetails({ accountId: TRON_ACCOUNT, networkId: TRON });

    fireEvent.click(screen.getByTestId('revoke'));

    await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(1));
    const params = mockPush.mock.calls[0][1] as {
      unsignedTxs: { uuid: string }[];
      transferPayload: { tronResourceLoginTxUuid: string };
    };
    expect(params.transferPayload).toEqual({ tronResourceLoginTxUuid: 'tx-1' });
    expect(params.unsignedTxs[0].uuid).toBe(
      params.transferPayload.tronResourceLoginTxUuid,
    );
    expect(mockPreActionsBeforeConfirm).toHaveBeenCalledWith({
      accountId: TRON_ACCOUNT,
      networkId: TRON,
      unsignedTxs: params.unsignedTxs,
    });
  });

  it('hands the claimed energy of a signed-in member to the confirm page', async () => {
    const claimed = {
      isTronResourceAutoClaimed: true,
      txOriginalFee: { totalNative: '13.5', totalFiat: '4.2' },
    };
    mockPreActionsBeforeConfirm.mockResolvedValue(claimed);
    openDetails({ accountId: TRON_ACCOUNT, networkId: TRON });

    fireEvent.click(screen.getByTestId('revoke'));

    await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(1));
    expect(mockPush.mock.calls[0][1]).toMatchObject({
      accountId: TRON_ACCOUNT,
      networkId: TRON,
      transferPayload: claimed,
    });
  });

  it('hands it to the confirm sheet as well', async () => {
    mockIsConfirmSheetEnabled = true;
    mockPreActionsBeforeConfirm.mockResolvedValue({
      tronResourceLoginTxUuid: 'tx-1',
    });
    openDetails({ accountId: TRON_ACCOUNT, networkId: TRON });

    fireEvent.click(screen.getByTestId('revoke'));

    await waitFor(() => expect(mockPushConfirmSheet).toHaveBeenCalledTimes(1));
    const [, sheet] = mockPushConfirmSheet.mock.calls[0] as [
      unknown,
      { params: Record<string, unknown> },
    ];
    expect(sheet.params).toMatchObject({
      isOverSendForm: true,
      transferPayload: { tronResourceLoginTxUuid: 'tx-1' },
    });
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('still opens the revoke when the claim step fails', async () => {
    mockPreActionsBeforeConfirm.mockRejectedValue(new Error('network'));
    openDetails({ accountId: TRON_ACCOUNT, networkId: TRON });

    fireEvent.click(screen.getByTestId('revoke'));

    await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(1));
    expect('transferPayload' in (mockPush.mock.calls[0][1] as object)).toBe(
      false,
    );
  });
});
