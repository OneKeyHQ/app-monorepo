// Loaded only through ServiceStaking background-method calls so user-triggered
// borrow actions do not increase the native background startup graph.
import BigNumber from 'bignumber.js';
import { z } from 'zod';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { EServiceEndpointEnum } from '@onekeyhq/shared/types/endpoint';
import { EBorrowProviderEnum } from '@onekeyhq/shared/types/staking';
import type {
  IBorrowCheckAmount,
  IBorrowEModeStatus,
  IBorrowEModeSwitchCheck,
  IBorrowEstimateFee,
  IBorrowHealthFactor,
  IBorrowManagePage,
  IBorrowReserveDetail,
  IBorrowRewards,
  IBorrowTransactionConfirmation,
  IBorrowUnsignedTransaction,
  IRepayWithCollateralQuote,
} from '@onekeyhq/shared/types/staking';

import type { AxiosInstance } from 'axios';

export type IBorrowActionServiceContext = {
  backgroundApi: {
    serviceAccount: {
      getAccountAddressForApi: (params: {
        networkId: string;
        accountId: string;
      }) => Promise<string>;
    };
  };
  getClient: (name: EServiceEndpointEnum) => Promise<AxiosInstance>;
};

async function resolveBorrowActionAccount(
  service: IBorrowActionServiceContext,
  {
    networkId,
    accountId,
    expectedAccountAddress,
  }: { networkId: string; accountId: string; expectedAccountAddress?: string },
) {
  const accountAddress =
    await service.backgroundApi.serviceAccount.getAccountAddressForApi({
      networkId,
      accountId,
    });
  if (expectedAccountAddress !== undefined) {
    const matches = networkUtils.isEvmNetwork({ networkId })
      ? accountAddress.toLowerCase() === expectedAccountAddress.toLowerCase()
      : accountAddress === expectedAccountAddress;
    if (!expectedAccountAddress || !matches)
      throw new OneKeyLocalError('Borrow account changed');
  }
  return accountAddress;
}

function isSuccessfulPreview(code: unknown) {
  return code === 0 || code === '0';
}

function collateralPreviewError(
  key = ETranslations.defi_action_unavailable__msg,
) {
  return new OneKeyLocalError({
    key,
    message: appLocale.intl.formatMessage({ id: key }),
    autoToast: false,
  });
}

export async function getBorrowTransactionConfirmation(
  service: IBorrowActionServiceContext,
  params: {
    networkId: string;
    provider: string;
    marketAddress: string;
    reserveAddress: string;
    accountId: string;
    expectedAccountAddress?: string;
    action:
      | 'supply'
      | 'withdraw'
      | 'borrow'
      | 'repay'
      | 'repayWithCollateral'
      | 'setCollateral';
    amount: string;
    withdrawAll?: boolean;
    repayAll?: boolean;
    useAsCollateral?: boolean;
    eModeId?: number;
    collateralReserveAddress?: string;
    slippageBps?: number;
    disableAutoToast?: boolean;
  },
) {
  const { expectedAccountAddress, disableAutoToast, ...request } = params;
  const { accountId, amount, ...rest } =
    earnUtils.normalizeBorrowAddressParams(request);
  const amountNumber = BigNumber(amount || 0);
  const accountAddress = await resolveBorrowActionAccount(service, {
    networkId: params.networkId,
    accountId,
    expectedAccountAddress,
  });
  const client = await service.getClient(EServiceEndpointEnum.Earn);
  let response: {
    data: {
      code: unknown;
      data: IBorrowTransactionConfirmation;
    };
  };
  try {
    response = await client.get<{
      code: unknown;
      data: IBorrowTransactionConfirmation;
    }>('/earn/v1/borrow/transaction-confirmation', {
      params: {
        ...rest,
        amount: amountNumber.isNaN() ? '0' : amountNumber.toFixed(),
        accountAddress,
      },
    });
  } catch (error) {
    if (disableAutoToast && error && typeof error === 'object') {
      (error as { autoToast?: boolean }).autoToast = false;
    }
    throw error;
  }
  // Other actions can omit blockRepay. Kamino's collateral repayment must
  // explicitly report whether the projected position blocks repayment.
  if (
    params.action === 'repayWithCollateral' &&
    params.provider.toLowerCase() === EBorrowProviderEnum.Kamino &&
    (!isSuccessfulPreview(response.data?.code) ||
      typeof response.data.data?.blockRepay !== 'boolean')
  ) {
    throw collateralPreviewError();
  }
  return response.data.data;
}

