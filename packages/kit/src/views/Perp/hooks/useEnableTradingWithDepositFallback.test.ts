/* eslint-disable import/first */

import { act, renderHook } from '@testing-library/react-native';

import type { IPerpsActiveAccountStatusAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';

type IMockEnableTradingResult = {
  shouldContinue: boolean;
  status: IPerpsActiveAccountStatusAtom | undefined;
};

type IMockShowEnableTradingStepsDialogParams = {
  accountStatus: IPerpsActiveAccountStatusAtom;
  onConfirm: (context: {
    closeDialog: () => void;
  }) => Promise<IMockEnableTradingResult | undefined>;
};

const mockEnableTrading = jest.fn<
  Promise<IPerpsActiveAccountStatusAtom | undefined>,
  [unknown]
>();
const mockCheckPerpsAccountStatus = jest.fn<Promise<void>, []>();
const mockRefreshHyperLiquidAgentPasswordStatus = jest.fn<
  Promise<{
    isPasswordSet: boolean;
    requiresPasswordSetupOrVerify: boolean;
  }>,
  []
>();
const mockShowDepositWithdrawModal = jest.fn();
const mockShowEnableTradingStepsDialog = jest.fn<
  Promise<IMockEnableTradingResult | undefined>,
  [IMockShowEnableTradingStepsDialogParams]
>();
const mockShowHyperliquidTermsDialog = jest.fn<Promise<boolean>, []>();
let mockLatestPerpsAccountStatus: IPerpsActiveAccountStatusAtom | undefined;
let mockPerpsAccount = {
  accountId: 'hd-1',
  indexedAccountId: null as string | null,
  accountAddress: '0xabc',
};

function buildPerpsAccountStatus(
  activatedOk: boolean,
): IPerpsActiveAccountStatusAtom {
  return {
    canTrade: activatedOk,
    canCreateAddress: false,
    accountNotSupport: false,
    accountAddress: '0xabc',
    details: {
      signingMode: 'agent',
      activatedOk,
      agentOk: true,
      referralCodeOk: true,
      builderFeeOk: true,
      internalRebateBoundOk: true,
      abstractionOk: true,
    },
  };
}

jest.mock('@onekeyhq/kit/src/views/Perp/hooks/usePerpsTradingUiMode', () => ({
  usePerpsTradingUiMode: () => 'simple',
}));

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    servicePassword: {
      refreshHyperLiquidAgentPasswordStatus: () =>
        mockRefreshHyperLiquidAgentPasswordStatus(),
    },
    serviceHyperliquid: {
      enableTrading: (selection: unknown) => mockEnableTrading(selection),
      checkPerpsAccountStatus: () => mockCheckPerpsAccountStatus(),
    },
  },
}));

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  perpsActiveAccountStatusAtom: {
    get: () => Promise.resolve(mockLatestPerpsAccountStatus),
  },
  usePerpsActiveAccountAtom: () => [mockPerpsAccount],
  usePerpsActiveAccountStatusAtom: () => [mockLatestPerpsAccountStatus],
}));

jest.mock('@onekeyhq/shared/src/errors/utils/errorToastUtils', () => ({
  __esModule: true,
  default: {
    withErrorAutoToast: (callback: () => Promise<unknown>) => callback(),
  },
}));

jest.mock('../components/HyperliquidTerms', () => ({
  showHyperliquidTermsDialog: () => mockShowHyperliquidTermsDialog(),
}));

jest.mock('../components/TradingPanel/modals/EnableTradingStepsDialog', () => ({
  showEnableTradingStepsDialog: (
    params: IMockShowEnableTradingStepsDialogParams,
  ) => mockShowEnableTradingStepsDialog(params),
}));

jest.mock('./useShowDepositWithdrawModal', () => ({
  useShowDepositWithdrawModal: () => ({
    showDepositWithdrawModal: mockShowDepositWithdrawModal,
  }),
}));

