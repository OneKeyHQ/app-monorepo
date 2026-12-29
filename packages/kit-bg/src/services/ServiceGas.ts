import BigNumber from 'bignumber.js';
import { isArray } from 'lodash';

import type { IEncodedTxCkb } from '@onekeyhq/core/src/chains/ckb/types';
import type { IEncodedTx, IUnsignedTxPro } from '@onekeyhq/core/src/types';
import {
  backgroundClass,
  backgroundMethod,
} from '@onekeyhq/shared/src/background/backgroundDecorators';
import {
  OneKeyLocalError,
  OneKeyServerApiError,
} from '@onekeyhq/shared/src/errors';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { assertNotRetiredMegafuelEstimate } from '@onekeyhq/shared/src/utils/feeUtils';
import { EServiceEndpointEnum } from '@onekeyhq/shared/types/endpoint';
import type { IApiClientResponse } from '@onekeyhq/shared/types/endpoint';
import type {
  IBatchEstimateFeeParams,
  IEstimateGasParams,
  IFeeInfoUnit,
  IServerBatchEstimateFeeResponse,
} from '@onekeyhq/shared/types/fee';
import type {
  ISubsidyHistory,
  ISubsidyHistoryParams,
  ISubsidyQueryOwner,
  ISubsidySummary,
} from '@onekeyhq/shared/types/subsidy';

import {
  devSettingsPersistAtom,
  getDevSettingsSwapGasAccountApproveSequenceEnabled,
} from '../states/jotai/atoms/devSettings';
import { settingsPersistAtom } from '../states/jotai/atoms/settings';
import { vaultFactory } from '../vaults/factory';
import { FIL_MIN_BASE_FEE } from '../vaults/impls/fil/utils';
import { isLocalWalletNetwork } from '../vaults/localWallet/isLocalWalletNetwork';
import { fetchLocalWalletNativeTokenPrice } from '../vaults/localWallet/nativeTokenPrice';
import { getVaultSettings } from '../vaults/settings';

import ServiceBase from './ServiceBase';

@backgroundClass()
class ServiceGas extends ServiceBase {
  constructor({ backgroundApi }: { backgroundApi: any }) {
    super({ backgroundApi });
  }

  _estimateFeeController: AbortController | null = null;

  @backgroundMethod()
  public async abortEstimateFee() {
    if (this._estimateFeeController) {
      this._estimateFeeController.abort();
      this._estimateFeeController = null;
    }
  }

  // Headers for the Gas Account estimate/send endpoints: the wallet-type
  // header plus the OneKey ID login token (OK-64746). The token lets the
  // Wallet BFF resolve the member identity for sponsorship; it is read per
  // request from the current session, so a logged-out user sends none and an
  // account switch picks up the new session on the next request. Only the
  // single request is authenticated — never the shared Wallet client.
  async getGasAccountRequestHeaders(params: {
    accountId: string;
  }): Promise<Record<string, string>> {
    const { accountId } = params;
    return {
      ...(await this.backgroundApi.serviceAccountProfile._getWalletTypeHeader({
        accountId,
      })),
      ...(await this.getOneKeyIdAuthHeaders()),
    };
  }