export async function borrowBuildWithdrawTransaction(
  service: IBorrowActionServiceContext,
  params: {
    networkId: string;
    provider: string;
    marketAddress: string;
    reserveAddress: string;
    accountId: string;
    expectedAccountAddress?: string;
    amount: string;
    withdrawAll?: boolean;
    unwrap?: boolean;
  },
) {
  const { expectedAccountAddress, ...request } = params;
  const { accountId, withdrawAll, unwrap, ...rest } =
    earnUtils.normalizeBorrowAddressParams(request);
  const accountAddress = await resolveBorrowActionAccount(service, {
    networkId: params.networkId,
    accountId,
    expectedAccountAddress,
  });
  const client = await service.getClient(EServiceEndpointEnum.Earn);
  const response = await client.post<{
    data: IBorrowUnsignedTransaction;
  }>('/earn/v1/borrow/build-withdraw-transaction', {
    ...rest,
    accountAddress,
    ...(withdrawAll !== undefined ? { withdrawAll } : {}),
    ...(unwrap !== undefined ? { unwrap } : {}),
  });
  return response.data.data;
}

export async function borrowBuildBorrowTransaction(
  service: IBorrowActionServiceContext,
  params: {
    networkId: string;
    provider: string;
    marketAddress: string;
    reserveAddress: string;
    accountId: string;
    expectedAccountAddress?: string;
    amount: string;
    unwrap?: boolean;
  },
) {
  const { expectedAccountAddress, ...request } = params;
  const { accountId, unwrap, ...rest } =
    earnUtils.normalizeBorrowAddressParams(request);
  const accountAddress = await resolveBorrowActionAccount(service, {
    networkId: params.networkId,
    accountId,
    expectedAccountAddress,
  });
  const client = await service.getClient(EServiceEndpointEnum.Earn);
  const response = await client.post<{
    data: IBorrowUnsignedTransaction;
  }>('/earn/v1/borrow/build-borrow-transaction', {
    ...rest,
    accountAddress,
    ...(unwrap !== undefined ? { unwrap } : {}),
  });
  return response.data.data;
}

export async function borrowBuildApproveDelegationTransaction(
  service: IBorrowActionServiceContext,
  params: {
    networkId: string;
    provider: string;
    marketAddress: string;
    reserveAddress: string;
    accountId: string;
    expectedAccountAddress?: string;
  },
) {
  const { expectedAccountAddress, ...request } = params;
  const { accountId, ...rest } =
    earnUtils.normalizeBorrowAddressParams(request);
  const accountAddress = await resolveBorrowActionAccount(service, {
    networkId: params.networkId,
    accountId,
    expectedAccountAddress,
  });
  const client = await service.getClient(EServiceEndpointEnum.Earn);
  const response = await client.post<{
    data: IBorrowUnsignedTransaction;
  }>('/earn/v1/borrow/build-approve-delegation-transaction', {
    ...rest,
    accountAddress,
  });
  return response.data.data;
}

