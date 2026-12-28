import { defaultAbiCoder } from '@ethersproject/abi';
import { EDeviceType } from '@onekeyfe/hd-shared';
import BigNumber from 'bignumber.js';
import { isEmpty, isNil, isNumber } from 'lodash';

import {
  getEvmAccessListForChain,
  normalizeEvmAccessList,
  validateEvmAddress,
} from '@onekeyhq/core/src/chains/evm/sdkEvm';
import {
  EthersJsonRpcProvider,
  ethers,
} from '@onekeyhq/core/src/chains/evm/sdkEvm/ethers';
import {
  PQ_DEMO_GAS_LIMIT,
  PQ_DEMO_MIN_GAS_LIMIT,
  isPQDemoEligiblePath,
  parseSepoliaPQTransfer,
} from '@onekeyhq/core/src/chains/evm/sdkEvm/pqDemo';
import { verifyPersonalSignMessage } from '@onekeyhq/core/src/chains/evm/sdkEvm/signMessage';
import type { IEncodedTxEvm } from '@onekeyhq/core/src/chains/evm/types';
import { ON_CHAIN_SERVICE_BUSY_ERROR_CODE } from '@onekeyhq/core/src/chains/sol/constants';
import coreChainApi from '@onekeyhq/core/src/instance/coreChainApi';
import type { ISignedTxPro, IUnsignedTxPro } from '@onekeyhq/core/src/types';
import {
  getPersistedPqDemoSettings,
  setPersistedPqDemoSettings,
} from '@onekeyhq/kit-bg/src/services/ServiceHardware/pqDemoSettingsStore';
import {
  assertPQEvmProvider,
  prepareSepoliaPQAccount,
} from '@onekeyhq/kit-bg/src/services/ServiceHardware/pqDevnetManager';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import {
  PQ_FIRMWARE_BUILD_ID,
  PQ_SEPOLIA_CHAIN_ID,
  PQ_SEPOLIA_NETWORK_ID,
  getDefaultPQRpcUrl,
} from '@onekeyhq/shared/src/config/pqDemo';
import { getBulkSendContractAddress } from '@onekeyhq/shared/src/consts/bulkSendContractAddress';
import { SEND_TX_SERVER_ERROR_CODES } from '@onekeyhq/shared/src/engine/engineConsts';
import {
  JsonRPCResponseError,
  OneKeyError,
  OneKeyInternalError,
  OneKeyLocalError,
} from '@onekeyhq/shared/src/errors';
import { EOneKeyErrorClassNames } from '@onekeyhq/shared/src/errors/types/errorTypes';
import { isGasAccountSubmitRejectedCode } from '@onekeyhq/shared/src/errors/utils/gasAccountErrorUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import chainValueUtils from '@onekeyhq/shared/src/utils/chainValueUtils';
import { getEip7702RevocationMinGas } from '@onekeyhq/shared/src/utils/evmUtils';
import hexUtils from '@onekeyhq/shared/src/utils/hexUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import numberUtils, {
  toBigIntHex,
} from '@onekeyhq/shared/src/utils/numberUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import tokenRebaseUtils from '@onekeyhq/shared/src/utils/tokenRebaseUtils';
import { mergeAssetTransferActions } from '@onekeyhq/shared/src/utils/txActionUtils';
import type { IServerNetwork } from '@onekeyhq/shared/types';
import type {
  IAddressValidation,
  IFetchServerAccountDetailsParams,
  IFetchServerAccountDetailsResponse,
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
  IEstimateGasParams,
  IFeeInfoUnit,
  IServerEstimateFeeResponse,
} from '@onekeyhq/shared/types/fee';
import { EOnChainHistoryTxStatus } from '@onekeyhq/shared/types/history';
import type {
  IServerFetchAccountHistoryDetailParams,
  IServerFetchAccountHistoryDetailResp,
} from '@onekeyhq/shared/types/history';
import type { IVerifyMessageParams } from '@onekeyhq/shared/types/message';
import { ENFTType } from '@onekeyhq/shared/types/nft';
import type {
  IFetchServerTokenDetailParams,
  IFetchServerTokenDetailResponse,
  IFetchServerTokenListParams,
  IFetchServerTokenListResponse,
} from '@onekeyhq/shared/types/serverToken';
import { EParseTxType } from '@onekeyhq/shared/types/signatureConfirm';
import { EWrappedType } from '@onekeyhq/shared/types/swap/types';
import type { IToken } from '@onekeyhq/shared/types/token';
import type {
  IDecodedTx,
  IDecodedTxAction,
  IDecodedTxTransferInfo,
} from '@onekeyhq/shared/types/tx';
import {
  EApproveType,
  EDecodedTxActionType,
  EDecodedTxStatus,
  EReplaceTxType,
} from '@onekeyhq/shared/types/tx';

import { VaultBase } from '../../base/VaultBase';

import {
  buildErc20ApproveEncodedTx,
  buildPermit2ApproveAction,
  buildPermit2ApproveEncodedTx,
  isSameEvmAddress,
  resolveTrustedPermit2Address,
} from './approveTransactionUtils';
import { EVMContractDecoder } from './decoder';
import {
  ABI,
  EErc1155MethodSelectors,
  EErc1155TxDescriptionName,
  EErc20MethodSelectors,
  EErc20TxDescriptionName,
  EErc721MethodSelectors,
  EErc721TxDescriptionName,
  EWrapperTokenMethodSelectors,
} from './decoder/abi';
import {
  InfiniteAmountText,
  checkIsEvmNativeTransfer,
  formatValue,
  parseToNativeTx,
} from './decoder/utils';
import { KeyringExternal } from './KeyringExternal';
import { KeyringHardware } from './KeyringHardware';
import { KeyringHardwareKeystone } from './KeyringHardwareKeystone';
import { KeyringHardwareLedger } from './KeyringHardwareLedger';
import { KeyringHardwareTrezor } from './KeyringHardwareTrezor';
import { KeyringHd } from './KeyringHd';
import { KeyringImported } from './KeyringImported';
import { KeyringQr } from './KeyringQr';
import { KeyringWatching } from './KeyringWatching';
import { ClientEvm } from './sdkEvm/ClientEvm';
import { EVMMethodIds, EvmApiProvider } from './sdkEvm/EvmApiProvider';

import type { IKeyringMap } from '../../base/VaultBase';
import type {
  ESignedTxBroadcastStatus,
  IApproveInfo,
  IBroadcastTransactionByCustomRpcParams,
  IBuildAccountAddressDetailParams,
  IBuildDecodedTxParams,
  IBuildEncodedTxParams,
  IBuildUnsignedTxParams,
  IGetPrivateKeyFromImportedParams,
  IGetPrivateKeyFromImportedResult,
  INativeAmountInfo,
  ISendConfirmationPreparation,
  ISignTransactionParams,
  ITokenApproveInfo,
  ITransferInfo,
  ITransferPayload,
  IUpdateUnsignedTxParams,
  IValidateGeneralInputParams,
  IWrappedInfo,
} from '../../types';
import type { IJsonRpcRequest } from '@onekeyfe/cross-inpage-provider-types';
import type { FailedAttemptError } from 'p-retry';

const enabledNFTNetworkIds = networkUtils.getEnabledNFTNetworkIds();

const APPROVE_TYPE_BY_DESC_NAME: Partial<
  Record<EErc20TxDescriptionName, EApproveType>
> = {
  [EErc20TxDescriptionName.Approve]: EApproveType.Approve,
  [EErc20TxDescriptionName.IncreaseAllowance]: EApproveType.IncreaseAllowance,
  [EErc20TxDescriptionName.IncreaseApproval]: EApproveType.IncreaseApproval,
};

const SELECTOR_BY_APPROVE_TYPE: Record<EApproveType, EErc20MethodSelectors> = {
  [EApproveType.Approve]: EErc20MethodSelectors.tokenApprove,
  [EApproveType.IncreaseAllowance]: EErc20MethodSelectors.increaseAllowance,
  [EApproveType.IncreaseApproval]: EErc20MethodSelectors.increaseApproval,
};

// evm vault
export default class Vault extends VaultBase {
  override coreApi = coreChainApi.evm.hd;

  override async validatePrivateKey(
    privateKey: string,
  ): Promise<IPrivateKeyValidation> {
    return this.baseValidatePrivateKey(privateKey);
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
    external: KeyringExternal,
  };

  override validateXprvt(): Promise<IXprvtValidation> {
    return Promise.resolve({
      isValid: false, // EVM not support xprvt
    });
  }

  override async validateGeneralInput(
    params: IValidateGeneralInputParams,
  ): Promise<IGeneralInputValidation> {
    const { result } = await this.baseValidateGeneralInput(params);
    return result;
  }

  override async buildAccountAddressDetail(
    params: IBuildAccountAddressDetailParams,
  ): Promise<INetworkAccountAddressDetail> {
    const { account, networkId, externalAccountAddress } = params;

    const address = account.address || externalAccountAddress || '';

    // all evm chain shared same db account and same address, so we just validate db address only,
    // do not need recalculate address for each sub chain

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
  ): Promise<IEncodedTxEvm> {
    const { transfersInfo, approveInfo, wrappedInfo } = params;

    if (transfersInfo && !isEmpty(transfersInfo)) {
      return this._buildEncodedTxFromTransfer(params);
    }

    if (approveInfo) {
      return this._buildEncodeTxFromApprove(params);
    }

    if (wrappedInfo) {
      return this._buildEncodedTxFromWrapperToken(params);
    }

    throw new OneKeyInternalError();
  }

