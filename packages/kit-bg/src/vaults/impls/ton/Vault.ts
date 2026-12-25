/* eslint-disable @typescript-eslint/no-unused-vars */
import BigNumber from 'bignumber.js';
import TonWeb from 'tonweb';

import {
  ETonSendMode,
  genAddressFromAddress,
} from '@onekeyhq/core/src/chains/ton/sdkTon';
import type {
  IDecodedTxExtraTon,
  IEncodedTxTon,
} from '@onekeyhq/core/src/chains/ton/types';
import coreChainApi from '@onekeyhq/core/src/instance/coreChainApi';
import type {
  IEncodedTx,
  ISignedTxPro,
  IUnsignedTxPro,
} from '@onekeyhq/core/src/types';
import {
  OneKeyInternalError,
  OneKeyLocalError,
  OneKeyWeb3RpcError,
} from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import tokenRebaseUtils from '@onekeyhq/shared/src/utils/tokenRebaseUtils';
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
import type {
  IEstimateFeeParams,
  IFeeInfoUnit,
} from '@onekeyhq/shared/types/fee';
import type { IOnChainHistoryTx } from '@onekeyhq/shared/types/history';
import { ESendPreCheckTimingEnum } from '@onekeyhq/shared/types/send';
import {
  EDecodedTxActionType,
  EDecodedTxDirection,
  EDecodedTxStatus,
  type IDecodedTx,
  type IDecodedTxAction,
  type IDecodedTxTransferInfo,
} from '@onekeyhq/shared/types/tx';

import { VaultBase } from '../../base/VaultBase';

import { KeyringExternal } from './KeyringExternal';
import { KeyringHardware } from './KeyringHardware';
import { KeyringHd } from './KeyringHd';
import { KeyringImported } from './KeyringImported';
import { KeyringWatching } from './KeyringWatching';
import { ClientTon } from './sdkTon/ClientTon';
import {
  getTonHardwareSdkTransaction,
  isSameTonAddress,
  parseTonTransactionMessage,
  usesTonHardwareAppRepresentation,
} from './sdkTon/transactionParser';
import {
  encodeComment,
  encodeJettonPayload,
  getAccountVersion,
  getJettonWalletAddress,
  getWalletContractInstance,
  serializeUnsignedTransaction,
} from './sdkTon/utils';

import type { IWallet } from './sdkTon/utils';
import type { IDBWalletType } from '../../../dbs/local/types';
import type { KeyringBase } from '../../base/KeyringBase';
import type {
  IBroadcastTransactionByCustomRpcParams,
  IBuildAccountAddressDetailParams,
  IBuildDecodedTxParams,
  IBuildEncodedTxParams,
  IBuildOkxSwapEncodedTxParams,
  IBuildUnsignedTxParams,
  IGetPrivateKeyFromImportedParams,
  IGetPrivateKeyFromImportedResult,
  INativeAmountInfo,
  IUpdateUnsignedTxParams,
  IValidateGeneralInputParams,
} from '../../types';

export default class Vault extends VaultBase {
  override coreApi = coreChainApi.ton.hd;

  override keyringMap: Record<IDBWalletType, typeof KeyringBase | undefined> = {
    hd: KeyringHd,
    qr: undefined,
    hw: KeyringHardware,
    imported: KeyringImported,
    watching: KeyringWatching,
    external: KeyringExternal,
  };

  override async buildAccountAddressDetail(
    params: IBuildAccountAddressDetailParams,
  ): Promise<INetworkAccountAddressDetail> {
    const { account, networkId, externalAccountAddress } = params;
    const address = account.address || externalAccountAddress || '';
    const { normalizedAddress, displayAddress, isValid } =
      await this.validateAddress(address);
    return {
      networkId,
      normalizedAddress,
      displayAddress,
      address: displayAddress,
      baseAddress: normalizedAddress,
      isValid,
      allowEmptyAddress: false,
    };
  }