  // Subsidy record queries of the signed-in OneKey ID. Prime resolves the
  // member from the login token and the registered instance id; the App never
  // sends a member identifier. Prime rejects unknown, empty or repeated query
  // keys, so only parameters that carry a value are sent.
  //
  // `onekeyUserId` is the member the caller is about to show the result for.
  // The request is then pinned to that member's session: it is not sent as
  // anyone else, and a session that changed while it was in flight fails the
  // query, so one member's records are never returned under another's name.
  private async requestSubsidyQuery<T>({
    query: queryName,
    url,
    params,
    onekeyUserId,
  }: {
    query: 'history' | 'summary';
    url: string;
    params?: Record<string, string | number | undefined>;
    onekeyUserId?: string;
  }): Promise<T> {
    const query: Record<string, string | number> = {};
    Object.entries(params ?? {}).forEach(([key, value]) => {
      if (value !== undefined && value !== '') {
        query[key] = value;
      }
    });
    try {
      const client = await this.getOneKeyIdClient(EServiceEndpointEnum.Prime);
      if (!onekeyUserId) {
        const resp = await client.get<IApiClientResponse<T>>(url, {
          params: query,
        });
        return resp.data.data;
      }
      const createStateChangedError = () =>
        new OneKeyLocalError({
          message: 'OneKey ID changed while loading subsidy records',
          autoToast: false,
        });
      const { snapshot, requestConfig } =
        await this.backgroundApi.servicePrime.captureOneKeyIdAuthRequestConfig({
          expectedOneKeyUserId: onekeyUserId,
          createStateChangedError,
        });
      const resp = await client.get<IApiClientResponse<T>>(url, {
        ...requestConfig,
        params: query,
      });
      await this.backgroundApi.servicePrime.assertOneKeyIdAuthSnapshotUnchanged(
        { snapshot, createStateChangedError },
      );
      return resp.data.data;
    } catch (error) {
      // The subsidy center shows its own retry state for a failed query, so
      // the server error must not raise the global toast as well. Session
      // errors are converted by the OneKey ID client and keep their handling.
      const isServerError = error instanceof OneKeyServerApiError;
      if (isServerError) {
        error.autoToast = false;
      }
      // With the toast gone this line is the only trace of the failure. The
      // scene keeps the error's class, code and redacted message, and the
      // names of the parameters, never their values (a cursor is opaque
      // server state) or the member id.
      defaultLogger.reward.subsidy.queryRequestFailed({
        query: queryName,
        isPinnedToMember: Boolean(onekeyUserId),
        paramKeys: Object.keys(query),
        isToastSilenced:
          isServerError ||
          (error instanceof OneKeyLocalError && error.autoToast === false),
        error,
      });
      throw error;
    }
  }

  // Last 90 days, newest first. `complete: false` means a source failed and
  // the list is partial, not empty.
  @backgroundMethod()
  async fetchSubsidyHistory({
    onekeyUserId,
    ...params
  }: ISubsidyHistoryParams &
    ISubsidyQueryOwner = {}): Promise<ISubsidyHistory> {
    if (params.page !== undefined && params.cursor) {
      // The server rejects the pair with a generic 90001; fail here with a
      // message that names the mistake.
      throw new OneKeyLocalError({
        message: 'Subsidy history takes either page or cursor, not both',
        autoToast: false,
      });
    }
    return this.requestSubsidyQuery<ISubsidyHistory>({
      query: 'history',
      url: '/prime/v1/subsidy/history',
      params,
      onekeyUserId,
    });
  }

  // All-time totals; fails as a whole when any source is unavailable.
  @backgroundMethod()
  async fetchSubsidySummary({
    onekeyUserId,
  }: ISubsidyQueryOwner = {}): Promise<ISubsidySummary> {
    return this.requestSubsidyQuery<ISubsidySummary>({
      query: 'summary',
      url: '/prime/v1/subsidy/summary',
      onekeyUserId,
    });
  }