import {
  useEnableTradingWithDepositFallback,
  useFirstDepositAction,
  useRequestEnableTradingWithDepositFallback,
} from './useEnableTradingWithDepositFallback';

describe('useRequestEnableTradingWithDepositFallback', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPerpsAccount = {
      accountId: 'hd-1',
      indexedAccountId: null,
      accountAddress: '0xabc',
    };
    mockLatestPerpsAccountStatus = buildPerpsAccountStatus(true);
    mockCheckPerpsAccountStatus.mockResolvedValue(undefined);
    mockShowDepositWithdrawModal.mockResolvedValue(undefined);
    mockShowHyperliquidTermsDialog.mockResolvedValue(true);
    mockRefreshHyperLiquidAgentPasswordStatus.mockResolvedValue({
      isPasswordSet: true,
      requiresPasswordSetupOrVerify: false,
    });
  });

  it('reuses the in-flight request and opens the deposit flow once', async () => {
    let resolveEnableTrading:
      | ((status: IPerpsActiveAccountStatusAtom) => void)
      | undefined;
    mockEnableTrading.mockReturnValue(
      new Promise<IPerpsActiveAccountStatusAtom>((resolve) => {
        resolveEnableTrading = (status) => resolve(status);
      }),
    );
    const { result } = renderHook(() =>
      useRequestEnableTradingWithDepositFallback(),
    );

    let firstRequest!: ReturnType<typeof result.current>;
    let secondRequest!: ReturnType<typeof result.current>;
    act(() => {
      firstRequest = result.current();
      secondRequest = result.current();
    });

    expect(secondRequest).toBe(firstRequest);
    expect(mockEnableTrading).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveEnableTrading?.(buildPerpsAccountStatus(false));
      await firstRequest;
    });

    expect(mockShowDepositWithdrawModal).toHaveBeenCalledTimes(1);
  });

  it('does not open a deposit on a signing-mode request that returns an unfunded status', async () => {
    mockEnableTrading.mockResolvedValue(buildPerpsAccountStatus(false));
    const { result } = renderHook(() =>
      useRequestEnableTradingWithDepositFallback(),
    );
    await act(async () => {
      const response = await result.current({
        signing: { accountId: 'hd-1', accountAddress: '0xabc', mode: 'main' },
      });
      expect(response.shouldContinue).toBe(false);
    });
    expect(mockShowDepositWithdrawModal).not.toHaveBeenCalled();
  });

  it('allows a new request after the previous request settles', async () => {
    mockEnableTrading.mockResolvedValue(buildPerpsAccountStatus(true));
    const { result } = renderHook(() =>
      useRequestEnableTradingWithDepositFallback(),
    );

    await act(async () => {
      await result.current();
      await result.current();
    });

    expect(mockEnableTrading).toHaveBeenCalledTimes(2);
  });

  it('binds a direct enable request to the initiating wallet and mode', async () => {
    mockEnableTrading.mockResolvedValue(undefined);
    const { result, rerender } = renderHook(() =>
      useRequestEnableTradingWithDepositFallback(),
    );
    const enable = result.current;
    mockPerpsAccount = {
      ...mockPerpsAccount,
      accountId: 'hd-2',
      accountAddress: '0xdef',
    };
    if (mockLatestPerpsAccountStatus?.details) {
      mockLatestPerpsAccountStatus.details.signingMode = 'main';
    }
    rerender({});
    await act(async () => {
      await enable();
    });
    expect(mockEnableTrading).toHaveBeenCalledWith({
      accountId: 'hd-1',
      accountAddress: '0xabc',
      mode: 'agent',
      requireCurrentMode: true,
    });
  });

  it('starts a separate in-flight request after the account changes', async () => {
    const pendingResolvers: Array<
      (status: IPerpsActiveAccountStatusAtom) => void
    > = [];
    mockEnableTrading.mockImplementation(
      () =>
        new Promise<IPerpsActiveAccountStatusAtom>((resolve) => {
          pendingResolvers.push(resolve);
        }),
    );
    const { result, rerender } = renderHook(() =>
      useRequestEnableTradingWithDepositFallback(),
    );

    let firstRequest!: ReturnType<typeof result.current>;
    act(() => {
      firstRequest = result.current();
    });
    mockPerpsAccount = {
      accountId: 'hd-2',
      indexedAccountId: null,
      accountAddress: '0xdef',
    };
    rerender({});

    let secondRequest!: ReturnType<typeof result.current>;
    act(() => {
      secondRequest = result.current();
    });

    expect(secondRequest).not.toBe(firstRequest);
    expect(mockEnableTrading).toHaveBeenCalledTimes(2);

    await act(async () => {
      pendingResolvers[0]?.(buildPerpsAccountStatus(false));
      pendingResolvers[1]?.(buildPerpsAccountStatus(true));
      await Promise.all([firstRequest, secondRequest]);
    });

    expect(mockShowDepositWithdrawModal).not.toHaveBeenCalled();
  });
});