  override async buildEncodedTx(
    params: IBuildEncodedTxParams,
  ): Promise<IEncodedTx> {
    const { transfersInfo } = params;
    if (!transfersInfo) {
      throw new OneKeyInternalError('Invalid transfersInfo');
    }
    const network = await this.getNetwork();
    const fromAddress = await this.getAccountAddress();
    const messages = await Promise.all(
      transfersInfo.map(async (transfer) => {
        const amount = new BigNumber(transfer.amount)
          .shiftedBy(transfer.tokenInfo?.decimals || 0)
          .toFixed(0);
        const msg: IEncodedTxTon['messages'][0] = {
          address: transfer.to,
          amount,
          sendMode:
            ETonSendMode.PAY_GAS_SEPARATELY + ETonSendMode.IGNORE_ERRORS,
        };
        if (transfer.memo) {
          msg.payload = await encodeComment(transfer.memo);
        }
        if (transfer.tokenInfo && !transfer.tokenInfo?.isNative) {
          let fwdFee = ''; // when use forward_payload, need to set fwdFee
          msg.amount = TonWeb.utils.toNano('0.05').toString();
          const jettonMasterAddress = transfer.tokenInfo.address;
          const jettonWalletAddress = await getJettonWalletAddress({
            backgroundApi: this.backgroundApi,
            networkId: network.id,
            masterAddress: jettonMasterAddress,
            address: fromAddress,
          });
          const jettonAddress = jettonWalletAddress.toString(true, true, true);
          let forwardPayload;
          if (transfer.memo) {
            forwardPayload = await encodeComment(transfer.memo);
            fwdFee = '1';
          }
          const { payload } = await encodeJettonPayload({
            backgroundApi: this.backgroundApi,
            networkId: network.id,
            address: fromAddress,
            jettonAddress,
            params: {
              tokenAmount: amount,
              forwardAmount: fwdFee,
              forwardPayload,
              toAddress: transfer.to,
              responseAddress: fromAddress,
            },
          });
          msg.payload = payload;
          msg.address = jettonAddress;
          msg.jetton = {
            amount,
            jettonMasterAddress,
            jettonWalletAddress: jettonAddress,
            fwdFee,
            fwdPayload: forwardPayload,
            toAddress: transfer.to,
          };
        }
        return msg;
      }),
    );

    return {
      from: fromAddress,
      messages,
      sequenceNo: 0,
    };
  }