  // Gas Account part of a batch estimate (OK-68612). The backend evaluates a
  // sequence for sponsorship only when all four fields arrive together, so
  // they are sent as a set or not at all: any other caller keeps today's
  // request body. Honors the same global opt-out as `estimateFee`.
  private async buildGasAccountBatchRequest({
    encodedTxs,
    accountAddress,
    gasAccountEnabled,
    lockedUserNonce,
    scenario,
  }: IBatchEstimateFeeParams) {
    if (
      gasAccountEnabled !== true ||
      !accountAddress ||
      !scenario ||
      typeof lockedUserNonce !== 'number' ||
      !Number.isSafeInteger(lockedUserNonce)
    ) {
      return undefined;
    }
    const [{ useGasAccountByDefault }, devSettings] = await Promise.all([
      settingsPersistAtom.get(),
      devSettingsPersistAtom.get(),
    ]);
    if (
      useGasAccountByDefault === false ||
      !getDevSettingsSwapGasAccountApproveSequenceEnabled(devSettings)
    ) {
      return undefined;
    }
    return {
      fields: { accountAddress, gasAccountEnabled, lockedUserNonce, scenario },
      // The backend checks each leg's nonce as a JSON integer
      // (lockedUserNonce + i), while an EVM encodedTx may carry a hex string.
      encodedTxList: encodedTxs.map((encodedTx) => {
        if (
          typeof encodedTx !== 'object' ||
          encodedTx === null ||
          Array.isArray(encodedTx)
        ) {
          return encodedTx;
        }
        const { nonce } = encodedTx as { nonce?: number | string };
        const nonceBN = new BigNumber(nonce ?? NaN);
        return typeof nonce === 'string' && nonceBN.isInteger()
          ? { ...encodedTx, nonce: nonceBN.toNumber() }
          : encodedTx;
      }),
    };
  }

  @backgroundMethod()
  async batchEstimateFee(params: IBatchEstimateFeeParams) {
    const settings = await getVaultSettings({ networkId: params.networkId });
    if (settings.supportBatchEstimateFee?.[params.networkId] === 'local') {
      const accountAddress =
        await this.backgroundApi.serviceAccount.getAccountAddressForApi({
          accountId: params.accountId,
          networkId: params.networkId,
        });
      const fees = await Promise.all(
        params.encodedTxs.map((encodedTx) =>
          this.estimateFee({
            accountId: params.accountId,
            networkId: params.networkId,
            accountAddress,
            encodedTx,
          }),
        ),
      );
      if (!fees.length)
        throw new OneKeyLocalError('No transactions to estimate');
      const txFees: IServerBatchEstimateFeeResponse['data']['result'] =
        fees.map((fee) => ({
          ...fee,
          gas: fee.gas ?? [],
          gasEIP1559: fee.gasEIP1559 ?? [],
        }));
      return { common: fees[0].common, txFees, feeTron: undefined };
    }
    if (settings.localWallet) {
      throw new OneKeyLocalError(
        'Privacy transaction fees must be estimated locally',
      );
    }
    const controller = new AbortController();
    this._estimateFeeController = controller;

    const { accountId, networkId, encodedTxs } = params;
    const client = await this.getClient(EServiceEndpointEnum.Wallet);
    const headers = await this.getGasAccountRequestHeaders({ accountId });
    const gasAccountRequest = await this.buildGasAccountBatchRequest(params);

    const resp = await client.post<IServerBatchEstimateFeeResponse>(
      '/wallet/v1/account/estimate-fee-batch',
      {
        networkId,
        encodedTxList: gasAccountRequest?.encodedTxList ?? encodedTxs,
        ...gasAccountRequest?.fields,
      },
      {
        signal: controller.signal,
        headers,
      },
    );

    this._estimateFeeController = null;

    const feeInfo = resp.data.data;
    feeInfo.result.forEach((txFee) => assertNotRetiredMegafuelEstimate(txFee));

    const batchFeeResult = {
      common: {
        baseFee: feeInfo.baseFee,
        feeDecimals: feeInfo.feeDecimals,
        feeSymbol: feeInfo.feeSymbol,
        nativeDecimals: feeInfo.nativeDecimals,
        nativeSymbol: feeInfo.nativeSymbol,
        nativeTokenPrice: feeInfo.nativeTokenPrice?.price,
      },
      txFees: feeInfo.result,
      // TRON: the summary of the whole batch (shared resources, one rental
      // quote); each tx's own share is on its entry of `txFees`.
      feeTron: feeInfo.feeTron,
    };

    return batchFeeResult;
  }

  // What a batch of txs takes from the resources its account shares among
  // them, and the one rental that pays for all of them (TRON). Nothing on a
  // network without such resources.
  @backgroundMethod()
  async estimateBatchResourceFee({
    accountId,
    networkId,
    unsignedTxs,
  }: {
    accountId: string;
    networkId: string;
    unsignedTxs: IUnsignedTxPro[];
  }) {
    const vault = await vaultFactory.getVault({ networkId, accountId });
    return vault.estimateBatchResourceFee({ unsignedTxs });
  }

