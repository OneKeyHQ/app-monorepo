import BigNumber from 'bignumber.js';

import type { IEncodedTx, IUnsignedTxPro } from '@onekeyhq/core/src/types';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { EGasAccountErrorStrategy } from '@onekeyhq/kit/src/views/SignatureConfirm/constants/gasAccountErrorCodes';
import { resolveSendFeePayment } from '@onekeyhq/kit/src/views/SignatureConfirm/utils/gasAccountPayerSelection';
import {
  buildDirectSwapGasAccountAnalyticsContext,
  buildDirectSwapGasAccountUiState,
  runDirectSwapGasAccountStep,
  sendDirectSwapWithGasAccountAnalytics,
} from '@onekeyhq/kit/src/views/Swap/utils/gasAccountAnalytics';
import {
  buildNativeTokenFromGasInfo,
  checkSwapLatestBalanceSufficient,
} from '@onekeyhq/kit/src/views/Swap/utils/swapBalanceUtils';
import {
  isSwapGasAccountCandidate,
  shouldRequestSwapGasAccount,
} from '@onekeyhq/kit/src/views/Swap/utils/swapGasUtils';
import {
  type ISwapReviewPreparation,
  measureSwapReviewStage,
  trackSwapReviewApi,
} from '@onekeyhq/kit/src/views/Swap/utils/swapReviewAnalytics';
import type {
  IBuildUnsignedTxParams,
  ITransferInfo,
} from '@onekeyhq/kit-bg/src/vaults/types';
import { BTC_TX_PLACEHOLDER_VSIZE } from '@onekeyhq/shared/src/consts/chainConsts';
import {
  BATCH_APPROVE_GAS_FEE_RATIO_FOR_SWAP,
  BATCH_SEND_TXS_FEE_UP_RATIO_FOR_SWAP,
} from '@onekeyhq/shared/src/consts/walletConsts';
import { OneKeyError } from '@onekeyhq/shared/src/errors';
import {
  EGasAccountRequestStage,
  markGasAccountRequestStage,
} from '@onekeyhq/shared/src/errors/utils/gasAccountErrorUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IGasAccountAnalyticsContext } from '@onekeyhq/shared/src/logger/scopes/transaction/types';
import { calculateFeeForSend } from '@onekeyhq/shared/src/utils/feeUtils';
import { applyCustomPriorityFeeToGasInfo } from '@onekeyhq/shared/src/utils/marketPresetFeeUtils';
import type {
  IEstimateFeeParams,
  IEstimateGasResp,
  IFeeAlgo,
  IFeeCkb,
  IFeeDot,
  IFeeInfoUnit,
  IFeeSol,
  IFeeSui,
  IFeeTron,
  IFeeUTXO,
  IGasAccountQuote,
  IGasEIP1559,
  IGasLegacy,
  IGasPayer,
  ITronResourceRentalInfo,
} from '@onekeyhq/shared/types/fee';
import { ESendPreCheckTimingEnum } from '@onekeyhq/shared/types/send';
import type {
  IFetchQuoteResult,
  ISwapGasInfo,
  ISwapTokenBase,
  ISwapTxInfo,
} from '@onekeyhq/shared/types/swap/types';
import { ESwapNetworkFeeLevel } from '@onekeyhq/shared/types/swap/types';
import type { IToken } from '@onekeyhq/shared/types/token';
import type {
  ISendTxBaseParams,
  ISendTxOnSuccessData,
} from '@onekeyhq/shared/types/tx';

import { isEncodedTxMatch } from './marketEncodedTxUtils';

import type { IMarketPresetPriorityFeeOverride } from './marketPresetSettings';

export type IMarketGasInfoEntry = {
  encodeTx: IEncodedTx;
  gasInfo: ISwapGasInfo;
  estimateFeeParams?: IEstimateFeeParams;
};

export class MarketDirectFeeOverflowError extends OneKeyError {}

type IMarketDirectSendParams = {
  preserveBroadcastTxIdOnError?: boolean;
  rejectFeeInfoOverflow?: boolean;
  onBeforeSignAndSend?: () => void | Promise<void>;
  onBroadcast?: (signedTx: ISendTxOnSuccessData['signedTx']) => void;
  analyticsSwapInfo?: ISwapTxInfo;
  shouldReportSendError?: (error: unknown) => boolean;
  accountAddress: string;
  accountId: string;
  networkId: string;
  buildUnsignedParams: ISendTxBaseParams & IBuildUnsignedTxParams;
  approveUnsignedTxArr?: IUnsignedTxPro[];
  // The review quote; an allowance it still requires opts the swap out of
  // Gas Account (OK-62562), mirroring the Swap review / send path.
  quoteResult?: IFetchQuoteResult;
  gasInfos?: IMarketGasInfoEntry[];
  networkFeeLevel?: ESwapNetworkFeeLevel;
  customPriorityFee?: IMarketPresetPriorityFeeOverride;
  tronResourceRentalInfo?: ITronResourceRentalInfo;
  useDefaultRpc?: boolean;
  validateFinalGasInfos?: (
    gasInfos: IMarketGasInfoEntry[],
    unsignedTxs?: IUnsignedTxPro[],
  ) => Promise<void>;
  validateFinalUnsignedTx?: (
    unsignedTx: IUnsignedTxPro,
  ) => void | Promise<void>;
  gasAccountAnalytics?: {
    fiatCurrency?: string;
    nativeBalance?: string;
    useGasAccountByDefault?: boolean;
  };
};

type IEstimateMarketDirectGasInfosParams = Omit<
  IMarketDirectSendParams,
  'gasInfos'
> & {
  preparedUnsignedTx?: IUnsignedTxPro;
  reviewPreparation?: ISwapReviewPreparation;
};

type IMarketEstimateAnalytics = {
  analyticsSwapInfo?: ISwapTxInfo;
  reviewPreparation?: ISwapReviewPreparation;
};

export type IMarketPresetFeeEstimateFakeTxToken = Pick<
  ISwapTokenBase,
  | 'contractAddress'
  | 'decimals'
  | 'isNative'
  | 'logoURI'
  | 'name'
  | 'networkId'
  | 'symbol'
>;

const MARKET_PRESET_SOL_DEFAULT_COMPUTE_UNIT_LIMIT = '200000';
const MARKET_PRESET_SOL_BASE_FEE = '5000';
const MARKET_PRESET_SOL_COMPUTE_UNIT_PRICE_DECIMALS = 6;