  override async buildDecodedTx(
    params: IBuildDecodedTxParams,
  ): Promise<IDecodedTx> {
    const originalEncodedTx = params.unsignedTx.encodedTx as IEncodedTxTon;
    const isHardware = accountUtils.isHwAccount({ accountId: this.accountId });
    const appRepresentation =
      usesTonHardwareAppRepresentation(originalEncodedTx);
    const encodedTx =
      !params.saveToLocalHistory && isHardware && !appRepresentation
        ? getTonHardwareSdkTransaction(originalEncodedTx)
        : originalEncodedTx;
    const swapInfo = params.unsignedTx.swapInfo;
    const from = await this.getAccountAddress();
    const network = await this.getNetwork();
    let toAddress = '';
    const messageActions = await Promise.all(
      encodedTx.messages.map(async (message): Promise<IDecodedTxAction[]> => {
        const unknownAction: IDecodedTxAction = {
          type: EDecodedTxActionType.UNKNOWN,
          direction: EDecodedTxDirection.OTHER,
          unknownAction: { from, to: message.address },
        };
        const nativeTransfer: IDecodedTxTransferInfo = {
          from,
          to: message.address,
          amount: new BigNumber(message.amount)
            .shiftedBy(-network.decimals)
            .toFixed(),
          icon: '',
          symbol: network.symbol,
          name: network.symbol,
          tokenIdOnNetwork: '',
          isNative: true,
        };
        const buildUnknownActions = async (): Promise<IDecodedTxAction[]> => {
          if (!new BigNumber(message.amount).gt(0)) return [unknownAction];
          // Unknown contract effects do not hide the native value already
          // committed by this message. Keep the interaction visible as well.
          return [
            unknownAction,
            await this.buildTxTransferAssetAction({
              from,
              to: message.address,
              transfers: [nativeTransfer],
            }),
          ];
        };
        const parsed = await parseTonTransactionMessage({
          message,
          from,
          backgroundApi: this.backgroundApi,
          networkId: network.id,
        });
        const decodedPayload = parsed.payload;
        // Verified token outflows remain known when forwarded contract effects are not.
        if (
          parsed.jetton ||
          (decodedPayload.type === EDecodedTxActionType.ASSET_TRANSFER &&
            !decodedPayload.jetton)
        ) {
          const tokenAddress = parsed.jetton?.tokenAddress ?? '';
          let to = message.address;
          let amount = message.amount.toString();
          // Determine native by transfer structure, not by symbol equality:
          // the native-coin symbol is mutable (renamed TON -> GRAM) and can
          // diverge from network.symbol; a token.symbol === network.symbol
          // check would wrongly flip isNative and drop the max-send fee
          // reservation. Only the signed payload determines the transfer type.
          const isNativeTransfer = !decodedPayload.jetton;
          if (decodedPayload.jetton) {
            to = decodedPayload.jetton.toAddress;
            amount = decodedPayload.jetton.amount;
          }
          const snapshotTokenInfo = params.transferPayload?.tokenInfo;
          const snapshotMatchesToken = isSameTonAddress(
            snapshotTokenInfo?.address,
            tokenAddress,
          );
          const token =
            (await this.backgroundApi.serviceToken.getToken({
              networkId: network.id,
              accountId: this.accountId,
              tokenIdOnNetwork: tokenAddress,
            })) ?? (snapshotMatchesToken ? snapshotTokenInfo : undefined);
          if (!token && !isNativeTransfer) {
            return buildUnknownActions();
          }
          // Keep the multiplier from the snapshot that rendered the
          // confirmed amount; a fresh token lookup may have drifted.
          // Compare canonical TON addresses because chain data may use raw
          // addresses while the snapshot uses a friendly address. External
          // requests have no transferPayload and use current token metadata.
          // Native coins must never carry a multiplier.
          let balanceMultiplier: string | undefined;
          if (!isNativeTransfer) {
            balanceMultiplier = snapshotMatchesToken
              ? snapshotTokenInfo?.balanceMultiplier
              : token?.balanceMultiplier;
          }
          amount = tokenRebaseUtils.applyBalanceMultiplier({
            amount: new BigNumber(amount)
              .shiftedBy(-(token?.decimals ?? network.decimals))
              .toFixed(),
            balanceMultiplier,
          });
          toAddress = to;
          const transfers: IDecodedTxTransferInfo[] = [
            {
              from,
              to,
              amount,
              icon: token?.logoURI ?? '',
              symbol: token?.symbol ?? (isNativeTransfer ? network.symbol : ''),
              name: token?.name ?? (isNativeTransfer ? network.symbol : ''),
              tokenIdOnNetwork: token?.address ?? '',
              isNative: isNativeTransfer,
            },
          ];
          if (decodedPayload.jetton && new BigNumber(message.amount).gt(0)) {
            // Attached TON is a separate signed outflow, even if the Jetton
            // wallet later refunds some of it to the payload's response address.
            // It is a refundable fee only on a plain transfer that returns the
            // rest to the sender and forwards none of it on (a comment's
            // notification takes 1 nanoton).
            const { responseAddress, forwardAmount } = decodedPayload.jetton;
            const isRefundableFee =
              decodedPayload.type === EDecodedTxActionType.ASSET_TRANSFER &&
              isSameTonAddress(responseAddress, from) &&
              new BigNumber(forwardAmount).lte(1);
            transfers.push(
              isRefundableFee
                ? { ...nativeTransfer, isRefundableFee: true }
                : nativeTransfer,
            );
          }
          const assetAction = await this.buildTxTransferAssetAction({
            from,
            to,
            transfers,
          });
          return decodedPayload.type === EDecodedTxActionType.UNKNOWN
            ? [unknownAction, assetAction]
            : [assetAction];
        }
        return buildUnknownActions();
      }),
    );
    let actions = messageActions.flat();

    if (swapInfo) {
      actions = [
        await this.buildInternalSwapAction({
          swapInfo,
          swapToAddress: toAddress,
        }),
      ];
    }

    const feeInfo = params.unsignedTx.feeInfo;

    return {
      txid: '',
      owner: from,
      signer: from,
      nonce: encodedTx.sequenceNo ?? 0,
      actions,
      status: EDecodedTxStatus.Pending,
      networkId: this.networkId,
      accountId: this.accountId,
      feeInfo: {
        common: {
          feeDecimals: network.decimals,
          feeSymbol: network.symbol,
          nativeDecimals: network.decimals,
          nativeSymbol: network.symbol,
        },
        gas: {
          gasPrice: feeInfo?.gas?.gasPrice ?? '0',
          gasLimit: feeInfo?.gas?.gasLimit ?? '0',
        },
      },
      extraInfo: {
        memo: params.transferPayload?.memo,
      },
      encodedTx,
    };
  }

