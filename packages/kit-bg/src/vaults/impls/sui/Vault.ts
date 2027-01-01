/* eslint-disable @typescript-eslint/no-unused-vars */
import { Transaction } from '@mysten/sui/transactions';
import {
  SUI_TYPE_ARG,
  fromBase64,
  isValidSuiAddress,
  normalizeSuiAddress,
} from '@mysten/sui/utils';
import BigNumber from 'bignumber.js';
import { isEmpty } from 'lodash';

import type { IEncodedTxSui } from '@onekeyhq/core/src/chains/sui/types';
import coreChainApi from '@onekeyhq/core/src/instance/coreChainApi';
import type {
  IEncodedTx,
  ISignedTxPro,
  IUnsignedTxPro,
} from '@onekeyhq/core/src/types';
import { appApiClient } from '@onekeyhq/shared/src/appApiClient/appApiClient';
import { presetNetworksMap } from '@onekeyhq/shared/src/config/presetNetworks';
import {
  OneKeyError,
  OneKeyInternalError,
  OneKeyLocalError,
} from '@onekeyhq/shared/src/errors';
import { memoizee } from '@onekeyhq/shared/src/utils/cacheUtils';
import hexUtils from '@onekeyhq/shared/src/utils/hexUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import type {
  IAddressValidation,
  IGeneralInputValidation,
  INetworkAccountAddressDetail,
  IPrivateKeyValidation,
  IXprvtValidation,
  IXpubValidation,
} from '@onekeyhq/shared/types/address';
import type {
  IMeasureRpcStatusParams,
  IMeasureRpcStatusResult,
} from '@onekeyhq/shared/types/customRpc';
import { EServiceEndpointEnum } from '@onekeyhq/shared/types/endpoint';
import type {
  IEstimateGasParams,
  IServerEstimateFeeResponse,
} from '@onekeyhq/shared/types/fee';
import type {
  ISuiTransactionBlockResponse,
  ISuiTransactionBlockResponseOptions,
} from '@onekeyhq/shared/types/ProviderApis/ProviderApiSui.type';
import type {
  IInternalDappTxParams,
  IStakeTxSui,
} from '@onekeyhq/shared/types/staking';
import { IStakeTx } from '@onekeyhq/shared/types/staking';
import {
  EDecodedTxActionType,
  EDecodedTxStatus,
  type IDecodedTx,
  type IDecodedTxAction,
  type IDecodedTxTransferInfo,
} from '@onekeyhq/shared/types/tx';

import { getEndpointInfo } from '../../../endpoints';
import {
  MigrationInterrupted,
  checkMigrationSend,
} from '../../../services/ServiceKeylessMigration/migrationSendGuard';
import { VaultBase } from '../../base/VaultBase';

import { KeyringExternal } from './KeyringExternal';
import { KeyringHardware } from './KeyringHardware';
import { KeyringHd } from './KeyringHd';
import { KeyringImported } from './KeyringImported';
import { KeyringWatching } from './KeyringWatching';
import {
  type IOneKeySuiClient,
  createOneKeySuiProxyClient,
  createSuiGrpcCustomRpcClient,
} from './sdkSui/ClientSui';
import transactionUtils, { ESuiTransactionType } from './sdkSui/transactions';
import {
  getProposalBytes,
  normalizeSuiCoinType,
  waitPendingTransaction,
} from './sdkSui/utils';

import type { IDBWalletType } from '../../../dbs/local/types';
import type { IMigrationBroadcastContext } from '../../../services/ServiceSend';
import type { KeyringBase } from '../../base/KeyringBase';
import type {
  IBroadcastTransactionByCustomRpcParams,
  IBroadcastTransactionParams,
  IBuildAccountAddressDetailParams,
  IBuildDecodedTxParams,
  IBuildEncodedTxParams,
  IBuildOkxSwapEncodedTxParams,
  IBuildUnsignedTxParams,
  IGetPrivateKeyFromImportedParams,
  IGetPrivateKeyFromImportedResult,
  IUpdateUnsignedTxParams,
  IValidateGeneralInputParams,
} from '../../types';
import type { SuiClientTypes } from '@mysten/sui/client';