function pickFeeLevelValue<T>(
  values: T[] | undefined,
  networkFeeLevel?: ESwapNetworkFeeLevel,
): T | undefined {
  if (networkFeeLevel === ESwapNetworkFeeLevel.LOW) {
    return values?.[0];
  }

  if (networkFeeLevel === ESwapNetworkFeeLevel.HIGH) {
    return values?.[2] ?? values?.[1] ?? values?.[0];
  }

  return values?.[1] ?? values?.[0];
}

function pickTronFeeLevelValue(
  values: IFeeTron[] | undefined,
  networkFeeLevel?: ESwapNetworkFeeLevel,
): IFeeTron | undefined {
  if (networkFeeLevel === ESwapNetworkFeeLevel.LOW) {
    return values?.[0];
  }

  // Keep Market review aligned with the legacy Swap/Market fallback flow.
  if (networkFeeLevel === ESwapNetworkFeeLevel.HIGH) {
    return values?.[0];
  }

  return values?.[1] ?? values?.[0];
}

function buildUnsignedTxArr({
  unsignedTx,
  approveUnsignedTxArr,
}: {
  unsignedTx: IUnsignedTxPro;
  approveUnsignedTxArr?: IUnsignedTxPro[];
}) {
  return approveUnsignedTxArr?.length
    ? [...approveUnsignedTxArr, unsignedTx]
    : [unsignedTx];
}

function findGasInfo(
  gasInfos: IMarketGasInfoEntry[],
  encodedTx: IEncodedTx,
): IMarketGasInfoEntry | undefined {
  return gasInfos.find((item) => isEncodedTxMatch(item.encodeTx, encodedTx));
}

function buildGasInfo(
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
    megafuelEligible?: IEstimateGasResp['megafuelEligible'];
    payer?: IGasPayer;
    gasAccountEligible?: boolean;
    gasAccountQuote?: IGasAccountQuote;
    gasAccountScenarioReason?: string;
    gasAccountSkipReason?: string;
  },
  gasCommon: {
    baseFee?: string;
    feeDecimals: number;
    feeSymbol: string;
    nativeDecimals: number;
    nativeSymbol: string;
    nativeTokenPrice?: number;
  },
  networkFeeLevel?: ESwapNetworkFeeLevel,
  customPriorityFee?: IMarketPresetPriorityFeeOverride,
  estimateFeeParams?: IEstimateFeeParams,
): ISwapGasInfo {
  const gasInfo = applyCustomPriorityFeeToGasInfo({
    gasInfo: {
      common: gasCommon,
      gas: pickFeeLevelValue(gasRes.gas, networkFeeLevel),
      gasEIP1559: pickFeeLevelValue(gasRes.gasEIP1559, networkFeeLevel),
      feeUTXO: pickFeeLevelValue(gasRes.feeUTXO, networkFeeLevel),
      feeTron: pickTronFeeLevelValue(gasRes.feeTron, networkFeeLevel),
      feeSol: pickFeeLevelValue(gasRes.feeSol, networkFeeLevel),
      feeCkb: pickFeeLevelValue(gasRes.feeCkb, networkFeeLevel),
      feeAlgo: pickFeeLevelValue(gasRes.feeAlgo, networkFeeLevel),
      feeDot: pickFeeLevelValue(gasRes.feeDot, networkFeeLevel),
      feeBudget: pickFeeLevelValue(gasRes.feeBudget, networkFeeLevel),
    },
    customPriorityFee,
    estimateFeeParams,
  });
  // Preserve both sponsorship formats, including MegaFuel responses without payer.
  return {
    ...gasInfo,
    megafuelEligible: gasRes.megafuelEligible,
    payer: gasRes.payer,
    gasAccountEligible: gasRes.gasAccountEligible,
    gasAccountQuote: gasRes.gasAccountQuote,
    gasAccountScenarioReason: gasRes.gasAccountScenarioReason,
    gasAccountSkipReason: gasRes.gasAccountSkipReason,
  };
}

function buildNativeTokenPrice(price?: string | number) {
  const priceBN = new BigNumber(price ?? 0);

  return priceBN.isNaN() || !priceBN.isFinite() || priceBN.lte(0)
    ? undefined
    : priceBN.toNumber();
}

export async function resolveMarketPresetNativeTokenPrice({
  currencyId,
  networkId,
  tokens,
}: {
  currencyId: string;
  networkId: string;
  tokens: (
    | Pick<ISwapTokenBase, 'isNative' | 'networkId' | 'price'>
    | undefined
  )[];
}) {
  const nativeTokenPrice = tokens.find(
    (token) => token?.isNative && token.networkId === networkId,
  )?.price;

  if (nativeTokenPrice) {
    return nativeTokenPrice;
  }

  try {
    const nativeTokenAddress =
      await backgroundApiProxy.serviceToken.getNativeTokenAddress({
        networkId,
      });
    const [nativeTokenDetail] =
      (await backgroundApiProxy.serviceSwap.fetchSwapTokenDetails({
        networkId,
        contractAddress: nativeTokenAddress ?? '',
        currency: currencyId,
      })) ?? [];

    return nativeTokenDetail?.price;
  } catch {
    return undefined;
  }
}