  override async buildParseTransactionParams({
    encodedTx,
  }: {
    encodedTx: IEncodedTx | undefined;
  }): Promise<{ encodedTx: Partial<IEncodedTx> | undefined }> {
    if (!encodedTx) {
      return { encodedTx };
    }
    const transaction = encodedTx as IEncodedTxTon;
    // Server parsing receives signing fields only. Hardware metadata remains
    // available locally and is validated against the payload before use.
    return {
      encodedTx: {
        from: transaction.from,
        sequenceNo: transaction.sequenceNo,
        validUntil: transaction.validUntil,
        network: transaction.network,
        messages: transaction.messages.map(
          ({ address, amount, payload, stateInit, sendMode }) => ({
            address,
            amount,
            payload,
            stateInit,
            sendMode,
          }),
        ),
      },
    };
  }

  override buildOnChainHistoryTxExtraInfo({
    onChainHistoryTx,
  }: {
    onChainHistoryTx: IOnChainHistoryTx;
  }): Promise<IDecodedTxExtraTon | null> {
    const comment = onChainHistoryTx.sends?.[0]?.comment;
    if (!comment) return Promise.resolve(null);
    return Promise.resolve({ memo: comment });
  }

  override async buildUnsignedTx(
    params: IBuildUnsignedTxParams,
  ): Promise<IUnsignedTxPro> {
    const encodedTx = params.encodedTx ?? (await this.buildEncodedTx(params));
    if (encodedTx) {
      return {
        encodedTx,
        transfersInfo: params.transfersInfo ?? [],
      };
    }
    throw new OneKeyInternalError();
  }

  override async updateUnsignedTx(
    params: IUpdateUnsignedTxParams,
  ): Promise<IUnsignedTxPro> {
    const encodedTx = params.unsignedTx.encodedTx as IEncodedTxTon;
    if (params.nonceInfo) {
      encodedTx.sequenceNo = params.nonceInfo.nonce;
    }

    const maxValidUntil = Math.floor(Date.now() / 1000) + 60 * 5;
    const nowUnix = Math.floor(Date.now() / 1000);
    if (!encodedTx.validUntil) {
      encodedTx.validUntil = maxValidUntil;
    } else if (encodedTx.validUntil.toString().length > 10) {
      encodedTx.validUntil = Math.floor(encodedTx.validUntil / 1000);
    }
    if (
      encodedTx.validUntil > maxValidUntil ||
      encodedTx.validUntil < nowUnix
    ) {
      encodedTx.validUntil = maxValidUntil;
    }

    if (params.nativeAmountInfo && params.nativeAmountInfo.maxSendAmount) {
      const network = await this.getNetwork();
      const jetton = encodedTx.messages[0].jetton;
      const token = await this.backgroundApi.serviceToken.getToken({
        networkId: network.id,
        accountId: this.accountId,
        tokenIdOnNetwork: jetton ? jetton.jettonMasterAddress : '',
      });
      // nativeAmountInfo.maxSendAmount is only ever produced for native-only
      // max-sends (see usePreCheckTokenBalance's isSendNativeTokenOnly gate),
      // so the reachable case here is native and must NEVER be divided by a
      // multiplier — native coins are never scaled-UI assets. The jetton arm
      // is defensive only, covering a hypothetical future/dApp jetton
      // max-send path that does not exist today.
      const amount = new BigNumber(
        tokenRebaseUtils.removeBalanceMultiplier({
          amount: params.nativeAmountInfo.maxSendAmount,
          balanceMultiplier: jetton ? token?.balanceMultiplier : undefined,
          decimals: token?.decimals ?? 0,
        }),
      )
        .shiftedBy(token?.decimals ?? 0)
        .toFixed(0, BigNumber.ROUND_FLOOR);
      if (encodedTx.messages[0].jetton) {
        encodedTx.messages[0].jetton.amount = amount;
      } else {
        encodedTx.messages[0].amount = amount;
      }
    }

    return {
      ...params.unsignedTx,
    };
  }