type ISuiKnownClientNetwork = 'mainnet' | 'testnet' | 'devnet' | 'localnet';

const SUI_KNOWN_CLIENT_NETWORKS = new Set<ISuiKnownClientNetwork>([
  'mainnet',
  'testnet',
  'devnet',
  'localnet',
]);

const SUI_KNOWN_GENESIS_CHAIN_IDS: Partial<
  Record<SuiClientTypes.Network, string>
> = {
  mainnet: '4btiuiMPvEENsttpZC7CZ53DruC3MAgfznDbASZ7DR6S',
  testnet: '69WiPg3DAQiwdxfncX6wYQ2siKwAe6L9BZthQea3JNMD',
};

function isSuiKnownClientNetwork(
  network: string,
): network is ISuiKnownClientNetwork {
  return SUI_KNOWN_CLIENT_NETWORKS.has(network as ISuiKnownClientNetwork);
}

function isValidCustomRpcServiceInfo(
  expectedNetwork: SuiClientTypes.Network,
  response: { chain?: string; chainId?: string },
): boolean {
  const expected = expectedNetwork.toLowerCase();
  const reportedChain = response.chain?.trim().toLowerCase();
  const reportedChainId = response.chainId?.trim();
  const expectedChainId = SUI_KNOWN_GENESIS_CHAIN_IDS[expectedNetwork];

  if (expectedChainId) {
    if (reportedChain && reportedChain !== expected) {
      return false;
    }
    if (reportedChainId && reportedChainId !== expectedChainId) {
      return false;
    }
    // Fail closed when neither chain name nor genesis chainId confirms the network.
    return reportedChain === expected || reportedChainId === expectedChainId;
  }

  // Official Sui devnet or local nodes report chain: 'unknown'; reject mainnet/testnet nodes.
  if (
    reportedChain &&
    reportedChain !== expected &&
    reportedChain !== 'unknown'
  ) {
    return false;
  }
  if (
    reportedChainId &&
    Object.values(SUI_KNOWN_GENESIS_CHAIN_IDS).includes(reportedChainId)
  ) {
    return false;
  }
  return Boolean(reportedChain || reportedChainId);
}

function getTransferActionAddress(addresses: string[]) {
  const uniqueAddresses = Array.from(new Set(addresses.filter(Boolean)));
  return uniqueAddresses.length === 1 ? uniqueAddresses[0] : '';
}

export default class Vault extends VaultBase {
  override coreApi = coreChainApi.sui.hd;

  override keyringMap: Record<IDBWalletType, typeof KeyringBase | undefined> = {
    hd: KeyringHd,
    qr: undefined,
    hw: KeyringHardware,
    imported: KeyringImported,
    watching: KeyringWatching,
    external: KeyringExternal,
  };

  getClientCache = memoizee(
    async (endpointInfo: Awaited<ReturnType<typeof getEndpointInfo>>) =>
      this.getSuiClient(endpointInfo),
    {
      promise: true,
      max: 2,
      maxAge: timerUtils.getTimeDurationMs({ minute: 3 }),
      normalizer: ([endpointInfo]) =>
        `${this.networkId}-${endpointInfo.endpoint}`,
    },
  );

  async getClient() {
    const endpointInfo = await getEndpointInfo({
      name: EServiceEndpointEnum.Wallet,
    });
    return this.getClientCache(endpointInfo);
  }

  async getSuiClientNetwork(): Promise<SuiClientTypes.Network> {
    const chainId = await this.getNetworkChainId();
    if (chainId && isSuiKnownClientNetwork(chainId)) {
      return chainId;
    }
    const network = await this.getNetwork();
    return network.isTestnet ? 'testnet' : 'mainnet';
  }

  async getSuiClient(
    endpointInfo?: Awaited<ReturnType<typeof getEndpointInfo>>,
  ): Promise<IOneKeySuiClient> {
    const resolvedEndpointInfo =
      endpointInfo ??
      (await getEndpointInfo({
        name: EServiceEndpointEnum.Wallet,
      }));
    const axiosClient =
      await appApiClient.getRawDataClient(resolvedEndpointInfo);
    return createOneKeySuiProxyClient({
      network: await this.getSuiClientNetwork(),
      walletOrigin: resolvedEndpointInfo.endpoint,
      networkId: this.networkId,
      axiosClient,
    });
  }