export async function getBorrowEModeStatus(
  service: IBorrowActionServiceContext,
  params: {
    networkId: string;
    provider: string;
    marketAddress: string;
    accountId: string;
    expectedAccountAddress?: string;
  },
) {
  const { expectedAccountAddress, ...request } = params;
  const { accountId, ...rest } =
    earnUtils.normalizeBorrowAddressParams(request);
  const accountAddress = await resolveBorrowActionAccount(service, {
    networkId: params.networkId,
    accountId,
    expectedAccountAddress,
  });
  const client = await service.getClient(EServiceEndpointEnum.Earn);
  const response = await client.get<{ data: IBorrowEModeStatus }>(
    '/earn/v1/borrow/e-mode/status',
    { params: { ...rest, accountAddress } },
  );
  if (expectedAccountAddress !== undefined)
    await resolveBorrowActionAccount(service, {
      networkId: params.networkId,
      accountId,
      expectedAccountAddress,
    });
  return response.data.data;
}

export async function borrowSwitchCheckEMode(
  service: IBorrowActionServiceContext,
  params: {
    networkId: string;
    provider: string;
    marketAddress: string;
    accountId: string;
    expectedAccountAddress?: string;
    targetEModeId: number;
    autoHandleError?: boolean;
  },
) {
  const { expectedAccountAddress, ...request } = params;
  const { accountId, autoHandleError, ...rest } =
    earnUtils.normalizeBorrowAddressParams(request);
  const accountAddress = await resolveBorrowActionAccount(service, {
    networkId: params.networkId,
    accountId,
    expectedAccountAddress,
  });
  const client = await service.getClient(EServiceEndpointEnum.Earn);
  const requestConfig:
    | (Parameters<typeof client.post>[2] & {
        autoHandleError?: boolean;
      })
    | undefined =
    autoHandleError === false ? { autoHandleError: false } : undefined;
  const response = await client.post<{
    code: number;
    message: string;
    data: IBorrowEModeSwitchCheck;
  }>(
    '/earn/v1/borrow/e-mode/switch-check',
    { ...rest, accountAddress },
    requestConfig,
  );
  return response.data;
}

export async function borrowBuildSetEModeTransaction(
  service: IBorrowActionServiceContext,
  params: {
    networkId: string;
    provider: string;
    marketAddress: string;
    accountId: string;
    expectedAccountAddress?: string;
    eModeId: number;
  },
) {
  const { expectedAccountAddress, ...request } = params;
  const { accountId, ...rest } =
    earnUtils.normalizeBorrowAddressParams(request);
  const accountAddress = await resolveBorrowActionAccount(service, {
    networkId: params.networkId,
    accountId,
    expectedAccountAddress,
  });
  const client = await service.getClient(EServiceEndpointEnum.Earn);
  const response = await client.post<{ data: IBorrowUnsignedTransaction }>(
    '/earn/v1/borrow/build-set-emode-transaction',
    { ...rest, accountAddress },
  );
  return response.data.data;
}

export async function borrowBuildSetCollateralTransaction(
  service: IBorrowActionServiceContext,
  params: {
    networkId: string;
    provider: string;
    marketAddress: string;
    accountId: string;
    expectedAccountAddress?: string;
    reserveAddress: string;
    useAsCollateral: boolean;
    eModeId?: number;
  },
) {
  const { expectedAccountAddress, ...request } = params;
  const { accountId, ...rest } =
    earnUtils.normalizeBorrowAddressParams(request);
  const accountAddress = await resolveBorrowActionAccount(service, {
    networkId: params.networkId,
    accountId,
    expectedAccountAddress,
  });
  const client = await service.getClient(EServiceEndpointEnum.Earn);
  const response = await client.post<{ data: IBorrowUnsignedTransaction }>(
    '/earn/v1/borrow/build-set-collateral-transaction',
    { ...rest, accountAddress },
  );
  return response.data.data;
}

