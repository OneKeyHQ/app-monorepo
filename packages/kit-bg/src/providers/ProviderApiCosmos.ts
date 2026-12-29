/* eslint-disable @typescript-eslint/no-unused-vars */
import { bytesToHex, hexToBytes } from '@noble/hashes/utils';
import { web3Errors } from '@onekeyfe/cross-inpage-provider-errors';
import { IInjectedProviderNames } from '@onekeyfe/cross-inpage-provider-types';
import { Semaphore } from 'async-mutex';
import { bech32 } from 'bech32';
import BigNumber from 'bignumber.js';
import { PubKey } from 'cosmjs-types/cosmos/crypto/ed25519/keys';
import { AuthInfo, TxBody } from 'cosmjs-types/cosmos/tx/v1beta1/tx';

import type { ICosmosStdSignDoc } from '@onekeyhq/core/src/chains/cosmos/sdkCosmos';
import {
  TransactionWrapper,
  deserializeTx,
  encodeSecp256k1Pubkey,
  getAminoSignDoc,
  isValidAddress,
} from '@onekeyhq/core/src/chains/cosmos/sdkCosmos';
import {
  backgroundClass,
  permissionRequired,
  providerApiMethod,
} from '@onekeyhq/shared/src/background/backgroundDecorators';
import {
  COINTYPE_COSMOS,
  IMPL_COSMOS,
} from '@onekeyhq/shared/src/engine/engineConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { EDAppConnectionModal } from '@onekeyhq/shared/src/routes';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import hexUtils from '@onekeyhq/shared/src/utils/hexUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import type { INetworkAccount } from '@onekeyhq/shared/types/account';
import type { IConnectionAccountInfo } from '@onekeyhq/shared/types/dappConnection';
import { EMessageTypesCommon } from '@onekeyhq/shared/types/message';

import { vaultFactory } from '../vaults/factory';
import { getVaultSettingsNetworkInfo } from '../vaults/settings';

import { DecryptApproval } from './DecryptApproval';
import ProviderApiBase from './ProviderApiBase';

import type { IProviderBaseBackgroundNotifyInfo } from './ProviderApiBase';
import type { SecretNetworkEncryption } from '../vaults/impls/cosmos/sdkCosmos/SecretNetworkEncryption';
import type VaultCosmos from '../vaults/impls/cosmos/Vault';
import type { IJsBridgeMessagePayload } from '@onekeyfe/cross-inpage-provider-types';

interface ISignOptions {
  readonly preferNoSetFee?: boolean;
  readonly preferNoSetMemo?: boolean;

  readonly disableBalanceCheck?: boolean;
}

// HD accounts store the 20-byte pubkey hash. Transaction requests may send
// that account as bech32 with any prefix, or as 40-character hex.
const COSMOS_ACCOUNT_ADDRESS_BYTES = 20;

function normalizeCosmosSigningAddress(value: string): string {
  const stripped = hexUtils.stripHexPrefix(value);
  if (hexUtils.isHexString(stripped, COSMOS_ACCOUNT_ADDRESS_BYTES)) {
    return stripped.toLowerCase();
  }
  const { words } = bech32.decode(value);
  const data = bech32.fromWords(words);
  if (data.length !== COSMOS_ACCOUNT_ADDRESS_BYTES) {
    throw new OneKeyLocalError('Invalid Cosmos account address');
  }
  return bytesToHex(Uint8Array.from(data));
}

@backgroundClass()
class ProviderApiCosmos extends ProviderApiBase {
  public providerName = IInjectedProviderNames.cosmos;

  private _queue = new Semaphore(1);

  private signMessageSemaphore = new Semaphore(1);

  private _enableFailureCache: { [origin: string]: number } = {};

  private _getKeyQueue = new Semaphore(1);

  private async _getAccount(
    request: IJsBridgeMessagePayload,
    networkId: string,
  ) {
    const accounts = await this.getAccountsInfo(request);

    let account = accounts.find(
      (item) => item.accountInfo?.networkId === networkId,
    );
    if (!account) {
      account = {
        account: await this.backgroundApi.serviceAccount.getAccount({
          networkId,
          accountId: accounts[0].account.id,
        }),
      };
    }

    return account;
  }

