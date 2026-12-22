import BigNumber from 'bignumber.js';
import { isEmpty } from 'lodash';

import { XRPL } from '@onekeyhq/core/src/chains/xrp/sdkXrp';
import type {
  IDecodedTxExtraXrp,
  IEncodedTxXrp,
  IXrpMemoField,
} from '@onekeyhq/core/src/chains/xrp/types';
import {
  decodeSensitiveTextAsync,
  encodeSensitiveTextAsync,
} from '@onekeyhq/core/src/secret';
import type { ISignedTxPro, IUnsignedTxPro } from '@onekeyhq/core/src/types';
import {
  InvalidAddress,
  InvalidTransferValue,
  NotImplemented,
  OneKeyInternalError,
  OneKeyLocalError,
} from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';
import bufferUtils from '@onekeyhq/shared/src/utils/bufferUtils';
import { memoizee } from '@onekeyhq/shared/src/utils/cacheUtils';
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
  IAccountHistoryTx,
  IOnChainHistoryTx,
} from '@onekeyhq/shared/types/history';
import {
  EDecodedTxActionType,
  EDecodedTxStatus,
} from '@onekeyhq/shared/types/tx';
import type { IDecodedTx, IDecodedTxAction } from '@onekeyhq/shared/types/tx';

import { VaultBase } from '../../base/VaultBase';

import { KeyringExternal } from './KeyringExternal';
import { KeyringHardware } from './KeyringHardware';
import { KeyringHd } from './KeyringHd';
import { KeyringImported } from './KeyringImported';
import { KeyringWatching } from './KeyringWatching';
import { ClientRipple } from './sdkRipple/ClientRipple';

import type { IDBWalletType } from '../../../dbs/local/types';
import type { KeyringBase } from '../../base/KeyringBase';
import type {
  IBroadcastTransactionByCustomRpcParams,
  IBuildAccountAddressDetailParams,
  IBuildDecodedTxParams,
  IBuildEncodedTxParams,
  IBuildUnsignedTxParams,
  IGetPrivateKeyFromImportedParams,
  IGetPrivateKeyFromImportedResult,
  IUpdateUnsignedTxParams,
  IValidateGeneralInputParams,
} from '../../types';

// XRPL destination tag is a 32-bit unsigned integer.
// Spec: https://xrpl.org/docs/references/protocol/transactions/common-fields#common-fields
//   "DestinationTag ... UInt32 ... Arbitrary tag that identifies the reason
//    for the payment to the destination, or a hosted recipient to pay."
// Uint32 range: 0 – 4_294_967_295 (2^32 − 1). Values outside this range are
// rejected by the XRPL network at submission time; we catch them client-side
// so users get an actionable error in the form instead of a rippled failure.
const XRP_DESTINATION_TAG_MAX = 4_294_967_295;

// Ledgers a tx stays valid for after it is stamped. A ledger closes every 3
// to 5 seconds, so this is roughly 3 minutes.
const XRP_LAST_LEDGER_SEQUENCE_OFFSET = 50;

// The answers to the two requests that prove a tx was never included: the
// account as of a past ledger, and a `tx` lookup within a ledger range.
type IXrpExpiryProofResponse = {
  result?: {
    error?: string;
    account_data?: { Sequence?: number };
    // Whether the account state is from a validated ledger.
    validated?: boolean;
    // Sent when a lookup with a ledger range found nothing: whether the node
    // holds every ledger of that range.
    searched_all?: boolean;
  };
};

function getLastLedgerSequence(encodedTx: unknown): number | undefined {
  const lastLedgerSequence = (encodedTx as IEncodedTxXrp | null | undefined)
    ?.LastLedgerSequence;
  return Number.isSafeInteger(lastLedgerSequence)
    ? lastLedgerSequence
    : undefined;
}