describe('useEnableTradingWithDepositFallback', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPerpsAccount = {
      accountId: 'hd-1',
      indexedAccountId: null,
      accountAddress: '0xabc',
    };
    mockLatestPerpsAccountStatus = {
      ...buildPerpsAccountStatus(true),
      canTrade: false,
      details: {
        signingMode: 'agent',
        activatedOk: true,
        agentOk: false,
        referralCodeOk: true,
        builderFeeOk: true,
        internalRebateBoundOk: true,
        abstractionOk: true,
      },
    };
    mockShowHyperliquidTermsDialog.mockResolvedValue(true);
    mockRefreshHyperLiquidAgentPasswordStatus.mockResolvedValue({
      isPasswordSet: true,
      requiresPasswordSetupOrVerify: true,
    });
    mockShowEnableTradingStepsDialog.mockResolvedValue({
      shouldContinue: false,
      status: mockLatestPerpsAccountStatus,
    });
  });

  it.each(['main', 'changed', 'unknown'])(
    'rechecks an unknown signing mode before asking for an Agent password (%s)',
    async (outcome) => {
      const initial = buildPerpsAccountStatus(true);
      mockLatestPerpsAccountStatus = {
        ...initial,
        canTrade: false,
        details: undefined,
      };
      mockCheckPerpsAccountStatus.mockImplementationOnce(async () => {
        if (outcome === 'unknown') return;
        if (initial.details) initial.details.signingMode = 'main';
        if (outcome === 'changed') initial.accountAddress = '0xdef';
        mockLatestPerpsAccountStatus = initial;
      });
      const { result } = renderHook(() =>
        useEnableTradingWithDepositFallback(),
      );
      await act(async () => {
        expect((await result.current()).shouldContinue).toBe(
          outcome === 'main',
        );
      });
      expect(mockCheckPerpsAccountStatus).toHaveBeenCalledTimes(1);
      expect(mockRefreshHyperLiquidAgentPasswordStatus).not.toHaveBeenCalled();
      expect(mockEnableTrading).not.toHaveBeenCalled();
    },
  );

  it('binds a recovered main mode when a direct approval is still required', async () => {
    mockEnableTrading.mockResolvedValue(undefined);
    const status = buildPerpsAccountStatus(true);
    status.canTrade = false;
    mockLatestPerpsAccountStatus = { ...status, details: undefined };
    mockCheckPerpsAccountStatus.mockImplementationOnce(async () => {
      if (status.details) status.details.signingMode = 'main';
      mockLatestPerpsAccountStatus = status;
    });
    const { result } = renderHook(() => useEnableTradingWithDepositFallback());
    await act(async () => {
      await result.current();
    });
    expect(mockEnableTrading).toHaveBeenCalledWith({
      accountId: 'hd-1',
      accountAddress: '0xabc',
      mode: 'main',
      requireCurrentMode: true,
    });
  });

  it('uses the requested agent mode even if main trading is already enabled', async () => {
    const status = buildPerpsAccountStatus(true);
    if (status.details) status.details.signingMode = 'main';
    mockLatestPerpsAccountStatus = status;
    const { result } = renderHook(() => useEnableTradingWithDepositFallback());
    await act(async () => {
      await result.current({
        signing: { accountId: 'hd-1', accountAddress: '0xabc', mode: 'agent' },
      });
    });
    expect(mockShowEnableTradingStepsDialog).toHaveBeenCalledWith(
      expect.objectContaining({ accountStatus: status, signingMode: 'agent' }),
    );
    expect(mockEnableTrading).not.toHaveBeenCalled();
  });

  it('shows the enable-trading steps dialog when password verification is required', async () => {
    const { result } = renderHook(() => useEnableTradingWithDepositFallback());

    await act(async () => {
      await result.current();
    });

    expect(mockShowEnableTradingStepsDialog).toHaveBeenCalledWith(
      expect.objectContaining({
        accountStatus: mockLatestPerpsAccountStatus,
      }),
    );
    expect(mockShowHyperliquidTermsDialog).not.toHaveBeenCalled();
    expect(mockEnableTrading).not.toHaveBeenCalled();
  });
});