  async _buildEncodedTxFromWrapperToken(params: IBuildEncodedTxParams) {
    const { wrappedInfo } = params;
    const { from, amount, contract, type } = wrappedInfo as IWrappedInfo;
    const network = await this.getNetwork();
    const methodID =
      type === EWrappedType.DEPOSIT
        ? EWrapperTokenMethodSelectors.deposit
        : EWrapperTokenMethodSelectors.withdraw;

    const amountHex = toBigIntHex(
      new BigNumber(amount).shiftedBy(network.decimals),
    );

    const data = `${methodID}${defaultAbiCoder
      .encode(['uint256'], [amountHex])
      .slice(2)}`;

    if (type === EWrappedType.DEPOSIT) {
      return {
        from,
        to: contract,
        value: amountHex,
        data,
      };
    }

    return {
      from,
      to: contract,
      value: '0x0',
      data,
    };
  }

  override async buildDecodedTx(
    params: IBuildDecodedTxParams,
  ): Promise<IDecodedTx> {
    const { unsignedTx, transferPayload } = params;

    const encodedTx = unsignedTx.encodedTx as IEncodedTxEvm;
    if (unsignedTx.revokeDelegation) {
      const decoded = await this._buildDecodedTx({
        unsignedTx,
        action: {
          type: EDecodedTxActionType.UNKNOWN,
          unknownAction: {
            from: encodedTx.from,
            to: unsignedTx.revokeDelegation.delegateAddress,
            label: unsignedTx.revokeDelegation.title,
          },
        },
        extraNativeTransferAction: undefined,
      });
      return { ...decoded, txParseType: EParseTxType.RevokeDelegation };
    }
    const { swapInfo, stakingInfo, approveInfo } = unsignedTx;

    const [network, accountAddress, nativeTx] = await Promise.all([
      this.getNetwork(),
      this.getAccountAddress(),
      parseToNativeTx({ encodedTx }),
    ]);

    let action: IDecodedTxAction | undefined = {
      type: EDecodedTxActionType.UNKNOWN,
      unknownAction: {
        from: encodedTx.from ?? accountAddress,
        to: encodedTx.to,
        icon: network.logoURI ?? '',
      },
    };
    let isToContract: boolean | undefined = params.isToContract;
    let extraNativeTransferAction: IDecodedTxAction | undefined;

    if (swapInfo) {
      isToContract = true;
      action = await this.buildInternalSwapAction({
        swapInfo,
        swapData: encodedTx.data,
        swapToAddress: encodedTx.to,
      });
    } else if (stakingInfo) {
      isToContract = true;
      action = await this.buildInternalStakingAction({
        stakingInfo,
        accountAddress,
        stakingData: encodedTx.data,
        stakingToAddress: encodedTx.to,
      });
    } else if (approveInfo?.permit2Info) {
      const permit2ApproveInfo =
        await this._assertPermit2ApproveInfo(approveInfo);
      isToContract = true;
      action = buildPermit2ApproveAction({
        encodedTx,
        accountAddress,
        owner: approveInfo.owner,
        spender: approveInfo.spender,
        amount: approveInfo.amount,
        tokenInfo: permit2ApproveInfo.tokenInfo,
        permit2Address: permit2ApproveInfo.permit2Address,
        expirationSeconds: permit2ApproveInfo.expirationSeconds,
      });
      if (!action) {
        throw new OneKeyLocalError(
          appLocale.intl.formatMessage({
            id: ETranslations.wallet_approval_permit2_data_invalid__msg,
          }),
        );
      }
    } else {
      if (encodedTx.value) {
        const valueBn = new BigNumber(encodedTx.value);
        if (!valueBn.isNaN() && valueBn.gt(0)) {
          extraNativeTransferAction =
            await this._buildTxTransferNativeTokenAction({
              encodedTx,
            });
        }
      }

      if (isToContract || !checkIsEvmNativeTransfer({ tx: nativeTx })) {
        const actionFromContract = await this._buildTxActionFromContract({
          encodedTx,
          transferPayload,
          swapApproveInfo:
            unsignedTx.isInternalSwap || approveInfo?.swapApproveRes
              ? approveInfo
              : undefined,
        });
        if (actionFromContract) {
          action = actionFromContract;
        }

        if (isToContract) {
          extraNativeTransferAction = undefined;
        }
      } else {
        const actionFromNativeTransfer =
          await this._buildTxTransferNativeTokenAction({
            encodedTx,
          });
        if (actionFromNativeTransfer) {
          action = actionFromNativeTransfer;
        }
        extraNativeTransferAction = undefined;
      }
    }

    return this._buildDecodedTx({
      unsignedTx,
      action,
      extraNativeTransferAction,
      isToContract,
    });
  }

  async _buildTxActionFromContract(params: {
    encodedTx: IEncodedTxEvm;
    transferPayload?: ITransferPayload;
    swapApproveInfo?: IApproveInfo;
  }) {
    let action: IDecodedTxAction | undefined;
    const { encodedTx, transferPayload, swapApproveInfo } = params;
    const nativeTx = await parseToNativeTx({
      encodedTx,
    });
    const decoder = new EVMContractDecoder();
    const erc20TxDesc = decoder.parseERC20(nativeTx);
    if (erc20TxDesc) {
      action = await this._buildTxTokenAction({
        encodedTx,
        txDesc: erc20TxDesc,
        transferPayload,
        swapApproveInfo,
      });
      if (action) return action;
    }

    const erc721TxDesc = decoder.parseERC721(nativeTx);
    if (erc721TxDesc) {
      action = await this._buildTxTransferNFTAction({
        encodedTx,
        txDesc: erc721TxDesc,
        transferPayload,
      });
      if (action) return action;
    }

    const erc1155TxDesc = decoder.parseERC1155(nativeTx);
    if (erc1155TxDesc) {
      action = await this._buildTxTransferNFTAction({
        encodedTx,
        txDesc: erc1155TxDesc,
        transferPayload,
      });
      if (action) return action;
    }

    if (erc20TxDesc || erc721TxDesc || erc1155TxDesc) {
      action = await this._buildTxFunctionCallAction({
        encodedTx,
        txDesc: (erc20TxDesc ||
          erc721TxDesc ||
          erc1155TxDesc) as ethers.utils.TransactionDescription,
      });
    }

    return action;
  }

  override async signTransaction(
    params: ISignTransactionParams,
  ): Promise<ISignedTxPro> {
    const { unsignedTx } = params;
    const tx = unsignedTx.encodedTx as IEncodedTxEvm;
    if (
      unsignedTx.revokeDelegation ||
      tx.txType === 4 ||
      tx.authorizationList
    ) {
      if (
        params.signOnly ||
        !unsignedTx.revokeDelegation ||
        !(await this.backgroundApi.serviceApproval.canRevokeDelegation(
          this.accountId,
        ))
      ) {
        throw new OneKeyLocalError({
          message: 'Unsupported EIP-7702 transaction',
          key: ETranslations.wallet_unsupported_network_desc,
        });
      }
      const owner = await this.getAccountAddress();
      const { assertDelegationRevocation } =
        await import('@onekeyhq/core/src/chains/evm/sdkEvm/revokeDelegation');
      const auth = assertDelegationRevocation(
        tx,
        owner,
        await this.getNetworkChainId(),
      );
      const scope = {
        networkId: this.networkId,
        accountId: this.accountId,
        accountAddress: owner,
      };
      const [nextNonce, pending, reserved, code] = await Promise.all([
        this.backgroundApi.serviceSend.getNextNonce(scope),
        this.backgroundApi.simpleDb.localHistory.getAccountLocalHistoryPendingTxs(
          scope,
        ),
        this.backgroundApi.simpleDb.prime.getInfiniReservedNonces(scope),
        this.backgroundApi.serviceApproval.getDelegationCode(
          this.networkId,
          owner,
        ),
      ]);
      if (
        nextNonce !== auth.nonce - 1 ||
        pending.some(
          ({ decodedTx }) =>
            decodedTx.txParseType === EParseTxType.RevokeDelegation ||
            decodedTx.nonce === auth.nonce,
        ) ||
        reserved.includes(auth.nonce) ||
        code !==
          `0xef0100${unsignedTx.revokeDelegation.delegateAddress.slice(2).toLowerCase()}`
      ) {
        throw new OneKeyLocalError({
          message: 'Delegation or nonce changed. Refresh approvals.',
          key: ETranslations.global_an_error_occurred_desc,
        });
      }
    }
    return super.signTransaction(params);
  }

  override async buildUnsignedTx(
    params: IBuildUnsignedTxParams,
  ): Promise<IUnsignedTxPro> {
    const encodedTx = params.encodedTx ?? (await this.buildEncodedTx(params));
    if (encodedTx) {
      const unsignedTx = await this._buildUnsignedTxFromEncodedTx(
        encodedTx as IEncodedTxEvm,
      );

      // prevNonce may legitimately be 0 (first tx of a fresh account), so a
      // truthiness check would drop it and let the next tx reuse the same nonce.
      if (isNumber(params.prevNonce) && !Number.isNaN(params.prevNonce)) {
        return this.updateUnsignedTx({
          unsignedTx,
          nonceInfo: {
            nonce: new BigNumber(params.prevNonce).plus(1).toNumber(),
          },
        });
      }
      return unsignedTx;
    }
    throw new OneKeyInternalError();
  }