export async function getBorrowCheckAmount(
  service: IBorrowActionServiceContext,
  params: {
    networkId: string;
    provider: string;
    marketAddress: string;
    reserveAddress: string;
    accountId: string;
    expectedAccountAddress?: string;
    action: 'supply' | 'withdraw' | 'borrow' | 'repay' | 'repayWithCollateral';
    amount: string;
    repayAll?: boolean;
    collateralReserveAddress?: string;
  },
) {
  const { expectedAccountAddress, ...request } = params;
  const { accountId, amount, repayAll, ...rest } =
    earnUtils.normalizeBorrowAddressParams(request);
  const amountNumber = BigNumber(amount || 0);
  const accountAddress = await resolveBorrowActionAccount(service, {
    networkId: params.networkId,
    accountId,
    expectedAccountAddress,
  });
  const client = await service.getClient(EServiceEndpointEnum.Earn);
  const response = await client.get<{
    code: number;
    message: string;
    data: IBorrowCheckAmount;
  }>('/earn/v1/borrow/check-amount', {
    params: {
      ...rest,
      amount: amountNumber.isNaN() ? '0' : amountNumber.toFixed(),
      accountAddress,
      ...(repayAll !== undefined ? { repayAll } : {}),
    },
  });
  return response.data;
}

function extractBorrowCheckFailureMessage(response: {
  message?: string;
  data?: IBorrowCheckAmount;
}): string | undefined {
  const alertText = (response.data?.alerts ?? [])
    .flatMap((alert) => [alert?.description, alert?.text, alert?.title])
    .find((item) => typeof item?.text === 'string' && item.text.trim());
  return alertText?.text.trim() || response.message?.trim() || undefined;
}

/**
 * Morpho lends and gives collateral back through its router, which has to be
 * allowed to act for the account, once per network. The transaction that
 * allows it, or nothing when it is allowed already
 */
export async function borrowBuildMorphoAuthorizationTransaction(
  service: IBorrowActionServiceContext,
  params: {
    networkId: string;
    provider: string;
    marketAddress: string;
    reserveAddress: string;
    accountId: string;
    expectedAccountAddress?: string;
    action: 'borrow' | 'withdraw';
    amount: string;
  },
): Promise<IBorrowUnsignedTransaction | undefined> {
  const response = await getBorrowCheckAmount(service, params);
  if (!isSuccessfulPreview(response.code) || response.data?.result !== true) {
    throw new OneKeyLocalError(
      extractBorrowCheckFailureMessage(response) ||
        'Borrow amount check failed',
    );
  }
  const isAllowed = !response.data.quote?.approvals?.some(
    ({ type }) => type === 'authorize',
  );
  if (isAllowed) return undefined;
  const { action: _action, amount: _amount, ...market } = params;
  return borrowBuildApproveDelegationTransaction(service, market);
}

export async function getBorrowEstimateFee(
  service: IBorrowActionServiceContext,
  params: {
    networkId: string;
    provider: string;
    marketAddress: string;
    reserveAddress: string;
    accountId: string;
    action: 'supply' | 'withdraw' | 'borrow' | 'repay';
    amount: string;
    withdrawAll?: boolean;
    repayAll?: boolean;
  },
) {
  const { accountId, amount, withdrawAll, repayAll, ...rest } =
    earnUtils.normalizeBorrowAddressParams(params);
  const amountNumber = BigNumber(amount || 0);
  const accountAddress =
    await service.backgroundApi.serviceAccount.getAccountAddressForApi({
      networkId: params.networkId,
      accountId,
    });
  const client = await service.getClient(EServiceEndpointEnum.Earn);
  const response = await client.get<{
    code: number;
    message: string;
    data: IBorrowEstimateFee;
  }>('/earn/v1/borrow/estimate-fee', {
    params: {
      ...rest,
      amount: amountNumber.isNaN() ? '0' : amountNumber.toFixed(),
      ...(withdrawAll !== undefined ? { withdrawAll } : {}),
      ...(repayAll !== undefined ? { repayAll } : {}),
      accountAddress,
    },
  });
  const fee = response.data.data;
  return fee ? { ...fee, feePayerAddress: accountAddress } : undefined;
}