describe('useFirstDepositAction', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPerpsAccount = {
      accountId: 'hd-1',
      indexedAccountId: null,
      accountAddress: '0xabc',
    };
    mockCheckPerpsAccountStatus.mockResolvedValue(undefined);
    mockShowDepositWithdrawModal.mockResolvedValue(undefined);
    mockShowHyperliquidTermsDialog.mockResolvedValue(true);
    mockRefreshHyperLiquidAgentPasswordStatus.mockResolvedValue({
      isPasswordSet: true,
      requiresPasswordSetupOrVerify: false,
    });
  });

  it('opens deposit without waiting for the background status refresh', async () => {
    let resolveStatusRefresh: (() => void) | undefined;
    mockCheckPerpsAccountStatus.mockReturnValue(
      new Promise<void>((resolve) => {
        resolveStatusRefresh = resolve;
      }),
    );
    mockLatestPerpsAccountStatus = buildPerpsAccountStatus(false);
    const { result } = renderHook(() => useFirstDepositAction());

    await act(async () => {
      await result.current();
    });

    expect(mockCheckPerpsAccountStatus).toHaveBeenCalledTimes(1);
    expect(mockShowDepositWithdrawModal).toHaveBeenCalledTimes(1);
    expect(mockShowHyperliquidTermsDialog).not.toHaveBeenCalled();
    expect(mockEnableTrading).not.toHaveBeenCalled();

    await act(async () => {
      resolveStatusRefresh?.();
      await Promise.resolve();
    });
  });

  it('uses the terms-gated enable flow when the refreshed account needs setup', async () => {
    mockLatestPerpsAccountStatus = {
      ...buildPerpsAccountStatus(true),
      canTrade: false,
      details: {
        signingMode: 'agent',
        activatedOk: true,
        agentOk: false,
        referralCodeOk: true,
        builderFeeOk: true,
        internalRebateBoundOk: true,
        abstractionOk: true,
      },
    };
    mockEnableTrading.mockResolvedValue(buildPerpsAccountStatus(true));
    const { result } = renderHook(() => useFirstDepositAction());

    await act(async () => {
      await result.current();
    });

    expect(mockCheckPerpsAccountStatus).toHaveBeenCalledTimes(1);
    expect(mockShowHyperliquidTermsDialog).toHaveBeenCalledTimes(1);
    expect(mockEnableTrading).toHaveBeenCalledTimes(1);
    expect(mockShowDepositWithdrawModal).not.toHaveBeenCalled();
  });
});