async function estimateUnsignedTxGasInfo({
  analyticsSwapInfo,
  reviewPreparation,
  accountAddress,
  accountId,
  networkId,
  unsignedTxItem,
  networkFeeLevel,
  customPriorityFee,
  quoteResult,
}: IMarketEstimateAnalytics & {
  accountAddress: string;
  accountId: string;
  networkId: string;
  unsignedTxItem: IUnsignedTxPro;
  networkFeeLevel?: ESwapNetworkFeeLevel;
  customPriorityFee?: IMarketPresetPriorityFeeOverride;
  quoteResult?: IFetchQuoteResult;
}): Promise<Omit<IMarketGasInfoEntry, 'encodeTx'>> {
  const estimateFeeParamsResult = await measureSwapReviewStage(
    reviewPreparation,
    'estimateFee',
    () =>
      backgroundApiProxy.serviceGas.buildEstimateFeeParams({
        networkId,
        accountId,
        encodedTx: unsignedTxItem.encodedTx,
      }),
  );
  // Gas Account sponsorship request (OK-62562): backend provider pre-check
  // carried on the unsigned tx, a single swap tx without approval, and no
  // custom RPC; estimate-fee still returns the real eligibility / quote.
  const gasAccountEnabled = await shouldRequestSwapGasAccount({
    networkId,
    swapInfo: unsignedTxItem.swapInfo,
    quoteResult,
  });
  const gasRes = await measureSwapReviewStage(
    reviewPreparation,
    'estimateFee',
    () =>
      trackSwapReviewApi(
        'estimateFee',
        unsignedTxItem.swapInfo ?? analyticsSwapInfo,
        () =>
          backgroundApiProxy.serviceGas.estimateFee({
            ...estimateFeeParamsResult,
            accountAddress,
            networkId,
            accountId,
            scenario: 'swap',
            gasAccountEnabled,
            transfersInfo: unsignedTxItem.transfersInfo,
            // Bind the sponsor quote to the nonce that will actually broadcast (same
            // unsignedTx is signed later), mirroring the transaction-confirm page.
            lockedUserNonce:
              typeof unsignedTxItem.nonce === 'number'
                ? unsignedTxItem.nonce
                : undefined,
          }),
      ),
  );

  return {
    gasInfo: buildGasInfo(
      gasRes,
      gasRes.common,
      networkFeeLevel,
      customPriorityFee,
      estimateFeeParamsResult.estimateFeeParams,
    ),
    estimateFeeParams: estimateFeeParamsResult.estimateFeeParams,
  };
}