  override async updateUnsignedTx(
    params: IUpdateUnsignedTxParams,
  ): Promise<IUnsignedTxPro> {
    const {
      unsignedTx,
      feeInfo,
      nonceInfo,
      nativeAmountInfo,
      tokenApproveInfo,
      dataInfo,
    } = params;
    let encodedTxNew = unsignedTx.encodedTx as IEncodedTxEvm;

    if (tokenApproveInfo && tokenApproveInfo.allowance !== '') {
      encodedTxNew = await this._updateTokenApproveInfo({
        encodedTx: encodedTxNew,
        tokenApproveInfo,
      });

      if (unsignedTx.approveInfo) {
        unsignedTx.approveInfo = {
          ...unsignedTx.approveInfo,
          amount: tokenApproveInfo.allowance,
          isMax: tokenApproveInfo.isUnlimited,
        };
      }
    }

    if (feeInfo) {
      encodedTxNew = await this._attachFeeInfoToEncodedTx({
        encodedTx: encodedTxNew,
        feeInfo,
      });
    }

    if (
      unsignedTx.revokeDelegation &&
      nonceInfo &&
      nonceInfo.nonce !== Number(encodedTxNew.nonce)
    ) {
      throw new OneKeyLocalError({
        message: 'Delegation nonce changed. Refresh approvals.',
        key: ETranslations.global_an_error_occurred_desc,
      });
    }
    if (nonceInfo) {
      encodedTxNew = await this._attachNonceInfoToEncodedTx({
        encodedTx: encodedTxNew,
        nonceInfo,
      });
      unsignedTx.nonce = nonceInfo.nonce;
    }

    if (nativeAmountInfo) {
      encodedTxNew = await this._updateNativeTokenAmount({
        encodedTx: encodedTxNew,
        nativeAmountInfo,
      });
    }

    if (dataInfo) {
      encodedTxNew = await this._attachDataInfoToEncodedTx({
        encodedTx: encodedTxNew,
        dataInfo,
      });
    }

    unsignedTx.encodedTx = encodedTxNew;
    return unsignedTx;
  }

  override async validateXpub(): Promise<IXpubValidation> {
    return Promise.resolve({
      isValid: false, // EVM not support xpub
    });
  }

  override async validateAddress(address: string): Promise<IAddressValidation> {
    return validateEvmAddress(address);
  }

  override verifyMessage(
    params: IVerifyMessageParams,
  ): Promise<{ valid: boolean }> {
    const valid = verifyPersonalSignMessage({
      message: params.message,
      address: params.address,
      signature: params.signature,
    });
    return Promise.resolve({
      valid,
    });
  }

  async _buildDecodedTx(params: {
    unsignedTx: IUnsignedTxPro;
    action: IDecodedTxAction | undefined;
    extraNativeTransferAction: IDecodedTxAction | undefined;
    isToContract?: boolean;
  }): Promise<IDecodedTx> {
    const { unsignedTx, action, extraNativeTransferAction, isToContract } =
      params;
    const encodedTx = unsignedTx.encodedTx as IEncodedTxEvm;
    const accountAddress = await this.getAccountAddress();

    let finalActions: IDecodedTxAction[] = [];

    if (
      action?.type === EDecodedTxActionType.UNKNOWN &&
      extraNativeTransferAction
    ) {
      finalActions = [extraNativeTransferAction];
    } else {
      finalActions = mergeAssetTransferActions(
        [action, extraNativeTransferAction].filter(Boolean),
      );
    }

    const decodedTx: IDecodedTx = {
      txid: '',
      owner: accountAddress,
      signer: encodedTx.from ?? accountAddress,
      to: encodedTx.to,
      isToContract,
      nonce: Number(encodedTx.nonce) ?? 0,
      actions: finalActions,
      status: EDecodedTxStatus.Pending,
      networkId: this.networkId,
      accountId: this.accountId,
      encodedTx,
      extraInfo: null,
      approveInfo: unsignedTx.approveInfo,
    };
    return decodedTx;
  }

  async _buildEncodedTxFromTransfer(
    params: IBuildEncodedTxParams,
  ): Promise<IEncodedTxEvm> {
    const network = await this.getNetwork();
    const transfersInfo = params.transfersInfo as ITransferInfo[];
    if (transfersInfo.length === 1) {
      const transferInfo = transfersInfo[0];
      const { from, to, amount, tokenInfo, nftInfo, hexData } = transferInfo;

      if (!transferInfo.to) {
        throw new OneKeyLocalError(
          'buildEncodedTx ERROR: transferInfo.to is missing',
        );
      }

      if (!tokenInfo && !nftInfo) {
        throw new OneKeyLocalError(
          'buildEncodedTx ERROR: transferInfo.tokenInfo and transferInfo.nftInfo are both missing',
        );
      }
      if (nftInfo) {
        const { nftAddress, nftId, nftType } = nftInfo;
        const data = await this._buildEncodedDataFromTransferNFT({
          from,
          to,
          id: nftId,
          amount,
          type: nftType,
        });

        return {
          from,
          to: nftAddress,
          value: '0x0',
          data,
        };
      }

      if (tokenInfo) {
        if (isNil(tokenInfo.decimals)) {
          throw new OneKeyLocalError(
            'buildEncodedTx ERROR: transferInfo.tokenInfo.decimals missing',
          );
        }

        // native token transfer
        if (tokenInfo.isNative) {
          // The data is sent as is, so refuse anything a node cannot decode
          // rather than passing it on or dropping the user's message.
          if (hexData && !hexUtils.isHexBytesString(hexData)) {
            throw new OneKeyLocalError(
              'buildEncodedTx ERROR: transferInfo.hexData is not a valid hex string',
            );
          }
          return {
            from,
            to,
            value: numberUtils.numberToHex(
              chainValueUtils.convertAmountToChainValue({
                network,
                value: amount,
              }),
            ),
            // only attach custom hex data to native token transfer
            data: hexData || '0x',
          };
        }

        // token address is required when building erc20 token transfer
        if (!tokenInfo.address) {
          throw new OneKeyLocalError(
            'buildEncodedTx ERROR: transferInfo.tokenInfo.address missing',
          );
        }

        // token transfer
        const data = await this._buildEncodedDataFromTransferToken({
          to,
          amount,
          decimals: tokenInfo.decimals,
        });
        return {
          from,
          to: tokenInfo.address,
          value: '0x0',
          data,
        };
      }
    }
    return this._buildEncodedTxFromBatchTransfer(transfersInfo);
  }

  async _buildEncodeTxFromApprove(
    params: IBuildEncodedTxParams,
  ): Promise<IEncodedTxEvm> {
    const { approveInfo } = params;

    const { owner, spender, amount, tokenInfo, isMax, permit2Info } =
      approveInfo as IApproveInfo;

    if (permit2Info) {
      const permit2ApproveInfo = await this._assertPermit2ApproveInfo(
        approveInfo as IApproveInfo,
      );

      return buildPermit2ApproveEncodedTx({
        owner,
        spender,
        tokenAddress: permit2ApproveInfo.tokenInfo.address,
        permit2Address: permit2ApproveInfo.permit2Address,
        expirationSeconds: permit2ApproveInfo.expirationSeconds,
      });
    }

    if (!tokenInfo) {
      throw new OneKeyLocalError(
        'buildEncodedTx ERROR: transferInfo.tokenInfo is missing',
      );
    }

    return buildErc20ApproveEncodedTx({
      owner,
      spender,
      amount,
      tokenInfo,
      isMax,
    });
  }

  async _assertPermit2ApproveInfo(approveInfo: IApproveInfo): Promise<{
    tokenInfo: IToken;
    permit2Address: string;
    expirationSeconds: string;
  }> {
    const { owner, spender, amount, tokenInfo, isMax, permit2Info } =
      approveInfo;
    const permit2Address = permit2Info?.permit2Address;
    const expirationSeconds = permit2Info?.expirationSeconds;
    const trustedPermit2Address = resolveTrustedPermit2Address({
      networkId: this.networkId,
      permit2Address,
    });
    const hasRequiredData = Boolean(
      owner &&
      spender &&
      tokenInfo?.address &&
      permit2Address &&
      trustedPermit2Address &&
      expirationSeconds,
    );
    const addressValidationResults = hasRequiredData
      ? await Promise.all(
          [owner, spender, tokenInfo?.address, trustedPermit2Address].map(
            async (address) =>
              address ? (await this.validateAddress(address)).isValid : false,
          ),
        )
      : [false];
    const amountBN = new BigNumber(amount);
    const expirationBN = new BigNumber(expirationSeconds ?? '');
    const isPermit2InfoValid =
      hasRequiredData &&
      addressValidationResults.every(Boolean) &&
      isMax !== true &&
      amountBN.isFinite() &&
      amountBN.isZero() &&
      typeof expirationSeconds === 'string' &&
      /^\d+$/.test(expirationSeconds) &&
      expirationBN.isFinite() &&
      expirationBN.isInteger() &&
      expirationBN.gte(0) &&
      expirationBN.lte(new BigNumber(2).pow(48).minus(1));

    if (
      !isPermit2InfoValid ||
      !tokenInfo ||
      !trustedPermit2Address ||
      !expirationSeconds
    ) {
      throw new OneKeyLocalError(
        appLocale.intl.formatMessage({
          id: ETranslations.wallet_approval_permit2_data_invalid__msg,
        }),
      );
    }

    return {
      tokenInfo,
      permit2Address: trustedPermit2Address,
      expirationSeconds,
    };
  }

  async _buildEncodedDataFromTransferNFT(params: {
    type: ENFTType;
    from: string;
    to: string;
    id: string;
    amount: string;
  }) {
    const { type, from, to, id, amount } = params;
    if (type === ENFTType.ERC721) {
      return `${EErc721MethodSelectors.safeTransferFrom}${defaultAbiCoder
        .encode(['address', 'address', 'uint256'], [from, to, id])
        .slice(2)}`;
    }
    return `${EErc1155MethodSelectors.safeTransferFrom}${defaultAbiCoder
      .encode(
        ['address', 'address', 'uint256', 'uint256', 'bytes'],
        [from, to, id, amount, '0x00'],
      )
      .slice(2)}`;
  }