export async function getBorrowReserveDetails(
  service: IBorrowActionServiceContext,
  params: {
    networkId: string;
    provider: string;
    marketAddress: string;
    reserveAddress: string;
    accountId?: string;
    expectedAccountAddress?: string;
  },
) {
  const { expectedAccountAddress, ...request } = params;
  const { accountId, ...rest } =
    earnUtils.normalizeBorrowAddressParams(request);
  const accountAddress = accountId
    ? await resolveBorrowActionAccount(service, {
        networkId: params.networkId,
        accountId,
        expectedAccountAddress,
      })
    : undefined;
  if (!accountId && expectedAccountAddress !== undefined) {
    throw new OneKeyLocalError('Borrow account changed');
  }
  const client = await service.getClient(EServiceEndpointEnum.Earn);
  const response = await client.get<{
    data: IBorrowReserveDetail;
  }>('/earn/v1/borrow/reserve-detail', {
    params: {
      ...rest,
      ...(accountAddress ? { accountAddress } : {}),
    },
  });
  return response.data.data;
}

export async function borrowBuildSupplyTransaction(
  service: IBorrowActionServiceContext,
  params: {
    networkId: string;
    provider: string;
    marketAddress: string;
    reserveAddress: string;
    accountId: string;
    expectedAccountAddress?: string;
    amount: string;
  },
) {
  const { expectedAccountAddress, ...request } = params;
  const { accountId, ...rest } =
    earnUtils.normalizeBorrowAddressParams(request);
  const accountAddress = await resolveBorrowActionAccount(service, {
    networkId: params.networkId,
    accountId,
    expectedAccountAddress,
  });
  const client = await service.getClient(EServiceEndpointEnum.Earn);
  const response = await client.post<{
    data: IBorrowUnsignedTransaction;
  }>('/earn/v1/borrow/build-supply-transaction', {
    ...rest,
    accountAddress,
  });
  return response.data.data;
}

export async function borrowBuildRepayTransaction(
  service: IBorrowActionServiceContext,
  params: {
    networkId: string;
    provider: string;
    marketAddress: string;
    reserveAddress: string;
    accountId: string;
    expectedAccountAddress?: string;
    amount: string;
    repayAll?: boolean;
  },
) {
  const { expectedAccountAddress, ...request } = params;
  const { accountId, repayAll, ...rest } =
    earnUtils.normalizeBorrowAddressParams(request);
  const accountAddress = await resolveBorrowActionAccount(service, {
    networkId: params.networkId,
    accountId,
    expectedAccountAddress,
  });
  // Morpho closes a loan on a quote just read: the most it may take, for the
  // interest still to come, and until when
  let quote: IBorrowCheckAmount['quote'];
  if (repayAll && params.provider === EBorrowProviderEnum.MorphoMarket) {
    const check = await getBorrowCheckAmount(service, {
      ...params,
      action: 'repay',
    });
    if (
      !isSuccessfulPreview(check.code) ||
      check.data?.result !== true ||
      !check.data.quote?.maxRepayAssets ||
      !check.data.quote?.deadline
    ) {
      throw new OneKeyLocalError(
        extractBorrowCheckFailureMessage(check) ||
          'Morpho full repayment quote unavailable',
      );
    }
    quote = check.data.quote;
  }
  const client = await service.getClient(EServiceEndpointEnum.Earn);
  const response = await client.post<{
    data: IBorrowUnsignedTransaction;
  }>('/earn/v1/borrow/build-repay-transaction', {
    ...rest,
    accountAddress,
    ...(repayAll !== undefined ? { repayAll } : {}),
    ...(quote
      ? { maxRepayAssets: quote.maxRepayAssets, deadline: quote.deadline }
      : {}),
  });
  return response.data.data;
}

// Both the form and the post-setup refresh need a payable quote. Keep the
// provider's exact decimal string, including exponent notation for small sums.
const collateralQuoteSchema = z.object({
  router: z.string(),
  swapIn: z
    .string()
    .regex(/^\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i)
    .refine((value) => {
      const amount = new BigNumber(value);
      return amount.isFinite() && amount.gt(0);
    }),
  swapInReserveAddress: z.string().min(1),
  minimalExpectedSwapOut: z.string(),
  minimalExpectedSwapOutSymbol: z.string(),
  fillPrice: z.string(),
  maxPriceImpact: z.string(),
  routeKey: z.string().optional(),
});