  async getCustomRpcClient(rpcUrl: string) {
    return createSuiGrpcCustomRpcClient({
      network: await this.getSuiClientNetwork(),
      rpcUrl,
    });
  }

  override buildAccountAddressDetail(
    params: IBuildAccountAddressDetailParams,
  ): Promise<INetworkAccountAddressDetail> {
    const { account, networkId } = params;
    const { address } = account;
    return Promise.resolve({
      networkId,
      normalizedAddress: address,
      displayAddress: address,
      address,
      baseAddress: address,
      isValid: true,
      allowEmptyAddress: false,
    });
  }

  override async buildEncodedTx(
    params: IBuildEncodedTxParams,
  ): Promise<IEncodedTxSui> {
    const { transfersInfo } = params;
    if (!transfersInfo || isEmpty(transfersInfo)) {
      throw new OneKeyInternalError('transfersInfo is required');
    }
    if (transfersInfo.length > 1) {
      throw new OneKeyInternalError('Batch transfer is not supported');
    }
    const transferInfo = transfersInfo[0];
    if (!transferInfo.to) {
      throw new OneKeyLocalError(
        'buildEncodedTx ERROR: transferInfo.to is missing',
      );
    }
    const { to, amount, tokenInfo } = transferInfo;
    const account = await this.getAccount();
    const recipient = hexUtils.addHexPrefix(to);
    const sender = hexUtils.addHexPrefix(account.address);
    if (
      !tokenInfo ||
      typeof tokenInfo.decimals !== 'number' ||
      tokenInfo.decimals < 0
    ) {
      throw new OneKeyInternalError('Token decimals is required');
    }

    const amountValue = new BigNumber(amount)
      .shiftedBy(tokenInfo.decimals)
      .toFixed(0, BigNumber.ROUND_FLOOR);
    const client = await this.getClient();
    const transaction = await transactionUtils.createTokenTransaction({
      client,
      sender,
      recipient,
      amount: amountValue,
      coinType: tokenInfo.address,
    });

    return {
      // resolve coinWithBalance intents locally so rawTx only contains
      // standard commands for downstream consumers (fee estimation, signing)
      rawTx: await transaction.toJSON({ client }),
      sender: account.address,
    };
  }

  private async buildSimulatedTransferPreview(
    tx: Transaction,
    encodedTx: IEncodedTxSui,
  ): Promise<Pick<IDecodedTx, 'actions' | 'nativeAmount'>> {
    let preview;
    try {
      preview = await transactionUtils.simulateTransfers(
        await this.getClient(),
        tx,
        encodedTx.fixedProposal ? encodedTx.rawTx : undefined,
      );
    } catch {
      return { actions: [] };
    }

    const { selfTransferMist } = preview;
    const transfers = (
      await Promise.all(
        preview.transfers.map(
          async (transfer): Promise<IDecodedTxTransferInfo | null> => {
            const token =
              encodedTx.fixedProposal && transfer.tokenAddress === SUI_TYPE_ARG
                ? {
                    ...presetNetworksMap.sui,
                    address: SUI_TYPE_ARG,
                    isNative: true,
                  }
                : await this.backgroundApi.serviceToken.getToken({
                    networkId: this.networkId,
                    accountId: this.accountId,
                    tokenIdOnNetwork: transfer.tokenAddress,
                  });
            if (
              token?.decimals === undefined ||
              token.decimals === null ||
              Number.isNaN(token.decimals)
            ) {
              return null;
            }
            return {
              from: transfer.from,
              to: transfer.to,
              amount: new BigNumber(transfer.amount)
                .shiftedBy(-token.decimals)
                .toFixed(),
              icon: token.logoURI ?? '',
              symbol: token.symbol ?? '',
              name: token.name ?? '',
              tokenIdOnNetwork: token.address ?? '',
              ...(token.isNative !== undefined && { isNative: token.isNative }),
              ...(selfTransferMist !== undefined && {
                selfTransferDisplayAmount: new BigNumber(selfTransferMist)
                  .shiftedBy(-token.decimals)
                  .toFixed(),
              }),
            };
          },
        ),
      )
    ).filter(
      (transfer): transfer is IDecodedTxTransferInfo => transfer !== null,
    );
    if (!transfers.length) return { actions: [] };

    const action = await this.buildTxTransferAssetAction({
      from: getTransferActionAddress(transfers.map((t) => t.from)),
      to: getTransferActionAddress(transfers.map((t) => t.to)),
      transfers,
      ...(preview.sender && { directionAccountAddress: preview.sender }),
    });
    if (
      !preview.complete ||
      (encodedTx.fixedProposal && transfers.length !== preview.transfers.length)
    ) {
      // An incomplete local display still contributes principal to the existing balance check.
      return { actions: [], nativeAmount: action.assetTransfer?.nativeAmount };
    }
    return { actions: [action] };
  }