  async _buildEncodedDataFromTransferToken(params: {
    to: string;
    amount: string;
    decimals: number;
  }) {
    const { to, amount, decimals } = params;
    const amountBN = new BigNumber(amount);
    const amountHex = toBigIntHex(amountBN.shiftedBy(decimals));

    const data = `${EErc20MethodSelectors.tokenTransfer}${defaultAbiCoder
      .encode(['address', 'uint256'], [to, amountHex])
      .slice(2)}`;

    return data;
  }

  async _buildEncodedTxFromBatchTransfer(
    transfersInfo: ITransferInfo[],
  ): Promise<IEncodedTxEvm> {
    if (transfersInfo.length === 0) {
      throw new OneKeyLocalError(
        'buildEncodedTx ERROR: transfersInfo is empty',
      );
    }

    const bulkSendContractAddresses = getBulkSendContractAddress();
    const contractAddress = bulkSendContractAddresses[this.networkId];

    if (!contractAddress) {
      throw new OneKeyLocalError(
        `BulkSend contract not deployed on network: ${this.networkId}`,
      );
    }

    const network = await this.getNetwork();
    const firstTransfer = transfersInfo[0];
    const { from, tokenInfo } = firstTransfer;

    if (!tokenInfo) {
      throw new OneKeyLocalError(
        'buildEncodedTx ERROR: transferInfo.tokenInfo is missing',
      );
    }

    const bulkSendInterface = new ethers.utils.Interface(ABI.BULK_SEND);

    // Check if all amounts are the same
    const firstAmount = firstTransfer.amount;
    const isSameAmount = transfersInfo.every((t) => t.amount === firstAmount);

    if (tokenInfo.isNative) {
      return this._buildNativeBatchTransfer({
        transfersInfo,
        from,
        contractAddress,
        network,
        bulkSendInterface,
        isSameAmount,
      });
    }

    return this._buildTokenBatchTransfer({
      transfersInfo,
      from,
      contractAddress,
      tokenInfo,
      bulkSendInterface,
      isSameAmount,
    });
  }

  private _buildNativeBatchTransfer(params: {
    transfersInfo: ITransferInfo[];
    from: string;
    contractAddress: string;
    network: IServerNetwork;
    bulkSendInterface: ethers.utils.Interface;
    isSameAmount: boolean;
  }): IEncodedTxEvm {
    const {
      transfersInfo,
      from,
      contractAddress,
      network,
      bulkSendInterface,
      isSameAmount,
    } = params;

    const recipients = transfersInfo.map((t) => t.to);

    if (isSameAmount) {
      // Use sendNativeSameAmount for better gas efficiency
      const amountOnChain = chainValueUtils.convertAmountToChainValue({
        network,
        value: transfersInfo[0].amount,
      });
      const totalValue = new BigNumber(amountOnChain).times(
        transfersInfo.length,
      );

      const data = bulkSendInterface.encodeFunctionData(
        'sendNativeSameAmount',
        [recipients, amountOnChain],
      );

      return {
        from,
        to: contractAddress,
        value: numberUtils.numberToHex(totalValue.toFixed()),
        data,
      };
    }

    // Use sendNative for different amounts
    const transfers = transfersInfo.map((t) => ({
      recipient: t.to,
      amount: chainValueUtils.convertAmountToChainValue({
        network,
        value: t.amount,
      }),
    }));

    const totalValue = transfers.reduce(
      (sum, t) => sum.plus(t.amount),
      new BigNumber(0),
    );

    const data = bulkSendInterface.encodeFunctionData('sendNative', [
      transfers,
    ]);

    return {
      from,
      to: contractAddress,
      value: numberUtils.numberToHex(totalValue.toFixed()),
      data,
    };
  }

  private _buildTokenBatchTransfer(params: {
    transfersInfo: ITransferInfo[];
    from: string;
    contractAddress: string;
    tokenInfo: IToken;
    bulkSendInterface: ethers.utils.Interface;
    isSameAmount: boolean;
  }): IEncodedTxEvm {
    const {
      transfersInfo,
      from,
      contractAddress,
      tokenInfo,
      bulkSendInterface,
      isSameAmount,
    } = params;

    if (!tokenInfo.address) {
      throw new OneKeyLocalError(
        'buildEncodedTx ERROR: transferInfo.tokenInfo.address is missing',
      );
    }

    if (isNil(tokenInfo.decimals)) {
      throw new OneKeyLocalError(
        'buildEncodedTx ERROR: transferInfo.tokenInfo.decimals is missing',
      );
    }

    const recipients = transfersInfo.map((t) => t.to);

    // Use ViaContract by default (fewer notifications for sender).
    // Fall back to direct transferFrom for fee-on-transfer tokens.
    const isFeeOnTransfer = transfersInfo[0].isFeeOnTransferToken ?? false;

    if (isSameAmount) {
      const amountOnChain = chainValueUtils.convertTokenAmountToChainValue({
        token: tokenInfo,
        value: transfersInfo[0].amount,
      });

      const methodName = isFeeOnTransfer
        ? 'sendTokenSameAmount'
        : 'sendTokenSameAmountViaContract';

      const data = bulkSendInterface.encodeFunctionData(methodName, [
        tokenInfo.address,
        recipients,
        amountOnChain,
      ]);

      return {
        from,
        to: contractAddress,
        value: '0x0',
        data,
      };
    }

    const transfers = transfersInfo.map((t) => ({
      recipient: t.to,
      amount: chainValueUtils.convertTokenAmountToChainValue({
        token: tokenInfo,
        value: t.amount,
      }),
    }));

    const methodName = isFeeOnTransfer ? 'sendToken' : 'sendTokenViaContract';

    const data = bulkSendInterface.encodeFunctionData(methodName, [
      tokenInfo.address,
      transfers,
    ]);

    return {
      from,
      to: contractAddress,
      value: '0x0',
      data,
    };
  }

  async _attachFeeInfoToEncodedTx(params: {
    encodedTx: IEncodedTxEvm;
    feeInfo: IFeeInfoUnit;
  }): Promise<IEncodedTxEvm> {
    const { encodedTx, feeInfo } = params;
    const gasInfo = feeInfo.gasEIP1559 ?? feeInfo.gas;
    const { feeDecimals } = feeInfo.common;

    const encodedTxWithFee = { ...encodedTx };

    if (!isNil(gasInfo?.gasLimit)) {
      encodedTxWithFee.gas = toBigIntHex(new BigNumber(gasInfo.gasLimit));
      encodedTxWithFee.gasLimit = toBigIntHex(new BigNumber(gasInfo.gasLimit));
    }

    if (feeInfo.gasEIP1559) {
      encodedTxWithFee.maxFeePerGas = toBigIntHex(
        new BigNumber(feeInfo.gasEIP1559.maxFeePerGas ?? 0).shiftedBy(
          feeDecimals,
        ),
      );
      encodedTxWithFee.maxPriorityFeePerGas = toBigIntHex(
        new BigNumber(feeInfo.gasEIP1559.maxPriorityFeePerGas ?? 0).shiftedBy(
          feeDecimals,
        ),
      );
      delete encodedTxWithFee.gasPrice;
    } else if (feeInfo.gas) {
      encodedTxWithFee.gasPrice = toBigIntHex(
        new BigNumber(feeInfo.gas.gasPrice).shiftedBy(feeDecimals),
      );
      delete encodedTxWithFee.maxFeePerGas;
      delete encodedTxWithFee.maxPriorityFeePerGas;
    }
    return Promise.resolve(encodedTxWithFee);
  }

  async _attachNonceInfoToEncodedTx(params: {
    encodedTx: IEncodedTxEvm;
    nonceInfo: { nonce: number };
  }): Promise<IEncodedTxEvm> {
    const { encodedTx, nonceInfo } = params;
    const tx = {
      ...encodedTx,
      nonce: nonceInfo.nonce,
    };

    return Promise.resolve(tx);
  }

  async _attachDataInfoToEncodedTx(params: {
    encodedTx: IEncodedTxEvm;
    dataInfo: { data: string };
  }): Promise<IEncodedTxEvm> {
    const { encodedTx, dataInfo } = params;
    const tx = {
      ...encodedTx,
      data: dataInfo.data,
    };

    return Promise.resolve(tx);
  }

  async _updateNativeTokenAmount(params: {
    encodedTx: IEncodedTxEvm;
    nativeAmountInfo: INativeAmountInfo;
  }) {
    const { encodedTx, nativeAmountInfo } = params;
    const network = await this.getNetwork();

    let newValue = encodedTx.value;

    if (!isNil(nativeAmountInfo.maxSendAmount)) {
      newValue = numberUtils.numberToHex(
        chainValueUtils.convertAmountToChainValue({
          value: nativeAmountInfo.maxSendAmount,
          network,
        }),
      );
    } else if (!isNil(nativeAmountInfo.amount)) {
      newValue = numberUtils.numberToHex(
        chainValueUtils.convertAmountToChainValue({
          value: nativeAmountInfo.amount,
          network,
        }),
      );
    }

    const tx = {
      ...encodedTx,
      value: newValue,
    };
    return Promise.resolve(tx);
  }