  override async validateAddress(address: string): Promise<IAddressValidation> {
    const isValid = TonWeb.Address.isValid(address);
    const addr = isValid ? await genAddressFromAddress(address) : null;
    let normalizedAddress = '';
    let displayAddress = '';
    if (addr) {
      normalizedAddress = addr.normalAddress;
      displayAddress = addr.nonBounceAddress;
    }
    return {
      isValid,
      normalizedAddress,
      displayAddress,
    };
  }

  override async validateXpub(xpub: string): Promise<IXpubValidation> {
    return {
      isValid: false,
    };
  }

  override getPrivateKeyFromImported(
    params: IGetPrivateKeyFromImportedParams,
  ): Promise<IGetPrivateKeyFromImportedResult> {
    return this.baseGetPrivateKeyFromImported(params);
  }

  override async validateXprvt(xprvt: string): Promise<IXprvtValidation> {
    return {
      isValid: false,
    };
  }

  override validatePrivateKey(
    privateKey: string,
  ): Promise<IPrivateKeyValidation> {
    return this.baseValidatePrivateKey(privateKey);
  }

  override async validateGeneralInput(
    params: IValidateGeneralInputParams,
  ): Promise<IGeneralInputValidation> {
    const { result } = await this.baseValidateGeneralInput(params);
    return result;
  }

  override async buildEstimateFeeParams(params: {
    encodedTx: IEncodedTx | undefined;
  }): Promise<{
    encodedTx: IEncodedTx | undefined;
    estimateFeeParams?: IEstimateFeeParams;
  }> {
    const encodedTx = params.encodedTx as IEncodedTxTon;
    const account = await this.getAccount();
    const wallet = getWalletContractInstance({
      version: getAccountVersion(account.id),
      publicKey: account.pub ?? '',
      backgroundApi: this.backgroundApi,
      networkId: this.networkId,
    }) as unknown as IWallet;
    const validUntil = encodedTx.validUntil;
    if (
      validUntil !== undefined &&
      (Number.isNaN(validUntil) ||
        validUntil === null ||
        validUntil < Date.now() / 1000)
    ) {
      throw new OneKeyLocalError('Transaction has expired');
    }

    // check messages
    if (encodedTx.messages.length === 0) {
      throw new OneKeyLocalError('Bad request: Empty messages');
    }

    // check address and amount
    for (const message of encodedTx.messages) {
      if (!('address' in message && 'amount' in message)) {
        throw new OneKeyLocalError('Bad request: Invalid message');
      }
      if (typeof message.amount !== 'string') {
        throw new OneKeyLocalError('Bad request: Invalid amount');
      }
      // raw address type throw error
      if (message.address.startsWith('0:')) {
        throw new OneKeyWeb3RpcError(1, 'Wrong address format');
      }
    }

    const serializeUnsignedTx = await serializeUnsignedTransaction({
      contract: wallet,
      encodedTx,
    });

    return {
      encodedTx: {
        ...encodedTx,
        body: Buffer.from(
          serializeUnsignedTx.signingMessage.toBoc({ idx: false }),
        ).toString('base64'),

        // oxlint-disable-next-line @cspell/spellchecker
        ignore_chksig: true,
        init_code: serializeUnsignedTx.init_code
          ? Buffer.from(
              serializeUnsignedTx.init_code.toBoc({ idx: false }),
            ).toString('base64')
          : undefined,
        init_data: serializeUnsignedTx.init_data
          ? Buffer.from(
              serializeUnsignedTx.init_data.toBoc({ idx: false }),
            ).toString('base64')
          : undefined,
      } as unknown as IEncodedTx,
    };
  }