export async function getBorrowRepayWithCollateralQuote(
  service: IBorrowActionServiceContext,
  params: {
    networkId: string;
    provider: string;
    marketAddress: string;
    reserveAddress: string;
    collateralReserveAddress: string;
    accountId: string;
    amount: string;
    repayAll?: boolean;
    slippageBps?: number;
    expectedAccountAddress?: string;
  },
) {
  const { expectedAccountAddress, ...request } = params;
  const { accountId, amount, ...rest } =
    earnUtils.normalizeBorrowAddressParams(request);
  const amountNumber = BigNumber(amount || 0);
  const accountAddress = await resolveBorrowActionAccount(service, {
    networkId: params.networkId,
    accountId,
    expectedAccountAddress,
  });
  const client = await service.getClient(EServiceEndpointEnum.Earn);
  const response = await client.post<{ code: unknown; data: unknown }>(
    '/earn/v1/borrow/repay-with-collateral/quote',
    {
      ...rest,
      accountAddress,
      amount: amountNumber.isNaN() ? '0' : amountNumber.toFixed(),
    },
  );
  if (!isSuccessfulPreview(response.data?.code)) {
    throw collateralPreviewError();
  }
  const result = collateralQuoteSchema.safeParse(response.data.data);
  if (!result.success) {
    throw collateralPreviewError(ETranslations.buy_error_no_quote__msg);
  }
  const quote: IRepayWithCollateralQuote = result.data;
  const reserve = networkUtils.isEvmNetwork({ networkId: params.networkId })
    ? quote.swapInReserveAddress.toLowerCase()
    : quote.swapInReserveAddress;
  if (reserve !== rest.collateralReserveAddress) {
    throw collateralPreviewError();
  }
  return quote;
}

export async function borrowBuildRepayWithCollateralTransaction(
  service: IBorrowActionServiceContext,
  params: {
    networkId: string;
    provider: string;
    marketAddress: string;
    reserveAddress: string;
    collateralReserveAddress: string;
    accountId: string;
    amount: string;
    repayAll?: boolean;
    slippageBps?: number;
    routeKey?: string;
    expectedAccountAddress?: string;
  },
) {
  const { expectedAccountAddress, ...request } = params;
  const { accountId, amount, ...rest } =
    earnUtils.normalizeBorrowAddressParams(request);
  const amountNumber = BigNumber(amount || 0);
  const accountAddress = await resolveBorrowActionAccount(service, {
    networkId: params.networkId,
    accountId,
    expectedAccountAddress,
  });
  const client = await service.getClient(EServiceEndpointEnum.Earn);
  const response = await client.post<{
    data: IBorrowUnsignedTransaction;
  }>('/earn/v1/borrow/build-repay-with-collateral-transaction', {
    ...rest,
    accountAddress,
    amount: amountNumber.isNaN() ? '0' : amountNumber.toFixed(),
  });
  return response.data.data;
}

export async function borrowBuildSetupLutTransaction(
  service: IBorrowActionServiceContext,
  params: {
    networkId: string;
    provider: string;
    marketAddress: string;
    reserveAddress: string;
    collateralReserveAddress: string;
    accountId: string;
    expectedAccountAddress?: string;
  },
) {
  const { expectedAccountAddress, ...request } = params;
  const { accountId, ...rest } =
    earnUtils.normalizeBorrowAddressParams(request);
  const accountAddress = await resolveBorrowActionAccount(service, {
    networkId: params.networkId,
    accountId,
    expectedAccountAddress,
  });
  const client = await service.getClient(EServiceEndpointEnum.Earn);
  const response = await client.post<{
    data: IBorrowUnsignedTransaction;
  }>('/earn/v1/borrow/build-setup-lut-transaction', {
    ...rest,
    accountAddress,
  });
  return response.data.data;
}