  private async _switchNetwork(
    request: IJsBridgeMessagePayload,
    networkId: string,
  ) {
    const accounts = await this.getAccountsInfo(request);
    const isSameNetwork = accounts.find(
      (item) => item.accountInfo?.networkId === networkId,
    );
    if (!isSameNetwork) {
      const oldNetworkId = accounts[0].accountInfo?.networkId;

      await this.backgroundApi.serviceDApp.switchConnectedNetwork({
        origin: request.origin ?? '',
        scope: request.scope ?? this.providerName,
        isWalletConnectRequest: request.isWalletConnectRequest,
        walletConnectTopic: request.isWalletConnectRequest
          ? (request.data as { walletConnectTopic?: string } | undefined)
              ?.walletConnectTopic
          : undefined,
        newNetworkId: networkId,
        oldNetworkId,
      });
    }
  }

  public override notifyDappAccountsChanged(
    info: IProviderBaseBackgroundNotifyInfo,
  ) {
    const data = async () => {
      const accounts =
        await this.backgroundApi.serviceDApp.dAppGetConnectedAccountsInfo({
          origin: info.targetOrigin,
          scope: this.providerName,
        });
      let params;
      try {
        if (accounts && accounts.length > 0) {
          params = this._getKeyFromAccount(accounts[0].account);
        }
      } catch {
        // ignore
      }
      const result = {
        method: 'wallet_events_accountChanged',
        params,
      };
      return result;
    };
    info.send(data, info.targetOrigin);
  }

  public override notifyDappChainChanged(
    info: IProviderBaseBackgroundNotifyInfo,
  ) {
    const data = async () => {
      const accounts =
        await this.backgroundApi.serviceDApp.dAppGetConnectedAccountsInfo({
          origin: info.targetOrigin,
          scope: this.providerName,
        });
      let chainId;
      if (accounts && accounts.length > 0) {
        chainId = accounts[0].accountInfo?.networkId
          ? networkUtils.getNetworkChainId({
              networkId: accounts[0].accountInfo?.networkId,
            })
          : '';
      }
      const result = {
        method: 'wallet_events_networkChange',
        params: chainId,
      };
      return result;
    };
    info.send(data, info.targetOrigin);
    this.notifyNetworkChangedToDappSite(info.targetOrigin);
  }

  public rpcCall() {
    throw web3Errors.rpc.methodNotSupported();
  }

  private async _enable(request: IJsBridgeMessagePayload, params: string[]) {
    const chainId = typeof params === 'string' ? params : params[0];

    const networkId = this.convertCosmosChainId(chainId);
    if (!networkId) throw new OneKeyLocalError('Invalid chainId');

    const network = await this.backgroundApi.serviceNetwork.getNetworkSafe({
      networkId,
    });
    if (!network) {
      return undefined;
    }

    try {
      await this.getAccountsInfo(request);
    } catch (error) {
      try {
        await this.backgroundApi.serviceDApp.openConnectionModal(request);
        await timerUtils.wait(100);
        await this.getAccountsInfo(request);
      } catch (e) {
        return false;
      }
    }

    return true;
  }

  @providerApiMethod()
  public async babylonConnectWallet(request: IJsBridgeMessagePayload) {
    let chainId;

    if (request.origin?.indexOf('btcstaking.testnet.babylonlabs.io') !== -1) {
      chainId = 'bbn-test-5';
    } else {
      chainId = 'bbn-1';
    }
    const result = await this.enable(request, [chainId]);
    if (!result) {
      throw new OneKeyLocalError('Failed to connect Babylon wallet');
    }
    return chainId;
  }