  override async buildDecodedTx(
    params: IBuildDecodedTxParams,
  ): Promise<IDecodedTx> {
    const { unsignedTx } = params;
    const encodedTx = unsignedTx?.encodedTx as IEncodedTxSui;
    const { swapInfo } = unsignedTx;

    const tx = Transaction.from(encodedTx.rawTx);
    tx.setSender(tx.getData().sender ?? (await this.getAccountAddress()));

    const transactionType = transactionUtils.analyzeTransactionType(tx);

    const network = await this.getNetwork();
    const account = await this.getAccount();
    const actionFromAddress = encodedTx.fixedProposal
      ? (tx.getData().sender ?? account.address)
      : account.address;
    let actions: IDecodedTxAction[] = [];
    let fallbackNativeAmount: string | undefined;

    if (transactionType === ESuiTransactionType.TokenTransfer) {
      if (!encodedTx.fixedProposal && unsignedTx.transfersInfo?.[0]) {
        const { from, to, amount, tokenInfo } = unsignedTx.transfersInfo[0];
        const token = await this.backgroundApi.serviceToken.getToken({
          networkId: this.networkId,
          accountId: this.accountId,
          tokenIdOnNetwork: tokenInfo?.address ?? '',
        });
        const action = await this.buildTxTransferAssetAction({
          from,
          to,
          transfers: [
            {
              from,
              to,
              amount,
              icon: token?.logoURI ?? '',
              symbol: token?.symbol ?? '',
              name: token?.name ?? '',
              tokenIdOnNetwork: token?.address ?? '',
              isNative: token?.isNative,
            },
          ],
        });
        actions.push(action);
      } else {
        const preview = await this.buildSimulatedTransferPreview(tx, encodedTx);
        actions = preview.actions;
        fallbackNativeAmount = preview.nativeAmount;
      }
    } else if (transactionType === ESuiTransactionType.ContractInteraction) {
      for (const contractInfo of transactionUtils.parseMoveCalls(tx)) {
        actions.push({
          type: EDecodedTxActionType.FUNCTION_CALL,
          functionCall: {
            from: actionFromAddress,
            to: contractInfo.contractTo,
            functionName: contractInfo.contractName,
            icon: network.logoURI ?? '',
            args: [],
          },
        });
      }
    }

    if (swapInfo) {
      const toAddress =
        unsignedTx.transfersInfo?.[0]?.to || actions?.[0]?.assetTransfer?.to;
      actions = [
        await this.buildInternalSwapAction({
          swapInfo,
          swapToAddress: toAddress,
        }),
      ];
    }

    const showRawTxOnConfirm = encodedTx.fixedProposal && actions.length === 0;
    if (actions.length === 0) {
      actions.push({
        type: EDecodedTxActionType.UNKNOWN,
        unknownAction: {
          from: actionFromAddress,
          to: '',
          icon: network.logoURI ?? '',
        },
      });
    }

    const result: IDecodedTx = {
      txid: '',
      owner: account.address,
      signer: account.address,
      nonce: 0,
      actions,
      status: EDecodedTxStatus.Pending,
      networkId: this.networkId,
      accountId: this.accountId,
      extraInfo: null,
      ...(showRawTxOnConfirm && { showRawTxOnConfirm: true }),
      ...(fallbackNativeAmount !== undefined && {
        nativeAmount: fallbackNativeAmount,
      }),
      encodedTx,
    };

    return Promise.resolve(result);
  }