  // An approval's Wallet balance choice: the token contract's balanceOf for the signer, straight from the chain rather than
  // the parser's or the token API's figure, in the decimals the allowance is encoded with (_updateTokenApproveInfo), so
  // picking it approves exactly what's held. Nothing unless the request is the account's own approval of a token whose
  // allowance can be edited.
  override async getTokenApproveBalanceOnChain({
    encodedTx,
  }: {
    encodedTx: IEncodedTxEvm;
  }): Promise<string | undefined> {
    // A network the user added has only its own RPC to read from and nothing to check that against: no choice there
    if (
      await this.backgroundApi.serviceNetwork.isCustomNetwork({
        networkId: this.networkId,
      })
    ) {
      return undefined;
    }
    const owner = await this.getAccountAddress();
    if (
      !encodedTx.to ||
      !owner ||
      encodedTx.from?.toLowerCase() !== owner.toLowerCase()
    ) {
      return undefined;
    }
    const action = await this._buildTxActionFromContract({ encodedTx });
    const tokenApprove =
      action?.type === EDecodedTxActionType.TOKEN_APPROVE
        ? action.tokenApprove
        : undefined;
    if (
      !tokenApprove ||
      tokenApprove.disableAllowanceEditing ||
      tokenRebaseUtils.isScalingBalanceMultiplier(
        tokenApprove.balanceMultiplier,
      )
    ) {
      return undefined;
    }
    const data = `${EVMMethodIds.balanceOf}${defaultAbiCoder
      .encode(['address'], [owner])
      .slice(2)}`;
    const [raw] =
      await this.backgroundApi.serviceAccountProfile.sendProxyRequest<string>({
        isJsonRpc: true,
        networkId: this.networkId,
        body: [
          {
            route: 'rpc',
            params: {
              method: 'eth_call',
              params: [{ to: encodedTx.to, data }, 'latest'],
            },
          },
        ],
      });
    const balance = new BigNumber(raw);
    if (!balance.isFinite() || balance.isNegative()) {
      return undefined;
    }
    return balance.shiftedBy(-tokenApprove.decimals).toFixed();
  }

  async _updateTokenApproveInfo(params: {
    encodedTx: IEncodedTxEvm;
    tokenApproveInfo: ITokenApproveInfo;
  }) {
    const { encodedTx, tokenApproveInfo } = params;
    const action = await this._buildTxActionFromContract({ encodedTx });
    if (
      action &&
      action.type === EDecodedTxActionType.TOKEN_APPROVE &&
      action.tokenApprove
    ) {
      const { allowance, isUnlimited } = tokenApproveInfo;
      const { spender, decimals } = action.tokenApprove;
      const approveType =
        tokenApproveInfo.approveType ??
        action.tokenApprove.approveType ??
        EApproveType.Approve;

      const selector = SELECTOR_BY_APPROVE_TYPE[approveType];
      // The decoder surfaces unlimited allowance as InfiniteAmountText, and the
      // editor/reset path can feed it back here verbatim. Treat any non-finite
      // allowance — and the absolute-approve unlimited flag — as MaxUint256 so
      // increase variants don't shift `Infinite` and produce 0xNaN.
      const allowanceBn = new BigNumber(allowance);
      const isMaxUint256 =
        allowance === InfiniteAmountText ||
        !allowanceBn.isFinite() ||
        (approveType === EApproveType.Approve && isUnlimited);

      // Scaled-UI (rebase) tokens: the editor UI is fail-closed for them
      // (display-basis allowance strings must never be re-encoded as raw
      // units — that would over-approve by the multiplier). This guard is
      // defense in depth behind those UI gates, not a reachable branch.
      // The multiplier comes from the same decode snapshot as the displayed
      // action (no second token fetch that could diverge from it).
      // Unlimited and revoke (allowance === 0) are multiplier-invariant and
      // skip the check; every other path re-encodes a finite non-zero
      // allowance and must not pass with a scaling multiplier.
      if (!isMaxUint256 && !allowanceBn.isZero()) {
        if (
          action.tokenApprove.disableAllowanceEditing ||
          tokenRebaseUtils.isScalingBalanceMultiplier(
            action.tokenApprove.balanceMultiplier,
          )
        ) {
          throw new OneKeyLocalError(
            'Approve editing is not supported for scaled-UI tokens',
          );
        }
      }

      const amountHex = toBigIntHex(
        isMaxUint256
          ? new BigNumber(2).pow(256).minus(1)
          : allowanceBn.shiftedBy(decimals),
      );

      const data = `${selector}${defaultAbiCoder
        .encode(['address', 'uint256'], [spender, amountHex])
        .slice(2)}`;

      return {
        ...encodedTx,
        data,
      };
    }
    return encodedTx;
  }

  async _buildUnsignedTxFromEncodedTx(
    encodedTx: IEncodedTxEvm,
  ): Promise<IUnsignedTxPro> {
    const tx = {
      ...encodedTx,
    };
    const chainIdHex = await this.getNetworkChainId({ hex: true });
    const chainIdNum = chainIdHex;

    tx.chainId = chainIdNum;
    return Promise.resolve({
      encodedTx: tx,
      nonce: isNil(tx.nonce) ? tx.nonce : new BigNumber(tx.nonce).toNumber(),
    });
  }

  async _buildTxFunctionCallAction(params: {
    encodedTx: IEncodedTxEvm;
    txDesc: ethers.utils.TransactionDescription;
  }) {
    const { encodedTx, txDesc } = params;

    const [network, accountAddress] = await Promise.all([
      this.getNetwork(),
      this.getAccountAddress(),
    ]);

    const action: IDecodedTxAction = {
      type: EDecodedTxActionType.FUNCTION_CALL,
      functionCall: {
        from: encodedTx.from ?? accountAddress,
        to: encodedTx.to,
        functionName: txDesc.name,
        functionSignature: txDesc.signature,
        args: txDesc.args.map((arg) => String(arg)),
        icon: network.logoURI ?? '',
      },
    };

    return action;
  }

  async _buildTxTokenAction(params: {
    encodedTx: IEncodedTxEvm;
    txDesc: ethers.utils.TransactionDescription;
    transferPayload?: ITransferPayload;
    swapApproveInfo?: IApproveInfo;
  }) {
    const { encodedTx, txDesc, transferPayload, swapApproveInfo } = params;

    const token = await this.backgroundApi.serviceToken.getToken({
      accountId: this.accountId,
      networkId: this.networkId,
      tokenIdOnNetwork: encodedTx.to,
    });

    if (!token) return;

    if (
      txDesc.name === EErc20TxDescriptionName.TransferFrom ||
      txDesc.name === EErc20TxDescriptionName.Transfer
    ) {
      return this._buildTxTransferTokenAction({
        encodedTx,
        txDesc,
        token,
        transferPayload,
      });
    }

    if (
      txDesc.name === EErc20TxDescriptionName.Approve ||
      txDesc.name === EErc20TxDescriptionName.IncreaseAllowance ||
      txDesc.name === EErc20TxDescriptionName.IncreaseApproval
    ) {
      return this._buildTxApproveTokenAction({
        encodedTx,
        txDesc,
        token,
        swapApproveInfo,
      });
    }
  }

  async _buildTxTransferTokenAction(params: {
    encodedTx: IEncodedTxEvm;
    txDesc: ethers.utils.TransactionDescription;
    token: IToken;
    transferPayload?: ITransferPayload;
  }) {
    const { encodedTx, token, txDesc, transferPayload } = params;

    let from = encodedTx.from;
    let recipient = encodedTx.to;
    let value = ethers.BigNumber.from(0);

    // Function:  transfer(address _to, uint256 _value)
    if (txDesc?.name === EErc20TxDescriptionName.Transfer) {
      from = encodedTx.from;
      recipient = txDesc.args[0] as string;
      value = txDesc.args[1] as ethers.BigNumber;
    }

    // Function:  transferFrom(address from, address to, uint256 value)
    if (txDesc?.name === EErc20TxDescriptionName.TransferFrom) {
      from = txDesc?.args[0] as string;
      recipient = txDesc?.args[1] as string;
      value = txDesc?.args[2] as ethers.BigNumber;
    }

    const rawAmount = chainValueUtils.convertTokenChainValueToAmount({
      value: value.toString(),
      token,
    });
    // Scaled-UI (rebase) tokens: decoded calldata carries the raw on-chain
    // value; convert to the display basis the send page rendered. This
    // governs the locally saved pending-history entry and the local
    // txDisplay path — ServiceSignatureConfirm forces the local path for
    // scaling-token txs so the confirm page renders these amounts.
    // Snapshot-preference per the same-snapshot contract; EVM hex
    // addresses compare case-insensitively.
    const balanceMultiplier = tokenRebaseUtils.pickDecodeBalanceMultiplier({
      snapshotToken: transferPayload?.tokenInfo,
      fetchedToken: token,
      tokenAddress: token.address,
      addressCaseInsensitive: true,
    });
    const amount = tokenRebaseUtils.applyBalanceMultiplier({
      amount: rawAmount,
      balanceMultiplier,
    });

    if (
      transferPayload?.originalRecipient &&
      transferPayload.originalRecipient.toLowerCase() ===
        recipient.toLowerCase()
    ) {
      recipient = transferPayload.originalRecipient;
    }

    const transfer: IDecodedTxTransferInfo = {
      from,
      to: recipient,
      tokenIdOnNetwork: token.address,
      icon: token.logoURI ?? '',
      name: token.name,
      symbol: token.symbol,
      amount,
      balanceMultiplier,
      isNFT: false,
    };

    const action = await this.buildTxTransferAssetAction({
      from: encodedTx.from,
      to: recipient,
      transfers: [transfer],
    });

    return action;
  }