  @backgroundMethod()
  async estimateFee(params: IEstimateGasParams) {
    const { transfersInfo, ...rest } = params;
    const controller = new AbortController();
    this._estimateFeeController = controller;

    // Global Gas Account opt-out driven by user setting (Settings → Wallet →
    // "Use Gas Account by default"). When the user turns it off, force every
    // fee estimation across the app (Send / Swap / Perps / Earn / dApp ...)
    // to opt out of sponsored gas. Backend then returns no quote and
    // downstream code naturally falls back to user-paid.
    const { useGasAccountByDefault, currencyInfo } =
      await settingsPersistAtom.get();
    if (useGasAccountByDefault === false) {
      rest.gasAccountEnabled = false;
    }

    const vault = await vaultFactory.getVault({
      networkId: params.networkId,
      accountId: params.accountId,
    });
    const resp = await vault.estimateFee(rest);

    this._estimateFeeController = null;

    const feeInfo = resp.data.data;
    // Fail closed at the response boundary: nothing downstream (review pages,
    // Swap / Market direct send, the signer) may see a retired sponsored
    // estimate whose gas price was zeroed by the server.
    assertNotRetiredMegafuelEstimate(feeInfo);
    let nativeTokenPrice = feeInfo.nativeTokenPrice?.price;
    if (
      nativeTokenPrice === undefined &&
      (await isLocalWalletNetwork({ networkId: params.networkId }))
    ) {
      nativeTokenPrice = await fetchLocalWalletNativeTokenPrice({
        backgroundApi: this.backgroundApi,
        networkId: params.networkId,
        requestCurrency: currencyInfo?.id ?? 'usd',
      });
    }

    const feeResult = {
      common: {
        baseFee: feeInfo.baseFee,
        feeDecimals: feeInfo.feeDecimals,
        feeSymbol: feeInfo.feeSymbol,
        nativeDecimals: feeInfo.nativeDecimals,
        nativeSymbol: feeInfo.nativeSymbol,
        nativeTokenPrice,
      },
      gas: feeInfo.gas,
      gasEIP1559: feeInfo.gasEIP1559,
      feeUTXO: feeInfo.feeUTXO,
      feeTron: feeInfo.feeTron,
      feeSol: feeInfo.computeUnitPrice
        ? [
            {
              computeUnitPrice: feeInfo.computeUnitPrice,
            },
          ]
        : undefined,
      feeCkb: feeInfo.feeCkb
        ? feeInfo.feeCkb.map((item) => ({
            ...item,
            feeRate: (params.encodedTx as IEncodedTxCkb).feeInfo.feeRate,
          }))
        : undefined,
      feeAlgo: (isArray(feeInfo.feeAlgo)
        ? feeInfo.feeAlgo
        : [feeInfo.feeAlgo]
      ).filter((item) => !!item),
      feeDot: feeInfo.feeData
        ?.map((item) => {
          if (!item.extraTip || feeInfo.feeDecimals === undefined) {
            return undefined;
          }
          return {
            extraTipInDot: new BigNumber(item.extraTip)
              .shiftedBy(-feeInfo.feeDecimals)
              .toFixed(),
          };
        })
        .filter((item) => !!item),
      feeBudget: feeInfo.feeBudget?.map((item) => {
        if (!item.gasPrice) {
          throw new OneKeyLocalError('gasPrice is undefined');
        }
        return {
          ...item,
          computationCostBase: item.computationCost
            ? new BigNumber(item.computationCost)
                .dividedBy(
                  new BigNumber(item.gasPrice).shiftedBy(feeInfo.feeDecimals),
                )
                .toFixed()
            : '0',
        };
      }),
      feeNeoN3: feeInfo.feeNeoN3,
      feeStarknet: feeInfo.feeStarknet,
      payer: feeInfo.payer,
      gasAccountEligible: feeInfo.gasAccountEligible,
      gasAccountQuote: feeInfo.gasAccountQuote,
      gasAccountScenarioReason: feeInfo.gasAccountScenarioReason,
      gasAccountSkipReason: feeInfo.gasAccountSkipReason,
    };

    // Since FIL's fee structure is similar to EIP1559, map FIL fees to EIP1559 format to reuse related logic
    if (feeInfo.gasFil && !feeInfo.gasEIP1559) {
      feeResult.common.feeSymbol = feeResult.common.nativeSymbol;
      feeResult.common.feeDecimals = feeResult.common.nativeDecimals;

      feeResult.gasEIP1559 = feeInfo.gasFil.map((item) => ({
        baseFeePerGas: new BigNumber(FIL_MIN_BASE_FEE)
          .shiftedBy(-feeResult.common.feeDecimals)
          .toFixed(),
        maxFeePerGas: new BigNumber(item.gasFeeCap)
          .shiftedBy(-feeResult.common.feeDecimals)
          .toFixed(),
        maxPriorityFeePerGas: new BigNumber(item.gasPremium)
          .shiftedBy(-feeResult.common.feeDecimals)
          .toFixed(),
        gasLimit: item.gasLimit,
        gasLimitForDisplay: item.gasLimit,
      }));
    }

    if (transfersInfo && transfersInfo.length === 1 && feeInfo.feeAlgo) {
      feeResult.feeAlgo = feeResult.feeAlgo.map((item) => {
        return {
          ...item,
          baseFee: item.minFee,
        };
      });
    }

    return feeResult;
  }