  override async buildUnsignedTx(
    params: IBuildUnsignedTxParams,
  ): Promise<IUnsignedTxPro> {
    const encodedTx = params.encodedTx ?? (await this.buildEncodedTx(params));
    if (encodedTx) {
      return {
        encodedTx,
        transfersInfo: params.transfersInfo,
      };
    }
    throw new OneKeyInternalError();
  }

  override async updateUnsignedTx(
    params: IUpdateUnsignedTxParams,
  ): Promise<IUnsignedTxPro> {
    const { unsignedTx, nativeAmountInfo, feeInfo } = params;
    const encodedTx = unsignedTx.encodedTx as IEncodedTxSui;

    if (encodedTx.fixedProposal) return unsignedTx;
    const client = await this.getClient();

    // max send
    if (nativeAmountInfo?.maxSendAmount) {
      const { rawTx } = encodedTx;
      const oldTx = Transaction.from(rawTx);

      const transactionType = transactionUtils.analyzeTransactionType(oldTx);
      if (transactionType !== ESuiTransactionType.TokenTransfer) {
        return Promise.resolve(unsignedTx);
      }

      if (!unsignedTx.transfersInfo?.[0]?.to) {
        throw new OneKeyInternalError('Invalid transfer object');
      }

      // maxSendAmount is human-readable; convert to base units (MIST)
      const network = await this.getNetwork();
      const maxSendAmountValue = new BigNumber(nativeAmountInfo.maxSendAmount)
        .shiftedBy(network.decimals)
        .toFixed(0, BigNumber.ROUND_FLOOR);

      // max send logic
      const newTx = await transactionUtils.createTokenTransaction({
        client,
        sender: oldTx.getData().sender ?? (await this.getAccountAddress()),
        recipient: unsignedTx.transfersInfo[0].to,
        amount: maxSendAmountValue,
        coinType: SUI_TYPE_ARG,
        maxSendNativeToken: true,
      });
      const newEncodedTx = {
        ...encodedTx,
        rawTx: await newTx.toJSON({ client }),
      };
      return {
        ...unsignedTx,
        encodedTx: newEncodedTx,
      };
    }

    if (feeInfo?.feeBudget?.budget && feeInfo?.feeBudget?.gasPrice) {
      const newTx = Transaction.from(encodedTx.rawTx);
      // Set sender before toJSON so CoinWithBalance intents can resolve when dApp omits sender.
      newTx.setSenderIfNotSet(
        encodedTx.sender || (await this.getAccountAddress()),
      );
      // feeBudget values are integer MIST; setGas* strictly validate u64 since @mysten/sui 2.x
      newTx.setGasPrice(BigInt(feeInfo.feeBudget.gasPrice));
      newTx.setGasBudget(BigInt(feeInfo.feeBudget.budget));
      if (params.approvedGrossBalance !== undefined) {
        // tx.gas transfers the entire resolved payment. Pin those inputs
        // now so a later deposit cannot be picked up by the signer.
        const transaction = await newTx.build({ client });
        const { sender, gasData, commands } = newTx.getData();
        const sendsGasCoin = commands.some((command) =>
          command.TransferObjects?.objects.some(
            (object) => object.$kind === 'GasCoin',
          ),
        );
        const simulation = await client.core.simulateTransaction({
          transaction,
          doGasSelection: false,
          include: { balanceChanges: true, effects: true },
        });
        const debits = simulation.Transaction?.balanceChanges.filter(
          (change) =>
            normalizeSuiAddress(change.address) === sender &&
            normalizeSuiCoinType(change.coinType) === SUI_TYPE_ARG,
        );
        const spent = new BigNumber(debits?.[0]?.amount ?? '').negated();
        const limit = new BigNumber(params.approvedGrossBalance).shiftedBy(
          presetNetworksMap.sui.decimals,
        );
        // Gas selection can stop at the input limit. The selected coins
        // must cover the reviewed transfer even if the full budget is used.
        // Address-only sends withdraw a fixed amount and pay actual gas.
        const amount = new BigNumber(
          unsignedTx.transfersInfo?.[0]?.amount ?? '',
        ).shiftedBy(presetNetworksMap.sui.decimals);
        const gas = simulation.Transaction?.effects?.gasUsed;
        const fee =
          !sendsGasCoin && gas
            ? new BigNumber(gas.computationCost)
                .plus(gas.storageCost)
                .minus(gas.storageRebate)
            : feeInfo.feeBudget.budget;
        if (
          !newTx.isFullyResolved() ||
          sender !== normalizeSuiAddress(encodedTx.sender) ||
          gasData.budget !== feeInfo.feeBudget.budget ||
          simulation.gasPaymentMocked ||
          !simulation.Transaction?.status.success ||
          debits?.length !== 1 ||
          !spent.gt(0) ||
          !amount.isInteger() ||
          !amount.gt(0) ||
          !spent.gte(amount.plus(fee)) ||
          !limit.isFinite() ||
          spent.gt(limit)
        ) {
          throw new OneKeyLocalError({
            message: 'Review the available balance and network fee again.',
            data: { failureReason: 'amountChanged' },
          });
        }
      }
      const newEncodedTx = {
        ...encodedTx,
        rawTx: await newTx.toJSON({ client }),
      };
      return {
        ...unsignedTx,
        encodedTx: newEncodedTx,
      };
    }

    return Promise.resolve(unsignedTx);
  }