  @providerApiMethod()
  public enable(request: IJsBridgeMessagePayload, params: string[]) {
    const { origin } = request;
    if (!origin) {
      return false;
    }

    this.tryFocusPendingApprovalWindow(request);

    return this._queue.runExclusive(async () => {
      const now = Date.now();
      // Some dApps may send a large number of concurrent requests, so we need to cache the results to avoid popping up multiple connection Modals
      if (
        this._enableFailureCache[origin] &&
        now - this._enableFailureCache[origin] < 5000
      ) {
        return Promise.resolve(false);
      }
      try {
        const result = await this._enable(request, params);
        if (!result) {
          this._enableFailureCache[origin] = now;
        }
        return result;
      } catch (error) {
        if ((error as Error).message !== 'Invalid chainId') {
          this._enableFailureCache[origin] = now;
        } else {
          const chainId = params?.[0] ?? '';
          throw new OneKeyLocalError(`OneKey does not support ${chainId}.`);
        }
        return false;
      }
    });
  }

  @providerApiMethod()
  public async disconnect(request: IJsBridgeMessagePayload) {
    const { origin } = request;
    if (!origin) {
      return;
    }
    await this.backgroundApi.serviceDApp.disconnectWebsite({
      origin,
      storageType: 'injectedProvider',
    });
  }

  private convertCosmosChainId(networkId: string | undefined | null) {
    if (!networkId) return undefined;
    return `cosmos--${networkId.toLowerCase()}`;
  }

  private _getKeyFromAccount(account: INetworkAccount) {
    return {
      name: account.name,
      algo: 'secp251k1',
      pubKey: account.pub,
      address: account.addressDetail.baseAddress,
      bech32Address: account.addressDetail.displayAddress,

      // oxlint-disable-next-line @cspell/spellchecker
      isNanoLedger: accountUtils.isHwAccount({
        accountId: account.id,
      }),
    };
  }

  @providerApiMethod()
  public async babylonGetKey(request: IJsBridgeMessagePayload) {
    const chainId = 'bbn-test-5';
    return this.getKey(request, chainId);
  }

  @providerApiMethod()
  public async getKey(request: IJsBridgeMessagePayload, params: string) {
    return this._getKeyQueue.runExclusive(async () => {
      const networkId = this.convertCosmosChainId(params);
      if (!networkId) throw new OneKeyLocalError('Invalid chainId');
      const network = await this.backgroundApi.serviceNetwork.getNetwork({
        networkId,
      });
      if (!network) throw new OneKeyLocalError('Invalid chainId');

      let account: {
        account: INetworkAccount;
        accountInfo?: Partial<IConnectionAccountInfo> | undefined;
      };
      try {
        account = await this._getAccount(request, networkId);
      } catch (error) {
        const now = Date.now();
        const origin = request.origin ?? '';
        // Some dApps may send a large number of concurrent requests, so we need to cache the results to avoid popping up multiple connection Modals
        if (
          !this._enableFailureCache[origin] ||
          now - this._enableFailureCache[origin] >= 5000
        ) {
          this._enableFailureCache[origin ?? ''] = now;
          await this.backgroundApi.serviceDApp.openConnectionModal(request);
          await timerUtils.wait(100);
        }
        account = await this._getAccount(request, networkId);
      }
      if (!account) {
        throw new OneKeyLocalError('No account found');
      }

      return this._getKeyFromAccount(account.account);
    });
  }

  @providerApiMethod()
  public async experimentalSuggestChain(
    request: IJsBridgeMessagePayload,
    params: any,
  ) {
    return Promise.resolve(new Error('Not implemented'));
  }