export async function borrowBuildClaimTransaction(
  service: IBorrowActionServiceContext,
  params: {
    networkId: string;
    provider: string;
    marketAddress: string;
    accountId: string;
    expectedAccountAddress?: string;
    ids: string[];
  },
) {
  const { expectedAccountAddress, ...request } = params;
  const { accountId, ...rest } =
    earnUtils.normalizeBorrowAddressParams(request);
  const accountAddress = await resolveBorrowActionAccount(service, {
    networkId: params.networkId,
    accountId,
    expectedAccountAddress,
  });
  const client = await service.getClient(EServiceEndpointEnum.Earn);
  const response = await client.post<{
    data: IBorrowUnsignedTransaction;
  }>('/earn/v1/borrow/build-claim-transaction', {
    ...rest,
    accountAddress,
  });
  if (expectedAccountAddress !== undefined)
    await resolveBorrowActionAccount(service, {
      networkId: params.networkId,
      accountId,
      expectedAccountAddress,
    });
  return response.data.data;
}

export async function getBorrowManagePage(
  service: IBorrowActionServiceContext,
  params: {
    networkId: string;
    provider: string;
    marketAddress: string;
    reserveAddress: string;
    accountId: string;
    expectedAccountAddress?: string;
    type: 'supply' | 'withdraw' | 'borrow' | 'repay';
  },
) {
  const { expectedAccountAddress, ...request } = params;
  const { accountId, ...rest } =
    earnUtils.normalizeBorrowAddressParams(request);
  const accountAddress = await resolveBorrowActionAccount(service, {
    networkId: params.networkId,
    accountId,
    expectedAccountAddress,
  });
  const client = await service.getClient(EServiceEndpointEnum.Earn);
  const response = await client.get<{
    data: IBorrowManagePage;
  }>('/earn/v1/borrow/manage-page', {
    params: {
      ...rest,
      accountAddress,
    },
  });
  if (expectedAccountAddress !== undefined)
    await resolveBorrowActionAccount(service, {
      networkId: params.networkId,
      accountId,
      expectedAccountAddress,
    });
  return response.data.data;
}

export async function getBorrowHealthFactor(
  service: IBorrowActionServiceContext,
  params: {
    networkId: string;
    provider: string;
    marketAddress: string;
    accountId: string;
    expectedAccountAddress?: string;
  },
) {
  const { expectedAccountAddress, ...request } = params;
  const { accountId, ...rest } =
    earnUtils.normalizeBorrowAddressParams(request);
  const accountAddress = await resolveBorrowActionAccount(service, {
    networkId: params.networkId,
    accountId,
    expectedAccountAddress,
  });
  const client = await service.getClient(EServiceEndpointEnum.Earn);
  const response = await client.get<{
    data: IBorrowHealthFactor;
  }>('/earn/v1/borrow/health-factor', {
    params: {
      ...rest,
      accountAddress,
    },
  });
  return response.data.data;
}

export async function getBorrowRewards(
  service: IBorrowActionServiceContext,
  params: {
    networkId: string;
    provider: string;
    marketAddress: string;
    accountId: string;
    expectedAccountAddress?: string;
  },
) {
  const { expectedAccountAddress, ...request } = params;
  const { accountId, ...rest } =
    earnUtils.normalizeBorrowAddressParams(request);
  const accountAddress = await resolveBorrowActionAccount(service, {
    networkId: params.networkId,
    accountId,
    expectedAccountAddress,
  });
  const client = await service.getClient(EServiceEndpointEnum.Earn);
  const response = await client.get<{
    data: IBorrowRewards;
  }>('/earn/v1/borrow/rewards', {
    params: {
      ...rest,
      accountAddress,
    },
  });
  if (expectedAccountAddress !== undefined)
    await resolveBorrowActionAccount(service, {
      networkId: params.networkId,
      accountId,
      expectedAccountAddress,
    });
  return response.data.data;
}