  @backgroundMethod()
  async buildEstimateFeeParams(params: {
    networkId: string;
    accountId: string;
    encodedTx: IEncodedTx | undefined;
  }) {
    const { networkId, accountId, encodedTx } = params;
    const vault = await vaultFactory.getVault({ networkId, accountId });
    return vault.buildEstimateFeeParams({ encodedTx });
  }

  @backgroundMethod()
  async getFeePresetIndex({ networkId }: { networkId: string }) {
    return this.backgroundApi.simpleDb.feeInfo.getPresetIndex({
      networkId,
    });
  }

  @backgroundMethod()
  async updateFeePresetIndex({
    networkId,
    presetIndex,
  }: {
    networkId: string;
    presetIndex: number;
  }) {
    return this.backgroundApi.simpleDb.feeInfo.updatePresetIndex({
      networkId,
      presetIndex,
    });
  }

  @backgroundMethod()
  async preCheckDappTxFeeInfo(params: {
    accountId: string;
    networkId: string;
    encodedTx: IEncodedTx;
  }) {
    const { networkId, accountId, encodedTx } = params;
    const vault = await vaultFactory.getVault({ networkId, accountId });
    const network = await vault.getNetwork();
    const encodedTxWithFee = await vault.attachFeeInfoToDAppEncodedTx({
      encodedTx,
      feeInfo: {
        common: {
          feeDecimals: network.feeMeta.decimals,
          feeSymbol: network.feeMeta.symbol,
          nativeDecimals: network.decimals,
          nativeSymbol: network.symbol,
        },
      },
    });

    return encodedTxWithFee;
  }

  @backgroundMethod()
  async getCustomFeeInfo({ networkId }: { networkId: string }) {
    return this.backgroundApi.simpleDb.feeInfo.getCustomFeeInfo({
      networkId,
    });
  }

  @backgroundMethod()
  async updateCustomFeeInfo({
    networkId,
    enabled,
    customFeeInfo,
  }: {
    networkId: string;
    enabled: boolean;
    customFeeInfo?: Omit<IFeeInfoUnit, 'common'>;
  }) {
    return this.backgroundApi.simpleDb.feeInfo.updateCustomFeeInfo({
      networkId,
      customFeeInfo,
      enabled,
    });
  }
}

export default ServiceGas;