  @permissionRequired()
  @providerApiMethod()
  public async signAmino(
    request: IJsBridgeMessagePayload,
    params: {
      signer: string;
      signDoc: ICosmosStdSignDoc;
      signOptions?: ISignOptions;
    },
  ): Promise<any> {
    defaultLogger.discovery.dapp.dappRequest({ request });
    const txWrapper = TransactionWrapper.fromAminoSignDoc({
      signDoc: params.signDoc,
      msg: undefined,
      signOptions: params.signOptions,
    });

    const networkId = this.convertCosmosChainId(params.signDoc.chain_id);
    if (!networkId) throw new OneKeyLocalError('Invalid chainId');

    const account = await this._getAccount(request, networkId);

    this.assertAccountAddress(
      account.account,
      params.signer,
      normalizeCosmosSigningAddress,
    );
    const result =
      await this.backgroundApi.serviceDApp.openSignAndSendTransactionModal({
        request,
        encodedTx: txWrapper.toObject(),
        networkId,
        accountId: account?.account.id ?? '',
        signOnly: true,
      });

    const txInfo = deserializeTx(
      hexToBytes(Buffer.from(result.rawTx, 'base64').toString('hex')),
    );

    const signDoc = getAminoSignDoc(txWrapper);
    if (txInfo.authInfo.fee) {
      signDoc.fee.amount = txInfo.authInfo.fee.amount;
      signDoc.fee.gas = txInfo.authInfo.fee.gasLimit.toString();
    }

    const [signerInfo] = txInfo.authInfo.signerInfos;
    const [signature] = txInfo.signatures;

    const pubKey = PubKey.decode(
      signerInfo?.publicKey?.value ?? new Uint8Array(),
    );

    return {
      signed: signDoc,
      signature: {
        signature: Buffer.from(bytesToHex(signature), 'hex').toString('base64'),
        pub_key: encodeSecp256k1Pubkey(pubKey.key),
      },
    };
  }

  @permissionRequired()
  @providerApiMethod()
  public async signDirect(
    request: IJsBridgeMessagePayload,
    params: {
      signer: string;
      signDoc: {
        /** SignDoc bodyBytes */
        bodyBytes?: string | null;

        /** SignDoc authInfoBytes */
        authInfoBytes?: string | null;

        /** SignDoc chainId */
        chainId?: string | null;

        /** SignDoc accountNumber */
        accountNumber?: string | null;
      };
      signOptions?: any;
    },
  ) {
    defaultLogger.discovery.dapp.dappRequest({ request });
    const networkId = this.convertCosmosChainId(params.signDoc.chainId);
    if (!networkId) throw new OneKeyLocalError('Invalid chainId');

    const account = await this._getAccount(request, networkId);
    this.assertAccountAddress(
      account.account,
      params.signer,
      normalizeCosmosSigningAddress,
    );

    const encodedTx = params.signDoc;
    const accountNumberBN = new BigNumber(encodedTx.accountNumber || '0');
    if (
      !encodedTx.accountNumber ||
      accountNumberBN.isZero() ||
      accountNumberBN.isNaN()
    ) {
      const accountInfo =
        await this.backgroundApi.serviceAccountProfile.fetchAccountDetails({
          networkId,
          accountId: account.account.id,
          withNonce: true,
        });

      if (!accountInfo) {
        throw new OneKeyLocalError('Invalid account');
      }

      encodedTx.accountNumber = `${accountInfo.accountNumber ?? 0}`;
    }
    const txWrapper = TransactionWrapper.fromDirectSignDocHex(
      {
        bodyBytes: encodedTx.bodyBytes ?? '',
        authInfoBytes: encodedTx.authInfoBytes ?? '',
        chainId: encodedTx.chainId ?? '',
        accountNumber: encodedTx.accountNumber ?? '',
      },
      undefined,
    );
    const result =
      await this.backgroundApi.serviceDApp.openSignAndSendTransactionModal({
        request,
        encodedTx: txWrapper.toObject(),
        networkId,
        accountId: account?.account.id ?? '',
        signOnly: true,
      });

    const txInfo = deserializeTx(
      hexToBytes(Buffer.from(result.rawTx, 'base64').toString('hex')),
    );

    const [signerInfo] = txInfo.authInfo.signerInfos;
    const [signature] = txInfo.signatures;

    let pubKey;
    try {
      const decodedPubKey = PubKey.decode(
        signerInfo?.publicKey?.value ?? new Uint8Array(),
      );
      pubKey = encodeSecp256k1Pubkey(decodedPubKey.key);
    } catch (error) {
      pubKey = {
        type: '',
        value: '',
      };
    }

    return {
      signed: {
        bodyBytes: bytesToHex(
          TxBody.encode(
            TxBody.fromPartial({
              ...txInfo.txBody,
            }),
          ).finish(),
        ),
        authInfoBytes: bytesToHex(
          AuthInfo.encode(
            AuthInfo.fromPartial({
              ...txInfo.authInfo,
            }),
          ).finish(),
        ),
        chainId: params.signDoc.chainId,
        accountNumber: params.signDoc.accountNumber,
      },
      signature: {
        signature: Buffer.from(bytesToHex(signature), 'hex').toString('base64'),
        pub_key: pubKey,
      },
    };
  }

