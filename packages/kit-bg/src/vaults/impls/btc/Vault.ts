import BigNumber from 'bignumber.js';
import { Psbt } from 'bitcoinjs-lib';
import { cloneDeep, isEmpty, isNil, uniq } from 'lodash';

import {
  convertBtcXprvtToHex,
  getAddressFromXpub,
  getBtcForkNetwork,
  getBtcXpubFromXprvt,
  getBtcXpubSupportedAddressEncodings,
  getInputsToSignFromPsbt,
  validateBtcAddress,
} from '@onekeyhq/core/src/chains/btc/sdkBtc';
import { buildOwnedAddressesForBatchDisplay } from '@onekeyhq/core/src/chains/btc/sdkBtc/batchPsbt';
import { buildBtcAccountBoundPath } from '@onekeyhq/core/src/chains/btc/sdkBtc/fresh-address';
import {
  decodedPsbt as decodedPsbtFN,
  formatPsbtHex,
  toPsbtNetwork,
} from '@onekeyhq/core/src/chains/btc/sdkBtc/providerUtils';
import {
  buildBtcPsbtAuthorization,
  buildBtcPsbtDisplayTransfers,
  getBtcOutputScriptAsm,
} from '@onekeyhq/core/src/chains/btc/sdkBtc/psbtAuthorization';
import { verifyBitcoinMessage } from '@onekeyhq/core/src/chains/btc/sdkBtc/signMessage';
import {
  EOutputsTypeForCoinSelect,
  type IBtcInput,
  type ICoinSelectUTXO,
  type IEncodedTxBtc,
  type IOutputsForCoinSelect,
} from '@onekeyhq/core/src/chains/btc/types';
import coreChainApi from '@onekeyhq/core/src/instance/coreChainApi';
import {
  decodeSensitiveTextAsync,
  encodeSensitiveTextAsync,
} from '@onekeyhq/core/src/secret';
import type {
  ICoreApiSignAccount,
  ICoreApiSignBtcExtraInfo,
  ISignedTxPro,
  ITxInput,
  ITxInputToSign,
  IUnsignedMessage,
  IUnsignedTxPro,
} from '@onekeyhq/core/src/types';
import { EAddressEncodings } from '@onekeyhq/core/src/types';
import {
  checkIfValidPath,
  estimateTxSize,
  getBIP44Path,
} from '@onekeyhq/core/src/utils';
import {
  coinSelectWithWitness,
  getCoinSelectTxType,
} from '@onekeyhq/core/src/utils/coinSelectUtils';
import { BTC_TX_PLACEHOLDER_VSIZE } from '@onekeyhq/shared/src/consts/chainConsts';
import {
  BTCFreshAddressCanNotConnectDappError,
  InsufficientBalance,
  OneKeyInternalError,
  OneKeyLocalError,
} from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { checkIsDefined } from '@onekeyhq/shared/src/utils/assertUtils';
import bulkSendUtils from '@onekeyhq/shared/src/utils/bulkSendUtils';
import { memoizee } from '@onekeyhq/shared/src/utils/cacheUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import type { INetworkAccount } from '@onekeyhq/shared/types/account';
import type {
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
import type { IFeeInfoUnit } from '@onekeyhq/shared/types/fee';
import type { IAccountHistoryTx } from '@onekeyhq/shared/types/history';
import type { IVerifyMessageParams } from '@onekeyhq/shared/types/message';
import { EUtxoSelectionStrategy } from '@onekeyhq/shared/types/send';
import {
  EInternalDappEnum,
  type IInternalDappTxParams,
  type IStakeTxBtcBabylon,
} from '@onekeyhq/shared/types/staking';
import type { IDecodedTx, IDecodedTxAction } from '@onekeyhq/shared/types/tx';
import {
  EBtcF2poolReplaceState,
  EDecodedTxActionType,
  EDecodedTxStatus,
  EReplaceTxMethod,
  EReplaceTxType,
} from '@onekeyhq/shared/types/tx';

import { settingsPersistAtom } from '../../../states/jotai/atoms';
import { VaultBase } from '../../base/VaultBase';

import { KeyringHardware } from './KeyringHardware';
import { KeyringHardwareKeystone } from './KeyringHardwareKeystone';
import { KeyringHardwareLedger } from './KeyringHardwareLedger';
import { KeyringHardwareTrezor } from './KeyringHardwareTrezor';
import { KeyringHd } from './KeyringHd';
import { KeyringImported } from './KeyringImported';
import { KeyringQr } from './KeyringQr';
import { KeyringWatching } from './KeyringWatching';
import { ClientBtc } from './sdkBtc/ClientBtc';
import {
  buildAccountAddressArrayParam,
  buildBtcSendUtxoPool,
  buildUtxoKey,
} from './sdkBtc/findAddressUtils';

import type { IDBUtxoAccount } from '../../../dbs/local/types';
import type { IKeyringMap } from '../../base/VaultBase';
import type {
  ESignedTxBroadcastStatus,
  IBroadcastTransactionByCustomRpcParams,
  IBroadcastTransactionParams,
  IBuildAccountAddressDetailParams,
  IBuildDecodedTxParams,
  IBuildEncodedTxParams,
  IBuildUnsignedTxParams,
  ITransferInfo,
  IUtxoInfo,
  IValidateGeneralInputParams,
} from '../../types';

// btc vault
export default class VaultBtc extends VaultBase {
  override coreApi = coreChainApi.btc.hd;

  override async buildAccountAddressDetail(
    params: IBuildAccountAddressDetailParams,
  ): Promise<INetworkAccountAddressDetail> {
    const { account, networkId } = params;
    // btc and tbtc use different cointype, so they do not share same db account, just use db account address only
    const dbAccount = account as IDBUtxoAccount;
    const address = dbAccount.address;
    // const { normalizedAddress, displayAddress } = await this.validateAddress(
    //   account.address,
    // );

    const { address: receiveAddress, path: receiveAddressPath } =
      await this.getReceiveAddress({
        dbAccount,
        networkId,
      });

    return {
      networkId,
      normalizedAddress: receiveAddress,
      displayAddress: receiveAddress,
      address: receiveAddress,
      baseAddress: receiveAddress,
      isValid: true,
      allowEmptyAddress: false,
      masterAddress: address,
      receiveAddressPath,
    };
  }

  override async buildDecodedTx(
    params: IBuildDecodedTxParams,
  ): Promise<IDecodedTx> {
    const { unsignedTx } = params;
    const encodedTx = unsignedTx.encodedTx as IEncodedTxBtc;
    const { swapInfo, stakingInfo } = unsignedTx;
    const { inputs, outputs, inputsToSign, psbtHex } = encodedTx;

    if (psbtHex && Array.isArray(inputsToSign)) {
      const decodedPsbt = await this.buildDecodedPsbtTx(params);
      const decodedPsbtAction = decodedPsbt.actions[0];
      if (stakingInfo) {
        const accountAddress = await this.getAccountAddress();
        const { send } = stakingInfo;
        const action = await this.buildInternalStakingAction({
          accountAddress,
          stakingInfo,
          stakingToAddress: decodedPsbtAction.assetTransfer?.to,
        });

        let sendNativeTokenAmountBN = new BigNumber(0);
        let sendNativeTokenAmountValueBN = new BigNumber(0);

        if (send && send.token.isNative) {
          sendNativeTokenAmountBN = new BigNumber(send.amount);
          sendNativeTokenAmountValueBN = sendNativeTokenAmountBN.shiftedBy(
            send.token.decimals,
          );
          decodedPsbt.nativeAmount = sendNativeTokenAmountBN.toFixed();
          decodedPsbt.nativeAmountValue =
            sendNativeTokenAmountValueBN.toFixed();
        }

        if (action.assetTransfer) {
          action.assetTransfer.utxoFrom =
            decodedPsbtAction.assetTransfer?.utxoFrom;
          action.assetTransfer.utxoTo = decodedPsbtAction.assetTransfer?.utxoTo;
        }
        decodedPsbt.actions = [action];
      }

      return decodedPsbt;
    }

    const network = await this.getNetwork();
    const account = await this.getAccount();
    const nativeToken = await this.backgroundApi.serviceToken.getToken({
      accountId: this.accountId,
      networkId: this.networkId,
      tokenIdOnNetwork: '',
    });

    const utxoFrom = inputs.map((input) => ({
      address: input.address,
      balance: new BigNumber(input.value)
        .shiftedBy(-network.decimals)
        .toFixed(),
      balanceValue: input.value,
      symbol: network.symbol,
      isMine: true,
    }));

    const originalUtxoTo = outputs.map((output) => ({
      address: output.address,
      balance: new BigNumber(output.value)
        .shiftedBy(-network.decimals)
        .toFixed(),
      balanceValue: output.value,
      symbol: network.symbol,
      isMine: output.address === account.address,
    }));

    const utxoTo =
      outputs.length > 1
        ? outputs
            .filter((output) => !output.payload?.isChange && output.address)
            .map((output) => ({
              address: output.address,
              balance: new BigNumber(output.value)
                .shiftedBy(-network.decimals)
                .toFixed(),
              balanceValue: output.value,
              symbol: network.symbol,
              isMine: output.address === account.address,
            }))
        : outputs.map((output) => ({
            address: output.address,
            balance: new BigNumber(output.value)
              .shiftedBy(-network.decimals)
              .toFixed(),
            balanceValue: output.value,
            symbol: network.symbol,
            isMine: output.address === account.address,
          }));

    let sendNativeTokenAmountBN = new BigNumber(0);
    let sendNativeTokenAmountValueBN = new BigNumber(0);

    let actions: IDecodedTxAction[] = [
      {
        type: EDecodedTxActionType.UNKNOWN,
        unknownAction: {
          from: account.address,
          to: utxoTo[0].address,
        },
      },
    ];

    if (swapInfo) {
      const swapSendToken = swapInfo.sender.token;
      const swapReceiveToken = swapInfo.receiver.token;
      const providerInfo = swapInfo.swapBuildResData.result.info;
      const action = await this.buildTxTransferAssetAction({
        from: swapInfo.accountAddress,
        to: utxoTo[0].address,
        application: {
          name: providerInfo.providerName,
          icon: providerInfo.providerLogo ?? '',
        },
        transfers: [
          {
            from: swapInfo.accountAddress,
            to: '',
            tokenIdOnNetwork: swapSendToken.contractAddress,
            icon: swapSendToken.logoURI ?? '',
            name: swapSendToken.name ?? '',
            symbol: swapSendToken.symbol,
            amount: swapInfo.sender.amount,
            isNFT: false,
            isNative: swapSendToken.isNative,
            networkId: swapInfo.sender.accountInfo.networkId,
          },
          {
            from: '',
            to: swapInfo.receivingAddress,
            tokenIdOnNetwork: swapReceiveToken.contractAddress,
            icon: swapReceiveToken.logoURI ?? '',
            name: swapReceiveToken.name ?? '',
            symbol: swapReceiveToken.symbol,
            amount: swapInfo.receiver.amount,
            isNFT: false,
            isNative: swapReceiveToken.isNative,
            networkId: swapInfo.receiver.accountInfo.networkId,
          },
        ],
        isInternalSwap: true,
        swapReceivedAddress: swapInfo.receivingAddress,
        swapReceivedNetworkId: swapInfo.receiver.token.networkId,
      });
      if (swapSendToken.isNative) {
        sendNativeTokenAmountBN = new BigNumber(swapInfo.sender.amount);
        sendNativeTokenAmountValueBN = sendNativeTokenAmountBN.shiftedBy(
          swapSendToken.decimals,
        );
      }
      if (action.assetTransfer) {
        action.assetTransfer.utxoFrom = utxoFrom;
        action.assetTransfer.utxoTo = originalUtxoTo;
      }
      actions = [action];
    } else if (stakingInfo) {
      const accountAddress = await this.getAccountAddress();
      const { send } = stakingInfo;
      const action = await this.buildInternalStakingAction({
        accountAddress,
        stakingInfo,
        stakingToAddress: utxoTo[0].address,
      });
      if (send && send.token.isNative) {
        sendNativeTokenAmountBN = new BigNumber(send.amount);
        sendNativeTokenAmountValueBN = sendNativeTokenAmountBN.shiftedBy(
          send.token.decimals,
        );
      }
      if (action.assetTransfer) {
        action.assetTransfer.utxoFrom = utxoFrom;
        action.assetTransfer.utxoTo = originalUtxoTo;
      }
      actions = [action];
    } else if (nativeToken) {
      actions = [
        {
          type: EDecodedTxActionType.ASSET_TRANSFER,
          assetTransfer: {
            from: account.address,
            to: utxoTo[0].address,
            sends: utxoTo.map((utxo) => {
              sendNativeTokenAmountBN = sendNativeTokenAmountBN.plus(
                utxo.balance,
              );
              sendNativeTokenAmountValueBN = sendNativeTokenAmountValueBN.plus(
                utxo.balanceValue,
              );
              return {
                from: account.address,
                to: utxo.address,
                isNative: true,
                tokenIdOnNetwork: '',
                name: nativeToken.name,
                icon: nativeToken.logoURI ?? '',
                amount: utxo.balance,
                amountValue: utxo.balanceValue,
                symbol: network.symbol,
              };
            }),
            receives: [],
            utxoFrom,
            utxoTo: originalUtxoTo,
          },
        },
      ];
    }

    const totalFeeInNative = new BigNumber(encodedTx.fee)
      .shiftedBy(-1 * network.feeMeta.decimals)
      .toFixed();

    return {
      txid: '',
      owner: account.address,
      signer: account.address,
      nonce: 0,
      actions,
      status: EDecodedTxStatus.Pending,
      networkId: this.networkId,
      accountId: this.accountId,
      xpub: (account as IDBUtxoAccount).xpub,
      extraInfo: null,
      encodedTx,
      totalFeeInNative,
      nativeAmount: sendNativeTokenAmountBN.toFixed(),
      nativeAmountValue: sendNativeTokenAmountValueBN.toFixed(),
    };
  }

  // Whether the signer signs exactly the inputs in `inputsToSign`, each with
  // the sighash type that input declares. A SIGHASH_SINGLE confirm page is
  // only truthful under that guarantee, and without it an input outside the
  // request has to commit to every output as well.
  // - Software keyrings sign nothing but the requested inputs, as declared.
  // - Keystone results are verified against the declared types and reduced
  //   to the requested inputs (verifyKeystonePsbt).
  // - OneKey firmware signs every input that carries one of its key
  //   derivations, always with SIGHASH_DEFAULT; Ledger signs every input
  //   that matches its wallet policy, with the type the input declares.
  isPsbtSignerBoundToRequest(): boolean {
    const { keyring } = this;
    return (
      keyring.isKeyringHd() ||
      keyring.isKeyringImported() ||
      keyring instanceof KeyringHardwareKeystone
    );
  }

  async buildDecodedPsbtTx(params: IBuildDecodedTxParams): Promise<IDecodedTx> {
    const { unsignedTx } = params;
    const encodedTx = unsignedTx.encodedTx as IEncodedTxBtc;
    const { inputs, outputs, inputsToSign } = encodedTx;

    if (
      !inputsToSign ||
      (Array.isArray(inputsToSign) && !inputsToSign.length)
    ) {
      throw new OneKeyInternalError('inputsToSign is empty');
    }

    const network = await this.getNetwork();
    const account = await this.getAccount();
    const nativeToken = await this.backgroundApi.serviceToken.getToken({
      accountId: this.accountId,
      networkId: this.networkId,
      tokenIdOnNetwork: '',
    });

    if (!nativeToken) {
      throw new OneKeyInternalError('Native token not found');
    }

    // BTC has no server simulation: this decode is all the user sees before
    // signing. It is derived from what the requested signatures commit to,
    // and throws for a request whose commitment cannot back a display. It
    // runs first: nothing below may read an input index it has not accepted.
    const psbtNetwork = toPsbtNetwork(network);
    const utxoAccount = account as IDBUtxoAccount;
    const psbt = Psbt.fromHex(checkIsDefined(encodedTx.psbtHex), {
      network: psbtNetwork,
    });
    const authorization = buildBtcPsbtAuthorization({
      psbt,
      psbtNetwork,
      inputsToSign,
      ownedAddresses: buildOwnedAddressesForBatchDisplay({
        primaryAddress: account.address,
        addressMaps: [
          utxoAccount.addresses,
          utxoAccount.customAddresses,
          utxoAccount.findAddresses,
        ],
      }),
      isSignerBoundToRequest: this.isPsbtSignerBoundToRequest(),
    });

    const { allUtxoList } = await this._collectUTXOsInfoByApi();

    const utxoFrom: {
      address: string;
      balance: string;
      balanceValue: string;
      symbol: string;
      isMine: boolean;
    }[] = [];

    inputsToSign.forEach((inputToSign) => {
      const index = inputToSign.index;
      const input = inputs[index];
      const existUtxo = allUtxoList?.find(
        (i) => i.txid === input.txid && i.vout === input.vout,
      );
      if (existUtxo) {
        utxoFrom.push({
          address: input.address,
          balance: new BigNumber(input.value)
            .shiftedBy(-network.decimals)
            .toFixed(),
          balanceValue: input.value,
          symbol: network.symbol,
          isMine: true,
        });
      }
    });

    const toUtxoAddressInfo = (transfer: {
      address: string;
      value: string;
    }) => ({
      address: transfer.address,
      balance: new BigNumber(transfer.value)
        .shiftedBy(-network.decimals)
        .toFixed(),
      balanceValue: transfer.value,
      symbol: network.symbol,
      isMine: transfer.address === account.address,
    });

    const originalUtxoTo = outputs.map(toUtxoAddressInfo);

    const displayTransfers = buildBtcPsbtDisplayTransfers({
      authorization,
      // An output that has no address is named by its script, read from the
      // psbt being signed.
      outputs: outputs.map((output, index) => {
        const script = psbt.txOutputs[index]?.script;
        return output.address || !script
          ? output
          : { ...output, scriptAsm: getBtcOutputScriptAsm(script) };
      }),
    });
    const utxoTo = displayTransfers.sends.map((transfer) => ({
      ...toUtxoAddressInfo(transfer),
      scriptAsm: transfer.scriptAsm,
    }));
    const utxoReceives = displayTransfers.receives.map(toUtxoAddressInfo);

    let sendNativeTokenAmountBN = new BigNumber(0);
    let sendNativeTokenAmountValueBN = new BigNumber(0);
    const actions: IDecodedTxAction[] = [
      {
        type: EDecodedTxActionType.ASSET_TRANSFER,
        assetTransfer: {
          from: utxoFrom.length ? utxoFrom[0].address : inputs[0].address,
          to: utxoTo[0]?.address ?? '',
          sends: utxoTo.map((utxo) => ({
            from: account.address,
            to: utxo.address,
            ...(utxo.scriptAsm === undefined
              ? {}
              : { toScript: utxo.scriptAsm }),
            isNative: true,
            tokenIdOnNetwork: '',
            name: nativeToken.name,
            icon: nativeToken.logoURI ?? '',
            amount: utxo.balance,
            amountValue: utxo.balanceValue,
            symbol: network.symbol,
          })),
          // Only a SIGHASH_SINGLE signature has receives: the output it
          // commits to. The paying counterparty is not part of the commitment.
          receives: utxoReceives.map((utxo) => ({
            from: '',
            to: utxo.address,
            isNative: true,
            tokenIdOnNetwork: '',
            name: nativeToken.name,
            icon: nativeToken.logoURI ?? '',
            amount: utxo.balance,
            amountValue: utxo.balanceValue,
            symbol: network.symbol,
          })),
          utxoFrom,
          utxoTo: originalUtxoTo,
        },
      },
    ];
    const shouldCalculateNativeTokenAmount = utxoFrom.length >= 1;
    utxoTo.forEach((utxo) => {
      if (!utxo.isMine && shouldCalculateNativeTokenAmount) {
        sendNativeTokenAmountBN = sendNativeTokenAmountBN.plus(utxo.balance);
        sendNativeTokenAmountValueBN = sendNativeTokenAmountValueBN.plus(
          utxo.balanceValue,
        );
      }
    });

    const totalFeeInNative = new BigNumber(encodedTx.fee)
      .shiftedBy(-1 * network.feeMeta.decimals)
      .toFixed();

    return {
      txid: '',
      owner: account.address,
      signer: account.address,
      nonce: 0,
      actions,
      status: EDecodedTxStatus.Pending,
      networkId: this.networkId,
      accountId: this.accountId,
      xpub: (account as IDBUtxoAccount).xpub,
      extraInfo: null,
      encodedTx,
      totalFeeInNative,
      nativeAmount: sendNativeTokenAmountBN.toFixed(),
      nativeAmountValue: sendNativeTokenAmountValueBN.toFixed(),
      isPsbt: true,
    };
  }

  override async buildEncodedTx(
    params: IBuildEncodedTxParams,
  ): Promise<IEncodedTxBtc> {
    const { transfersInfo, specifiedFeeRate } = params;

    if (!transfersInfo || isEmpty(transfersInfo)) {
      throw new OneKeyInternalError('transfersInfo is required');
    }

    return this._buildEncodedTxFromTransfer({
      transfersInfo,
      specifiedFeeRate,
    });
  }

  override async buildBulkSendEncodedTxs(params: {
    transfersInfo: ITransferInfo[];
  }): Promise<{
    encodedTxs: IEncodedTxBtc[];
    transfersInfoChunks: ITransferInfo[][];
    ataCount?: number;
  }> {
    const { transfersInfo } = params;

    if (!transfersInfo || transfersInfo.length === 0) {
      throw new OneKeyLocalError('transfersInfo is required');
    }

    const { bulkSendMaxTransfersPerTx } = await this.getVaultSettings();
    const transfersInfoChunks = bulkSendUtils.chunkBulkSendTransfers(
      transfersInfo,
      bulkSendMaxTransfersPerTx,
    );
    const encodedTxs: IEncodedTxBtc[] = [];
    for (const chunk of transfersInfoChunks) {
      encodedTxs.push(
        await this._buildEncodedTxFromBatchTransfer({ transfersInfo: chunk }),
      );
    }

    return { encodedTxs, transfersInfoChunks };
  }

  override async refreshUnsignedTxBeforeBatchSign(
    unsignedTx: IUnsignedTxPro,
  ): Promise<IUnsignedTxPro> {
    // Rebuild the transaction with fresh UTXOs from the network
    // to avoid double-spend when sending multiple chunked BTC transactions
    if (!unsignedTx.transfersInfo || isEmpty(unsignedTx.transfersInfo)) {
      return unsignedTx;
    }
    // Preserve the user-selected fee rate from the existing encoded tx
    // fee/txSize gives sat/vbyte, must convert to BTC/vbyte for _buildTransferParamsWithCoinSelector
    const network = await this.getNetwork();
    let specifiedFeeRate: string | undefined;
    const existingEncodedTx = unsignedTx.encodedTx as IEncodedTxBtc;
    if (existingEncodedTx?.fee && existingEncodedTx?.txSize) {
      specifiedFeeRate = new BigNumber(existingEncodedTx.fee)
        .div(existingEncodedTx.txSize)
        .shiftedBy(-network.feeMeta.decimals)
        .toFixed();
    }
    // Clear the UTXO cache to ensure fresh UTXOs are fetched
    this.clearUtxoCaches();
    const encodedTx = await this._buildEncodedTxFromBatchTransfer({
      transfersInfo: unsignedTx.transfersInfo,
      specifiedFeeRate,
    });
    const newUnsignedTx = await this._buildUnsignedTxFromEncodedTx({
      encodedTx,
      transfersInfo: unsignedTx.transfersInfo,
    });
    // Preserve transfersInfo, uuid, accountId, networkId, indexedAccountId
    // from the original unsignedTx, as _buildUnsignedTxFromEncodedTx returns a new object
    return {
      ...unsignedTx,
      ...newUnsignedTx,
    };
  }

  override async checkSignedTxBroadcastStatus({
    signedTx,
    isAcceptedByNode,
  }: {
    signedTx: ISignedTxPro;
    attemptedAt: number;
    isAcceptedByNode?: boolean;
  }): Promise<ESignedTxBroadcastStatus> {
    return this.checkSignedTxBroadcastStatusByTxDetails({
      signedTx,
      isAcceptedByNode,
    });
  }

  // Two txs that spend the same output cannot both confirm. Coin selection
  // that ran after the earlier payload reached the mempool picks other
  // outputs (its change included), and that tx would pay the same
  // recipients a second time. A payload whose inputs are not on record
  // proves nothing, so it is sent again rather than replaced.
  override async isUnsignedTxConflictingWithSignedTx({
    unsignedTx,
    signedTx,
  }: {
    unsignedTx: IUnsignedTxPro;
    signedTx: ISignedTxPro;
  }): Promise<boolean> {
    const signedInputs = (signedTx.encodedTx as IEncodedTxBtc | null)?.inputs;
    const inputs = (unsignedTx.encodedTx as IEncodedTxBtc | null)?.inputs;
    if (!Array.isArray(signedInputs) || !Array.isArray(inputs)) {
      return false;
    }
    const signedOutpoints = new Set(
      signedInputs.map((input) => `${input.txid}:${input.vout}`),
    );
    return inputs.some((input) =>
      signedOutpoints.has(`${input.txid}:${input.vout}`),
    );
  }

  override async buildUnsignedTx(
    params: IBuildUnsignedTxParams,
  ): Promise<IUnsignedTxPro> {
    const transfersInfo =
      params.transferPayload?.isMaxSend === true &&
      params.transfersInfo?.length === 1
        ? [{ ...params.transfersInfo[0], isMaxSend: true }]
        : params.transfersInfo;
    const encodedTx =
      (params.encodedTx as IEncodedTxBtc) ??
      (await this.buildEncodedTx({ ...params, transfersInfo }));

    if (encodedTx) {
      const isMaxSweep =
        transfersInfo?.[0]?.isMaxSend === true &&
        encodedTx.outputsForCoinSelect?.[0]?.type ===
          EOutputsTypeForCoinSelect.SendMax;
      return this._buildUnsignedTxFromEncodedTx({
        encodedTx,
        transfersInfo: isMaxSweep
          ? [
              {
                ...transfersInfo[0],
                maxSendUtxoKeys: encodedTx.inputsForCoinSelect.map(
                  ({ txId, vout }) => `${txId}:${vout}`,
                ),
              },
            ]
          : (transfersInfo ?? []),
      });
    }
    throw new OneKeyInternalError();
  }

  override async updateUnsignedTx(options: {
    unsignedTx: IUnsignedTxPro;
    feeInfo?: IFeeInfoUnit | undefined;
  }): Promise<IUnsignedTxPro> {
    const { unsignedTx, feeInfo } = options;
    let encodedTxNew = unsignedTx.encodedTx as IEncodedTxBtc;
    const { psbtHex, inputsToSign } = encodedTxNew;
    const isPsbtTx = psbtHex && inputsToSign;
    if (feeInfo && !isPsbtTx) {
      if (!unsignedTx.transfersInfo || isEmpty(unsignedTx.transfersInfo)) {
        throw new OneKeyInternalError('transfersInfo is required');
      }

      encodedTxNew = await this._attachFeeInfoToEncodedTx({
        encodedTx: unsignedTx.encodedTx as IEncodedTxBtc,
        transfersInfo: unsignedTx.transfersInfo,
        feeInfo,
      });
    }

    unsignedTx.encodedTx = encodedTxNew;

    return Promise.resolve(unsignedTx);
  }

  async _attachFeeInfoToEncodedTx({
    encodedTx,
    feeInfo,
    transfersInfo,
  }: {
    encodedTx: IEncodedTxBtc;
    feeInfo: IFeeInfoUnit;
    transfersInfo: ITransferInfo[];
  }) {
    const network = await this.getNetwork();

    if (feeInfo.feeUTXO?.feeRate) {
      const feeRate = new BigNumber(feeInfo.feeUTXO.feeRate)
        .shiftedBy(-network.feeMeta.decimals)
        .toFixed();

      if (typeof feeRate === 'string') {
        return this._buildEncodedTxFromTransfer({
          transfersInfo,
          specifiedFeeRate: feeRate,
        });
      }
    }

    return Promise.resolve(encodedTx);
  }

  async getBtcForkNetwork() {
    return getBtcForkNetwork(
      (await this.getCoreApiNetworkInfo()).networkChainCode,
    );
  }

  override validatePrivateKey(): Promise<IPrivateKeyValidation> {
    return Promise.resolve({
      isValid: false, // BTC does not support private key, current support xprvt only
    });
  }

  override async validateXpub(xpub: string): Promise<IXpubValidation> {
    const btcForkNetwork = await this.getBtcForkNetwork();
    return Promise.resolve(this.coreApi.validateXpub({ xpub, btcForkNetwork }));
  }

  override async validateXprvt(xprvt: string): Promise<IXprvtValidation> {
    const btcForkNetwork = await this.getBtcForkNetwork();
    return Promise.resolve(
      this.coreApi.validateXprvt({ xprvt, btcForkNetwork }),
    );
  }

  override async validateAddress(address: string) {
    return validateBtcAddress({
      address,
      network: await this.getBtcForkNetwork(),
    });
  }

  override async validateGeneralInput(
    params: IValidateGeneralInputParams,
  ): Promise<IGeneralInputValidation> {
    const { result, inputDecoded: input } =
      await this.baseValidateGeneralInput(params);

    if (result.addressResult?.isValid && result.addressResult?.encoding) {
      const settings = await this.getVaultSettings();
      const items = Object.values(settings.accountDeriveInfo);
      result.deriveInfoItems = items.filter(
        (item) =>
          item.addressEncoding &&
          result.addressResult?.encoding === item.addressEncoding,
      );
    } else {
      // build deriveItems
      let xpub = '';
      if (result.xpubResult?.isValid) {
        // xpub from input
        xpub = input;
      }
      const network = await this.getBtcForkNetwork();
      if (!xpub && result.xprvtResult?.isValid) {
        // xpub from xprvt(input)
        ({ xpub } = getBtcXpubFromXprvt({
          network,
          privateKeyRaw: convertBtcXprvtToHex({ xprvt: input }),
        }));
      }
      if (xpub) {
        // encoding list from xpub
        const { supportEncodings } = getBtcXpubSupportedAddressEncodings({
          xpub,
          network,
        });

        if (supportEncodings && supportEncodings.length) {
          const settings = await this.getVaultSettings();
          const items = Object.values(settings.accountDeriveInfo);
          result.deriveInfoItems = items.filter(
            (item) =>
              item.addressEncoding &&
              supportEncodings.includes(item.addressEncoding),
          );
        }
      }
    }

    return result;
  }

  override verifyMessage(
    params: IVerifyMessageParams,
  ): Promise<{ valid: boolean }> {
    const valid = verifyBitcoinMessage({
      message: params.message,
      signature: params.signature,
      format: params.format ?? '',
      address: params.address,
    });
    return Promise.resolve({ valid });
  }

  private parseAddressEncodings(
    addresses: string[],
  ): Promise<Array<EAddressEncodings | undefined>> {
    return Promise.all(
      addresses.map((address) => this.validateAddress(address)),
    ).then((results) => results.map((i) => i.encoding));
  }

  private async getCoinSelectTxType(address: string) {
    const encoding = (await this.parseAddressEncodings([address]))[0];
    if (encoding) {
      return getCoinSelectTxType(encoding);
    }
    throw new OneKeyLocalError('getCoinSelectTxType ERROR: Invalid encoding');
  }

  override keyringMap: IKeyringMap = {
    hd: KeyringHd,
    qr: KeyringQr,
    hw: KeyringHardware,
    hwLedger: KeyringHardwareLedger,
    hwTrezor: KeyringHardwareTrezor,
    hwKeystone: KeyringHardwareKeystone,
    imported: KeyringImported,
    watching: KeyringWatching,
    external: KeyringWatching,
  };

  async _buildEncodedTxFromTransfer(params: {
    transfersInfo: ITransferInfo[];
    specifiedFeeRate?: string;
  }): Promise<IEncodedTxBtc> {
    const { transfersInfo } = params;
    if (transfersInfo.length === 1) {
      const transferInfo = transfersInfo[0];
      if (!transferInfo.to) {
        throw new OneKeyLocalError(
          'buildEncodedTx ERROR: transferInfo.to is missing',
        );
      }
    }
    return this._buildEncodedTxFromBatchTransfer(params);
  }

  async _buildEncodedTxFromBatchTransfer(params: {
    transfersInfo: ITransferInfo[];
    specifiedFeeRate?: string;
  }): Promise<IEncodedTxBtc> {
    const { transfersInfo } = params;
    const transferInfo = transfersInfo[0];
    const account = (await this.getAccount()) as IDBUtxoAccount;
    const {
      inputs,
      outputs,
      fee,
      txSize,
      inputsForCoinSelect,
      outputsForCoinSelect,
    } = await this._buildTransferParamsWithCoinSelector(params);

    if (!inputs || !outputs || isNil(fee)) {
      throw new InsufficientBalance({
        message: appLocale.intl.formatMessage({
          id: ETranslations.send_toast_btc_fork_insufficient_fund,
        }),
      });
    }

    return {
      inputs: inputs.map(
        ({
          txid,
          amount,
          ...keep
        }: {
          txid: string;
          amount: string;
          vout: number;
          coinbase: boolean;
          own: boolean;
          confirmations: number;
          required?: boolean;
        }) => ({
          address: account.address,
          path: '',
          ...keep,
          txid,
          value: amount,
        }),
      ),
      outputs: outputs.map(
        ({
          type,
          amount,
          address,
          path,
          script,
        }: {
          type?: string;
          amount?: string;
          address?: string;
          path?: string;
          script?: string;
        }) => {
          const valueText = amount;

          // OP_RETURN output
          if (
            type === 'opreturn' &&
            valueText &&
            new BigNumber(valueText).eq(0) &&
            !address &&
            script === transferInfo.opReturn
          ) {
            return {
              address: '',
              value: valueText,
              payload: {
                opReturn: transferInfo.opReturn,
              },
            };
          }

          if (!valueText || new BigNumber(valueText).lte(0)) {
            throw new OneKeyLocalError(
              'buildEncodedTxFromBatchTransfer ERROR: Invalid value',
            );
          }

          if (!address) {
            throw new OneKeyLocalError(
              'buildEncodedTxFromBatchTransfer ERROR: Invalid output address',
            );
          }

          if (type === 'payment') {
            return {
              address,
              value: valueText,
            };
          }

          if (type === 'change') {
            if (!path) {
              throw new OneKeyLocalError(
                'buildEncodedTxFromBatchTransfer ERROR: Invalid change path',
              );
            }
            return {
              address,
              value: valueText,
              payload: {
                isChange: true,
                bip44Path: path,
              },
            };
          }

          throw new OneKeyLocalError(
            'buildEncodedTxFromBatchTransfer ERROR: Invalid output type',
          );
        },
      ),
      inputsForCoinSelect,
      outputsForCoinSelect,
      fee: fee.toString(),
      txSize,
    };
  }

  async _buildTransferParamsWithCoinSelector({
    transfersInfo,
    specifiedFeeRate,
  }: {
    transfersInfo: ITransferInfo[];
    specifiedFeeRate?: string;
  }) {
    const network = await this.getNetwork();
    if (!transfersInfo.length) {
      throw new OneKeyLocalError(
        'buildTransferParamsWithCoinSelector ERROR: transferInfos is required',
      );
    }

    const isBatchTransfer = transfersInfo.length > 1;

    let { utxoList: utxosInfo } = await this._collectUTXOsInfoByApi();

    // Coin Control: Filter UTXOs if manually selected
    const selectedUtxoKeys = transfersInfo[0]?.selectedUtxoKeys;
    const utxoSelectionStrategy =
      transfersInfo[0]?.utxoSelectionStrategy ?? EUtxoSelectionStrategy.Default;
    const totalUtxoCount = utxosInfo.length;

    const hasSelectedUtxos = selectedUtxoKeys && selectedUtxoKeys.length > 0;
    // btc find-address feature: claimed off-gap UTXOs are not part of the
    // gap-scanned pool, merge them in ONLY when the user explicitly made a
    // coin-control selection, the selection filter below then decides what
    // gets spent. Sends without a selection never see claimed UTXOs.
    const { utxoList: claimedUtxos } = hasSelectedUtxos
      ? await this._collectClaimedUtxosInfo()
      : { utxoList: [] as IUtxoInfo[] };
    utxosInfo = buildBtcSendUtxoPool({
      poolUtxos: utxosInfo,
      claimedUtxos,
      selectedUtxoKeys,
    });
    if (hasSelectedUtxos) {
      const selectedKeysSet = new Set(selectedUtxoKeys);
      utxosInfo = utxosInfo.filter((utxo) => {
        const utxoKey = `${utxo.txid}:${utxo.vout}`;
        return selectedKeysSet.has(utxoKey);
      });

      if (utxosInfo.length === 0) {
        throw new InsufficientBalance({
          info: {
            symbol: network.symbol,
          },
        });
      }

      // never log claimed (find-address) outpoints: a txid:vout resolves
      // on-chain back to the user's hidden address
      const claimedUtxoKeys = new Set(claimedUtxos.map(buildUtxoKey));
      defaultLogger.transaction.send.coinControlSelected({
        network: network.id,
        selectedUtxoCount: utxosInfo.length,
        totalUtxoCount,
        selectedUtxoKeys: selectedUtxoKeys.filter(
          (key) => !claimedUtxoKeys.has(key),
        ),
      });
    }

    // Determine if UTXOs should be marked as required (must be used)
    // ForceSelected: all selected UTXOs must be included in the transaction
    // Default: coin selector algorithm decides which UTXOs to use
    const forceUseAllSelectedUtxos =
      hasSelectedUtxos &&
      utxoSelectionStrategy === EUtxoSelectionStrategy.ForceSelected;

    // Select the slowest fee rate as default, otherwise the UTXO selection
    // would be failed.
    // SpecifiedFeeRate is from UI layer and is in BTC/byte, convert it to sats/byte
    const feeRate =
      typeof specifiedFeeRate !== 'undefined'
        ? new BigNumber(specifiedFeeRate)
            .shiftedBy(network.feeMeta.decimals)
            .toFixed()
        : (await this._getFeeRate())[1];

    let inputsForCoinSelect: ICoinSelectUTXO[] = utxosInfo.map(
      ({ txid, vout, value, address, path, confirmations }) => ({
        txId: txid,
        vout,
        value: parseInt(value, 10),
        amount: new BigNumber(parseInt(value, 10)).toFixed(),
        address,
        path,
        confirmations,
        required: forceUseAllSelectedUtxos ? true : undefined,
      }),
    );

    let outputsForCoinSelect: IOutputsForCoinSelect = [];

    if (isBatchTransfer) {
      outputsForCoinSelect = transfersInfo.map(({ to, amount }) => ({
        type: EOutputsTypeForCoinSelect.Payment,
        address: to,
        value: parseInt(
          new BigNumber(amount).shiftedBy(network.decimals).toFixed(),
          10,
        ),
        amount: new BigNumber(amount).shiftedBy(network.decimals).toFixed(),
      }));
    } else {
      const transferInfo = transfersInfo[0];
      const { to, amount } = transferInfo;

      const allUtxoAmount = utxosInfo
        .reduce((v, { value }) => v.plus(value), new BigNumber('0'))
        .shiftedBy(-network.decimals);

      if (allUtxoAmount.lt(amount)) {
        throw new InsufficientBalance({
          info: {
            symbol: network.symbol,
          },
        });
      }

      let max = allUtxoAmount.lte(amount);

      // "Max" asks for the balance the send form showed. On some networks that balance counts confirmed coins only,
      // while the coin list also has the ones that just arrived: the amount is then what the confirmed coins add up
      // to, a little below the whole list, and it would be paid as a plain amount, its fee drawn from the new coins
      // or, where they can't cover it, not paid at all. Those confirmed coins are what "Max" means to sweep, and what
      // the confirm page shows leaving. Only for an amount picked with "Max": a typed one is paid as typed.
      if (transferInfo.isMaxSend === true && transferInfo.maxSendUtxoKeys) {
        // A rebuild, for another fee or right before signing: the coins the user reviewed, all of them or none. A new
        // confirmation or arrival must neither add to the sweep nor turn it into a payment of the full amount.
        const sweptUtxoKeys = new Set(transferInfo.maxSendUtxoKeys);
        inputsForCoinSelect = inputsForCoinSelect.filter((input) =>
          sweptUtxoKeys.has(`${input.txId}:${input.vout}`),
        );
        if (inputsForCoinSelect.length !== sweptUtxoKeys.size) {
          throw new InsufficientBalance({
            info: {
              symbol: network.symbol,
            },
          });
        }
        max = true;
      } else if (!max && transferInfo.isMaxSend === true) {
        const confirmedInputs = inputsForCoinSelect.filter(
          (input) => Number(input.confirmations) > 0,
        );
        const confirmedAmount = confirmedInputs
          .reduce((v, input) => v.plus(input.value), new BigNumber('0'))
          .shiftedBy(-network.decimals);
        if (confirmedAmount.eq(amount)) {
          inputsForCoinSelect = confirmedInputs;
          max = true;
        }
      }

      const value = new BigNumber(amount).shiftedBy(network.decimals).toFixed();

      outputsForCoinSelect = [
        max
          ? { address: to, type: EOutputsTypeForCoinSelect.SendMax }
          : {
              type: EOutputsTypeForCoinSelect.Payment,
              address: to,
              value: parseInt(value, 10),
              amount: value,
            },
      ];

      if (
        transferInfo.opReturn &&
        typeof transferInfo.opReturn === 'string' &&
        transferInfo.opReturn.length
      ) {
        outputsForCoinSelect.push({
          address: '',
          value: 0,
          amount: '0',
          script: transferInfo.opReturn,
          type: EOutputsTypeForCoinSelect.OpReturn,
          dataHex: Buffer.from(transferInfo.opReturn, 'ascii').toString('hex'),
        });
      }
    }

    // transfer output + maybe opReturn output
    if (!isBatchTransfer && outputsForCoinSelect.length > 2) {
      throw new OneKeyLocalError('single transfer should only have one output');
    }
    const btcForkNetwork = await this.getBtcForkNetwork();
    const dbAccount = (await this.getAccount()) as IDBUtxoAccount;
    const txType = await this.getCoinSelectTxType(dbAccount.address);
    const changeAddress = await this.getChangeAddress({ dbAccount });
    const { inputs, outputs, fee, bytes } = coinSelectWithWitness({
      inputsForCoinSelect,
      outputsForCoinSelect,
      feeRate,
      network: btcForkNetwork,
      changeAddress,
      txType,
      sortingStrategy: transfersInfo[0]?.opReturn ? 'none' : undefined,
    });

    if (hasSelectedUtxos) {
      console.log('Coin Control: Coin selection result', {
        inputs,
        outputs,
        fee,
        bytes,
        strategy: utxoSelectionStrategy,
      });
      defaultLogger.transaction.send.coinControlResult({
        network: network.id,
        inputCount: inputs?.length,
        outputCount: outputs?.length,
        fee,
        txSize: bytes,
        strategy: utxoSelectionStrategy,
      });
    }

    return {
      inputs,
      outputs,
      fee,
      inputsForCoinSelect,
      outputsForCoinSelect,
      feeRate,
      txSize: bytes,
    };
  }

  async _buildUnsignedTxFromEncodedTx({
    encodedTx,
    transfersInfo,
  }: {
    encodedTx: IEncodedTxBtc;
    transfersInfo: ITransferInfo[];
  }): Promise<IUnsignedTxPro> {
    const {
      inputs,
      outputs,
      inputsForCoinSelect,
      txSize: encodedTxTxSize,
    } = encodedTx;

    let txSize = encodedTxTxSize;
    if (!txSize) {
      txSize = BTC_TX_PLACEHOLDER_VSIZE;
      const inputsInUnsignedTx: ITxInput[] = [];
      for (const input of inputs) {
        const value = new BigNumber(input.value);
        inputsInUnsignedTx.push({
          address: input.address,
          value,
          utxo: { txid: input.txid, vout: input.vout, value },
        });
      }
      const selectedInputs = inputsForCoinSelect?.filter((input) =>
        inputsInUnsignedTx.some(
          (i) => i.utxo?.txid === input.txId && i.utxo.vout === input.vout,
        ),
      );
      if (Number(selectedInputs?.length) > 0 && outputs.length > 0) {
        txSize = estimateTxSize(
          selectedInputs ?? [],
          outputs.map((o) => ({
            type: EOutputsTypeForCoinSelect.Payment,
            address: o.address,
            value: parseInt(o.value, 10),
          })) ?? [],
        );
      }
    }

    const ret: IUnsignedTxPro = {
      txSize,
      encodedTx,
      transfersInfo,
    };

    return Promise.resolve(ret);
  }

  _getFeeRate = memoizee(
    async () => {
      try {
        const feeInfo = await this.backgroundApi.serviceGas.estimateFee({
          accountId: this.accountId,
          networkId: this.networkId,
          accountAddress: await this.getAccountAddress(),
        });
        const { feeUTXO } = feeInfo;
        if (!feeUTXO || isEmpty(feeUTXO)) {
          throw new OneKeyInternalError(
            appLocale.intl.formatMessage({
              id: ETranslations.feedback_failed_to_fetch_fee_rate,
            }),
          );
        }
        const fees = feeUTXO.map((item) =>
          new BigNumber(item.feeRate ?? 0).toFixed(0),
        );
        // Find the index of the first negative fee.
        let negativeIndex = fees.findIndex((val) => new BigNumber(val).lt(0));

        // Keep replacing if there is any negative fee in the array.
        while (negativeIndex >= 0) {
          let leftIndex = negativeIndex - 1;
          let rightIndex = negativeIndex + 1;

          // eslint-disable-next-line no-constant-condition
          while (true) {
            if (leftIndex >= 0 && new BigNumber(fees[leftIndex]).gte(0)) {
              fees[negativeIndex] = fees[leftIndex];
              break;
            }

            if (
              rightIndex < fees.length &&
              new BigNumber(fees[rightIndex]).gte(0)
            ) {
              fees[negativeIndex] = fees[rightIndex];
              break;
            }

            // Move pointers to expand searching range.
            leftIndex -= 1;
            rightIndex += 1;

            if (leftIndex < 0 && rightIndex >= fees.length) {
              break;
            }
          }

          // Find the next negative fee after replacement.
          negativeIndex = fees.findIndex((val) => new BigNumber(val).lt(0));
        }

        return fees.toSorted((a, b) =>
          new BigNumber(a).comparedTo(new BigNumber(b)),
        );
      } catch (e) {
        console.error(e);
        throw new OneKeyInternalError(
          appLocale.intl.formatMessage({
            id: ETranslations.feedback_failed_to_fetch_fee_rate,
          }),
        );
      }
    },
    {
      promise: true,
      max: 1,
      maxAge: 1000 * 30,
    },
  );

  // collectTxs by blockbook api or proxy api
  async collectTxsByApi(txids: string[]): Promise<{
    [txid: string]: string; // rawTx string
  }> {
    const lookup: {
      [txid: string]: string; // rawTx string
    } = {};

    const txs = await this.backgroundApi.serviceSend.getRawTransactions({
      networkId: this.networkId,
      txids,
    });

    Object.keys(txs).forEach((txid) => (lookup[txid] = txs[txid].rawTx));

    return lookup;
  }

  _collectUTXOsInfoByApiWithCache = memoizee(
    async (withCheckInscription: boolean) => {
      try {
        const { utxoList, frozenUtxoList, allUtxoList } =
          await this.backgroundApi.serviceAccountProfile.fetchAccountDetails({
            networkId: this.networkId,
            accountId: this.accountId,
            withUTXOList: true,
            withFrozenBalance: true,
            withCheckInscription,
            withUTXOBlockTime: true,
          });
        if (!utxoList) {
          throw new OneKeyInternalError(
            appLocale.intl.formatMessage({
              id: ETranslations.feedback_failed_to_get_utxos,
            }),
          );
        }
        return { utxoList, frozenUtxoList, allUtxoList };
      } catch (_e) {
        throw new OneKeyInternalError(
          appLocale.intl.formatMessage({
            id: ETranslations.feedback_failed_to_get_utxos,
          }),
        );
      }
    },
    {
      promise: true,
      max: 1,
      maxAge: timerUtils.getTimeDurationMs({ seconds: 30 }),
    },
  );

  async _collectUTXOsInfoByApi() {
    const withCheckInscription =
      await this.backgroundApi.serviceSetting.getEffectiveInscriptionProtection(
        {
          networkId: this.networkId,
          accountId: this.accountId,
        },
      );
    return this._collectUTXOsInfoByApiWithCache(withCheckInscription);
  }

  // btc find-address feature: claimed off-gap addresses are outside the
  // server xpub gap scan, attach them to history list/detail requests as
  // `accountAddressArray` so the server merges them into the account's
  // address set (direction/amount/dedupe are all computed server-side).
  // Detail requests with tx context carry `txInvolvedAddresses` to narrow
  // the set to the claimed addresses the tx touches; list requests,
  // context-less detail requests and empty narrowing results send the
  // full claimed set (always a safe superset server-side).
  override async buildFetchHistoryListParams(params: {
    accountId: string;
    networkId: string;
    accountAddress: string;
    txInvolvedAddresses?: string[];
  }): Promise<{ accountAddressArray?: string[] }> {
    let dbAccount: IDBUtxoAccount;
    try {
      dbAccount = (await this.backgroundApi.serviceAccount.getDBAccount({
        accountId: this.accountId,
      })) as IDBUtxoAccount;
    } catch {
      // never let a DB read failure break history fetching; the pure
      // builder below stays outside the guard so its bugs surface
      return {};
    }
    const accountAddressArray = buildAccountAddressArrayParam({
      findAddresses: dbAccount.findAddresses,
      txInvolvedAddresses: params.txInvolvedAddresses,
    });
    return accountAddressArray ? { accountAddressArray } : {};
  }

  // btc find-address feature: claimed off-gap addresses are never returned
  // by the xpub gap scan, query them one address at a time and stamp the
  // locally known path. Kept outside _collectUTXOsInfoByApiWithCache so the
  // normal send pool never contains them implicitly.
  _collectClaimedUtxosWithCache = memoizee(
    async (withCheckInscription: boolean) => {
      const dbAccount = (await this.backgroundApi.serviceAccount.getDBAccount({
        accountId: this.accountId,
      })) as IDBUtxoAccount;
      const findAddresses = dbAccount.findAddresses || {};
      const entries = Object.entries(findAddresses);
      const utxoList: IUtxoInfo[] = [];
      const frozenUtxoList: IUtxoInfo[] = [];
      if (!entries.length) {
        return { utxoList, frozenUtxoList };
      }
      await Promise.all(
        entries.map(async ([relPath, address]) => {
          try {
            const resp =
              await this.backgroundApi.serviceAccountProfile.fetchAccountDetails(
                {
                  networkId: this.networkId,
                  accountId: this.accountId,
                  accountAddress: address,
                  queryByAddressOnly: true,
                  withUTXOList: true,
                  withFrozenBalance: true,
                  withCheckInscription,
                  withUTXOBlockTime: true,
                },
              );
            const path = `${dbAccount.path}/${relPath}`;
            const stamp = (utxo: IUtxoInfo): IUtxoInfo => ({
              ...utxo,
              address,
              path,
              isCustomClaimed: true,
            });
            resp.utxoList?.forEach((utxo) => utxoList.push(stamp(utxo)));
            resp.frozenUtxoList?.forEach((utxo) =>
              frozenUtxoList.push(stamp(utxo)),
            );
          } catch (e) {
            // non-fatal: a failed single-address query only makes this
            // claimed UTXO temporarily unavailable for coin control. log
            // the message only: the raw error carries the request config
            // and would write the claimed address into local logs
            console.error(
              'collectClaimedUtxos ERROR:',
              (e as Error | undefined)?.message,
            );
          }
        }),
      );
      return { utxoList, frozenUtxoList };
    },
    {
      promise: true,
      max: 1,
      maxAge: timerUtils.getTimeDurationMs({ seconds: 30 }),
    },
  );

  async _collectClaimedUtxosInfo() {
    const withCheckInscription =
      await this.backgroundApi.serviceSetting.getEffectiveInscriptionProtection(
        {
          networkId: this.networkId,
          accountId: this.accountId,
        },
      );
    return this._collectClaimedUtxosWithCache(withCheckInscription);
  }

  async _getRelPathsToAddressByApi({
    addresses, // addresses in tx.inputs
    account,
    xpubSegwit,
  }: {
    addresses: string[];
    account: INetworkAccount;
    xpubSegwit: string | undefined;
  }) {
    const { utxoList: utxos } = await this._collectUTXOsInfoByApi();

    const pathToAddresses: {
      [fullPath: string]: {
        address: string;
        relPath: string;
        fullPath: string;
      };
    } = {};

    const addressToPath: {
      [address: string]: {
        address: string;
        relPath: string;
        fullPath: string;
      };
    } = {};

    // add all matched addresses from utxos
    for (const utxo of utxos) {
      const { address, path: fullPath } = utxo;
      if (addresses.includes(address)) {
        const relPath = fullPath.split('/').slice(-2).join('/');
        pathToAddresses[fullPath] = {
          address,
          relPath,
          fullPath,
        };
      }
    }

    // btc find-address feature: claimed off-gap addresses are never in the
    // gap-scanned utxo pool above, resolve their paths from findAddresses
    const findAddresses = (account as unknown as IDBUtxoAccount).findAddresses;
    if (findAddresses) {
      for (const [relPath, claimedAddress] of Object.entries(findAddresses)) {
        if (addresses.includes(claimedAddress)) {
          const fullPath = [account.path, relPath].join('/');
          if (!pathToAddresses[fullPath]) {
            pathToAddresses[fullPath] = {
              address: claimedAddress,
              relPath,
              fullPath,
            };
          }
        }
      }
    }

    const isEnabledBtcFreshAddress = await this.isEnabledBtcFreshAddress();

    // always add first account (path=0/0) address
    const firstRelPath = '0/0';
    const firstFullPath = [account.path, firstRelPath].join('/');
    if (!pathToAddresses[firstFullPath]) {
      pathToAddresses[firstFullPath] = {
        address: isEnabledBtcFreshAddress
          ? account.addressDetail.masterAddress || account.address
          : account.address,
        relPath: firstRelPath,
        fullPath: firstFullPath,
      };
    }

    // add current address path into map when btcFreshAddress enabled
    if (
      xpubSegwit &&
      isEnabledBtcFreshAddress &&
      (accountUtils.isHdAccount({ accountId: account.id }) ||
        accountUtils.isHwAccount({ accountId: account.id }) ||
        accountUtils.isQrAccount({ accountId: account.id }))
    ) {
      const currentAddress = account.address;
      const freshAddressesMap =
        await this.backgroundApi.simpleDb.btcFreshAddress.getBTCFreshAddressMap(
          {
            networkId: this.networkId,
            xpubSegwit,
          },
        );
      const currentAddressItem = freshAddressesMap[currentAddress];
      if (currentAddressItem) {
        pathToAddresses[currentAddressItem.path] = {
          address: currentAddress,
          relPath: currentAddressItem.relPath,
          fullPath: currentAddressItem.path,
        };
      }
    }

    const relPaths: string[] = [];

    Object.values(pathToAddresses).forEach((item) => {
      relPaths.push(item.relPath);
      addressToPath[item.address] = cloneDeep(item);
    });

    return {
      relPaths: uniq(relPaths),
      pathToAddresses,
      addressToPath,
    };
  }

  async _collectInfoForSoftwareSign(
    unsignedTx: IUnsignedTxPro,
  ): Promise<[Array<EAddressEncodings | undefined>, Record<string, string>]> {
    const { inputs } = unsignedTx.encodedTx as IEncodedTxBtc;

    const inputAddressesEncodings = await this.parseAddressEncodings(
      inputs.map((i) => i.address),
    );

    const nonWitnessInputPrevTxids = Array.from(
      new Set(
        inputAddressesEncodings
          .map((encoding, index) => {
            if (encoding === EAddressEncodings.P2PKH) {
              return checkIsDefined(inputs[index]).txid;
            }
            return undefined;
          })
          .filter((i) => !!i) as string[],
      ),
    );

    const nonWitnessPrevTxs = await this.collectTxsByApi(
      nonWitnessInputPrevTxids,
    );

    return [inputAddressesEncodings, nonWitnessPrevTxs];
  }

  async prepareBtcSignExtraInfo({
    unsignedTx,
    unsignedMessage,
  }: {
    unsignedTx?: IUnsignedTxPro;
    unsignedMessage?: IUnsignedMessage;
  }): Promise<{
    account: ICoreApiSignAccount;
    btcExtraInfo: ICoreApiSignBtcExtraInfo;
    relPaths?: string[]; // used for get privateKey of other utxo address
  }> {
    const account = await this.getAccount();
    const xpubSegwit = await this.getXpubFromAccount(account);

    let addresses: string[] = [];
    if (unsignedMessage) {
      addresses = [account.address];
    }
    if (unsignedTx) {
      const { inputs, inputsToSign } = unsignedTx.encodedTx as IEncodedTxBtc;
      const emptyInputs: Array<ITxInputToSign | IBtcInput> = [];
      addresses = emptyInputs
        .concat(inputsToSign ?? [], inputs ?? [])
        .filter(Boolean)
        .map((input) => input.address)
        .concat(account.address);
    }

    // TODO generate relPaths from inputs/inputsToSign/inputsForCoinSelect

    const {
      // required for multiple address signing
      relPaths,
      pathToAddresses,
      addressToPath,
    } = await this._getRelPathsToAddressByApi({
      addresses,
      account,
      xpubSegwit,
    });

    const btcExtraInfo: ICoreApiSignBtcExtraInfo = {
      pathToAddresses,
      addressToPath,
    };

    if (unsignedTx) {
      const [inputAddressesEncodings, nonWitnessPrevTxs] =
        await this._collectInfoForSoftwareSign(unsignedTx);
      btcExtraInfo.inputAddressesEncodings = inputAddressesEncodings;
      btcExtraInfo.nonWitnessPrevTxs = nonWitnessPrevTxs;
    }

    const signerAccount: ICoreApiSignAccount = account;

    return { btcExtraInfo, account: signerAccount, relPaths };
  }

  override async getPrivateKeyFromImported(params: {
    input: string;
  }): Promise<{ privateKey: string }> {
    // params.input is xprvt format:
    const input = await decodeSensitiveTextAsync({ encodedText: params.input });

    // result is hex format:
    let privateKey = convertBtcXprvtToHex({ xprvt: input });

    privateKey = await encodeSensitiveTextAsync({ text: privateKey });
    return Promise.resolve({
      privateKey,
    });
  }

  override async getXpubFromAccount(
    networkAccount: INetworkAccount,
  ): Promise<string | undefined> {
    const account = networkAccount as IDBUtxoAccount;
    return account.xpubSegwit || account.xpub;
  }

  override buildEstimateFeeParams(): ReturnType<
    VaultBase['buildEstimateFeeParams']
  > {
    return Promise.resolve({
      encodedTx: undefined,
    });
  }

  override async precheckUnsignedTx(params: {
    unsignedTx: IUnsignedTxPro;
  }): Promise<boolean> {
    const { frozenUtxoList } = await this._collectUTXOsInfoByApi();
    const encodedTx = params.unsignedTx.encodedTx as IEncodedTxBtc;
    const { inputs } = encodedTx;
    if (Array.isArray(frozenUtxoList) && frozenUtxoList.length > 0) {
      if (
        inputs.some((input) =>
          frozenUtxoList.find(
            (u) => u.txid === input.txid && u.vout === input.vout,
          ),
        )
      ) {
        throw new OneKeyInternalError({
          key: ETranslations.feedback_unable_to_send_protected_ordinals,
        });
      }
    }
    return true;
  }

  getBlockbookCoinName() {
    return 'Bitcoin';
  }

  override async getCustomRpcEndpointStatus(
    params: IMeasureRpcStatusParams,
  ): Promise<IMeasureRpcStatusResult> {
    const client = new ClientBtc(params.rpcUrl);
    const start = performance.now();
    const result = await client.getInfo();
    if (result.coin !== this.getBlockbookCoinName()) {
      throw new OneKeyInternalError('Invalid coin name');
    }
    return {
      responseTime: Math.floor(performance.now() - start),
      bestBlockNumber: result.bestBlockNumber,
    };
  }

  // The UTXO pool is memoized for 30s. A broadcast attempt (successful or not)
  // means part of that pool can no longer be trusted, so the next build must
  // refetch instead of reusing the snapshot and signing an already spent input.
  clearUtxoCaches() {
    this._collectUTXOsInfoByApiWithCache.clear();
    this._collectClaimedUtxosWithCache.clear();
  }

  override async broadcastTransaction(
    params: IBroadcastTransactionParams,
  ): Promise<ISignedTxPro> {
    try {
      return await super.broadcastTransaction(params);
    } finally {
      this.clearUtxoCaches();
    }
  }

  override async broadcastTransactionFromCustomRpc(
    params: IBroadcastTransactionByCustomRpcParams,
  ): Promise<ISignedTxPro> {
    const { customRpcInfo, signedTx } = params;
    const rpcUrl = customRpcInfo.rpc;
    if (!rpcUrl) {
      throw new OneKeyInternalError('Invalid rpc url');
    }
    const client = new ClientBtc(rpcUrl);
    try {
      const txid = await client.broadcastTransaction(signedTx.rawTx);
      return {
        ...signedTx,
        txid,
        encodedTx: signedTx.encodedTx,
      };
    } finally {
      // Custom RPC sends bypass broadcastTransaction(), so the spent inputs
      // must leave the memoized UTXO pool here as well.
      this.clearUtxoCaches();
    }
  }

  override async getAddressType({ address }: { address: string }) {
    const { encoding, isValid } = await this.validateAddress(address);
    if (isValid && encoding) {
      const deriveInfo =
        await this.backgroundApi.serviceNetwork.getDeriveInfoByAddressEncoding({
          networkId: this.networkId,
          encoding,
        });
      return {
        type: deriveInfo?.label,
      };
    }

    return {};
  }

  override async attachFeeInfoToDAppEncodedTx(params: {
    encodedTx: IEncodedTxBtc;
    feeInfo: IFeeInfoUnit;
  }): Promise<IEncodedTxBtc> {
    const { encodedTx } = params;
    if (encodedTx.psbtHex && Array.isArray(encodedTx.inputsToSign)) {
      // @ts-expect-error
      return '';
    }
    return encodedTx;
  }

  override async buildInternalDappEncodedTx(
    params: IInternalDappTxParams,
  ): Promise<IEncodedTxBtc> {
    if (params.internalDappType === EInternalDappEnum.Staking) {
      if (await this.isEnabledBtcFreshAddress()) {
        throw new BTCFreshAddressCanNotConnectDappError();
      }
    }
    const { psbtHex } = params.internalDappTx as IStakeTxBtcBabylon;
    const network = await this.getNetwork();
    const formattedPsbtHex = formatPsbtHex(psbtHex);
    const psbtNetwork = toPsbtNetwork(network);
    const psbt = Psbt.fromHex(formattedPsbtHex, { network: psbtNetwork });
    const decodedPsbt = decodedPsbtFN({ psbt, psbtNetwork });
    console.log('Babylon Staking PSBT ====>>>>: ', decodedPsbt);
    const account = await this.backgroundApi.serviceAccount.getAccount({
      accountId: this.accountId,
      networkId: this.networkId,
    });

    const inputsToSign = getInputsToSignFromPsbt({
      psbt,
      psbtNetwork,
      account,
      isBtcWalletProvider: true,
    });

    // Check for change address:
    // 1. More than one output
    // 2. Not all output addresses are the same as the current account address
    // This often happens in BRC-20 transfer transactions
    const hasChangeAddress =
      decodedPsbt.outputInfos.length > 1 &&
      !(decodedPsbt.outputInfos ?? []).every(
        (v) => v.address === account.address,
      );
    const encodedTx = {
      inputs: (decodedPsbt.inputInfos ?? []).map((v) => ({
        ...v,
        path: '',
        value: new BigNumber(v.value?.toString() ?? 0).toFixed(),
      })),
      outputs: (decodedPsbt.outputInfos ?? []).map((v) => ({
        ...v,
        value: new BigNumber(v.value?.toString() ?? 0).toFixed(),
        payload: hasChangeAddress
          ? {
              isChange: v.address === account.address,
            }
          : undefined,
      })),
      inputsForCoinSelect: [],
      outputsForCoinSelect: [],
      fee: new BigNumber(decodedPsbt.fee).toFixed(),
      inputsToSign,
      psbtHex: psbt.toHex(),
      disabledCoinSelect: true,
      txSize: undefined,
    };

    return encodedTx;
  }

  override async canAccelerateTx({ txId }: { txId: string }): Promise<boolean> {
    console.log('BTC: canAccelerateTx: ===>>>: txId : ', txId);
    const replaceState =
      await this.backgroundApi.serviceHistory.getReplaceInfoForBtc({
        networkId: this.networkId,
        accountId: this.accountId,
        txid: txId,
      });
    return replaceState === EBtcF2poolReplaceState.NOT_ACCELERATED;
  }

  override async getPendingTxsToUpdate({
    pendingTxs,
  }: {
    pendingTxs: IAccountHistoryTx[];
  }): Promise<IAccountHistoryTx[]> {
    console.log(
      'BTC: getPendingTxsToUpdate: ===>>>: pendingTxs : ',
      pendingTxs,
    );
    try {
      const updatedTxs: IAccountHistoryTx[] = [];

      for (const tx of pendingTxs) {
        const txId = tx.decodedTx.txid;
        const replaceState =
          await this.backgroundApi.serviceHistory.getReplaceInfoForBtc({
            networkId: this.networkId,
            accountId: this.accountId,
            txid: txId,
          });
        if (replaceState === EBtcF2poolReplaceState.ACCELERATED_PENDING) {
          updatedTxs.push({
            ...tx,
            replacedType: EReplaceTxType.SpeedUp,
            replacedMethod: EReplaceTxMethod.BTC_F2POOL,
          });
        }
      }

      return updatedTxs;
    } catch (error) {
      console.error(error);
      return [];
    }
  }

  override checkTxSpeedUpStateEnabled({
    historyTx,
  }: {
    historyTx: IAccountHistoryTx;
  }): Promise<boolean> {
    return Promise.resolve(
      historyTx.replacedType === EReplaceTxType.SpeedUp &&
        historyTx.replacedMethod === EReplaceTxMethod.BTC_F2POOL,
    );
  }

  private async isEnabledBtcFreshAddress(): Promise<boolean> {
    if (!networkUtils.isBTCNetwork(this.networkId)) {
      return false;
    }

    return this.backgroundApi.serviceSetting.getEnableBTCFreshAddress();
  }

  private memoizedDeriveReceiveAddress = memoizee(
    async ({
      deriveXpub,
      relativePath,
      addressEncoding,
    }: {
      deriveXpub: string;
      fullPath: string;
      relativePath: string;
      addressEncoding: EAddressEncodings | undefined;
      networkId: string;
      accountAddress: string;
    }) => {
      const network = await this.getBtcForkNetwork();
      const deriveResult = await getAddressFromXpub({
        curve: 'secp256k1',
        network,
        xpub: deriveXpub,
        relativePaths: [relativePath],
        addressEncoding,
        encodeAddress: (encodedAddress) => encodedAddress,
      });
      const derivedAddress = deriveResult.addresses[relativePath];
      if (!derivedAddress) {
        throw new OneKeyInternalError(
          'Failed to derive receive address, please contact support.',
        );
      }
      return derivedAddress;
    },
    {
      promise: true,
      maxAge: timerUtils.getTimeDurationMs({ minute: 5 }),
      normalizer: ([options]) =>
        [
          options.networkId,
          options.deriveXpub,
          options.fullPath,
          options.relativePath,
          options.addressEncoding,
          options.accountAddress,
        ].join('__'),
    },
  );

  private async getReceiveAddress({
    dbAccount,
    networkId,
  }: {
    dbAccount: IDBUtxoAccount;
    networkId: string;
  }): Promise<{ address: string; path?: string }> {
    const fallback = {
      address: dbAccount.address,
      path: undefined as string | undefined,
    };
    if (!networkUtils.isBTCNetwork(networkId)) {
      return fallback;
    }

    const { enableBTCFreshAddress } = await settingsPersistAtom.get();
    if (
      !accountUtils.isEnabledBtcFreshAddress({
        networkId,
        walletId: this.walletId,
        enableBTCFreshAddress,
      })
    ) {
      return fallback;
    }

    const xpubSegwit = dbAccount.xpubSegwit || dbAccount.xpub;
    if (!xpubSegwit) {
      return fallback;
    }

    const freshAddresses =
      await this.backgroundApi.simpleDb.btcFreshAddress.getBTCFreshAddresses({
        networkId,
        xpubSegwit,
      });

    const firstFreshAddress = freshAddresses?.fresh?.unused?.[0];
    if (!firstFreshAddress) {
      return fallback;
    }

    if (
      firstFreshAddress.address &&
      firstFreshAddress.isDerivedByApp &&
      firstFreshAddress.address === firstFreshAddress.name
    ) {
      return {
        address: firstFreshAddress.address,
        path: checkIfValidPath(firstFreshAddress.path),
      };
    }

    const receiveAddressPath = checkIfValidPath(firstFreshAddress.path);
    const pathSegments = receiveAddressPath.split('/');
    if (pathSegments.length < 6) {
      throw new OneKeyInternalError(
        'Receive address path invalid, please contact support.',
      );
    }

    const relativePath = `${pathSegments[4]}/${pathSegments[5]}`;
    const deriveXpub = dbAccount.xpub;
    if (!deriveXpub) {
      return fallback;
    }

    const { encoding } = await this.validateAddress(dbAccount.address);
    const derivedAddress = await this.memoizedDeriveReceiveAddress({
      deriveXpub,
      fullPath: receiveAddressPath,
      relativePath,
      addressEncoding: encoding,
      networkId,
      accountAddress: dbAccount.address,
    });

    if (
      firstFreshAddress.address &&
      firstFreshAddress.address !== derivedAddress
    ) {
      throw new OneKeyInternalError(
        'Receive address mismatch, please contact support.',
      );
    }

    if (firstFreshAddress.name !== derivedAddress) {
      throw new OneKeyInternalError(
        'Receive address name mismatch, please contact support.',
      );
    }

    const shouldUpdateCache =
      !firstFreshAddress.isDerivedByApp ||
      firstFreshAddress.address !== derivedAddress;

    if (shouldUpdateCache && freshAddresses) {
      const restFreshAddresses = freshAddresses.fresh.unused.slice(1);
      await this.backgroundApi.simpleDb.btcFreshAddress.updateBTCFreshAddresses(
        {
          networkId,
          xpubSegwit,
          value: {
            ...freshAddresses,
            fresh: {
              ...freshAddresses.fresh,
              unused: [
                {
                  ...firstFreshAddress,
                  address: derivedAddress,
                  isDerivedByApp: true,
                },
                ...restFreshAddresses,
              ],
            },
          },
        },
      );
    }

    return {
      address: derivedAddress,
      path: receiveAddressPath,
    };
  }

  public async deriveAddressesByPaths({
    dbAccount,
    paths,
  }: {
    dbAccount: IDBUtxoAccount;
    paths: string[];
  }): Promise<Record<string, string>> {
    if (!paths.length) {
      return {};
    }

    const deriveXpub = dbAccount.xpub;
    if (!deriveXpub) {
      throw new OneKeyInternalError('Account xpub not found');
    }

    const uniquePaths = Array.from(new Set(paths.filter(Boolean)));
    if (!uniquePaths.length) {
      return {};
    }

    const { encoding } = await this.validateAddress(dbAccount.address);
    const result: Record<string, string> = {};

    // Sequentially derive addresses to reuse memoized cache and surface errors deterministically.
    for (const path of uniquePaths) {
      const derivationPath = checkIfValidPath(path);
      const pathSegments = derivationPath.split('/');
      if (pathSegments.length < 6) {
        throw new OneKeyInternalError(
          'Receive address path invalid, please contact support.',
        );
      }

      const relativePath = `${pathSegments[4]}/${pathSegments[5]}`;
      // reuse memoized helper to benefit from caching across calls
      const derivedAddress = await this.memoizedDeriveReceiveAddress({
        deriveXpub,
        fullPath: derivationPath,
        relativePath,
        addressEncoding: encoding,
        networkId: this.networkId,
        accountAddress: dbAccount.address,
      });

      result[path] = derivedAddress;
    }

    return result;
  }

  private async getChangeAddress({ dbAccount }: { dbAccount: IDBUtxoAccount }) {
    const fallbackAddress =
      (dbAccount as INetworkAccount).addressDetail.masterAddress ||
      dbAccount.address;
    const fallback = {
      address: fallbackAddress,
      path: getBIP44Path(
        dbAccount,
        fallbackAddress,
        !(
          accountUtils.isImportedAccount({
            accountId: dbAccount.id,
          }) ||
          accountUtils.isWatchingAccount({
            accountId: dbAccount.id,
          })
        ),
      ),
    };

    const isEnabledBtcFreshAddress = await this.isEnabledBtcFreshAddress();
    if (
      !accountUtils.isEnabledBtcFreshAddress({
        enableBTCFreshAddress: isEnabledBtcFreshAddress,
        networkId: this.networkId,
        walletId: this.walletId,
      })
    ) {
      return fallback;
    }

    const freshAddresses =
      await this.backgroundApi.simpleDb.btcFreshAddress.getBTCFreshAddresses({
        networkId: this.networkId,
        xpubSegwit: dbAccount.xpubSegwit || dbAccount.xpub,
      });

    const firstChangeAddress = freshAddresses?.change?.unused?.[0];
    if (!firstChangeAddress) {
      return fallback;
    }

    // The cached path is not trusted as it is: a row written before the cache
    // writer bound paths to the account can still carry the provider's account
    // prefix, and this path goes to the hardware device as the change
    // destination. Rebuild it from the signing account's own path.
    const boundChangePath = buildBtcAccountBoundPath({
      accountPath: dbAccount.path,
      providerPath: firstChangeAddress.path,
    });
    if (!boundChangePath || boundChangePath.branch !== '1') {
      throw new OneKeyInternalError(
        'Change address path invalid, please contact support.',
      );
    }
    const changeAddressPath = checkIfValidPath(boundChangePath.path);

    const relativePath = `${boundChangePath.branch}/${boundChangePath.index}`;
    const deriveXpub = dbAccount.xpub;
    if (!deriveXpub) {
      return fallback;
    }

    const { encoding } = await this.validateAddress(dbAccount.address);
    const derivedAddress = await this.memoizedDeriveReceiveAddress({
      deriveXpub,
      fullPath: changeAddressPath,
      relativePath,
      addressEncoding: encoding,
      networkId: this.networkId,
      accountAddress: dbAccount.address,
    });

    if (
      firstChangeAddress.address &&
      firstChangeAddress.address !== derivedAddress
    ) {
      throw new OneKeyInternalError(
        'Change address mismatch, please contact support.',
      );
    }

    if (firstChangeAddress.name !== derivedAddress) {
      throw new OneKeyInternalError(
        'Change address name mismatch, please contact support.',
      );
    }

    const shouldUpdateCache =
      !firstChangeAddress.isDerivedByApp ||
      firstChangeAddress.address !== derivedAddress ||
      firstChangeAddress.path !== changeAddressPath;

    if (shouldUpdateCache && freshAddresses) {
      const restChangeAddresses = freshAddresses.change.unused.slice(1);
      await this.backgroundApi.simpleDb.btcFreshAddress.updateBTCFreshAddresses(
        {
          networkId: this.networkId,
          xpubSegwit: dbAccount.xpubSegwit || dbAccount.xpub,
          value: {
            ...freshAddresses,
            change: {
              ...freshAddresses.change,
              unused: [
                {
                  ...firstChangeAddress,
                  address: derivedAddress,
                  path: changeAddressPath,
                  isDerivedByApp: true,
                },
                ...restChangeAddresses,
              ],
            },
          },
        },
      );
    }

    return {
      address: derivedAddress,
      path: changeAddressPath,
    };
  }
}