  private async prepareEncodedTxForApiEstimate(
    encodedTx: IEncodedTxSui,
  ): Promise<IEncodedTxSui> {
    if (!encodedTx.rawTx) {
      return encodedTx;
    }
    let tx: Transaction;
    try {
      tx = Transaction.from(encodedTx.rawTx);
    } catch {
      return encodedTx;
    }
    if (tx.isPreparedForSerialization()) {
      return encodedTx;
    }
    const client = await this.getClient();
    tx.setSenderIfNotSet(encodedTx.sender || (await this.getAccountAddress()));
    return {
      ...encodedTx,
      rawTx: await tx.toJSON({ client }),
    };
  }

  override async estimateFee(
    params: IEstimateGasParams,
  ): Promise<IServerEstimateFeeResponse> {
    const encodedTx = params.encodedTx as IEncodedTxSui | undefined;
    if (encodedTx?.fixedProposal) {
      return this.estimateFixedProposalFee(encodedTx);
    }

    if (encodedTx) {
      const preparedEncodedTx =
        await this.prepareEncodedTxForApiEstimate(encodedTx);
      if (preparedEncodedTx !== encodedTx) {
        return this.estimateFeeByApi({
          ...params,
          encodedTx: preparedEncodedTx,
        });
      }
    }

    return this.estimateFeeByApi(params);
  }

  private async estimateFixedProposalFee(
    encodedTx: IEncodedTxSui,
  ): Promise<IServerEstimateFeeResponse> {
    if (!encodedTx.rawTx) {
      throw new OneKeyLocalError('estimateFixedProposalFee: rawTx is required');
    }
    const client = await this.getClient();
    const network = await this.getNetwork();
    const simulation = await client.core.simulateTransaction({
      transaction: await getProposalBytes(encodedTx.rawTx),
      doGasSelection: false,
    });
    if (simulation.$kind === 'FailedTransaction') {
      throw new OneKeyLocalError(
        simulation.FailedTransaction.status.error?.message ??
          'Sui proposal simulation failed',
      );
    }
    if (simulation.gasPaymentMocked) {
      throw new OneKeyLocalError(
        'Sui proposal simulation used a mocked gas payment',
      );
    }
    const { sender, gasData } = Transaction.from(encodedTx.rawTx).getData();
    const { price, budget } = gasData;
    const owner = gasData.owner ?? sender;
    if (!sender || !price || !budget || !owner) {
      throw new OneKeyInternalError('Missing Sui proposal gas data');
    }
    const signer = normalizeSuiAddress(encodedTx.sender);
    const { decimals, symbol } = network;
    return {
      data: {
        data: {
          isEIP1559: false,
          feeDecimals: decimals,
          nativeDecimals: decimals,
          feeSymbol: symbol,
          nativeSymbol: symbol,
          feeBudget: [
            {
              gasPrice: String(price),
              budget: String(budget),
              proposalBudgetPayer:
                normalizeSuiAddress(owner) === signer ? 'signer' : 'other',
              proposalSignerIsSender: normalizeSuiAddress(sender) === signer,
            },
          ],
        },
      },
    };
  }