  override async getCustomRpcEndpointStatus(
    params: IMeasureRpcStatusParams,
  ): Promise<IMeasureRpcStatusResult> {
    const client = new ClientTon({ url: params.rpcUrl });
    const start = performance.now();
    const { blockHeight } = await client.getMasterChainInfo();
    return {
      responseTime: Math.floor(performance.now() - start),
      bestBlockNumber: blockHeight,
    };
  }

  override async broadcastTransactionFromCustomRpc(
    params: IBroadcastTransactionByCustomRpcParams,
  ): Promise<ISignedTxPro> {
    const { customRpcInfo, signedTx } = params;
    const rpcUrl = customRpcInfo.rpc;
    if (!rpcUrl) {
      throw new OneKeyInternalError('Invalid rpc url');
    }
    const client = new ClientTon({ url: rpcUrl });
    const txId = await client.sendBocReturnHash({ boc: signedTx.rawTx });
    console.log('broadcastTransaction END:', {
      txid: txId,
      rawTx: signedTx.rawTx,
    });
    return {
      ...params.signedTx,
      txid: txId,
    };
  }

  override async buildOkxSwapEncodedTx(
    params: IBuildOkxSwapEncodedTxParams,
  ): Promise<IEncodedTx> {
    const { okxTx } = params;
    const { from, to, value, data } = okxTx;
    const network = await this.getNetwork();
    const amount = new BigNumber(value).shiftedBy(-network.decimals).toFixed();
    const message = {
      address: to,
      amount: TonWeb.utils.toNano(amount).toString(),
      payload: data,
    };
    const fromAddress = await this.getAccountAddress();
    if (from !== fromAddress) {
      throw new OneKeyInternalError('Invalid from address');
    }
    return {
      from,
      to,
      messages: [message],
    };
  }

  override async precheckUnsignedTx(params: {
    unsignedTx: IUnsignedTxPro;
    precheckTiming: ESendPreCheckTimingEnum;
    nativeAmountInfo?: INativeAmountInfo;
    feeInfo?: IFeeInfoUnit;
  }): Promise<boolean> {
    if (params.precheckTiming !== ESendPreCheckTimingEnum.Confirm) {
      return true;
    }

    const resp =
      await this.backgroundApi.serviceAccountProfile.fetchAccountDetails({
        networkId: this.networkId,
        accountId: this.accountId,
        withNetWorth: true,
      });
    const nativeBalance = new BigNumber(resp.balance ?? '0');
    const { encodedTx } = params.unsignedTx;
    const messages = (encodedTx as IEncodedTxTon).messages;
    const amount = messages.reduce(
      (acc, current) => acc.plus(new BigNumber(current.amount)),
      new BigNumber('0'),
    );
    const balanceDiff = nativeBalance.minus(amount);

    if (balanceDiff.isGreaterThanOrEqualTo(0)) {
      return true;
    }

    const network = await this.getNetwork();
    throw new OneKeyInternalError({
      key: ETranslations.swap_page_toast_insufficient_balance_content,
      info: {
        token: network.symbol,
        number: amount.shiftedBy(-network.decimals).toFixed(),
      },
    });
  }
}