  async _buildTxApproveTokenAction(params: {
    encodedTx: IEncodedTxEvm;
    txDesc: ethers.utils.TransactionDescription;
    token: IToken;
    swapApproveInfo?: IApproveInfo;
  }): Promise<IDecodedTxAction> {
    const { encodedTx, txDesc, token, swapApproveInfo } = params;
    const spender = txDesc?.args[0] as string;
    const value = txDesc?.args[1] as ethers.BigNumber;
    const rawAmountText = formatValue(value, token.decimals);
    const accountAddress = await this.getAccountAddress();
    const snapshotToken = swapApproveInfo?.tokenInfo;
    // Decode the amount from calldata and reuse the matching Review multiplier.
    const reviewMultiplier = tokenRebaseUtils.pickDecodeBalanceMultiplier({
      snapshotToken:
        swapApproveInfo &&
        snapshotToken?.networkId === this.networkId &&
        isSameEvmAddress(swapApproveInfo.owner, accountAddress) &&
        (!encodedTx.from || isSameEvmAddress(encodedTx.from, accountAddress)) &&
        isSameEvmAddress(swapApproveInfo.spender, spender)
          ? snapshotToken
          : undefined,
      fetchedToken: undefined,
      tokenAddress: encodedTx.to,
      addressCaseInsensitive: true,
    });
    const walletMultiplier = tokenRebaseUtils.pickBalanceMultiplier(token);
    const balanceMultiplier = tokenRebaseUtils.isValidBalanceMultiplier(
      reviewMultiplier,
    )
      ? reviewMultiplier
      : walletMultiplier;
    const disableAllowanceEditing =
      tokenRebaseUtils.isScalingBalanceMultiplier(walletMultiplier) ||
      tokenRebaseUtils.isScalingBalanceMultiplier(balanceMultiplier);
    const amount = tokenRebaseUtils.applyBalanceMultiplier({
      amount: rawAmountText,
      balanceMultiplier,
    });

    const approveType =
      APPROVE_TYPE_BY_DESC_NAME[txDesc.name as EErc20TxDescriptionName] ??
      EApproveType.Approve;

    const action: IDecodedTxAction = {
      type: EDecodedTxActionType.TOKEN_APPROVE,
      tokenApprove: {
        from: encodedTx.from ?? accountAddress,
        to: encodedTx.to,
        spender,
        amount,
        icon: token.logoURI ?? '',
        name: token.name,
        symbol: token.symbol,
        decimals: token.decimals,
        tokenIdOnNetwork: token.address,
        isInfiniteAmount:
          approveType === EApproveType.Approve &&
          rawAmountText === InfiniteAmountText,
        approveType,
        balanceMultiplier,
        disableAllowanceEditing,
      },
    };

    return action;
  }

  async _buildTxTransferNativeTokenAction(params: {
    encodedTx: IEncodedTxEvm;
  }) {
    const { encodedTx } = params;
    const accountAddress = await this.getAccountAddress();
    const nativeToken = await this.backgroundApi.serviceToken.getToken({
      accountId: this.accountId,
      networkId: this.networkId,
      tokenIdOnNetwork: '',
    });

    if (!nativeToken) return;

    const transfer: IDecodedTxTransferInfo = {
      from: encodedTx.from ?? accountAddress,
      to: encodedTx.to,
      tokenIdOnNetwork: nativeToken.address,
      icon: nativeToken.logoURI ?? '',
      name: nativeToken.name,
      symbol: nativeToken.symbol,
      amount: new BigNumber(encodedTx.value)
        .shiftedBy(-nativeToken.decimals)
        .toFixed(),
      isNFT: false,
      isNative: true,
    };

    const action = await this.buildTxTransferAssetAction({
      from: encodedTx.from ?? accountAddress,
      to: encodedTx.to,
      transfers: [transfer],
    });

    return action;
  }

  async _buildTxTransferNFTAction(params: {
    encodedTx: IEncodedTxEvm;
    txDesc: ethers.utils.TransactionDescription;
    transferPayload?: ITransferPayload;
  }) {
    const { encodedTx, txDesc, transferPayload } = params;
    const accountAddress = await this.getAccountAddress();

    if (!enabledNFTNetworkIds.includes(this.networkId)) {
      return;
    }

    if (
      txDesc.name !== EErc721TxDescriptionName.SafeTransferFrom &&
      txDesc.name !== EErc1155TxDescriptionName.SafeTransferFrom
    )
      return;

    const [from, to, nftId, amount] =
      txDesc?.args.map((arg) => String(arg)) || [];

    const nft = await this.backgroundApi.serviceNFT.getNFT({
      accountId: this.accountId,
      networkId: this.networkId,
      collectionAddress: encodedTx.to,
      nftId,
    });

    let nftAmount = amount;

    if (!nft) return;

    // For NFT ERC721, the amount is always 1
    if (txDesc.name === EErc721TxDescriptionName.SafeTransferFrom) {
      nftAmount = isNil(amount) ? '1' : amount;
    }

    let recipient = to;
    if (
      transferPayload?.originalRecipient &&
      transferPayload.originalRecipient.toLowerCase() ===
        recipient.toLowerCase()
    ) {
      recipient = transferPayload.originalRecipient;
    }

    const transfer: IDecodedTxTransferInfo = {
      from,
      to: recipient,
      tokenIdOnNetwork: nftId,
      amount: nftAmount,
      name: nft.metadata?.name ?? '',
      icon: nft.metadata?.image ?? '',
      symbol: nft.metadata?.name ?? '',
      isNFT: true,
      NFTType: nft.collectionType,
    };

    return this.buildTxTransferAssetAction({
      from: encodedTx.from ?? accountAddress,
      to: recipient,
      transfers: [transfer],
    });
  }

  // TODO memo cache
  async getEthersClient() {
    const rpcUrl = await this.getRpcUrl();
    const client = new EthersJsonRpcProvider(rpcUrl);
    return client;
  }

  override async getPrivateKeyFromImported(
    params: IGetPrivateKeyFromImportedParams,
  ): Promise<IGetPrivateKeyFromImportedResult> {
    return super.baseGetPrivateKeyFromImported(params);
  }

  override async buildEstimateFeeParams({
    encodedTx,
  }: {
    encodedTx: IEncodedTxEvm | undefined;
  }) {
    if (!encodedTx) {
      return { encodedTx };
    }
    if (encodedTx.txType === 4 && encodedTx.authorizationList) {
      return { encodedTx: { ...encodedTx, type: '0x4' } };
    }
    const { chainId, nonce, from, to, data, value } = encodedTx;
    let transferValue = value;

    const nativeTx = await parseToNativeTx({ encodedTx });

    // A native transfer is estimated with a placeholder value, because the
    // value of a max send plus its fee exceeds the balance. The placeholder is
    // one wei, not zero: a zero-value call is a different transaction, which a
    // recipient contract can revert on (a deposit forwarder that sweeps its
    // balance) and which some chains price lower than a value transfer.
    if (checkIsEvmNativeTransfer({ tx: nativeTx })) {
      const keepsZeroValue =
        nativeTx.value.isZero() &&
        // the estimated limit will be insufficient when value is 0x0 on filecoin evm
        this.networkId !== getNetworkIdsMap().fevm;
      transferValue = keepsZeroValue ? '0x0' : '0x1';
    }

    // The access list adds intrinsic gas and changes execution gas, so the
    // estimate has to price the list the signer will put on chain. A QR
    // wallet signs without it and some chains reject it. Hardware also drops
    // it from a gas-price transaction, but the fee mode is only known from
    // the estimate itself.
    const accessList = accountUtils.isQrWallet({ walletId: this.walletId })
      ? undefined
      : getEvmAccessListForChain({
          accessList: encodedTx.accessList,
          chainId: networkUtils.getNetworkChainId({
            networkId: this.networkId,
          }),
        });

    return Promise.resolve({
      encodedTx: {
        chainId,
        nonce,
        from,
        to,
        data,
        value: transferValue,
        ...(accessList ? { accessList } : {}),
      },
    });
  }

  override async buildParseTransactionParams({
    encodedTx,
  }: {
    encodedTx: IEncodedTxEvm | undefined;
  }) {
    if (!encodedTx) {
      return { encodedTx };
    }
    if (encodedTx.txType === 4 && encodedTx.authorizationList) {
      return { encodedTx: { ...encodedTx, type: '0x4' } };
    }
    const { to, data, value } = encodedTx;

    return Promise.resolve({
      encodedTx: {
        to,
        data,
        value,
      },
    });
  }

  override async canAccelerateTx(params: {
    encodedTx: IEncodedTxEvm;
    txId: string;
  }): Promise<boolean> {
    if (params.encodedTx.txType === 4) return false;
    return this.isEarliestLocalPendingTx(params);
  }

  private async isEarliestLocalPendingTx({
    encodedTx,
  }: {
    encodedTx: IEncodedTxEvm;
  }): Promise<boolean> {
    const accountAddress = await this.getAccountAddress();
    const minPendingTxNonce =
      await this.backgroundApi.serviceHistory.getLocalHistoryMinPendingNonce({
        networkId: this.networkId,
        accountAddress,
      });

    return new BigNumber(encodedTx.nonce ?? 0).isEqualTo(
      minPendingTxNonce ?? 0,
    );
  }