  override async broadcastTransaction(
    params: IBroadcastTransactionParams & IMigrationBroadcastContext,
  ): Promise<ISignedTxPro> {
    const { migrationAttempt } = params;
    if (migrationAttempt) migrationAttempt.dispatched = false;
    try {
      const { signature, publicKey, rawTx, encodedTx } = params.signedTx;

      if (!signature) {
        throw new OneKeyLocalError('signature is empty');
      }
      if (!publicKey) {
        throw new OneKeyLocalError('publicKey is empty');
      }

      const txid = await this.backgroundApi.serviceSend.broadcastTransaction({
        ...params,
        accountId: this.accountId,
        networkId: this.networkId,
        signedTx: params.signedTx,
        accountAddress: (await this.getAccount()).address,
        signature,
      });

      console.log('broadcastTransaction Done:', {
        txid,
        rawTx,
      });

      return {
        ...params.signedTx,
        txid,
      };
    } catch (error: any) {
      if (error instanceof MigrationInterrupted) throw error;
      const { errorCode, message = '' }: { errorCode?: any; message?: string } =
        error || {};

      // payAllSui problem https://github.com/MystenLabs/sui/issues/6364
      // eslint-disable-next-line @typescript-eslint/restrict-template-expressions
      const errorMessage = `${errorCode ?? ''} ${message}`.trim();
      if (message.indexOf('Insufficient gas:') !== -1) {
        // TODO: need to i18n insufficient fee message
        throw new OneKeyInternalError('msg__broadcast_tx_Insufficient_fee');
      } else {
        throw new OneKeyInternalError(errorMessage);
      }
    }
  }

  override validateAddress(address: string): Promise<IAddressValidation> {
    const isValid = isValidSuiAddress(address);
    return Promise.resolve({
      isValid,
      normalizedAddress: isValid ? address : '',
      displayAddress: isValid ? address : '',
    });
  }

  override validateXpub(xpub: string): Promise<IXpubValidation> {
    return Promise.resolve({
      isValid: false,
    });
  }

  override async getPrivateKeyFromImported(
    params: IGetPrivateKeyFromImportedParams,
  ): Promise<IGetPrivateKeyFromImportedResult> {
    return super.baseGetPrivateKeyFromImported(params);
  }

  override validateXprvt(xprvt: string): Promise<IXprvtValidation> {
    return Promise.resolve({
      isValid: false,
    });
  }

  override async validatePrivateKey(
    privateKey: string,
  ): Promise<IPrivateKeyValidation> {
    if (!/^(0x)?[0-9a-zA-Z]{64}$/.test(privateKey)) {
      return {
        isValid: false,
      };
    }
    return this.baseValidatePrivateKey(privateKey);
  }

  override async validateGeneralInput(
    params: IValidateGeneralInputParams,
  ): Promise<IGeneralInputValidation> {
    const { result } = await this.baseValidateGeneralInput(params);
    return result;
  }

  async waitPendingTransaction(
    txId: string,
    options?: ISuiTransactionBlockResponseOptions,
  ): Promise<ISuiTransactionBlockResponse | undefined> {
    const client = await this.getClient();
    return waitPendingTransaction(client, txId, options);
  }

  override async getCustomRpcEndpointStatus(
    params: IMeasureRpcStatusParams,
  ): Promise<IMeasureRpcStatusResult> {
    const client = await this.getCustomRpcClient(params.rpcUrl);
    const start = performance.now();
    const { response } = await client.ledgerService.getServiceInfo({});
    if (params.validateChainId) {
      const expectedNetwork = await this.getSuiClientNetwork();
      if (!isValidCustomRpcServiceInfo(expectedNetwork, response)) {
        throw new OneKeyError('Invalid chainId');
      }
    }
    return {
      responseTime: Math.floor(performance.now() - start),
      bestBlockNumber: Number(response.checkpointHeight ?? 0n),
    };
  }

