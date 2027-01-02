import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import BigNumber from 'bignumber.js';
import { isEqual, isNil } from 'lodash';
import { useIntl } from 'react-intl';

import { rootNavigationRef } from '@onekeyhq/components';
import type {
  IEncodedTx,
  ISignedTxPro,
  IUnsignedTxPro,
} from '@onekeyhq/core/src/types';
import { blockIfKeylessSunset } from '@onekeyhq/kit/src/utils/botWalletAccountUtils';
import {
  type IPerpsDepositToken,
  usePerpsActiveAccountAtom,
  usePerpsDepositOrderAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type {
  IApproveInfo,
  IBuildUnsignedTxParams,
  IPerpsDepositInfo,
  ITransferInfo,
} from '@onekeyhq/kit-bg/src/vaults/types';
import { PERPS_NETWORK_ID } from '@onekeyhq/shared/src/consts/perp';
import {
  BATCH_APPROVE_GAS_FEE_RATIO_FOR_SWAP,
  BATCH_SEND_TXS_FEE_UP_RATIO_FOR_SWAP,
} from '@onekeyhq/shared/src/consts/walletConsts';
import { OneKeyError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type { TPerpDepositErrorStage } from '@onekeyhq/shared/src/logger/scopes/perp/type';
import { EScanQrCodeModalPages } from '@onekeyhq/shared/src/routes';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { calculateFeeForSend } from '@onekeyhq/shared/src/utils/feeUtils';
import { toBigIntHex } from '@onekeyhq/shared/src/utils/numberUtils';
import type {
  IFeeAlgo,
  IFeeCkb,
  IFeeDot,
  IFeeInfoUnit,
  IFeeSol,
  IFeeSui,
  IFeeTron,
  IFeeUTXO,
  IGasEIP1559,
  IGasLegacy,
} from '@onekeyhq/shared/types/fee';
import type { IPerpsTradingUiMode } from '@onekeyhq/shared/types/hyperliquid/types';
import { ESendPreCheckTimingEnum } from '@onekeyhq/shared/types/send';
import {
  EProtocolOfExchange,
  ESwapFetchCancelCause,
  ESwapTxHistoryStatus,
} from '@onekeyhq/shared/types/swap/types';
import type {
  IPerpDepositQuoteRes,
  IPerpDepositQuoteResponse,
  ISwapGasInfo,
  ISwapTxInfo,
} from '@onekeyhq/shared/types/swap/types';
import type { ISendTxBaseParams } from '@onekeyhq/shared/types/tx';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { usePromiseResult } from '../../../hooks/usePromiseResult';
import { getPerpDepositErrorCode } from '../utils/perpDepositAnalytics';

import {
  isPerpsDirectDepositToken,
  shouldWaitForPerpsDepositQuoteAccount,
} from './usePerpDepositUtils';

function hasPositivePerpsDepositTokenAmount(tokenAmount?: string) {
  if (!tokenAmount) {
    return false;
  }
  const amountBN = new BigNumber(tokenAmount);
  return !amountBN.isNaN() && amountBN.gt(0);
}

function shouldRefreshPerpsDepositQuote({
  selectedAction,
  isArbitrumUsdcToken,
  canQuoteDepositAmount,
  isQuoteLoading,
  tokenAmount,
  quoteToAmount,
}: {
  selectedAction: 'deposit' | 'withdraw';
  isArbitrumUsdcToken: boolean;
  canQuoteDepositAmount: boolean;
  isQuoteLoading: boolean;
  tokenAmount: string;
  quoteToAmount?: string;
}) {
  if (
    selectedAction !== 'deposit' ||
    isArbitrumUsdcToken ||
    !canQuoteDepositAmount ||
    isQuoteLoading ||
    !hasPositivePerpsDepositTokenAmount(tokenAmount)
  ) {
    return false;
  }

  const quoteAmountBN = new BigNumber(quoteToAmount || '0');
  return quoteAmountBN.isNaN() || quoteAmountBN.lte(0);
}

export const usePerpDepositOrder = ({
  accountId,
  indexedAccountId,
}: {
  accountId?: string | null;
  indexedAccountId?: string | null;
}) => {
  const [{ orders: perpDepositOrder }] = usePerpsDepositOrderAtom();

  const filterPerpDepositOrder = useMemo(() => {
    return perpDepositOrder.filter((item) => {
      return (
        !item.keepForHistoryConfirmation &&
        ((!item.accountId && !accountId) || item.accountId === accountId) &&
        ((!item.indexedAccountId && !indexedAccountId) ||
          item.indexedAccountId === indexedAccountId)
      );
    });
  }, [perpDepositOrder, accountId, indexedAccountId]);

  useEffect(() => {
    void backgroundApiProxy.serviceSwap.perpDepositOrderFetchLoop({
      accountId,
      indexedAccountId,
    });
  }, [accountId, indexedAccountId]);

  return {
    perpDepositOrder: filterPerpDepositOrder,
  };
};

const usePerpDeposit = (
  amount: string,
  selectedAction: 'withdraw' | 'deposit',
  indexedAccountId?: string,
  selectedAccountId?: string,
  token?: IPerpsDepositToken,
  checkFromTokenFiatValue?: boolean,
  isAvailableBalance?: boolean,
  tradingUiMode: IPerpsTradingUiMode = 'pro',
) => {
  const [perpDepositQuote, setPerpDepositQuote] = useState<
    IPerpDepositQuoteResponse | undefined
  >();
  const intl = useIntl();

  const [perpDepositQuoteLoading, setPerpDepositQuoteLoading] = useState(false);
  const [activePerpsAccount] = usePerpsActiveAccountAtom();
  const quoteRequestIdRef = useRef<symbol | undefined>(undefined);
  // Keep stale callbacks and repeated quote responses from reusing an order.
  // Quotes without an order ID can still be identified by the original object.
  const consumedQuotesRef = useRef(
    new Set<string | IPerpDepositQuoteResponse>(),
  );
  const isQuoteConsumed = useCallback(
    (quote: IPerpDepositQuoteResponse) =>
      consumedQuotesRef.current.has(quote.orderId || quote),
    [],
  );
  const getPerpsDepositTargetScope = useCallback(async () => {
    if (!indexedAccountId && !selectedAccountId) {
      return {};
    }
    try {
      const perpsDeriveType =
        (await backgroundApiProxy.serviceNetwork.getGlobalDeriveTypeOfNetwork({
          networkId: PERPS_NETWORK_ID,
        })) ?? 'default';
      const perpsAccount =
        await backgroundApiProxy.serviceAccount.getNetworkAccount({
          accountId: indexedAccountId ? undefined : selectedAccountId,
          indexedAccountId,
          deriveType: perpsDeriveType,
          networkId: PERPS_NETWORK_ID,
        });
      return {
        perpsAccountAddress:
          perpsAccount?.addressDetail?.normalizedAddress ||
          perpsAccount?.addressDetail?.address ||
          perpsAccount?.address,
        perpsDeriveType,
      };
    } catch {
      return {};
    }
  }, [indexedAccountId, selectedAccountId]);
  // The background records the deposit once it is sent, whether or not the form
  // is still open by then.
  const buildPerpsDepositInfo = useCallback(
    async (
      deposit: Pick<
        IPerpsDepositInfo,
        | 'receiverAddress'
        | 'token'
        | 'fromAmount'
        | 'amount'
        | 'orderId'
        | 'isArbUSDCOrder'
      >,
    ): Promise<IPerpsDepositInfo> => ({
      ...deposit,
      accountId: selectedAccountId,
      indexedAccountId,
      ...(await getPerpsDepositTargetScope()),
    }),
    [getPerpsDepositTargetScope, indexedAccountId, selectedAccountId],
  );
  const isArbitrumUsdcToken = useMemo(
    () => isPerpsDirectDepositToken(token),
    [token],
  );
  const depositQuoteAccountScope = [
    indexedAccountId ?? '',
    selectedAccountId ?? '',
    token?.networkId ?? '',
  ].join('::');
  const {
    result: depositQuoteAccount,
    isLoading: isDepositQuoteAccountLoading,
  } = usePromiseResult(
    async () => {
      if (
        selectedAction !== 'deposit' ||
        isArbitrumUsdcToken ||
        !checkFromTokenFiatValue
      )
        return;
      if ((indexedAccountId || selectedAccountId) && token?.networkId) {
        const defaultDeriveType =
          await backgroundApiProxy.serviceNetwork.getGlobalDeriveTypeOfNetwork({
            networkId: token.networkId ?? '',
          });
        const accountAddressInfo =
          await backgroundApiProxy.serviceAccount.getNetworkAccount({
            indexedAccountId,
            networkId: token.networkId ?? '',
            deriveType: defaultDeriveType ?? 'default',
            accountId: indexedAccountId ? undefined : (selectedAccountId ?? ''),
          });
        const perpAccountDefaultDeriveType =
          await backgroundApiProxy.serviceNetwork.getGlobalDeriveTypeOfNetwork({
            networkId: PERPS_NETWORK_ID,
          });
        const perpAccount =
          await backgroundApiProxy.serviceAccount.getNetworkAccount({
            accountId: indexedAccountId ? undefined : (selectedAccountId ?? ''),
            indexedAccountId,
            deriveType: perpAccountDefaultDeriveType ?? 'default',
            networkId: PERPS_NETWORK_ID,
          });
        return {
          scope: depositQuoteAccountScope,
          accountId: accountAddressInfo.id,
          fromUserAddress: accountAddressInfo.addressDetail.address,
          perpReceiverAddress: perpAccount.addressDetail.address,
        };
      }
    },
    [
      selectedAction,
      isArbitrumUsdcToken,
      indexedAccountId,
      token?.networkId,
      checkFromTokenFiatValue,
      selectedAccountId,
      depositQuoteAccountScope,
    ],
    {
      watchLoading: true,
    },
  );
  // Loading is set in an effect; reject the previous scope during render too.
  const result =
    depositQuoteAccount?.scope === depositQuoteAccountScope
      ? depositQuoteAccount
      : undefined;
  const accountId = useMemo(() => {
    return result?.accountId ?? '';
  }, [result?.accountId]);

  const hasValidDepositQuoteInput = useMemo(() => {
    const amountBN = new BigNumber(amount ?? '0');
    return (
      selectedAction === 'deposit' &&
      !isArbitrumUsdcToken &&
      !!token?.networkId &&
      !!checkFromTokenFiatValue &&
      !!(indexedAccountId || selectedAccountId) &&
      amountBN.gt(0) &&
      !amountBN.isNaN()
    );
  }, [
    amount,
    checkFromTokenFiatValue,
    indexedAccountId,
    isArbitrumUsdcToken,
    selectedAccountId,
    selectedAction,
    token?.networkId,
  ]);

  const shouldWaitForDepositQuoteAccount = useMemo(
    () =>
      shouldWaitForPerpsDepositQuoteAccount({
        hasValidDepositQuoteInput,
        isDepositQuoteAccountLoading,
      }),
    [hasValidDepositQuoteInput, isDepositQuoteAccountLoading],
  );

  const getNextQuoteRequestId = useCallback(() => {
    quoteRequestIdRef.current = Symbol('perpsDepositQuote');
    return quoteRequestIdRef.current;
  }, []);

  const isActiveQuoteRequest = useCallback((requestId: symbol) => {
    return quoteRequestIdRef.current === requestId;
  }, []);

  const resetPerpDepositQuote = useCallback(
    (requestId?: symbol) => {
      if (requestId !== undefined && !isActiveQuoteRequest(requestId)) {
        return;
      }
      setPerpDepositQuoteLoading(false);
      setPerpDepositQuote(undefined);
    },
    [isActiveQuoteRequest],
  );

  const invalidateDepositQuote = useCallback(() => {
    quoteRequestIdRef.current = undefined;
    resetPerpDepositQuote();
  }, [resetPerpDepositQuote]);

  const perpDepositQuoteAction = useCallback(async () => {
    if (!token || !hasValidDepositQuoteInput) {
      // A successful send already invalidated this form's quote. The
      // background controller may now belong to another extension window.
      if (quoteRequestIdRef.current) {
        invalidateDepositQuote();
        await backgroundApiProxy.serviceSwap.cancelFetchPerpDepositQuote();
      }
      return;
    }
    const requestId = getNextQuoteRequestId();
    const amountBN = new BigNumber(amount ?? '0');
    if (shouldWaitForDepositQuoteAccount) {
      await backgroundApiProxy.serviceSwap.cancelFetchPerpDepositQuote();
      if (isActiveQuoteRequest(requestId)) {
        setPerpDepositQuoteLoading(true);
      }
      return;
    }
    try {
      if (
        result?.fromUserAddress &&
        result?.perpReceiverAddress &&
        !amountBN.isZero() &&
        !amountBN.isNaN()
      ) {
        setPerpDepositQuoteLoading(true);
        const quoteRes =
          await backgroundApiProxy.serviceSwap.fetchPerpDepositQuote({
            fromNetworkId: token.networkId,
            fromTokenAmount: amountBN.toFixed(),
            fromTokenAddress: token.contractAddress,
            userAddress: result.fromUserAddress,
            receivingAddress: result.perpReceiverAddress,
          });
        if (!isActiveQuoteRequest(requestId)) {
          return;
        }
        setPerpDepositQuote(
          quoteRes && isQuoteConsumed(quoteRes) ? undefined : quoteRes,
        );
        setPerpDepositQuoteLoading(false);
      } else {
        await backgroundApiProxy.serviceSwap.cancelFetchPerpDepositQuote();
        resetPerpDepositQuote(requestId);
      }
    } catch (e: any) {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
      const cause = e?.cause || e?.data?.cause;
      if (!isActiveQuoteRequest(requestId)) {
        return;
      }
      resetPerpDepositQuote(requestId);
      if (cause !== ESwapFetchCancelCause.SWAP_PERP_DEPOSIT_QUOTE_CANCEL) {
        throw e;
      }
    }
  }, [
    amount,
    getNextQuoteRequestId,
    isActiveQuoteRequest,
    invalidateDepositQuote,
    hasValidDepositQuoteInput,
    resetPerpDepositQuote,
    result?.fromUserAddress,
    result?.perpReceiverAddress,
    shouldWaitForDepositQuoteAccount,
    token,
    isQuoteConsumed,
  ]);

  useEffect(() => {
    if (isAvailableBalance) {
      const requestId = getNextQuoteRequestId();
      void backgroundApiProxy.serviceSwap.cancelFetchPerpDepositQuote();
      resetPerpDepositQuote(requestId);
    } else {
      void perpDepositQuoteAction();
    }
  }, [
    getNextQuoteRequestId,
    perpDepositQuoteAction,
    isAvailableBalance,
    resetPerpDepositQuote,
  ]);

  const buildQuoteRes = useCallback(
    async (buildSwapResponse: IPerpDepositQuoteResponse) => {
      let transferInfo: ITransferInfo | undefined;
      let encodedTx: IEncodedTx | undefined;
      let swapInfo: ISwapTxInfo | undefined;
      const buildSwapRes = buildSwapResponse.result;
      if (buildSwapResponse.tx && token) {
        transferInfo = undefined;
        if (
          typeof buildSwapResponse.tx !== 'string' &&
          buildSwapResponse.tx.data
        ) {
          const valueHex = toBigIntHex(
            new BigNumber(buildSwapResponse.tx.value ?? 0),
          );
          encodedTx = {
            ...buildSwapResponse?.tx,
            value: valueHex,
            from: result?.fromUserAddress ?? '',
          };
        } else {
          encodedTx = buildSwapResponse.tx as string;
        }
        swapInfo = {
          protocol: buildSwapRes.protocol ?? EProtocolOfExchange.SWAP,
          sender: {
            amount: buildSwapRes.fromAmount,
            token,
            accountInfo: {
              accountId,
              networkId: token.networkId,
            },
          },
          receiver: {
            amount: buildSwapRes.toAmount,
            token: buildSwapRes.toTokenInfo,
            accountInfo: {
              accountId,
              networkId: buildSwapRes.toTokenInfo.networkId,
            },
          },
          accountAddress: result?.fromUserAddress ?? '',
          receivingAddress: result?.perpReceiverAddress ?? '',
          swapBuildResData: {
            result: {
              // API returns flat structure — buildSwapRes.result may be undefined,
              // fall back to buildSwapRes itself which contains the same fields
              ...(buildSwapRes.result ?? buildSwapRes),
              info: buildSwapRes.result?.info ?? buildSwapRes.info,
            },
          },
        };
      }
      return {
        transferInfo,
        encodedTx,
        swapInfo,
      };
    },
    [accountId, result?.fromUserAddress, result?.perpReceiverAddress, token],
  );

  const buildGasInfo = useCallback(
    (
      gasRes: {
        gas?: IGasLegacy[];
        gasEIP1559?: IGasEIP1559[];
        feeUTXO?: IFeeUTXO[];
        feeTron?: IFeeTron[];
        feeSol?: IFeeSol[];
        feeCkb?: IFeeCkb[];
        feeAlgo?: IFeeAlgo[];
        feeDot?: IFeeDot[];
        feeBudget?: IFeeSui[];
      },
      gasCommon: {
        baseFee?: string;
        feeDecimals: number;
        feeSymbol: string;
        nativeDecimals: number;
        nativeSymbol: string;
        nativeTokenPrice?: number;
      },
    ) => {
      const gasLet = gasRes.gas?.[1] ?? gasRes.gas?.[0];
      const gasEIP1559Let = gasRes.gasEIP1559?.[1] ?? gasRes.gasEIP1559?.[0];
      const feeUTXOLet = gasRes.feeUTXO?.[1] ?? gasRes.feeUTXO?.[0];
      const feeTronLet = gasRes.feeTron?.[1] ?? gasRes.feeTron?.[0];
      const feeSolLet = gasRes.feeSol?.[1] ?? gasRes.feeSol?.[0];
      const feeCkbLet = gasRes.feeCkb?.[1] ?? gasRes.feeCkb?.[0];
      const feeAlgoLet = gasRes.feeAlgo?.[1] ?? gasRes.feeAlgo?.[0];
      const feeDotLet = gasRes.feeDot?.[1] ?? gasRes.feeDot?.[0];
      const feeBudgetLet = gasRes.feeBudget?.[1] ?? gasRes.feeBudget?.[0];
      return {
        common: gasCommon,
        gas: gasLet,
        gasEIP1559: gasEIP1559Let,
        feeUTXO: feeUTXOLet,
        feeTron: feeTronLet,
        feeSol: feeSolLet,
        feeCkb: feeCkbLet,
        feeAlgo: feeAlgoLet,
        feeDot: feeDotLet,
        feeBudget: feeBudgetLet,
      };
    },
    [],
  );

  const getApproveUnsignedTx = useCallback(
    async (
      approveAmount: string,
      data?: IPerpDepositQuoteRes,
      prevNonce?: number,
    ) => {
      if (data?.allowanceResult?.allowanceTarget && result?.fromUserAddress) {
        const approveInfo: IApproveInfo = {
          owner: result?.fromUserAddress ?? '',
          spender: data.allowanceResult.allowanceTarget,
          amount: approveAmount,
          isMax: false,
          tokenInfo: {
            ...data.fromTokenInfo,
            isNative: !!data.fromTokenInfo.isNative,
            address: data.fromTokenInfo.contractAddress,
            name: data.fromTokenInfo.name ?? data.fromTokenInfo.symbol,
          },
          swapApproveRes: data.result,
        };
        if (accountId) {
          const unsignedTx =
            await backgroundApiProxy.serviceSend.prepareSendConfirmUnsignedTx({
              networkId: data.fromTokenInfo.networkId,
              accountId,
              approveInfo,
              prevNonce,
            });
          return { unsignedTx, approveInfo };
        }
      }
      return { unsignedTx: undefined, approveInfo: undefined };
    },
    [result?.fromUserAddress, accountId],
  );

  const getApproveUnSignedTxArr = useCallback(
    async (data?: IPerpDepositQuoteRes) => {
      let unsignedTxArr: IUnsignedTxPro[] = [];
      if (
        data?.fromTokenInfo &&
        data?.toTokenInfo &&
        data.fromAmount &&
        data?.toAmount &&
        result?.fromUserAddress &&
        result?.perpReceiverAddress &&
        token?.networkId &&
        accountId
      ) {
        let prevNonce: number | undefined;
        if (data.allowanceResult) {
          if (data.allowanceResult.shouldResetApprove) {
            const { unsignedTx: resetApproveUnsignedTx } =
              await getApproveUnsignedTx('0', data);
            if (resetApproveUnsignedTx) {
              unsignedTxArr = [...unsignedTxArr, resetApproveUnsignedTx];
              prevNonce = resetApproveUnsignedTx.nonce;
            }
          }
          const { unsignedTx: approveUnsignedTx } = await getApproveUnsignedTx(
            data.fromAmount,
            data,
            prevNonce,
          );
          if (approveUnsignedTx) {
            unsignedTxArr = [...unsignedTxArr, approveUnsignedTx];
          }
        }
      }
      return {
        unsignedTxArr,
      };
    },
    [
      result?.fromUserAddress,
      result?.perpReceiverAddress,
      token?.networkId,
      accountId,
      getApproveUnsignedTx,
    ],
  );

  const estimateNetworkFee = useCallback(
    async (
      buildUnsignedParams: ISendTxBaseParams & IBuildUnsignedTxParams,
      approveUnsignedTxArr?: IUnsignedTxPro[],
    ) => {
      if (!token || !accountId || !result?.fromUserAddress) {
        throw new OneKeyError('account error');
      }
      const buildUnsignedParamsCheckNonce = { ...buildUnsignedParams };
      if (approveUnsignedTxArr?.length && approveUnsignedTxArr.length > 0) {
        buildUnsignedParamsCheckNonce.prevNonce =
          approveUnsignedTxArr[approveUnsignedTxArr.length - 1].nonce;
      }
      const gasFeeInfos: { encodeTx: IEncodedTx; gasInfo: ISwapGasInfo }[] = [];
      const unsignedTx =
        await backgroundApiProxy.serviceSend.prepareSendConfirmUnsignedTx({
          ...buildUnsignedParamsCheckNonce,
          isInternalSwap: true,
        });
      const vaultSettings =
        await backgroundApiProxy.serviceNetwork.getVaultSettings({
          networkId: token.networkId,
        });
      if (
        approveUnsignedTxArr?.length &&
        approveUnsignedTxArr.length > 0 &&
        vaultSettings.supportBatchEstimateFee?.[token.networkId]
      ) {
        const unsignedTxArr = [...approveUnsignedTxArr, unsignedTx];
        const estimateFeeParamsArr = await Promise.all(
          unsignedTxArr.map((o) =>
            backgroundApiProxy.serviceGas.buildEstimateFeeParams({
              networkId: token.networkId,
              accountId,
              encodedTx: o.encodedTx,
            }),
          ),
        );
        const gasResArr = await backgroundApiProxy.serviceGas.batchEstimateFee({
          networkId: token.networkId,
          accountId,
          encodedTxs: estimateFeeParamsArr.map((o) => o.encodedTx ?? {}),
        });
        for (let i = 0; i < unsignedTxArr.length; i += 1) {
          const unsignedTxItem = unsignedTxArr[i];
          const gasRes = gasResArr.txFees[i];
          const gasInfo = buildGasInfo(gasRes, gasResArr.common);
          gasFeeInfos.push({
            encodeTx: unsignedTxItem.encodedTx ?? {},
            gasInfo,
          });
        }
      } else if (
        approveUnsignedTxArr?.length &&
        approveUnsignedTxArr.length > 0
      ) {
        const unsignedTxArr = [...approveUnsignedTxArr, unsignedTx];
        let lastTxUseGasInfo: IFeeInfoUnit | undefined;
        for (let i = 0; i < unsignedTxArr.length; i += 1) {
          const unsignedTxItem = unsignedTxArr[i];
          if (i === unsignedTxArr.length - 1) {
            let specialGasLimit: string | undefined;
            const unsignedTxSwapInfo = unsignedTxItem.swapInfo;
            const internalSwapGasLimit =
              unsignedTxSwapInfo?.swapBuildResData.result.gasLimit;
            const internalSwapRoutes =
              unsignedTxSwapInfo?.swapBuildResData.result.routesData;
            const baseGasLimit =
              lastTxUseGasInfo?.gas?.gasLimit ??
              lastTxUseGasInfo?.gasEIP1559?.gasLimit;
            if (!isNil(internalSwapGasLimit)) {
              specialGasLimit = new BigNumber(internalSwapGasLimit).toFixed();
            } else if (internalSwapRoutes && internalSwapRoutes.length > 0) {
              const allRoutesLength = internalSwapRoutes.reduce(
                (acc, cur) => acc.plus(cur.subRoutes?.flat().length ?? 1),
                new BigNumber(0),
              );
              specialGasLimit = new BigNumber(baseGasLimit ?? 0)
                .times(
                  allRoutesLength
                    .plus(BATCH_SEND_TXS_FEE_UP_RATIO_FOR_SWAP)
                    .plus(BATCH_APPROVE_GAS_FEE_RATIO_FOR_SWAP),
                )
                .toFixed();
            } else {
              specialGasLimit = new BigNumber(baseGasLimit ?? 0)
                .times(
                  new BigNumber(BATCH_SEND_TXS_FEE_UP_RATIO_FOR_SWAP).plus(
                    BATCH_APPROVE_GAS_FEE_RATIO_FOR_SWAP,
                  ),
                )
                .toFixed();
            }
            const lastTxGasInfo = {
              common: lastTxUseGasInfo?.common,
              gas: lastTxUseGasInfo?.gas
                ? {
                    ...lastTxUseGasInfo.gas,
                    gasLimit: specialGasLimit ?? lastTxUseGasInfo.gas.gasLimit,
                  }
                : undefined,
              gasEIP1559: lastTxUseGasInfo?.gasEIP1559
                ? {
                    ...lastTxUseGasInfo.gasEIP1559,
                    gasLimit:
                      specialGasLimit ?? lastTxUseGasInfo.gasEIP1559.gasLimit,
                  }
                : undefined,
            };
            gasFeeInfos.push({
              encodeTx: unsignedTxItem.encodedTx,
              gasInfo: lastTxGasInfo,
            });
          } else {
            const estimateFeeParams =
              await backgroundApiProxy.serviceGas.buildEstimateFeeParams({
                networkId: token.networkId,
                accountId,
                encodedTx: unsignedTxItem.encodedTx,
              });
            const gasRes = await backgroundApiProxy.serviceGas.estimateFee({
              ...estimateFeeParams,
              accountAddress: result?.fromUserAddress,
              networkId: token.networkId,
              accountId,
              scenario: 'perps',
            });
            if (i === unsignedTxArr.length - 2) {
              lastTxUseGasInfo = {
                common: gasRes.common,
                gas: gasRes.gas?.[1] ?? gasRes.gas?.[0],
                gasEIP1559: gasRes.gasEIP1559?.[1] ?? gasRes.gasEIP1559?.[0],
              };
            }
            const gasParseInfo = buildGasInfo(gasRes, gasRes.common);
            gasFeeInfos.push({
              encodeTx: unsignedTxItem.encodedTx,
              gasInfo: gasParseInfo,
            });
          }
        }
      } else {
        const estimateFeeParams =
          await backgroundApiProxy.serviceGas.buildEstimateFeeParams({
            networkId: token.networkId,
            accountId,
            encodedTx: unsignedTx.encodedTx,
          });
        const gasRes = await backgroundApiProxy.serviceGas.estimateFee({
          ...estimateFeeParams,
          accountAddress: result?.fromUserAddress,
          networkId: token.networkId,
          accountId,
          scenario: 'perps',
        });
        const gasParseInfo = buildGasInfo(gasRes, gasRes.common);
        gasFeeInfos.push({
          encodeTx: unsignedTx.encodedTx,
          gasInfo: gasParseInfo,
        });
      }
      return gasFeeInfos;
    },
    [token, accountId, result?.fromUserAddress, buildGasInfo],
  );

  const findGasInfo = useCallback(
    (
      stepGasInfos: { encodeTx: IEncodedTx; gasInfo: ISwapGasInfo }[],
      encodedTx: IEncodedTx,
    ) => {
      return stepGasInfos?.find(
        (s) =>
          isEqual(s.encodeTx, encodedTx) ||
          // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
          ((s.encodeTx as any)?.rawSignTx &&
            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
            (encodedTx as any)?.rawSignTx &&
            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
            (s.encodeTx as any)?.rawSignTx ===
              // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
              (encodedTx as any)?.rawSignTx),
      );
    },
    [],
  );

  const goBackQrCodeModal = useCallback(() => {
    if (
      rootNavigationRef.current?.canGoBack() &&
      rootNavigationRef.current?.getCurrentRoute()?.name ===
        EScanQrCodeModalPages.ScanQrCodeStack
    ) {
      rootNavigationRef.current?.goBack();
    }
  }, []);

  const onApproveTxSuccess = useCallback(() => {
    if (
      accountUtils.isQrAccount({
        accountId,
      })
    ) {
      goBackQrCodeModal();
    }
  }, [goBackQrCodeModal, accountId]);

  const updateUnsignedTxAndSendTx = useCallback(
    async ({
      unsignedTxItem,
      gasInfo,
    }: {
      networkId: string;
      accountId: string;
      unsignedTxItem: IUnsignedTxPro;
      gasInfo: ISwapGasInfo;
    }) => {
      if (!gasInfo.common) {
        throw new OneKeyError('gasInfo.common is required');
      }
      if (!token?.networkId) {
        throw new OneKeyError('token.networkId is required');
      }
      const updatedUnsignedTxItem =
        await backgroundApiProxy.serviceSend.updateUnsignedTx({
          networkId: token?.networkId,
          accountId,
          unsignedTx: unsignedTxItem,
          feeInfo: {
            common: {
              baseFee: gasInfo.common?.baseFee,
              feeDecimals: gasInfo.common?.feeDecimals,
              feeSymbol: gasInfo.common?.feeSymbol,
              nativeDecimals: gasInfo.common?.nativeDecimals,
              nativeSymbol: gasInfo.common?.nativeSymbol,
              nativeTokenPrice: gasInfo.common?.nativeTokenPrice,
            },
            gas: gasInfo.gas,
            gasEIP1559: gasInfo.gasEIP1559,
            feeUTXO: gasInfo.feeUTXO,
            feeTron: gasInfo.feeTron,
            feeSol: gasInfo.feeSol,
            feeCkb: gasInfo.feeCkb,
            feeAlgo: gasInfo.feeAlgo,
            feeDot: gasInfo.feeDot,
            feeBudget: gasInfo.feeBudget,
          },
        });
      await backgroundApiProxy.serviceSend.precheckUnsignedTxs({
        networkId: token?.networkId,
        accountId,
        unsignedTxs: [updatedUnsignedTxItem],
        precheckTiming: ESendPreCheckTimingEnum.Confirm,
      });
      const {
        totalNative,
        total,
        totalFiat,
        totalFiatForDisplay,
        totalNativeForDisplay,
      } = calculateFeeForSend({
        feeInfo: gasInfo as IFeeInfoUnit,
        nativeTokenPrice: gasInfo.common?.nativeTokenPrice ?? 0,
      });
      await backgroundApiProxy.serviceTransaction.verifyTransaction({
        networkId: token?.networkId,
        accountId,
        verifyTxTasks: ['feeInfo'],
        verifyTxFeeInfoParams: {
          feeAmount: totalNative,
          feeTokenSymbol: gasInfo.common?.nativeSymbol ?? '',
          doubleConfirm: true,
        },
        encodedTx: updatedUnsignedTxItem.encodedTx,
      });
      // Each step can wait for fee confirmation, including a prior approval.
      if (
        await blockIfKeylessSunset({
          walletId: accountUtils.getWalletIdFromAccountId({ accountId }),
          accountId: selectedAccountId,
          indexedAccountId,
        })
      ) {
        throw new OneKeyError({
          message: 'Keyless deposits are unavailable',
          autoToast: false,
        });
      }
      const res = await backgroundApiProxy.serviceSend.signAndSendTransaction({
        networkId: token.networkId,
        accountId,
        unsignedTx: updatedUnsignedTxItem,
        signOnly: false,
      });
      // Only the deposit consumes the quote, never an approval. A later
      // failure to save local history cannot undo a successful send.
      if (
        res?.txid &&
        updatedUnsignedTxItem.perpsDepositInfo &&
        perpDepositQuote
      ) {
        consumedQuotesRef.current.add(
          perpDepositQuote.orderId || perpDepositQuote,
        );
      }
      const decodedTx = await backgroundApiProxy.serviceSend.buildDecodedTx({
        networkId: token.networkId,
        accountId,
        unsignedTx: updatedUnsignedTxItem,
        // a replayed payload is recorded as it is on the wire
        signedTx: res,
        feeInfo: {
          feeInfo: gasInfo as IFeeInfoUnit,
          total,
          totalNative,
          totalFiat,
          totalNativeForDisplay,
          totalFiatForDisplay,
        },
        saveToLocalHistory: true,
      });
      await backgroundApiProxy.serviceHistory.saveSendConfirmHistoryTxs({
        networkId: token.networkId,
        accountId,
        data: {
          signedTx: res,
          decodedTx,
          approveInfo: updatedUnsignedTxItem.approveInfo,
          feeInfo: gasInfo as IFeeInfoUnit,
        },
      });
      return res;
    },
    [
      accountId,
      perpDepositQuote,
      token?.networkId,
      selectedAccountId,
      indexedAccountId,
    ],
  );

  const perpSendTxAction = useCallback(
    async (
      buildUnsignedParams: ISendTxBaseParams & IBuildUnsignedTxParams,
      gasInfos: { encodeTx: IEncodedTx; gasInfo: ISwapGasInfo }[],
      approveUnsignedTxArr?: IUnsignedTxPro[],
    ) => {
      if (!token || !accountId || !result?.fromUserAddress) {
        throw new OneKeyError('account error');
      }
      const buildUnsignedParamsCheckNonce = { ...buildUnsignedParams };
      if (approveUnsignedTxArr?.length && approveUnsignedTxArr.length > 0) {
        buildUnsignedParamsCheckNonce.prevNonce =
          approveUnsignedTxArr[approveUnsignedTxArr.length - 1].nonce;
      }
      let lastTxRes: ISignedTxPro | undefined;
      const unsignedTx =
        await backgroundApiProxy.serviceSend.prepareSendConfirmUnsignedTx({
          ...buildUnsignedParamsCheckNonce,
          isInternalSwap: true,
        });
      const vaultSettings =
        await backgroundApiProxy.serviceNetwork.getVaultSettings({
          networkId: token.networkId,
        });
      if (
        approveUnsignedTxArr?.length &&
        approveUnsignedTxArr.length > 0 &&
        vaultSettings.supportBatchEstimateFee?.[token.networkId]
      ) {
        const unsignedTxArr = [...approveUnsignedTxArr, unsignedTx];
        if (
          unsignedTxArr.every((tx) => findGasInfo(gasInfos ?? [], tx.encodedTx))
        ) {
          for (let i = 0; i < unsignedTxArr.length; i += 1) {
            const unsignedTxItem = unsignedTxArr[i];
            const gasInfoFinal = findGasInfo(
              gasInfos ?? [],
              unsignedTxItem.encodedTx,
            )?.gasInfo;
            if (gasInfoFinal) {
              const res = await updateUnsignedTxAndSendTx({
                networkId: token.networkId,
                accountId,
                unsignedTxItem,
                gasInfo: gasInfoFinal,
              });
              if (i === unsignedTxArr.length - 1) {
                lastTxRes = res;
              } else {
                void onApproveTxSuccess();
              }
            }
          }
        } else {
          const estimateFeeParamsArr = await Promise.all(
            unsignedTxArr.map((o) =>
              backgroundApiProxy.serviceGas.buildEstimateFeeParams({
                networkId: token.networkId,
                accountId,
                encodedTx: o.encodedTx,
              }),
            ),
          );
          const gasResArr =
            await backgroundApiProxy.serviceGas.batchEstimateFee({
              networkId: token.networkId,
              accountId,
              encodedTxs: estimateFeeParamsArr.map((o) => o.encodedTx ?? {}),
            });
          for (let i = 0; i < unsignedTxArr.length; i += 1) {
            const unsignedTxItem = unsignedTxArr[i];
            const gasRes = gasResArr.txFees[i];
            const gasInfo = buildGasInfo(gasRes, gasResArr.common);
            const res = await updateUnsignedTxAndSendTx({
              networkId: token.networkId,
              accountId,
              unsignedTxItem,
              gasInfo,
            });
            if (i === unsignedTxArr.length - 1) {
              lastTxRes = res;
            } else {
              void onApproveTxSuccess();
            }
          }
        }
      } else if (
        approveUnsignedTxArr?.length &&
        approveUnsignedTxArr.length > 0
      ) {
        const unsignedTxArr = [...approveUnsignedTxArr, unsignedTx];
        if (
          unsignedTxArr.every((tx) => findGasInfo(gasInfos ?? [], tx.encodedTx))
        ) {
          for (let i = 0; i < unsignedTxArr.length; i += 1) {
            const unsignedTxItem = unsignedTxArr[i];
            const gasInfoFinal = findGasInfo(
              gasInfos ?? [],
              unsignedTxItem.encodedTx,
            )?.gasInfo;
            if (gasInfoFinal) {
              const res = await updateUnsignedTxAndSendTx({
                networkId: token.networkId,
                accountId,
                unsignedTxItem,
                gasInfo: gasInfoFinal,
              });
              if (i === unsignedTxArr.length - 1) {
                lastTxRes = res;
              } else {
                void onApproveTxSuccess();
              }
            }
          }
        } else {
          let lastTxUseGasInfo: IFeeInfoUnit | undefined;
          for (let i = 0; i < unsignedTxArr.length; i += 1) {
            const unsignedTxItem = unsignedTxArr[i];
            if (i === unsignedTxArr.length - 1) {
              let specialGasLimit: string | undefined;
              const unsignedTxSwapInfo = unsignedTxItem.swapInfo;
              const internalSwapGasLimit =
                unsignedTxSwapInfo?.swapBuildResData.result.gasLimit;
              const internalSwapRoutes =
                unsignedTxSwapInfo?.swapBuildResData.result.routesData;
              const baseGasLimit =
                lastTxUseGasInfo?.gas?.gasLimit ??
                lastTxUseGasInfo?.gasEIP1559?.gasLimit;
              if (!isNil(internalSwapGasLimit)) {
                specialGasLimit = new BigNumber(internalSwapGasLimit).toFixed();
              } else if (internalSwapRoutes && internalSwapRoutes.length > 0) {
                const allRoutesLength = internalSwapRoutes.reduce(
                  (acc, cur) => acc.plus(cur.subRoutes?.flat().length ?? 1),
                  new BigNumber(0),
                );
                specialGasLimit = new BigNumber(baseGasLimit ?? 0)
                  .times(
                    allRoutesLength
                      .plus(BATCH_SEND_TXS_FEE_UP_RATIO_FOR_SWAP)
                      .plus(BATCH_APPROVE_GAS_FEE_RATIO_FOR_SWAP),
                  )
                  .toFixed();
              } else {
                specialGasLimit = new BigNumber(baseGasLimit ?? 0)
                  .times(
                    new BigNumber(BATCH_SEND_TXS_FEE_UP_RATIO_FOR_SWAP).plus(
                      BATCH_APPROVE_GAS_FEE_RATIO_FOR_SWAP,
                    ),
                  )
                  .toFixed();
              }
              const lastTxGasInfo = {
                common: lastTxUseGasInfo?.common,
                gas: lastTxUseGasInfo?.gas
                  ? {
                      ...lastTxUseGasInfo.gas,
                      gasLimit:
                        specialGasLimit ?? lastTxUseGasInfo.gas.gasLimit,
                    }
                  : undefined,
                gasEIP1559: lastTxUseGasInfo?.gasEIP1559
                  ? {
                      ...lastTxUseGasInfo.gasEIP1559,
                      gasLimit:
                        specialGasLimit ?? lastTxUseGasInfo.gasEIP1559.gasLimit,
                    }
                  : undefined,
              };
              lastTxRes = await updateUnsignedTxAndSendTx({
                networkId: token.networkId,
                accountId,
                unsignedTxItem,
                gasInfo: lastTxGasInfo,
              });
            } else {
              const estimateFeeParams =
                await backgroundApiProxy.serviceGas.buildEstimateFeeParams({
                  networkId: token.networkId,
                  accountId,
                  encodedTx: unsignedTxItem.encodedTx,
                });
              const gasRes = await backgroundApiProxy.serviceGas.estimateFee({
                ...estimateFeeParams,
                accountAddress: result?.fromUserAddress,
                networkId: token.networkId,
                accountId,
                scenario: 'perps',
              });
              if (i === unsignedTxArr.length - 2) {
                lastTxUseGasInfo = {
                  common: gasRes.common,
                  gas: gasRes.gas?.[1] ?? gasRes.gas?.[0],
                  gasEIP1559: gasRes.gasEIP1559?.[1] ?? gasRes.gasEIP1559?.[0],
                };
              }
              const gasParseInfo = buildGasInfo(gasRes, gasRes.common);
              await updateUnsignedTxAndSendTx({
                networkId: token.networkId,
                accountId,
                unsignedTxItem,
                gasInfo: gasParseInfo,
              });
              void onApproveTxSuccess();
            }
          }
        }
      } else if (findGasInfo(gasInfos ?? [], unsignedTx.encodedTx)) {
        const gasInfoFinal = findGasInfo(
          gasInfos ?? [],
          unsignedTx.encodedTx,
        )?.gasInfo;
        if (gasInfoFinal) {
          lastTxRes = await updateUnsignedTxAndSendTx({
            networkId: token.networkId,
            accountId,
            unsignedTxItem: unsignedTx,
            gasInfo: gasInfoFinal,
          });
        }
      } else {
        const estimateFeeParams =
          await backgroundApiProxy.serviceGas.buildEstimateFeeParams({
            networkId: token.networkId,
            accountId,
            encodedTx: unsignedTx.encodedTx,
          });
        const gasRes = await backgroundApiProxy.serviceGas.estimateFee({
          ...estimateFeeParams,
          accountAddress: result?.fromUserAddress,
          networkId: token.networkId,
          accountId,
          scenario: 'perps',
        });

        const gasParseInfo = buildGasInfo(gasRes, gasRes.common);
        lastTxRes = await updateUnsignedTxAndSendTx({
          networkId: token.networkId,
          accountId,
          unsignedTxItem: unsignedTx,
          gasInfo: gasParseInfo,
        });
      }
      return lastTxRes;
    },
    [
      accountId,
      buildGasInfo,
      findGasInfo,
      onApproveTxSuccess,
      result?.fromUserAddress,
      token,
      updateUnsignedTxAndSendTx,
    ],
  );

  const buildPerpDepositTx = useCallback(async () => {
    const receiverAddress = result?.perpReceiverAddress;
    if (
      !perpDepositQuote ||
      isQuoteConsumed(perpDepositQuote) ||
      !receiverAddress
    ) {
      throw new OneKeyError('perpDepositQuote is not found');
    }
    if (!token?.networkId) {
      throw new OneKeyError('token.networkId is required');
    }
    let errorStage: TPerpDepositErrorStage = 'build';
    try {
      const { transferInfo, encodedTx, swapInfo } =
        await buildQuoteRes(perpDepositQuote);
      errorStage = 'approve';
      const { unsignedTxArr } = await getApproveUnSignedTxArr(
        perpDepositQuote.result,
      );
      errorStage = 'build';
      const gasFeeInfos = await estimateNetworkFee(
        {
          networkId: token.networkId,
          accountId,
          transfersInfo: transferInfo ? [transferInfo] : undefined,
          encodedTx,
          swapInfo,
        },
        unsignedTxArr,
      );
      // Do NOT hard-code false: if the quote's from-token is actually Arb USDC
      // (direct transfer, no swap order on the server), reporting
      // isArbUSDCToken=false makes the status polling stuck in pending forever.
      const isArbUSDCOrder =
        isArbitrumUsdcToken ||
        isPerpsDirectDepositToken(perpDepositQuote.result.fromTokenInfo);
      const perpsDepositInfo = await buildPerpsDepositInfo({
        receiverAddress,
        token,
        fromAmount: amount,
        amount: perpDepositQuote.result.toAmount,
        orderId: perpDepositQuote.orderId,
        isArbUSDCOrder,
      });
      errorStage = 'sign';
      const res = await perpSendTxAction(
        {
          networkId: token.networkId,
          accountId,
          transfersInfo: transferInfo ? [transferInfo] : undefined,
          encodedTx,
          swapInfo,
          perpsDepositInfo,
        },
        gasFeeInfos,
        unsignedTxArr,
      );
      if (res) {
        defaultLogger.perp.deposit.perpDepositInitiate({
          tradingUiMode,
          walletType: activePerpsAccount.walletType ?? 'unknown',
          token,
          amount,
          toAmount: perpDepositQuote.result.toAmount,
          depositRoute: 'relay',
          status: ESwapTxHistoryStatus.SUCCESS,
          txId: res.txid,
        });
      } else {
        defaultLogger.perp.deposit.perpDepositInitiate({
          tradingUiMode,
          walletType: activePerpsAccount.walletType ?? 'unknown',
          token,
          amount,
          toAmount: perpDepositQuote.result.toAmount,
          depositRoute: 'relay',
          status: ESwapTxHistoryStatus.FAILED,
          errorStage: 'broadcast',
          errorCode: 'txidNotFound',
        });
      }
    } catch (error) {
      defaultLogger.perp.deposit.perpDepositInitiate({
        tradingUiMode,
        walletType: activePerpsAccount.walletType ?? 'unknown',
        token,
        amount,
        toAmount: perpDepositQuote.result.toAmount,
        depositRoute: 'relay',
        status: ESwapTxHistoryStatus.FAILED,
        errorStage,
        errorCode: getPerpDepositErrorCode(error),
      });
      // Preserve the legacy send/sign behavior while allowing preparation
      // failures to reach the modal's error handling instead of closing it.
      if (errorStage === 'build' || errorStage === 'approve') {
        throw error;
      }
    }
    return isQuoteConsumed(perpDepositQuote);
  }, [
    isQuoteConsumed,
    tradingUiMode,
    perpDepositQuote,
    token,
    buildQuoteRes,
    getApproveUnSignedTxArr,
    estimateNetworkFee,
    accountId,
    perpSendTxAction,
    isArbitrumUsdcToken,
    result?.perpReceiverAddress,
    buildPerpsDepositInfo,
    activePerpsAccount.walletType,
    amount,
  ]);

  const shouldSignEveryTime = useMemo(() => {
    const isExternalAccount = accountUtils.isExternalAccount({
      accountId: accountId ?? '',
    });
    const isHDAccount = accountUtils.isHwOrQrAccount({
      accountId: accountId ?? '',
    });
    const isShouldApprove = Boolean(perpDepositQuote?.result?.allowanceResult);
    return (isExternalAccount || isHDAccount) && isShouldApprove;
  }, [perpDepositQuote?.result?.allowanceResult, accountId]);

  const multipleStepText = useMemo(() => {
    if (!perpDepositQuote?.result?.allowanceResult || !shouldSignEveryTime) {
      return '';
    }
    return intl.formatMessage({
      id: perpDepositQuote?.result?.allowanceResult?.shouldResetApprove
        ? ETranslations.swap_review_confirm_3_on_device
        : ETranslations.swap_review_confirm_2_on_device,
    });
  }, [perpDepositQuote?.result?.allowanceResult, intl, shouldSignEveryTime]);

  const effectivePerpDepositQuoteLoading = useMemo(
    () =>
      checkFromTokenFiatValue === true &&
      (perpDepositQuoteLoading || shouldWaitForDepositQuoteAccount),
    [
      checkFromTokenFiatValue,
      perpDepositQuoteLoading,
      shouldWaitForDepositQuoteAccount,
    ],
  );

  const hasValidPerpDepositQuote = checkFromTokenFiatValue === true;

  const checkRefreshQuote = useMemo(() => {
    return shouldRefreshPerpsDepositQuote({
      selectedAction,
      isArbitrumUsdcToken,
      canQuoteDepositAmount: !!checkFromTokenFiatValue,
      isQuoteLoading: effectivePerpDepositQuoteLoading,
      tokenAmount: amount,
      quoteToAmount: perpDepositQuote?.result?.toAmount,
    });
  }, [
    amount,
    effectivePerpDepositQuoteLoading,
    selectedAction,
    checkFromTokenFiatValue,
    perpDepositQuote?.result?.toAmount,
    isArbitrumUsdcToken,
  ]);

  return {
    perpDepositQuote: hasValidPerpDepositQuote ? perpDepositQuote : undefined,
    perpDepositQuoteLoading: effectivePerpDepositQuoteLoading,
    shouldApprove:
      hasValidPerpDepositQuote && !!perpDepositQuote?.result?.allowanceResult,
    shouldResetApprove: hasValidPerpDepositQuote
      ? perpDepositQuote?.result?.allowanceResult?.shouldResetApprove
      : undefined,
    multipleStepText: hasValidPerpDepositQuote ? multipleStepText : '',
    buildPerpDepositTx,
    isArbitrumUsdcToken,
    checkRefreshQuote,
    perpDepositQuoteAction,
    invalidateDepositQuote,
    buildPerpsDepositInfo,
  };
};

export default usePerpDeposit;