  @permissionRequired()
  @providerApiMethod()
  public async sendTx(
    request: IJsBridgeMessagePayload,
    params: {
      chainId: string;
      tx: string;
      mode: string;
    },
  ) {
    defaultLogger.discovery.dapp.dappRequest({ request });
    const networkId = this.convertCosmosChainId(params.chainId);
    if (!networkId) throw new OneKeyLocalError('Invalid chainId');

    const account = await this._getAccount(request, networkId);

    const res = await this.backgroundApi.serviceSend.broadcastTransaction({
      accountId: account.account.id ?? '',
      networkId,
      accountAddress: account?.account.address ?? '',
      signedTx: {
        rawTx: Buffer.from(params.tx, 'hex').toString('base64'),
        txid: '',
        encodedTx: null,
      },
    });

    return Promise.resolve(res);
  }

  private async signArbitraryMessage(
    request: IJsBridgeMessagePayload,
    params: {
      chainId: string;
      signer: string;
      data: string;
    },
  ) {
    return this.signMessageSemaphore.runExclusive(async () => {
      defaultLogger.discovery.dapp.dappRequest({ request });
      const paramsData = {
        data: params.data,
        signer: params.signer,
      };

      const networkId = this.convertCosmosChainId(params.chainId);
      if (!networkId) throw new OneKeyLocalError('Invalid chainId');

      const account = await this._getAccount(request, networkId);
      this.assertAccountAddress(
        account.account,
        params.signer,
        normalizeCosmosSigningAddress,
      );
      // ADR-36 stores this signer string and leaves chain id empty. The
      // confirmation shows the requested network, so the prefix must match it.
      const { addressPrefix } = await getVaultSettingsNetworkInfo({
        networkId,
      });
      if (!addressPrefix || !isValidAddress(params.signer, addressPrefix)) {
        throw web3Errors.provider.unauthorized();
      }

      await this._switchNetwork(request, networkId);

      const result = (await this.backgroundApi.serviceDApp.openSignMessageModal(
        {
          request,
          unsignedMessage: {
            type: EMessageTypesCommon.SIMPLE_SIGN,
            message: JSON.stringify(paramsData),
            secure: true,
          },
          networkId,
          accountId: account?.account.id ?? '',
        },
      )) as string;

      return deserializeTx(
        hexToBytes(Buffer.from(result, 'base64').toString('hex')),
      );
    });
  }

  @permissionRequired()
  @providerApiMethod()
  public async signArbitrary(
    request: IJsBridgeMessagePayload,
    params: {
      chainId: string;
      signer: string;
      data: string;
    },
  ): Promise<any> {
    defaultLogger.discovery.dapp.dappRequest({ request });
    const txInfo = await this.signArbitraryMessage(request, params);

    const [signerInfo] = txInfo.authInfo.signerInfos;
    const [signature] = txInfo.signatures;

    const pubKey = PubKey.decode(
      signerInfo?.publicKey?.value ?? new Uint8Array(),
    );

    return {
      signature: Buffer.from(bytesToHex(signature), 'hex').toString('base64'),
      pub_key: encodeSecp256k1Pubkey(pubKey.key),
    };
  }