  override async broadcastTransactionFromCustomRpc(
    params: IBroadcastTransactionByCustomRpcParams & IMigrationBroadcastContext,
  ): Promise<ISignedTxPro> {
    const { migrationAttempt } = params;
    if (migrationAttempt) migrationAttempt.dispatched = false;
    try {
      const { customRpcInfo, signedTx } = params;
      const { signature, publicKey, rawTx } = signedTx;

      const rpcUrl = customRpcInfo.rpc;
      if (!rpcUrl) {
        throw new OneKeyInternalError('Invalid rpc url');
      }

      if (!signature) {
        throw new OneKeyLocalError('signature is empty');
      }
      if (!publicKey) {
        throw new OneKeyLocalError('publicKey is empty');
      }

      const client = await this.getCustomRpcClient(rpcUrl);
      const transaction = fromBase64(rawTx);
      checkMigrationSend(params.migrationRunId);
      if (migrationAttempt) migrationAttempt.dispatched = true;
      const response = await client.executeTransaction({
        transaction,
        signatures: [signature],
        include: { effects: true },
      });
      const txid =
        response.$kind === 'Transaction'
          ? response.Transaction.digest
          : response.FailedTransaction.digest;
      if (!txid) {
        const message =
          response.$kind === 'FailedTransaction'
            ? response.FailedTransaction.status.error?.message ||
              'Transaction execution failed'
            : 'Transaction digest is missing';
        throw new OneKeyInternalError(message);
      }

      console.log('broadcastTransaction Done:', {
        txid,
        rawTx,
      });

      return {
        ...params.signedTx,
        txid,
      };
    } catch (error: any) {
      if (error instanceof MigrationInterrupted) throw error;
      const { errorCode, message = '' }: { errorCode?: any; message?: string } =
        error || {};

      // payAllSui problem https://github.com/MystenLabs/sui/issues/6364
      // eslint-disable-next-line @typescript-eslint/restrict-template-expressions
      const errorMessage = `${errorCode ?? ''} ${message}`.trim();
      if (message.indexOf('Insufficient gas:') !== -1) {
        // TODO: need to i18n insufficient fee message
        throw new OneKeyInternalError('msg__broadcast_tx_Insufficient_fee');
      } else {
        throw new OneKeyInternalError(errorMessage);
      }
    }
  }

  override async buildOkxSwapEncodedTx(
    params: IBuildOkxSwapEncodedTxParams,
  ): Promise<IEncodedTxSui> {
    const accountAddress = await this.getAccountAddress();
    if (
      !params.okxTx.from ||
      normalizeSuiAddress(params.okxTx.from) !==
        normalizeSuiAddress(accountAddress)
    ) {
      throw new OneKeyInternalError('Invalid from address');
    }
    const transaction = Transaction.from(params.okxTx.data);
    transaction.setSenderIfNotSet(accountAddress);
    const client = await this.getClient();
    return {
      rawTx: await transaction.toJSON({ client }),
      sender: params.okxTx.from,
    };
  }

  override async buildInternalDappEncodedTx(
    params: IInternalDappTxParams,
  ): Promise<IEncodedTxSui> {
    const { internalDappTx, internalDappType } = params;
    const account = await this.getAccount();
    let transaction: Transaction | undefined;
    const tx = internalDappTx as IStakeTxSui;

    if (internalDappType === 'swap') {
      transaction = Transaction.from(internalDappTx as IStakeTxSui);
    } else {
      const transactionBytes = Buffer.from(tx, 'base64');
      transaction = Transaction.fromKind(transactionBytes);
    }
    if (!transaction) {
      throw new OneKeyInternalError('Invalid internal dapp transaction');
    }
    transaction.setSender(account.address);
    const client = await this.getClient();
    return {
      rawTx: await transaction.toJSON({ client }),
      sender: account.address,
    };
  }
}