  override async buildReplaceEncodedTx({
    decodedTx,
    replaceType,
  }: {
    decodedTx: IDecodedTx;
    replaceType: EReplaceTxType;
  }) {
    let encodedTxOrigin: IEncodedTxEvm | undefined;
    const { encodedTxEncrypted, nonce } = decodedTx;
    const encodedTx = decodedTx.encodedTx as IEncodedTxEvm;
    if (encodedTxEncrypted) {
      try {
        encodedTxOrigin = JSON.parse(
          await this.backgroundApi.servicePassword.decryptByInstanceId(
            encodedTxEncrypted,
          ),
        );
      } catch (error) {
        console.error(error);
        encodedTxOrigin = {
          from: '-',
          to: '-',
          value: '-',
          data: '-',
        };
      }
    }

    if ((encodedTxOrigin ?? encodedTx).txType === 4)
      throw new OneKeyLocalError({
        message: 'Unsupported EIP-7702 replacement',
        key: ETranslations.wallet_unsupported_network_desc,
      });
    if (isNil(nonce) || !isNumber(nonce) || nonce < 0) {
      throw new OneKeyError('speedUpOrCancelTx ERROR: nonce is missing!');
    }

    // Speeding up re-sends the same transaction, so it keeps the access
    // list. The encrypted copy is preferred because it cannot be edited in
    // local history.
    const accessList = normalizeEvmAccessList(
      (encodedTxOrigin ?? encodedTx).accessList,
    );

    // set only fields of IEncodedTxEvm
    const encodedTxEvm: IEncodedTxEvm = {
      from: encodedTx.from,
      to: encodedTx.to,
      value: encodedTx.value,
      data: encodedTx.data,
      // must be number, 0x string will send new tx
      nonce,

      // keep origin fee info
      gas: encodedTx.gas,
      gasLimit: encodedTx.gasLimit,
      gasPrice: encodedTx.gasPrice,
      maxFeePerGas: encodedTx.maxFeePerGas,
      maxPriorityFeePerGas: encodedTx.maxPriorityFeePerGas,
      ...(accessList ? { accessList } : {}),
    };

    if (replaceType === EReplaceTxType.Cancel) {
      encodedTxEvm.to = encodedTxEvm.from;
      encodedTxEvm.value = '0x0';
      encodedTxEvm.data = '0x';
      // A cancel is a plain self-transfer; the replaced call's list would
      // only add gas.
      delete encodedTxEvm.accessList;
    }
    if (replaceType === EReplaceTxType.SpeedUp) {
      if (
        encodedTxOrigin &&
        (encodedTxOrigin.from !== encodedTxEvm.from ||
          encodedTxOrigin.to !== encodedTxEvm.to ||
          encodedTxOrigin.value !== encodedTxEvm.value ||
          encodedTxOrigin.data !== encodedTxEvm.data ||
          !new BigNumber(encodedTxEvm.nonce || '0').eq(
            encodedTxOrigin.nonce || '0',
          ))
      ) {
        throw new OneKeyError(
          'Speedup failed. History transaction data not matched',
        );
      }
    }

    return encodedTxEvm;
  }