  @permissionRequired()
  @providerApiMethod()
  public async verifyArbitrary(
    request: IJsBridgeMessagePayload,
    params: {
      chainId: string;
      signer: string;
      data: string;
      signature: {
        signature: string;
        pub_key: {
          type: string;
          value: string;
        };
      };
    },
  ): Promise<any> {
    defaultLogger.discovery.dapp.dappRequest({ request });
    const txInfo = await this.signArbitraryMessage(request, params);

    const [signerInfo] = txInfo.authInfo.signerInfos;
    const [signature] = txInfo.signatures;

    const pubKey = PubKey.decode(
      signerInfo?.publicKey?.value ?? new Uint8Array(),
    );

    const signatureInfo = {
      signature: Buffer.from(bytesToHex(signature), 'hex').toString('base64'),
      pub_key: {
        type: signerInfo?.publicKey?.typeUrl,
        value: Buffer.from(pubKey.key).toString('base64'),
      },
    };

    if (
      signatureInfo.signature === params.signature.signature &&
      signatureInfo.pub_key.value === params.signature.pub_key.value
    ) {
      return true;
    }
    return false;
  }

  @providerApiMethod()
  public async getChainInfosWithoutEndpoints(request: IJsBridgeMessagePayload) {
    const { networks } =
      await this.backgroundApi.serviceNetwork.getNetworksByImpls({
        impls: ['cosmos'],
      });

    return networks.map((n) => {
      const chainId = networkUtils.getNetworkChainId({ networkId: n.id });
      if (!chainId) return null;
      return {
        chainId,
        chainName: n.name,
        bip44: { coinType: parseInt(COINTYPE_COSMOS, 10) },
        currencies: [],
        feeCurrencies: [],
      };
    });
  }

  @providerApiMethod()
  public async getChainInfoWithoutEndpoints(
    request: IJsBridgeMessagePayload,
    params: string,
  ) {
    const { networks } =
      await this.backgroundApi.serviceNetwork.getNetworksByImpls({
        impls: ['cosmos'],
      });

    const network = networks.find((n) => n.chainId === params);
    if (!network)
      throw new OneKeyLocalError(`OneKey does not support ${params}`);

    return {
      chainId: network.chainId,
      chainName: network.name,
      bip44: { coinType: parseInt(COINTYPE_COSMOS, 10) },
      currencies: [],
      feeCurrencies: [],
    };
  }

  // Wallet connect
  @providerApiMethod()
  public async cosmos_getAccounts(
    request: IJsBridgeMessagePayload,
    params: any,
  ) {
    // @ts-ignore
    const wcChain = request.data.wcChainName as string;

    if (!wcChain) {
      throw new OneKeyLocalError('Invalid wcChain');
    }
    const [namespace, chainId] = wcChain.split(':');

    if (namespace !== IMPL_COSMOS) {
      throw new OneKeyLocalError('Invalid wcChain');
    }

    const account = await this._getAccount(
      request,
      this.convertCosmosChainId(chainId) ?? '',
    );

    return [
      {
        algo: 'secp251k1',
        pubkey: account.account.pub
          ? Buffer.from(
              hexUtils.stripHexPrefix(account.account.pub),
              'hex',
            ).toString('base64')
          : '',
        address: account.account.addressDetail.displayAddress,
      },
    ];
  }

  @providerApiMethod()
  public async cosmos_signAmino(
    request: IJsBridgeMessagePayload,
    params: {
      signerAddress: string;
      signDoc: ICosmosStdSignDoc;
    },
  ) {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-return
    return this.signAmino(request, {
      signer: params.signerAddress,
      signDoc: params.signDoc,
    });
  }

  // Enigma (Secret Network) support
  private enigmaApproval = new DecryptApproval(this.backgroundApi);