export default class Vault extends VaultBase {
  override keyringMap: Record<IDBWalletType, typeof KeyringBase | undefined> = {
    hd: KeyringHd,
    qr: undefined,
    hw: KeyringHardware,
    imported: KeyringImported,
    watching: KeyringWatching,
    external: KeyringExternal,
  };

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
  ): Promise<IEncodedTxXrp> {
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
    const { to, amount } = transferInfo;
    const dbAccount = await this.getAccount();
    let destination = to;
    let destinationTag: number | undefined = transferInfo.memo
      ? Number(transferInfo.memo)
      : undefined;
    const memoFields: IXrpMemoField[] | undefined = transferInfo.xrpMemoFields;
    // Slice destination tag from swap address
    if (!XRPL.isValidAddress(to) && to.indexOf('#') > -1) {
      const [address, tag] = to.split('#');
      destination = address;
      destinationTag = tag ? Number(tag) : undefined;

      if (!XRPL.isValidAddress(address)) {
        throw new InvalidAddress();
      }
    }

    const currentLedgerIndex = await this.getValidatedLedgerIndex();
    const [prepared] =
      await this.backgroundApi.serviceAccountProfile.sendProxyRequest<
        Awaited<ReturnType<XRPL.Client['autofill']>>
      >({
        networkId: this.networkId,
        body: [
          {
            route: 'rpc',
            params: {
              method: 'autofill',
              params: [
                {
                  TransactionType: 'Payment',
                  Account: dbAccount.address,
                  Amount: XRPL.xrpToDrops(amount),
                  Destination: destination,
                  DestinationTag: destinationTag,
                  LastLedgerSequence:
                    currentLedgerIndex + XRP_LAST_LEDGER_SEQUENCE_OFFSET,
                  Memos: memoFields,
                },
              ],
            },
          },
        ],
      });

    return {
      ...prepared,
    } as IEncodedTxXrp;
  }

  private async getValidatedLedgerIndex(): Promise<number> {
    const [ledgerIndex] =
      await this.backgroundApi.serviceAccountProfile.sendProxyRequest<number>({
        networkId: this.networkId,
        body: [
          {
            route: 'rpc',
            params: {
              method: 'getLedgerIndex',
              params: [],
            },
          },
        ],
      });
    return ledgerIndex;
  }

  // The confirm page can stay open, and a hardware PIN or confirm can take,
  // longer than the ledgers the tx was stamped for; the node then refuses it
  // for good with tefMAX_LEDGER (OK-70011). Sequence is left as built on
  // purpose: a tx signed again shares it with the earlier payload, so the
  // ledger can take only one of the two.
  override async refreshUnsignedTxBeforeSign(
    unsignedTx: IUnsignedTxPro,
  ): Promise<IUnsignedTxPro> {
    // Only a payment this vault built from transfersInfo carries a stamp the
    // vault chose. A payload a caller handed in, e.g. a swap provider's
    // xrpTxData, arrives without transfersInfo and keeps the cutoff its
    // builder set: a later one would let the payment execute after the
    // provider stopped expecting it.
    if (!unsignedTx.transfersInfo?.length) {
      return unsignedTx;
    }
    const encodedTx = unsignedTx.encodedTx as IEncodedTxXrp;
    const lastLedgerSequence = getLastLedgerSequence(encodedTx);
    // A tx without the field never expires.
    if (lastLedgerSequence === undefined) {
      return unsignedTx;
    }
    let ledgerIndex: number;
    try {
      ledgerIndex = await this.getValidatedLedgerIndex();
    } catch (error) {
      // Signing with the original stamp is still the best effort when the
      // ledger cannot be read; a tx that turns out to be expired is settled
      // by getDroppedPendingTxs.
      console.error(
        'XRP refreshUnsignedTxBeforeSign: ledger lookup failed',
        error,
      );
      return unsignedTx;
    }
    if (!Number.isSafeInteger(ledgerIndex)) {
      return unsignedTx;
    }
    const freshLastLedgerSequence =
      ledgerIndex + XRP_LAST_LEDGER_SEQUENCE_OFFSET;
    // Never shorten a window the builder of the tx chose.
    if (freshLastLedgerSequence <= lastLedgerSequence) {
      return unsignedTx;
    }
    return {
      ...unsignedTx,
      encodedTx: { ...encodedTx, LastLedgerSequence: freshLastLedgerSequence },
    };
  }

  override async buildHistoryTx(
    params: Parameters<VaultBase['buildHistoryTx']>[0],
  ): Promise<IAccountHistoryTx> {
    const historyTx = await super.buildHistoryTx(params);
    // refreshUnsignedTxBeforeSign may have re-stamped LastLedgerSequence after
    // the decoded tx was built from the original payload. Every XRP keyring
    // returns the payload it signed as signedTx.encodedTx, and
    // getDroppedPendingTxs judges the pending tx by that stamp, so persist
    // the signed one.
    const signedEncodedTx = params.signedTx?.encodedTx;
    if (signedEncodedTx) {
      historyTx.decodedTx.encodedTx = signedEncodedTx;
    }
    return historyTx;
  }

  // A tx is gone for good once a validated ledger is past its
  // LastLedgerSequence and no validated ledger up to that one holds it
  // (OK-70011). A tx shown as dropped invites the user to send again, so the
  // node has to prove the second part for every ledger, in two answers:
  // - as of the ledger before the searched range the account had not spent
  //   the Sequence of the tx, so no ledger up to there holds it. A payload
  //   can outlive the range: its builder picks its LastLedgerSequence.
  // - no ledger of the range holds the tx, and `searched_all` is the node
  //   saying it holds every one of them.
  // The range is the life this vault gives a tx it stamps. A tx that spends
  // a ticket has no Sequence to judge by and stays pending. So does a tx
  // whose payload names an account other than its signer: a hardware keyring
  // signs with the wallet path whatever Account a caller-supplied payload
  // carries, and the Sequence of another account proves nothing.
  override async getDroppedPendingTxs({
    pendingTxs,
  }: {
    pendingTxs: IAccountHistoryTx[];
  }): Promise<IAccountHistoryTx[]> {
    const candidates = pendingTxs.flatMap((tx) => {
      const encodedTx = tx.decodedTx.encodedTx as
        | IEncodedTxXrp
        | null
        | undefined;
      const lastLedgerSequence = getLastLedgerSequence(encodedTx);
      const account = encodedTx?.Account;
      const sequence = encodedTx?.Sequence;
      return tx.decodedTx.txid &&
        lastLedgerSequence !== undefined &&
        account &&
        account === tx.decodedTx.signer &&
        sequence
        ? [{ tx, lastLedgerSequence, account, sequence }]
        : [];
    });
    if (!candidates.length) {
      return [];
    }

    try {
      const ledgerIndex = await this.getValidatedLedgerIndex();
      if (!Number.isSafeInteger(ledgerIndex)) {
        return [];
      }
      const expired = candidates.filter(
        ({ lastLedgerSequence }) => lastLedgerSequence < ledgerIndex,
      );
      if (!expired.length) {
        return [];
      }
      const answers =
        await this.backgroundApi.serviceAccountProfile.sendProxyRequest<IXrpExpiryProofResponse>(
          {
            networkId: this.networkId,
            body: expired.flatMap(({ tx, lastLedgerSequence, account }) => {
              const ledgerBeforeRange =
                lastLedgerSequence - XRP_LAST_LEDGER_SEQUENCE_OFFSET;
              return [
                {
                  command: 'account_info',
                  account,
                  ledger_index: ledgerBeforeRange,
                },
                {
                  command: 'tx',
                  transaction: tx.decodedTx.txid,
                  min_ledger: ledgerBeforeRange + 1,
                  max_ledger: lastLedgerSequence,
                },
              ].map((request) => ({
                route: 'rpc',
                params: { method: 'request', params: [request] },
              }));
            }),
          },
        );
      if (answers.length !== expired.length * 2) {
        return [];
      }
      return expired
        .filter(({ sequence }, index) => {
          const accountBeforeRange = answers[index * 2]?.result;
          const lookup = answers[index * 2 + 1]?.result;
          const sequenceBeforeRange =
            accountBeforeRange?.account_data?.Sequence;
          return (
            accountBeforeRange?.validated === true &&
            typeof sequenceBeforeRange === 'number' &&
            sequenceBeforeRange <= sequence &&
            lookup?.error === 'txnNotFound' &&
            lookup.searched_all === true
          );
        })
        .map(({ tx }) => tx);
    } catch (error) {
      console.error('XRP getDroppedPendingTxs: ledger lookup failed', error);
      return [];
    }
  }

  override async buildDecodedTx(
    params: IBuildDecodedTxParams,
  ): Promise<IDecodedTx> {
    const { unsignedTx, transferPayload } = params;
    const encodedTx = unsignedTx.encodedTx as IEncodedTxXrp;
    const network = await this.getNetwork();

    let actions: IDecodedTxAction[] = [];

    if (unsignedTx.swapInfo) {
      actions = [
        await this.buildInternalSwapAction({
          swapInfo: unsignedTx.swapInfo,
          swapToAddress: encodedTx.Destination,
        }),
      ];
    } else {
      const nativeToken = await this.backgroundApi.serviceToken.getToken({
        accountId: this.accountId,
        networkId: this.networkId,
        tokenIdOnNetwork: '',
      });

      if (nativeToken) {
        const transfer = {
          from: encodedTx.Account,
          to: encodedTx.Destination,
          amount: new BigNumber(encodedTx.Amount)
            .shiftedBy(-network.decimals)
            .toFixed(),
          tokenIdOnNetwork: nativeToken.address,
          icon: nativeToken.logoURI ?? '',
          name: nativeToken.name,
          symbol: nativeToken.symbol,
          isNFT: false,
          isNative: true,
        };
        actions = [
          await this.buildTxTransferAssetAction({
            from: encodedTx.Account,
            to: encodedTx.Destination,
            transfers: [transfer],
          }),
        ];
      }
    }

    if (actions.length === 0) {
      actions.push({
        type: EDecodedTxActionType.UNKNOWN,
        unknownAction: {
          from: encodedTx.Account,
          to: encodedTx.Destination,
        },
      });
    }

    const decodedTx: IDecodedTx = {
      txid: '',
      owner: encodedTx.Account,
      signer: encodedTx.Account,
      nonce: 0,
      actions,
      status: EDecodedTxStatus.Pending,
      networkId: this.networkId,
      accountId: this.accountId,
      extraInfo: {
        destinationTag: transferPayload?.memo
          ? Number(transferPayload.memo)
          : undefined,
      },
      encodedTx,
    };

    return decodedTx;
  }

  override async buildUnsignedTx(
    params: IBuildUnsignedTxParams,
  ): Promise<IUnsignedTxPro> {
    if (params?.encodedTx) {
      return {
        encodedTx: params.encodedTx as IEncodedTxXrp,
      };
    }
    const encodedTx = await this.buildEncodedTx(params);
    if (encodedTx) {
      return {
        encodedTx,
        transfersInfo: params.transfersInfo,
      };
    }
    throw new NotImplemented();
  }

  override updateUnsignedTx(
    params: IUpdateUnsignedTxParams,
  ): Promise<IUnsignedTxPro> {
    const encodedTx = params.unsignedTx.encodedTx as IEncodedTxXrp;
    if (params.nativeAmountInfo?.maxSendAmount) {
      if (encodedTx.Fee) {
        encodedTx.Amount = new BigNumber(encodedTx.Amount)
          .minus(encodedTx.Fee)
          .toFixed();
      }
    }
    return Promise.resolve({
      ...params.unsignedTx,
      encodedTx,
    });
  }

  override buildOnChainHistoryTxExtraInfo({
    onChainHistoryTx,
  }: {
    onChainHistoryTx: IOnChainHistoryTx;
  }): Promise<IDecodedTxExtraXrp> {
    return Promise.resolve({
      destinationTag: onChainHistoryTx.destinationTag,
      ledgerIndex: onChainHistoryTx.ledgerIndex,
      lastLedgerSequence: onChainHistoryTx.lastLedgerSequence,
    });
  }

  override validateAddress(address: string): Promise<IAddressValidation> {
    if (XRPL.isValidClassicAddress(address)) {
      return Promise.resolve({
        isValid: true,
        normalizedAddress: address,
        displayAddress: address,
      });
    }
    return Promise.reject(new InvalidAddress());
  }

  override validateXpub(): Promise<IXpubValidation> {
    return Promise.resolve({
      isValid: false,
    });
  }

  override async getPrivateKeyFromImported(
    params: IGetPrivateKeyFromImportedParams,
  ): Promise<IGetPrivateKeyFromImportedResult> {
    const input = await decodeSensitiveTextAsync({ encodedText: params.input });
    let privateKey = bufferUtils.bytesToHex(input);
    privateKey = await encodeSensitiveTextAsync({ text: privateKey });
    return Promise.resolve({ privateKey });
  }

  override validateXprvt(): Promise<IXprvtValidation> {
    return Promise.resolve({
      isValid: false,
    });
  }

  override validatePrivateKey(
    privateKey: string,
  ): Promise<IPrivateKeyValidation> {
    const isValid = /^(00)?[0-9a-zA-Z]{64}$/.test(privateKey);
    return Promise.resolve({ isValid });
  }

  override async validateGeneralInput(
    params: IValidateGeneralInputParams,
  ): Promise<IGeneralInputValidation> {
    const { result } = await this.baseValidateGeneralInput(params);
    return result;
  }

  private _getAccountInfo = memoizee(
    async (address: string) => {
      const [accountInfo] =
        await this.backgroundApi.serviceAccountProfile.sendProxyRequest<{
          success: boolean;
          error: string;
          result?: {
            error?: string;
            error_message?: string;
          };
        }>({
          networkId: this.networkId,
          body: [
            {
              route: 'rpc',
              params: {
                method: 'request',
                params: [
                  {
                    'command': 'account_info',
                    'account': address,
                    'ledger_index': 'validated',
                  },
                ],
              },
            },
          ],
          returnRawData: true,
        });
      if (accountInfo.success === false) {
        throw new OneKeyLocalError(accountInfo.error);
      }
      if (accountInfo.result?.error || accountInfo.result?.error_message) {
        throw new OneKeyLocalError(
          accountInfo.result.error_message || accountInfo.result.error,
        );
      }
      return accountInfo;
    },
    {
      promise: true,
      max: 1,
      maxAge: 1000 * 30,
    },
  );

  override async validateSendAmount({
    amount,
    to,
  }: {
    amount: string;
    tokenBalance: string;
    to: string;
  }): Promise<boolean> {
    if (!to) return true;

    const amountBN = new BigNumber(amount);
    try {
      await this._getAccountInfo(to);
    } catch (e) {
      const error = (e as Error).message ?? '';
      if (error.includes('Account not found')) {
        if (amountBN.lt(1)) {
          throw new InvalidTransferValue({
            key: ETranslations.form_amount_recipient_activate,
            info: {
              amount: '1',
              unit: 'XRP',
            },
          });
        } else {
          return true;
        }
      }
      return false;
    }

    return true;
  }

  override async validateMemo(
    memo: string,
    _tokenAddress?: string,
  ): Promise<{ isValid: boolean; errorMessage?: string }> {
    if (!memo) return { isValid: true };

    // Strict digit-only check first — Number() would otherwise silently
    // coerce "0x10", "1e2", "+123", whitespace-padded strings, etc., and
    // callers that skip the form-layer regex (e.g. bulk imports) would
    // happily store an entry that later becomes a wrong destinationTag.
    if (!/^[0-9]+$/.test(memo)) {
      return {
        isValid: false,
        errorMessage: appLocale.intl.formatMessage({
          id: ETranslations.send_field_only_integer,
        }),
      };
    }

    const tag = Number(memo);
    if (tag > XRP_DESTINATION_TAG_MAX) {
      return {
        isValid: false,
        errorMessage: appLocale.intl.formatMessage(
          { id: ETranslations.send_tag_out_of_range__msg },
          { min: 0, max: XRP_DESTINATION_TAG_MAX },
        ),
      };
    }

    return { isValid: true };
  }

  override async getCustomRpcEndpointStatus(
    params: IMeasureRpcStatusParams,
  ): Promise<IMeasureRpcStatusResult> {
    const client = new ClientRipple({ url: params.rpcUrl });
    const start = performance.now();
    const { blockHeight } = await client.getBlockHeight();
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

    const client = new ClientRipple({ url: rpcUrl });
    const txId = await client.broadcastTransaction(signedTx.rawTx);
    console.log('broadcastTransaction END:', {
      txid: txId,
      rawTx: signedTx.rawTx,
    });
    return {
      ...params.signedTx,
      txid: txId,
    };
  }
}