  override async getCustomRpcEndpointStatus(
    params: IMeasureRpcStatusParams,
  ): Promise<IMeasureRpcStatusResult> {
    const client = new ClientEvm(params.rpcUrl);
    const { chainId } = await client.getChainId();
    if (
      params.validateChainId &&
      Number(chainId) !== Number(await this.getNetworkChainId())
    ) {
      throw new OneKeyError('Invalid chainId');
    }
    const start = performance.now();
    const result = await client.getInfo();
    return {
      chainId: Number(chainId),
      responseTime: Math.floor(performance.now() - start),
      bestBlockNumber: result.bestBlockNumber,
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
    const client = new ClientEvm(rpcUrl);
    const txid = await client.broadcastTransaction(signedTx.rawTx);

    return {
      ...signedTx,
      txid,
      encodedTx: signedTx.encodedTx,
    };
  }

  override async verifyTxId(params: {
    txid: string;
    signedTx: ISignedTxPro;
  }): Promise<boolean> {
    const { signedTx, txid } = params;

    if (typeof txid !== 'string') {
      return false;
    }

    const recoveredTxid = ethers.utils.keccak256(signedTx.rawTx);

    return recoveredTxid.toLowerCase() === txid.toLowerCase();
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

  // A first attempt the node evaluated and refused never left this device
  // in any useful sense, so the retry may sign the tx as the confirm page
  // now holds it (it takes a fresh nonce on every submit). Without this the
  // refused payload would be sent again in place of the corrected tx.
  override async isSignedTxRejectedByBroadcast(
    error: unknown,
    options?: { useDefaultRpc?: boolean },
  ): Promise<boolean> {
    // The custom RPC node's own answer.
    if (error instanceof JsonRPCResponseError) {
      return this.backgroundApi.serviceSend.isReplaceTxNonceAlreadyUsedRpcError(
        error,
      );
    }
    const serverError = error as
      | { className?: string; code?: number }
      | undefined;
    const isRejectedByServer =
      serverError?.className === EOneKeyErrorClassNames.OneKeyServerApiError &&
      (Object.values(SEND_TX_SERVER_ERROR_CODES).some(
        (code) => code === serverError.code,
      ) ||
        // A sponsored send refused at quote admission was never executed.
        // Kept on record, its payload would be sent again in place of the
        // tx the user corrected (a quote is bound to one nonce), and be
        // refused every time.
        isGasAccountSubmitRejectedCode(serverError.code));
    if (!isRejectedByServer) {
      return false;
    }
    // A send the user routed to the default RPC for this once is broadcast
    // by the server, whatever the stored custom RPC setting says.
    if (options?.useDefaultRpc) {
      return true;
    }
    // With a custom RPC the server is only told about a tx the node already
    // took, so its answer says nothing about the broadcast.
    const customRpcInfo =
      await this.backgroundApi.serviceCustomRpc.getCustomRpcForNetwork(
        this.networkId,
      );
    return !(customRpcInfo?.rpc && customRpcInfo?.enabled);
  }

  // Same sender and same nonce: the chain executes at most one of the two.
  // Read from the signed bytes, which are what a node may be holding. A
  // payload that cannot be parsed proves nothing, so it is sent again
  // rather than replaced by a new signature.
  override async isUnsignedTxConflictingWithSignedTx({
    unsignedTx,
    signedTx,
  }: {
    unsignedTx: IUnsignedTxPro;
    signedTx: ISignedTxPro;
  }): Promise<boolean> {
    const encodedTx = unsignedTx.encodedTx as IEncodedTxEvm | null;
    const nonce = new BigNumber(encodedTx?.nonce ?? unsignedTx.nonce ?? NaN);
    if (!encodedTx?.from || !nonce.isInteger()) {
      return false;
    }
    try {
      const signed = ethers.utils.parseTransaction(signedTx.rawTx);
      return (
        signed.from?.toLowerCase() === encodedTx.from.toLowerCase() &&
        nonce.isEqualTo(signed.nonce)
      );
    } catch {
      return false;
    }
  }

  // RPC Client
  async getRpcClient() {
    const rpcInfo =
      await this.backgroundApi.serviceCustomRpc.getCustomRpcForNetwork(
        this.networkId,
      );
    if (!rpcInfo?.rpc) {
      throw new OneKeyInternalError('No RPC url');
    }

    const provider = new EvmApiProvider({
      url: rpcInfo.rpc,
      backgroundApi: this.backgroundApi,
      networkId: this.networkId,
    });
    return provider;
  }

  override async fetchAccountDetailsByRpc(
    params: IFetchServerAccountDetailsParams,
  ): Promise<IFetchServerAccountDetailsResponse> {
    const provider = await this.getRpcClient();
    const resp = await provider.getAccount(params);
    return resp;
  }

  override async fetchTokenListByRpc(
    params: IFetchServerTokenListParams,
  ): Promise<IFetchServerTokenListResponse> {
    const provider = await this.getRpcClient();
    const resp = await provider.listAccountToken(params);
    return resp;
  }

  override async fetchTokenDetailsByRpc(
    params: IFetchServerTokenDetailParams,
  ): Promise<IFetchServerTokenDetailResponse> {
    const provider = await this.getRpcClient();
    const resp = await provider.queryAccountToken(params);
    return resp;
  }

  override async prepareSendConfirmation(
    unsignedTxs: IUnsignedTxPro[],
    confirmPrerequisites: boolean,
  ): Promise<ISendConfirmationPreparation> {
    const unchanged = { unsignedTxs };
    const [tx] = unsignedTxs;
    const info = tx?.transfersInfo?.[0];
    if (
      this.networkId !== PQ_SEPOLIA_NETWORK_ID ||
      !confirmPrerequisites ||
      unsignedTxs.length !== 1 ||
      !tx?.isInternalTransfer ||
      tx.revokeDelegation ||
      tx.transfersInfo?.length !== 1 ||
      !info ||
      info.nftInfo ||
      info.pqFunding ||
      !accountUtils.isHwWallet({ walletId: this.walletId })
    )
      return unchanged;
    const transfer = parseSepoliaPQTransfer(tx.encodedTx as IEncodedTxEvm);
    if (!transfer) return unchanged;
    const device = await this.backgroundApi.serviceAccount.getWalletDeviceSafe({
      walletId: this.walletId,
    });
    if (device?.deviceType !== EDeviceType.Pro2) return unchanged;
    const state =
      await this.backgroundApi.serviceHardware.getDeviceStateByWallet({
        walletId: this.walletId,
        params: { scope: 'firmware' },
      });
    if (state.verification?.firmwareBuildId !== PQ_FIRMWARE_BUILD_ID) {
      if (info.pqAccountAddress)
        throw new OneKeyLocalError('Reconnect the Pro 2 with PQ firmware');
      return unchanged;
    }
    const owner = await this.getAccountAddress();
    if (
      info.from.toLowerCase() !== owner.toLowerCase() ||
      !isPQDemoEligiblePath(await this.getAccountPath())
    ) {
      throw new OneKeyLocalError('Check the Pro 2 account before sending');
    }
    const { deploymentsByChainId } = await getPersistedPqDemoSettings();
    const key = `${PQ_SEPOLIA_CHAIN_ID}:${owner.toLowerCase()}`;
    const saved =
      deploymentsByChainId[key] ??
      deploymentsByChainId[String(PQ_SEPOLIA_CHAIN_ID)];
    const previous =
      saved?.ownerAddress?.toLowerCase() === owner.toLowerCase()
        ? saved.accountAddress
        : undefined;
    const { account, balance } = await prepareSepoliaPQAccount({
      owner,
      accountAddress: info.pqAccountAddress || previous,
    });
    if (account !== previous) {
      await setPersistedPqDemoSettings({
        deploymentsByChainId: {
          ...deploymentsByChainId,
          [key]: { ownerAddress: owner, accountAddress: account },
        },
      });
    }
    if (transfer.recipientAddress.toLowerCase() === account.toLowerCase())
      return unchanged;
    const transfersInfo = [{ ...info, pqAccountAddress: account }];
    const prepared = { unsignedTxs: [{ ...tx, transfersInfo }] };
    if (!transfer.isNativeTransfer || balance.gte(transfer.amount))
      return prepared;

    const shortfall = ethers.BigNumber.from(transfer.amount).sub(balance);
    const funding =
      await this.backgroundApi.serviceSend.prepareSendConfirmUnsignedTx({
        networkId: this.networkId,
        accountId: this.accountId,
        isInternalTransfer: true,
        transfersInfo: [
          {
            from: owner,
            to: account,
            amount: ethers.utils.formatEther(shortfall),
            tokenInfo: info.tokenInfo,
            pqFunding: true,
          },
        ],
      });
    // One review, two independent broadcasts. The payment is signed only
    // after the funding receipt succeeds, using the live owner nonce.
    if (funding.nonce === undefined) {
      throw new OneKeyLocalError('Missing Sepolia funding nonce');
    }
    const payment = await this.updateUnsignedTx({
      unsignedTx: prepared.unsignedTxs[0],
      nonceInfo: { nonce: funding.nonce + 1 },
    });
    return { unsignedTxs: [funding, payment] };
  }

  override async getSendPrerequisiteProgress(txid: string) {
    if (this.networkId !== PQ_SEPOLIA_NETWORK_ID)
      return super.getSendPrerequisiteProgress(txid);
    const provider = await assertPQEvmProvider(
      getDefaultPQRpcUrl(PQ_SEPOLIA_CHAIN_ID),
      PQ_SEPOLIA_CHAIN_ID,
    );
    const receipt = await provider.getTransactionReceipt(txid);
    if (!receipt) return { status: EOnChainHistoryTxStatus.Pending };
    return {
      status:
        receipt.status === 1
          ? EOnChainHistoryTxStatus.Success
          : EOnChainHistoryTxStatus.Failed,
    };
  }

  override async estimateFee(
    params: IEstimateGasParams,
  ): Promise<IServerEstimateFeeResponse> {
    const tx = params.encodedTx as IEncodedTxEvm | undefined;
    if (
      this.networkId === PQ_SEPOLIA_NETWORK_ID &&
      params.transfersInfo?.[0]?.pqAccountAddress &&
      tx &&
      parseSepoliaPQTransfer(tx)
    ) {
      let result: IServerEstimateFeeResponse;
      try {
        result = await super.estimateFee({
          ...params,
          transfersInfo: undefined,
          gasAccountEnabled: false,
        });
      } catch {
        const fallbackRpc = getDefaultPQRpcUrl(PQ_SEPOLIA_CHAIN_ID);
        const network = await this.getNetwork();
        const provider = new ethers.providers.JsonRpcProvider({
          url: fallbackRpc,
        });
        const feeData = await provider.getFeeData();
        const priorityWei =
          feeData.maxPriorityFeePerGas && feeData.maxPriorityFeePerGas.gt(0)
            ? feeData.maxPriorityFeePerGas
            : ethers.utils.parseUnits('1', 'gwei');
        const maxFeeWei =
          feeData.maxFeePerGas && feeData.maxFeePerGas.gt(0)
            ? feeData.maxFeePerGas
            : (feeData.lastBaseFeePerGas?.mul(2).add(priorityWei) ??
              ethers.utils.parseUnits('2', 'gwei'));
        const baseWei = feeData.lastBaseFeePerGas ?? maxFeeWei.sub(priorityWei);
        return {
          data: {
            data: {
              nativeSymbol: network.symbol || 'ETH',
              nativeDecimals: network.decimals ?? 18,
              nativeTokenPrice: { price: 0, price24h: 0 },
              feeSymbol: network.feeMeta?.symbol || 'Gwei',
              feeDecimals: network.feeMeta?.decimals ?? 9,
              baseFee: ethers.utils.formatUnits(baseWei, 9),
              isEIP1559: true,
              gasEIP1559: [
                {
                  baseFeePerGas: ethers.utils.formatUnits(baseWei, 9),
                  maxFeePerGas: ethers.utils.formatUnits(maxFeeWei, 9),
                  maxPriorityFeePerGas: ethers.utils.formatUnits(
                    priorityWei,
                    9,
                  ),
                  gasLimit: String(PQ_DEMO_GAS_LIMIT),
                  gasLimitForDisplay: String(PQ_DEMO_GAS_LIMIT),
                },
              ],
            },
          },
        } as unknown as IServerEstimateFeeResponse;
      }
      const quote = result.data.data;
      if (quote.gasEIP1559?.length) {
        quote.isEIP1559 = true;
        quote.gasEIP1559 = quote.gasEIP1559.map((fee) => {
          const limitBn = new BigNumber(fee.gasLimit || 0);
          const bumpedLimit = limitBn.lt(PQ_DEMO_MIN_GAS_LIMIT)
            ? String(PQ_DEMO_GAS_LIMIT)
            : fee.gasLimit;
          return {
            ...fee,
            gasLimit: bumpedLimit,
            gasLimitForDisplay: bumpedLimit,
          };
        });
      } else if (quote.gas?.length) {
        quote.isEIP1559 = true;
        quote.baseFee = quote.baseFee || quote.gas[0]?.gasPrice || '1';
        quote.gasEIP1559 = quote.gas.map((fee) => {
          const limitBn = new BigNumber(fee.gasLimit || 0);
          const bumpedLimit = limitBn.lt(PQ_DEMO_MIN_GAS_LIMIT)
            ? String(PQ_DEMO_GAS_LIMIT)
            : fee.gasLimit;
          const gasPrice = fee.gasPrice || '2';
          const priority = BigNumber.min(gasPrice, '0.5').toFixed();
          return {
            baseFeePerGas: gasPrice,
            maxFeePerGas: gasPrice,
            maxPriorityFeePerGas: priority,
            gasLimit: bumpedLimit,
            gasLimitForDisplay: bumpedLimit,
          };
        });
      }
      return result;
    }

    if (tx?.txType !== 4) return super.estimateFee(params);
    const result = await super.estimateFee({
      ...params,
      gasAccountEnabled: false,
    });
    const quote = result.data.data;
    const fees = quote.gasEIP1559;
    const minimumGas = getEip7702RevocationMinGas(
      networkUtils.getNetworkChainId({ networkId: this.networkId }),
    );
    // EIP-3529 caps refunds at one fifth of the gas used, so a preview below
    // four fifths of the minimum would understate the fee the user pays.
    const minimumDisplayGas = Math.ceil((minimumGas * 4) / 5);
    if (
      !fees?.length ||
      fees.some((fee) => {
        const limit = new BigNumber(fee.gasLimit);
        const display = new BigNumber(fee.gasLimitForDisplay ?? fee.gasLimit);
        return (
          !limit.isInteger() ||
          limit.lt(minimumGas) ||
          !display.isInteger() ||
          display.lt(minimumDisplayGas) ||
          display.gt(limit)
        );
      })
    ) {
      throw new OneKeyLocalError({
        message: 'Fee estimate does not cover EIP-7702 authorization',
        key: ETranslations.tx_confirm_fee_unavailable__title,
      });
    }
    for (const fee of fees) {
      const rates = [
        fee.baseFeePerGas,
        fee.maxPriorityFeePerGas,
        fee.maxFeePerGas,
      ];
      if (
        rates.some((rate) => {
          const price = new BigNumber(rate);
          return !price.isFinite() || price.isNegative();
        }) ||
        !new BigNumber(fee.maxFeePerGas).gte(fee.maxPriorityFeePerGas)
      ) {
        throw new OneKeyLocalError({
          message: 'Invalid EIP-1559 fee rates for delegation revocation',
          key: ETranslations.tx_confirm_fee_unavailable__title,
        });
      }
    }
    const selfPaidQuote = {
      ...quote,
      payer: 'user' as const,
      gasAccountEligible: false,
      gasAccountQuote: undefined,
      gasAccountScenarioReason: undefined,
      gasAccountSkipReason: undefined,
    };
    return { data: { data: selfPaidQuote } };
  }

  override async estimateFeeByRpc(
    params: IEstimateGasParams,
  ): Promise<IServerEstimateFeeResponse> {
    const provider = await this.getRpcClient();
    const resp = await provider.estimateFee(params);
    return resp;
  }

  override async fetchAccountHistoryDetailByRpc(
    params: IServerFetchAccountHistoryDetailParams,
  ): Promise<IServerFetchAccountHistoryDetailResp> {
    const provider = await this.getRpcClient();
    const resp = await provider.getAccountHistoryDetail(params);
    return resp;
  }

  override async checkFeeSupportInfo(params: IMeasureRpcStatusParams) {
    const client = new ClientEvm(params.rpcUrl);
    return client.checkEIP1559Support();
  }

  override async proxyJsonRPCCall<T>(request: IJsonRpcRequest): Promise<T> {
    const provider = await this.getRpcClient();
    return provider.client.call(request.method, request.params as any);
  }

  override async checkShouldRetryBroadcastTx(
    error: FailedAttemptError,
  ): Promise<boolean> {
    if (
      (error as unknown as OneKeyError)?.code ===
      ON_CHAIN_SERVICE_BUSY_ERROR_CODE
    ) {
      await timerUtils.wait((error?.attemptNumber || 1) * 1000);
      return true;
    }
    return false;
  }
}