async function resolveMarketGasInfosSequentially({
  analyticsSwapInfo,
  reviewPreparation,
  accountAddress,
  accountId,
  networkId,
  unsignedTx,
  approveUnsignedTxArr,
  networkFeeLevel,
  customPriorityFee,
  quoteResult,
}: IMarketEstimateAnalytics & {
  accountAddress: string;
  accountId: string;
  networkId: string;
  unsignedTx: IUnsignedTxPro;
  approveUnsignedTxArr?: IUnsignedTxPro[];
  networkFeeLevel?: ESwapNetworkFeeLevel;
  customPriorityFee?: IMarketPresetPriorityFeeOverride;
  quoteResult?: IFetchQuoteResult;
}): Promise<IMarketGasInfoEntry[]> {
  const gasInfos: IMarketGasInfoEntry[] = [];
  const unsignedTxArr = buildUnsignedTxArr({
    unsignedTx,
    approveUnsignedTxArr,
  });

  if (approveUnsignedTxArr?.length) {
    let lastTxUseGasInfo: IFeeInfoUnit | undefined;

    for (let i = 0; i < unsignedTxArr.length; i += 1) {
      const unsignedTxItem = unsignedTxArr[i];

      if (i === unsignedTxArr.length - 1) {
        const internalSwapGasLimit =
          unsignedTxItem.swapInfo?.swapBuildResData.result.gasLimit;
        const internalSwapRoutes =
          unsignedTxItem.swapInfo?.swapBuildResData.result.routesData;
        const baseGasLimit =
          lastTxUseGasInfo?.gas?.gasLimit ??
          lastTxUseGasInfo?.gasEIP1559?.gasLimit;

        let specialGasLimit: string | undefined;
        if (
          typeof internalSwapGasLimit !== 'undefined' &&
          internalSwapGasLimit !== null
        ) {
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

        gasInfos.push({
          encodeTx: unsignedTxItem.encodedTx,
          gasInfo: {
            ...lastTxUseGasInfo,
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
          },
        });
      } else {
        const gasInfoEntry = await estimateUnsignedTxGasInfo({
          analyticsSwapInfo: analyticsSwapInfo ?? unsignedTx.swapInfo,
          reviewPreparation,
          accountAddress,
          accountId,
          networkId,
          unsignedTxItem,
          networkFeeLevel,
          customPriorityFee,
          quoteResult,
        });

        if (i === unsignedTxArr.length - 2) {
          lastTxUseGasInfo = gasInfoEntry.gasInfo as IFeeInfoUnit;
        }

        gasInfos.push({
          encodeTx: unsignedTxItem.encodedTx,
          ...gasInfoEntry,
        });
      }
    }

    return gasInfos;
  }

  return [
    {
      encodeTx: unsignedTx.encodedTx,
      ...(await estimateUnsignedTxGasInfo({
        analyticsSwapInfo,
        reviewPreparation,
        accountAddress,
        accountId,
        networkId,
        unsignedTxItem: unsignedTx,
        networkFeeLevel,
        customPriorityFee,
        quoteResult,
      })),
    },
  ];
}

async function resolveMarketGasInfos({
  analyticsSwapInfo,
  reviewPreparation,
  accountAddress,
  accountId,
  networkId,
  unsignedTx,
  approveUnsignedTxArr,
  networkFeeLevel,
  customPriorityFee,
  quoteResult,
}: IMarketEstimateAnalytics & {
  accountAddress: string;
  accountId: string;
  networkId: string;
  unsignedTx: IUnsignedTxPro;
  approveUnsignedTxArr?: IUnsignedTxPro[];
  networkFeeLevel?: ESwapNetworkFeeLevel;
  customPriorityFee?: IMarketPresetPriorityFeeOverride;
  quoteResult?: IFetchQuoteResult;
}): Promise<IMarketGasInfoEntry[]> {
  const unsignedTxArr = buildUnsignedTxArr({
    unsignedTx,
    approveUnsignedTxArr,
  });
  const vaultSettings =
    await backgroundApiProxy.serviceNetwork.getVaultSettings({
      networkId,
    });

  if (
    approveUnsignedTxArr?.length &&
    vaultSettings.supportBatchEstimateFee?.[networkId]
  ) {
    const estimateFeeParamsArr = await measureSwapReviewStage(
      reviewPreparation,
      'estimateFee',
      () =>
        Promise.all(
          unsignedTxArr.map((item) =>
            backgroundApiProxy.serviceGas.buildEstimateFeeParams({
              networkId,
              accountId,
              encodedTx: item.encodedTx,
            }),
          ),
        ),
    );

    const gasResArr = await measureSwapReviewStage(
      reviewPreparation,
      'estimateFee',
      () =>
        trackSwapReviewApi(
          'estimateFee',
          unsignedTx.swapInfo ?? analyticsSwapInfo,
          () =>
            backgroundApiProxy.serviceGas.batchEstimateFee({
              networkId,
              accountId,
              encodedTxs: estimateFeeParamsArr.map(
                (item) => item.encodedTx ?? {},
              ),
            }),
          true,
        ),
    );

    if (gasResArr.txFees.length !== unsignedTxArr.length) {
      return resolveMarketGasInfosSequentially({
        analyticsSwapInfo,
        reviewPreparation,
        accountAddress,
        accountId,
        networkId,
        unsignedTx,
        approveUnsignedTxArr,
        networkFeeLevel,
        customPriorityFee,
        quoteResult,
      });
    }

    return unsignedTxArr.map((unsignedTxItem, index) => ({
      encodeTx: unsignedTxItem.encodedTx,
      gasInfo: buildGasInfo(
        gasResArr.txFees[index],
        gasResArr.common,
        networkFeeLevel,
        customPriorityFee,
        estimateFeeParamsArr[index].estimateFeeParams,
      ),
      estimateFeeParams: estimateFeeParamsArr[index].estimateFeeParams,
    }));
  }

  return resolveMarketGasInfosSequentially({
    analyticsSwapInfo,
    reviewPreparation,
    accountAddress,
    accountId,
    networkId,
    unsignedTx,
    approveUnsignedTxArr,
    networkFeeLevel,
    customPriorityFee,
    quoteResult,
  });
}

async function resolveExactUnsignedTxGasInfos({
  analyticsSwapInfo,
  reviewPreparation,
  accountAddress,
  accountId,
  networkId,
  unsignedTxArr,
  networkFeeLevel,
  customPriorityFee,
}: IMarketEstimateAnalytics & {
  accountAddress: string;
  accountId: string;
  networkId: string;
  unsignedTxArr: IUnsignedTxPro[];
  networkFeeLevel?: ESwapNetworkFeeLevel;
  customPriorityFee?: IMarketPresetPriorityFeeOverride;
}): Promise<IMarketGasInfoEntry[]> {
  const gasInfos: IMarketGasInfoEntry[] = [];
  const vaultSettings =
    await backgroundApiProxy.serviceNetwork.getVaultSettings({
      networkId,
    });

  if (
    unsignedTxArr.length > 1 &&
    vaultSettings.supportBatchEstimateFee?.[networkId]
  ) {
    const estimateFeeParamsArr = await measureSwapReviewStage(
      reviewPreparation,
      'estimateFee',
      () =>
        Promise.all(
          unsignedTxArr.map((item) =>
            backgroundApiProxy.serviceGas.buildEstimateFeeParams({
              networkId,
              accountId,
              encodedTx: item.encodedTx,
            }),
          ),
        ),
    );

    const gasResArr = await measureSwapReviewStage(
      reviewPreparation,
      'estimateFee',
      () =>
        trackSwapReviewApi(
          'estimateFee',
          analyticsSwapInfo ??
            unsignedTxArr.find((item) => item.swapInfo)?.swapInfo,
          () =>
            backgroundApiProxy.serviceGas.batchEstimateFee({
              networkId,
              accountId,
              encodedTxs: estimateFeeParamsArr.map(
                (item) => item.encodedTx ?? {},
              ),
            }),
          true,
        ),
    );

    if (gasResArr.txFees.length !== unsignedTxArr.length) {
      const fallbackGasInfos: IMarketGasInfoEntry[] = [];
      for (const unsignedTxItem of unsignedTxArr) {
        const gasInfoEntry = await estimateUnsignedTxGasInfo({
          analyticsSwapInfo,
          reviewPreparation,
          accountAddress,
          accountId,
          networkId,
          unsignedTxItem,
          networkFeeLevel,
          customPriorityFee,
        });

        fallbackGasInfos.push({
          encodeTx: unsignedTxItem.encodedTx,
          ...gasInfoEntry,
        });
      }

      return fallbackGasInfos;
    }

    return unsignedTxArr.map((unsignedTxItem, index) => ({
      encodeTx: unsignedTxItem.encodedTx,
      gasInfo: buildGasInfo(
        gasResArr.txFees[index],
        gasResArr.common,
        networkFeeLevel,
        customPriorityFee,
        estimateFeeParamsArr[index].estimateFeeParams,
      ),
      estimateFeeParams: estimateFeeParamsArr[index].estimateFeeParams,
    }));
  }

  for (const unsignedTxItem of unsignedTxArr) {
    const gasInfoEntry = await estimateUnsignedTxGasInfo({
      analyticsSwapInfo,
      reviewPreparation,
      accountAddress,
      accountId,
      networkId,
      unsignedTxItem,
      networkFeeLevel,
      customPriorityFee,
    });
    gasInfos.push({
      encodeTx: unsignedTxItem.encodedTx,
      ...gasInfoEntry,
    });
  }

  return gasInfos;
}

function pickPositiveFeeValue(...values: (string | number | undefined)[]) {
  for (const value of values) {
    const valueBN = new BigNumber(value ?? 0);
    if (!valueBN.isNaN() && valueBN.isFinite() && valueBN.gt(0)) {
      return valueBN.toFixed();
    }
  }
}

function normalizeMarketPresetGasLimitForDisplay({
  gasLimitForDisplay,
  gasInfo,
}: {
  gasLimitForDisplay?: string | number;
  gasInfo: ISwapGasInfo;
}): ISwapGasInfo {
  const gasLimit = gasInfo.gas
    ? pickPositiveFeeValue(
        gasInfo.gas.gasLimit,
        gasInfo.gas.gasLimitForDisplay,
        gasLimitForDisplay,
      )
    : undefined;
  const gasEIP1559Limit = gasInfo.gasEIP1559
    ? pickPositiveFeeValue(
        gasInfo.gasEIP1559.gasLimit,
        gasInfo.gasEIP1559.gasLimitForDisplay,
        gasLimitForDisplay,
      )
    : undefined;
  const gasLimitForDisplayValue = gasInfo.gas
    ? pickPositiveFeeValue(
        gasInfo.gas.gasLimitForDisplay,
        gasInfo.gas.gasLimit,
        gasLimitForDisplay,
      )
    : undefined;
  const gasEIP1559LimitForDisplay = gasInfo.gasEIP1559
    ? pickPositiveFeeValue(
        gasInfo.gasEIP1559.gasLimitForDisplay,
        gasInfo.gasEIP1559.gasLimit,
        gasLimitForDisplay,
      )
    : undefined;

  return {
    ...gasInfo,
    gas: gasInfo.gas
      ? {
          ...gasInfo.gas,
          ...(gasLimit ? { gasLimit } : undefined),
          ...(gasLimitForDisplayValue
            ? { gasLimitForDisplay: gasLimitForDisplayValue }
            : undefined),
        }
      : undefined,
    gasEIP1559: gasInfo.gasEIP1559
      ? {
          ...gasInfo.gasEIP1559,
          ...(gasEIP1559Limit ? { gasLimit: gasEIP1559Limit } : undefined),
          ...(gasEIP1559LimitForDisplay
            ? { gasLimitForDisplay: gasEIP1559LimitForDisplay }
            : undefined),
        }
      : undefined,
  };
}

function buildMarketPresetEstimateFeeParams(
  gasInfo: ISwapGasInfo,
): IEstimateFeeParams | undefined {
  if (!gasInfo.feeSol) {
    return undefined;
  }

  return {
    estimateFeeParamsSol: {
      baseFee: gasInfo.common?.baseFee ?? MARKET_PRESET_SOL_BASE_FEE,
      computeUnitLimit: MARKET_PRESET_SOL_DEFAULT_COMPUTE_UNIT_LIMIT,
      computeUnitPriceDecimals: MARKET_PRESET_SOL_COMPUTE_UNIT_PRICE_DECIMALS,
    },
  };
}

function getMarketPresetFeeTxSize(gasInfo: ISwapGasInfo) {
  if (gasInfo.feeUTXO?.feeRate && !gasInfo.feeUTXO.feeValue) {
    return BTC_TX_PLACEHOLDER_VSIZE;
  }
}

function buildGasFeeFiatValue(
  gasInfos: {
    gasInfo: ISwapGasInfo;
    estimateFeeParams?: IEstimateFeeParams;
    txSize?: number;
  }[],
) {
  const gasFeeFiatValue = gasInfos.reduce((acc, item) => {
    if (!item.gasInfo.common) {
      return acc;
    }

    const feeResult = calculateFeeForSend({
      feeInfo: item.gasInfo as IFeeInfoUnit,
      nativeTokenPrice: item.gasInfo.common.nativeTokenPrice ?? 0,
      estimateFeeParams: item.estimateFeeParams,
      txSize: item.txSize,
    });
    const fiatValue = new BigNumber(feeResult.totalFiatMinForDisplay);

    if (fiatValue.isNaN() || !fiatValue.isFinite() || fiatValue.lte(0)) {
      return acc;
    }

    return acc.plus(fiatValue);
  }, new BigNumber(0));

  return gasFeeFiatValue.isZero() ? undefined : gasFeeFiatValue.toFixed();
}

function buildMarketPresetFakeTxAmount(amount?: string) {
  const amountBN = new BigNumber(amount ?? 0);

  return amountBN.isNaN() || !amountBN.isFinite() || amountBN.lt(0)
    ? '0'
    : amountBN.toFixed();
}

function buildMarketPresetFakeTxTokenInfo(
  token: IMarketPresetFeeEstimateFakeTxToken,
): IToken | undefined {
  if (!token.networkId || (!token.isNative && !token.contractAddress)) {
    return undefined;
  }

  return {
    address: token.contractAddress ?? '',
    decimals: token.decimals,
    isNative: !!token.isNative,
    logoURI: token.logoURI,
    name: token.name ?? token.symbol,
    networkId: token.networkId,
    symbol: token.symbol,
  };
}

export function buildMarketPresetFeeEstimateFakeTransferInfo({
  accountAddress,
  amount,
  token,
}: {
  accountAddress: string;
  amount?: string;
  token: IMarketPresetFeeEstimateFakeTxToken;
}): ITransferInfo | undefined {
  const tokenInfo = buildMarketPresetFakeTxTokenInfo(token);
  if (!accountAddress || !tokenInfo) {
    return undefined;
  }

  return {
    amount: buildMarketPresetFakeTxAmount(amount),
    from: accountAddress,
    to: accountAddress,
    tokenInfo,
  };
}

export async function buildMarketPresetFeeEstimateFakeUnsignedTx({
  accountAddress,
  accountId,
  amount,
  networkId,
  token,
}: {
  accountAddress: string;
  accountId: string;
  amount?: string;
  networkId: string;
  token: IMarketPresetFeeEstimateFakeTxToken;
}): Promise<IUnsignedTxPro | undefined> {
  if (!accountId || !networkId) {
    return undefined;
  }

  const transferInfo = buildMarketPresetFeeEstimateFakeTransferInfo({
    accountAddress,
    amount,
    token,
  });
  if (!transferInfo) {
    return undefined;
  }

  try {
    return await backgroundApiProxy.serviceSend.buildUnsignedTx({
      accountId,
      networkId,
      transfersInfo: [transferInfo],
    });
  } catch {
    return undefined;
  }
}

export async function estimateMarketPresetGasFeeFiatValues({
  accountAddress,
  accountId,
  amount,
  items,
  nativeTokenPrice,
  networkId,
  token,
}: {
  accountAddress: string;
  accountId: string;
  amount?: string;
  items: {
    customPriorityFee?: IMarketPresetPriorityFeeOverride;
    networkFeeLevel?: ESwapNetworkFeeLevel;
  }[];
  nativeTokenPrice?: string | number;
  networkId: string;
  token: IMarketPresetFeeEstimateFakeTxToken;
}) {
  if (!accountId || !networkId || !accountAddress) {
    return items.map(() => undefined);
  }

  if (!items.length) {
    return [];
  }

  try {
    const fakeUnsignedTx = await buildMarketPresetFeeEstimateFakeUnsignedTx({
      accountAddress,
      accountId,
      amount,
      networkId,
      token,
    });
    const estimateFeeParamsResult =
      await backgroundApiProxy.serviceGas.buildEstimateFeeParams({
        networkId,
        accountId,
        encodedTx: fakeUnsignedTx?.encodedTx,
      });
    const gasRes = await backgroundApiProxy.serviceGas.estimateFee({
      ...estimateFeeParamsResult,
      accountAddress,
      accountId,
      gasAccountEnabled: false,
      networkId,
      scenario: 'swap',
      transfersInfo: fakeUnsignedTx?.transfersInfo,
    });
    const fallbackNativeTokenPrice = buildNativeTokenPrice(nativeTokenPrice);
    const gasCommon = {
      ...gasRes.common,
      nativeTokenPrice:
        new BigNumber(gasRes.common.nativeTokenPrice ?? 0).gt(0) ||
        !fallbackNativeTokenPrice
          ? gasRes.common.nativeTokenPrice
          : fallbackNativeTokenPrice,
    };

    return items.map((item) => {
      const baseGasInfo = normalizeMarketPresetGasLimitForDisplay({
        gasInfo: buildGasInfo(gasRes, gasCommon, item.networkFeeLevel),
      });
      const estimateFeeParams =
        estimateFeeParamsResult.estimateFeeParams ??
        buildMarketPresetEstimateFeeParams(baseGasInfo);
      const gasInfo = applyCustomPriorityFeeToGasInfo({
        gasInfo: baseGasInfo,
        customPriorityFee: item.customPriorityFee,
        estimateFeeParams,
      });

      return buildGasFeeFiatValue([
        {
          gasInfo,
          estimateFeeParams,
          txSize: fakeUnsignedTx?.txSize ?? getMarketPresetFeeTxSize(gasInfo),
        },
      ]);
    });
  } catch {
    return items.map(() => undefined);
  }
}

export function buildMarketGasInfoFeeInfo(gasInfo: ISwapGasInfo): IFeeInfoUnit {
  if (!gasInfo.common) {
    throw new OneKeyError('gasInfo.common is required');
  }

  return {
    common: {
      baseFee: gasInfo.common.baseFee,
      feeDecimals: gasInfo.common.feeDecimals,
      feeSymbol: gasInfo.common.feeSymbol,
      nativeDecimals: gasInfo.common.nativeDecimals,
      nativeSymbol: gasInfo.common.nativeSymbol,
      nativeTokenPrice: gasInfo.common.nativeTokenPrice,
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
  };
}

export async function prepareMarketDirectUnsignedTx({
  accountId,
  networkId,
  buildUnsignedParams,
  approveUnsignedTxArr,
}: Pick<
  IEstimateMarketDirectGasInfosParams,
  'accountId' | 'networkId' | 'buildUnsignedParams' | 'approveUnsignedTxArr'
>) {
  if (!accountId || !networkId) {
    throw new OneKeyError('account error');
  }

  const buildUnsignedParamsCheckNonce = { ...buildUnsignedParams };
  if (approveUnsignedTxArr?.length) {
    buildUnsignedParamsCheckNonce.prevNonce =
      approveUnsignedTxArr[approveUnsignedTxArr.length - 1].nonce;
  }

  return backgroundApiProxy.serviceSend.prepareSendConfirmUnsignedTx({
    ...buildUnsignedParamsCheckNonce,
    isInternalSwap: true,
  });
}

export async function estimateMarketDirectGasInfos({
  accountAddress,
  accountId,
  networkId,
  buildUnsignedParams,
  approveUnsignedTxArr,
  networkFeeLevel,
  customPriorityFee,
  quoteResult,
  gasAccountAnalytics,
  preparedUnsignedTx,
  reviewPreparation,
}: IEstimateMarketDirectGasInfosParams): Promise<{
  gasInfos: IMarketGasInfoEntry[];
  gasFeeFiatValue?: string;
  preparedUnsignedTx: IUnsignedTxPro;
  gasAccountAnalyticsContext?: IGasAccountAnalyticsContext;
  gasAccountAnalyticsNativeBalance?: string;
}> {
  if (!accountId || !networkId || !accountAddress) {
    throw new OneKeyError('account error');
  }

  const unsignedTx =
    preparedUnsignedTx ??
    (await measureSwapReviewStage(reviewPreparation, 'prepareTx', () =>
      prepareMarketDirectUnsignedTx({
        accountId,
        networkId,
        buildUnsignedParams,
        approveUnsignedTxArr,
      }),
    ));

  const gasInfos = await resolveMarketGasInfos({
    analyticsSwapInfo: buildUnsignedParams.swapInfo,
    reviewPreparation,
    accountAddress,
    accountId,
    networkId,
    unsignedTx,
    approveUnsignedTxArr,
    networkFeeLevel,
    customPriorityFee,
    quoteResult,
  });

  let gasAccountAnalyticsContext: IGasAccountAnalyticsContext | undefined;
  let gasAccountAnalyticsNativeBalance: string | undefined;
  const swapGasInfo = findGasInfo(gasInfos, unsignedTx.encodedTx);
  if (gasAccountAnalytics && swapGasInfo && unsignedTx.swapInfo) {
    const nativeToken = buildNativeTokenFromGasInfo({
      gasInfo: swapGasInfo.gasInfo,
      networkId,
      fromToken: unsignedTx.swapInfo.sender.token,
    });
    const latestNativeBalance = nativeToken
      ? await measureSwapReviewStage(reviewPreparation, 'balanceCheck', () =>
          checkSwapLatestBalanceSufficient({
            token: nativeToken,
            amount: '0',
            accountAddress,
            accountId,
          }),
        )
      : undefined;
    gasAccountAnalyticsNativeBalance = latestNativeBalance?.balance;
    gasAccountAnalyticsContext = buildDirectSwapGasAccountAnalyticsContext({
      entryPoint: 'marketSwapDirect',
      networkId,
      unsignedTx,
      gasInfo: swapGasInfo.gasInfo,
      estimateFeeParams: swapGasInfo.estimateFeeParams,
      nativeBalance: gasAccountAnalyticsNativeBalance,
      useGasAccountByDefault: gasAccountAnalytics.useGasAccountByDefault,
      fiatCurrency: gasAccountAnalytics.fiatCurrency,
    });
  }

  return {
    gasInfos,
    gasFeeFiatValue: buildGasFeeFiatValue(gasInfos),
    preparedUnsignedTx: unsignedTx,
    gasAccountAnalyticsContext,
    gasAccountAnalyticsNativeBalance,
  };
}

export async function estimateMarketApproveGasInfos({
  analyticsSwapInfo,
  reviewPreparation,
  accountAddress,
  accountId,
  networkId,
  approveUnsignedTxArr,
  networkFeeLevel,
  customPriorityFee,
}: IMarketEstimateAnalytics & {
  accountAddress: string;
  accountId: string;
  networkId: string;
  approveUnsignedTxArr: IUnsignedTxPro[];
  networkFeeLevel?: ESwapNetworkFeeLevel;
  customPriorityFee?: IMarketPresetPriorityFeeOverride;
}): Promise<{
  gasInfos: IMarketGasInfoEntry[];
  gasFeeFiatValue?: string;
}> {
  if (!accountId || !networkId || !accountAddress) {
    throw new OneKeyError('account error');
  }

  if (!approveUnsignedTxArr.length) {
    return {
      gasInfos: [],
      gasFeeFiatValue: undefined,
    };
  }

  const gasInfos = await resolveExactUnsignedTxGasInfos({
    analyticsSwapInfo,
    reviewPreparation,
    accountAddress,
    accountId,
    networkId,
    unsignedTxArr: approveUnsignedTxArr,
    networkFeeLevel,
    customPriorityFee,
  });

  return {
    gasInfos,
    gasFeeFiatValue: buildGasFeeFiatValue(gasInfos),
  };
}

async function updateUnsignedTxAndSendTx({
  shouldReportSendError,
  accountId,
  networkId,
  unsignedTxItem,
  gasInfo,
  estimateFeeParams,
  tronResourceRentalInfo: tronRentalOffer,
  useDefaultRpc,
  onBeforeGasAccountFallback,
  gasAccountAnalytics,
  onBeforeSignAndSend,
  validateFinalUnsignedTx,
  onBroadcast,
  preserveBroadcastTxIdOnError,
  rejectFeeInfoOverflow,
}: {
  shouldReportSendError?: IMarketDirectSendParams['shouldReportSendError'];
  accountId: string;
  networkId: string;
  unsignedTxItem: IUnsignedTxPro;
  gasInfo: ISwapGasInfo;
  estimateFeeParams?: IEstimateFeeParams;
  tronResourceRentalInfo?: ITronResourceRentalInfo;
  useDefaultRpc?: boolean;
  onBeforeGasAccountFallback?: () => Promise<void>;
  gasAccountAnalytics?: IMarketDirectSendParams['gasAccountAnalytics'];
  onBeforeSignAndSend?: IMarketDirectSendParams['onBeforeSignAndSend'];
  validateFinalUnsignedTx?: IMarketDirectSendParams['validateFinalUnsignedTx'];
  onBroadcast?: IMarketDirectSendParams['onBroadcast'];
  preserveBroadcastTxIdOnError?: boolean;
  rejectFeeInfoOverflow?: boolean;
}): Promise<ISendTxOnSuccessData> {
  const feeInfo = buildMarketGasInfoFeeInfo(gasInfo);
  const feePayment = resolveSendFeePayment({
    selectedPayer: buildDirectSwapGasAccountUiState({
      gasInfo,
      unsignedTx: unsignedTxItem,
    })?.selectedPayer,
    tronResourceRentalInfo: tronRentalOffer,
  });
  const { tronResourceRentalInfo } = feePayment;

  const updatedUnsignedTxItem =
    await backgroundApiProxy.serviceSend.updateUnsignedTx({
      networkId,
      accountId,
      unsignedTx: unsignedTxItem,
      feeInfo,
      tronResourceRentalInfo,
    });
  await validateFinalUnsignedTx?.(updatedUnsignedTxItem);

  const {
    totalNative,
    total,
    totalFiat,
    totalFiatForDisplay,
    totalNativeForDisplay,
  } = calculateFeeForSend({
    feeInfo,
    nativeTokenPrice: feeInfo.common.nativeTokenPrice ?? 0,
    estimateFeeParams,
  });

  const gasAccountAnalyticsContext = buildDirectSwapGasAccountAnalyticsContext({
    entryPoint: 'marketSwapDirect',
    networkId,
    unsignedTx: unsignedTxItem,
    gasInfo,
    estimateFeeParams,
    nativeBalance: gasAccountAnalytics?.nativeBalance,
    useGasAccountByDefault: gasAccountAnalytics?.useGasAccountByDefault,
    fiatCurrency: gasAccountAnalytics?.fiatCurrency,
  });
  await runDirectSwapGasAccountStep({
    context: gasAccountAnalyticsContext,
    failureStage: 'precheck',
    task: () =>
      backgroundApiProxy.serviceSend.precheckUnsignedTxs({
        networkId,
        accountId,
        unsignedTxs: [updatedUnsignedTxItem],
        precheckTiming: ESendPreCheckTimingEnum.Confirm,
      }),
  });
  await runDirectSwapGasAccountStep({
    context: gasAccountAnalyticsContext,
    failureStage: 'prepare',
    task: () =>
      backgroundApiProxy.serviceSignatureConfirm.preActionsBeforeSending({
        accountId,
        networkId,
        unsignedTxs: [updatedUnsignedTxItem],
        ...feePayment,
      }),
  });
  const feeVerification = await runDirectSwapGasAccountStep({
    context: gasAccountAnalyticsContext,
    failureStage: 'precheck',
    task: () =>
      backgroundApiProxy.serviceTransaction.verifyTransaction({
        networkId,
        accountId,
        verifyTxTasks: ['feeInfo'],
        skipVerifyError: rejectFeeInfoOverflow,
        verifyTxFeeInfoParams: {
          feeAmount: totalNative,
          feeTokenSymbol: feeInfo.common.nativeSymbol,
          doubleConfirm: !rejectFeeInfoOverflow,
        },
        encodedTx: updatedUnsignedTxItem.encodedTx,
      }),
  });
  if (
    rejectFeeInfoOverflow &&
    (!feeVerification?.txFeeInfoVerifyResult?.checked ||
      feeVerification.txFeeInfoVerifyResult.isFeeInfoOverflow)
  ) {
    throw new MarketDirectFeeOverflowError(
      feeVerification?.txFeeInfoVerifyResult?.checked &&
        feeVerification.txFeeInfoVerifyResult.isFeeInfoOverflow
        ? { key: ETranslations.fee_alert_dialog_description }
        : undefined,
    );
  }

  const gasAccountUiState = buildDirectSwapGasAccountUiState({
    gasInfo,
    unsignedTx: updatedUnsignedTxItem,
  });

  const sendTxParams = {
    networkId,
    accountId,
    unsignedTx: updatedUnsignedTxItem,
    signOnly: false as const,
    tronResourceRentalInfo,
    useDefaultRpc,
    // The direct pipeline never passes through the confirm page's fee
    // footer, so hand the resolved fee to the device stage card here.
    stageFeeInfo: {
      feeInfo,
      total,
      totalNative,
      totalFiat,
      totalNativeForDisplay,
      totalFiatForDisplay,
    },
  };
  const signedTx = await trackSwapReviewApi(
    'sendTx',
    updatedUnsignedTxItem.swapInfo,
    () =>
      sendDirectSwapWithGasAccountAnalytics({
        context: gasAccountAnalyticsContext,
        gasAccountUiState,
        send: async (uiState) => {
          await validateFinalUnsignedTx?.(updatedUnsignedTxItem);
          await onBeforeSignAndSend?.();
          return backgroundApiProxy.serviceSend.signAndSendTransaction({
            ...sendTxParams,
            preserveBroadcastTxIdOnError,
            gasAccountUiState: uiState,
          });
        },
        onGasAccountError: async (_error, entry) => {
          if (entry.strategy === EGasAccountErrorStrategy.Fallback) {
            await onBeforeGasAccountFallback?.();
          }
        },
      }),
    undefined,
    { shouldReportError: shouldReportSendError },
  );

  // Queue owners must retain the broadcast even if a subsequent history write fails.
  onBroadcast?.(signedTx);
  const decodedTx = await backgroundApiProxy.serviceSend.buildDecodedTx({
    networkId,
    accountId,
    unsignedTx: updatedUnsignedTxItem,
    // a replayed payload is recorded as it is on the wire
    signedTx,
    feeInfo: {
      feeInfo,
      total,
      totalNative,
      totalFiat,
      totalNativeForDisplay,
      totalFiatForDisplay,
    },
    saveToLocalHistory: true,
  });

  await backgroundApiProxy.serviceHistory.saveSendConfirmHistoryTxs({
    networkId,
    accountId,
    data: {
      signedTx,
      decodedTx,
      approveInfo: updatedUnsignedTxItem.approveInfo,
      feeInfo,
    },
  });

  const result = {
    signedTx,
    decodedTx,
    approveInfo: updatedUnsignedTxItem.approveInfo,
    feeInfo,
  };

  const vaultSettings =
    await backgroundApiProxy.serviceNetwork.getVaultSettings({
      networkId,
    });

  if (vaultSettings?.afterSendTxActionEnabled) {
    await backgroundApiProxy.serviceSignatureConfirm.afterSendTxAction({
      networkId,
      accountId,
      result: [result],
    });
  }

  return result;
}

export async function sendMarketDirectUnsignedTxs({
  analyticsSwapInfo,
  shouldReportSendError,
  accountAddress,
  accountId,
  networkId,
  buildUnsignedParams,
  approveUnsignedTxArr,
  gasInfos = [],
  networkFeeLevel,
  customPriorityFee,
  tronResourceRentalInfo,
  useDefaultRpc,
  validateFinalGasInfos,
  validateFinalUnsignedTx,
  quoteResult,
  gasAccountAnalytics,
  onBeforeSignAndSend,
  onBroadcast,
  preserveBroadcastTxIdOnError,
  rejectFeeInfoOverflow,
}: IMarketDirectSendParams): Promise<ISendTxOnSuccessData[]> {
  if (!accountId || !networkId || !accountAddress) {
    throw new OneKeyError('account error');
  }

  const buildUnsignedParamsCheckNonce = { ...buildUnsignedParams };
  if (approveUnsignedTxArr?.length) {
    buildUnsignedParamsCheckNonce.prevNonce =
      approveUnsignedTxArr[approveUnsignedTxArr.length - 1].nonce;
  }

  const unsignedTx =
    await backgroundApiProxy.serviceSend.prepareSendConfirmUnsignedTx({
      ...buildUnsignedParamsCheckNonce,
      isInternalSwap: true,
    });

  const results: ISendTxOnSuccessData[] = [];
  const unsignedTxArr = buildUnsignedTxArr({
    unsignedTx,
    approveUnsignedTxArr,
  });
  let gasInfosFinal = gasInfos;

  // For sponsored swaps, never reuse the preview gasInfos: re-run estimate-fee
  // right before sending so the broadcast uses a fresh, non-expired
  // gasAccountQuote.quoteId.
  const needFreshGasForSponsor = unsignedTxArr.some((tx) =>
    isSwapGasAccountCandidate({
      swapInfo: tx.swapInfo,
      quoteResult,
      hasApproveTx: !!approveUnsignedTxArr?.length,
    }),
  );

  if (
    needFreshGasForSponsor ||
    !unsignedTxArr.every((tx) => findGasInfo(gasInfosFinal, tx.encodedTx))
  ) {
    try {
      gasInfosFinal = await resolveMarketGasInfos({
        analyticsSwapInfo,
        accountAddress,
        accountId,
        networkId,
        unsignedTx,
        approveUnsignedTxArr,
        networkFeeLevel,
        customPriorityFee,
        quoteResult,
      });
    } catch (error) {
      // Nothing was signed or broadcast yet. Tag the failure so the caller's
      // catch does not read a result-unknown sponsor code (90200/90205/90219)
      // returned by estimate-fee as "the tx may already be submitted".
      throw markGasAccountRequestStage(error, EGasAccountRequestStage.Estimate);
    }
  }

  await validateFinalGasInfos?.(gasInfosFinal, unsignedTxArr);

  for (const [unsignedTxIndex, unsignedTxItem] of unsignedTxArr.entries()) {
    const gasInfoEntry = findGasInfo(gasInfosFinal, unsignedTxItem.encodedTx);
    const gasInfo = gasInfoEntry?.gasInfo;
    if (!gasInfo) {
      throw new OneKeyError('gas info not found');
    }
    const remainingGasInfos = unsignedTxArr
      .slice(unsignedTxIndex)
      .map((item) => findGasInfo(gasInfosFinal, item.encodedTx))
      .filter((item): item is IMarketGasInfoEntry => Boolean(item));

    results.push(
      await updateUnsignedTxAndSendTx({
        rejectFeeInfoOverflow,
        onBeforeSignAndSend,
        validateFinalUnsignedTx,
        onBroadcast,
        preserveBroadcastTxIdOnError,
        shouldReportSendError,
        accountId,
        networkId,
        unsignedTxItem,
        gasInfo,
        estimateFeeParams: gasInfoEntry.estimateFeeParams,
        tronResourceRentalInfo,
        useDefaultRpc,
        onBeforeGasAccountFallback: validateFinalGasInfos
          ? () =>
              validateFinalGasInfos(
                remainingGasInfos.map((item) =>
                  item === gasInfoEntry
                    ? {
                        ...item,
                        gasInfo: {
                          ...item.gasInfo,
                          payer: 'user',
                          gasAccountEligible: false,
                          gasAccountQuote: undefined,
                          megafuelEligible: undefined,
                        },
                      }
                    : item,
                ),
                unsignedTxArr.slice(unsignedTxIndex),
              )
          : undefined,
        gasAccountAnalytics,
      }),
    );
  }

  return results;
}