  private async _getOrCreateEnigmaUtils(
    request: IJsBridgeMessagePayload,
    chainId: string,
    // For methods that return only what the site brought itself.
    { unlockOnly }: { unlockOnly?: boolean } = {},
  ): Promise<SecretNetworkEncryption> {
    const networkId = this.convertCosmosChainId(chainId);
    if (!networkId) throw new OneKeyLocalError('Invalid chainId');

    const getVault = async (params: { networkId: string; accountId: string }) =>
      (await vaultFactory.getVault(params)) as VaultCosmos;

    return this.enigmaApproval.run({
      request,
      modal: EDAppConnectionModal.CosmosEnigmaUnlockModal,
      params: { isDecrypt: !unlockOnly },
      unlockOnly,
      getAccount: async () => {
        const { account, accountInfo } = await this._getAccount(
          request,
          networkId,
        );
        const enigmaAccount = {
          walletId: accountInfo?.walletId ?? '',
          accountId: accountInfo?.accountId ?? account.id,
          networkId: accountInfo?.networkId ?? networkId,
        };
        // No question for a wallet that can not decrypt.
        (await getVault(enigmaAccount)).checkEnigmaSupported();
        return enigmaAccount;
      },
      action: async (enigmaAccount) => {
        const vault = await getVault(enigmaAccount);
        const password =
          await this.backgroundApi.servicePassword.getCachedPassword();
        return vault.getOrCreateEnigmaUtils({ password: password ?? '' });
      },
    });
  }

  @providerApiMethod()
  public async getEnigmaPubKey(
    request: IJsBridgeMessagePayload,
    params: { chainId: string },
  ): Promise<string> {
    const utils = await this._getOrCreateEnigmaUtils(request, params.chainId, {
      unlockOnly: true,
    });
    const pubkey = await utils.getPubkey();
    return bytesToHex(pubkey);
  }

  @providerApiMethod()
  public async enigmaEncrypt(
    request: IJsBridgeMessagePayload,
    params: { chainId: string; contractCodeHash: string; msg: object },
  ): Promise<string> {
    const utils = await this._getOrCreateEnigmaUtils(request, params.chainId, {
      unlockOnly: true,
    });
    const encrypted = await utils.encrypt(params.contractCodeHash, params.msg);
    return bytesToHex(encrypted);
  }

  @providerApiMethod()
  public async enigmaDecrypt(
    request: IJsBridgeMessagePayload,
    params: { chainId: string; ciphertext: string; nonce: string },
  ): Promise<string> {
    const utils = await this._getOrCreateEnigmaUtils(request, params.chainId);
    const decrypted = await utils.decrypt(
      hexToBytes(params.ciphertext),
      hexToBytes(params.nonce),
    );
    return bytesToHex(decrypted);
  }

  @providerApiMethod()
  public async enigmaGetTxEncryptionKey(
    request: IJsBridgeMessagePayload,
    params: { chainId: string; nonce: string },
  ): Promise<string> {
    const utils = await this._getOrCreateEnigmaUtils(request, params.chainId);
    const key = await utils.getTxEncryptionKey(hexToBytes(params.nonce));
    return bytesToHex(key);
  }

  @providerApiMethod()
  public async cosmos_signDirect(
    request: IJsBridgeMessagePayload,
    params: {
      signerAddress: string;
      signDoc: {
        chainId: string;
        accountNumber: string;
        authInfoBytes: string;
        bodyBytes: string;
      };
    },
  ) {
    const bodyBytesHex = hexUtils.stripHexPrefix(params.signDoc.bodyBytes);
    const authInfoBytesHex = hexUtils.stripHexPrefix(
      params.signDoc.authInfoBytes,
    );
    return this.signDirect(request, {
      signer: params.signerAddress,
      signDoc: {
        chainId: params.signDoc.chainId,
        accountNumber: params.signDoc.accountNumber,
        authInfoBytes: authInfoBytesHex,
        bodyBytes: bodyBytesHex,
      },
    }).then((res) => {
      return {
        signed: {
          chainId: res.signed.chainId,
          accountNumber: res.signed.accountNumber,
          authInfoBytes: Buffer.from(
            hexUtils.stripHexPrefix(res.signed.authInfoBytes),
            'hex',
          ).toString('base64'),
          bodyBytes: Buffer.from(
            hexUtils.stripHexPrefix(res.signed.bodyBytes),
            'hex',
          ).toString('base64'),
        },
        signature: res.signature,
      };
    });
  }
}

export default ProviderApiCosmos;
