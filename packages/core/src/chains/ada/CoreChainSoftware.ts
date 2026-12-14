import { getPbkdf2KdfParamsForNonDbTx } from '@onekeyhq/shared/src/appCrypto/modules/pbkdf2';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { checkIsDefined } from '@onekeyhq/shared/src/utils/assertUtils';
import bufferUtils from '@onekeyhq/shared/src/utils/bufferUtils';

import { CoreChainApiBase } from '../../base/CoreChainApiBase';
import { decryptAsync, encryptAsync } from '../../secret';
import {
  ECoreApiExportedSecretKeyType,
  type ICoreApiGetAddressItem,
  type ICoreApiGetAddressQueryImported,
  type ICoreApiGetAddressesQueryHd,
  type ICoreApiGetAddressesResult,
  type ICoreApiGetExportedSecretKey,
  type ICoreApiGetPrivateKeysMapHdQuery,
  type ICoreApiPrivateKeysMap,
  type ICoreApiSignAccount,
  type ICoreApiSignBasePayload,
  type ICoreApiSignMsgPayload,
  type ICoreApiSignTxPayload,
  type ICurveName,
  type ISignedTxPro,
  type IUnsignedMessageAda,
} from '../../types';
import { getUtxoAccountPrefixPath } from '../../utils';

import {
  decodePrivateKeyByXprv,
  encodePrivateKey,
  generateExportedCredential,
  generateXprvFromPrivateKey,
  getPathIndex,
  getRootKey,
  getXprvString,
  sdk,
} from './sdkAda';
import { EAdaNetworkId } from './types';

import type {
  IAdaBaseAddressInfo,
  IAdaShelleyAddressInfo,
  IAdaStakingAddressInfo,
} from './sdkAda';
import type { IAdaUTXO, IEncodedTxAda } from './types';
import type { ISigner } from '../../base/ChainSigner';

const curve: ICurveName = 'ed25519';

export default class CoreChainSoftware extends CoreChainApiBase {
  override async baseGetPrivateKeysHd({
    password,
    account,
    hdCredential,
    kdfBackend,
    enablePbkdf2Cache,
  }: ICoreApiGetPrivateKeysMapHdQuery & {
    curve: ICurveName;
  }): Promise<ICoreApiPrivateKeysMap> {
    const { path } = account;
    const kdfParams = kdfBackend
      ? { kdfBackend, enablePbkdf2Cache }
      : getPbkdf2KdfParamsForNonDbTx();

    const xprv = await generateExportedCredential(
      password,
      hdCredential,
      path,
      kdfParams,
    );
    const privateKey = decodePrivateKeyByXprv(xprv);
    const privateKeyEncrypt = await encryptAsync({
      password,
      data: privateKey,
      ...kdfParams,
    });

    const map: ICoreApiPrivateKeysMap = {
      [path]: bufferUtils.bytesToHex(privateKeyEncrypt),
    };
    return map;
  }

  override async getPrivateKeys(
    payload: ICoreApiSignBasePayload,
  ): Promise<ICoreApiPrivateKeysMap> {
    // throw new NotImplemented();;
    return this.baseGetPrivateKeys({
      payload,
      curve,
    });
  }

  private async getAdaXprvInfo({
    account,
    signer,
  }: {
    signer: ISigner;
    account: ICoreApiSignAccount;
  }) {
    const privateKey = await signer.getPrvkey();
    const encodeKey = encodePrivateKey(privateKey);
    const xprv = await getXprvString(encodeKey.rootKey);
    const accountIndex = getPathIndex(account.path);
    return {
      xprv,
      accountIndex,
    };
  }

  override async signTransaction(
    payload: ICoreApiSignTxPayload,
  ): Promise<ISignedTxPro> {
    const { unsignedTx, account } = payload;
    const encodedTx = unsignedTx.encodedTx as IEncodedTxAda;
    const signer = await this.baseGetSingleSigner({
      payload,
      curve,
    });

    const { xprv, accountIndex } = await this.getAdaXprvInfo({
      signer,
      account,
    });

    const CardanoApi = await sdk.getCardanoApi();
    const { signedTx, txid } = await CardanoApi.signTransaction(
      encodedTx.tx.body,
      account.address,
      Number(accountIndex),
      encodedTx.inputs as unknown as IAdaUTXO[],
      xprv,
      encodedTx.staking?.isStakingTx ? false : !!encodedTx.signOnly,
      !!encodedTx.partialSign,
    );

    return {
      encodedTx: unsignedTx.encodedTx,
      rawTx: signedTx,
      txid,
      // do NOT return encodedTx here, you should set it on high level
      // encodedTx: unsignedTx.encodedTx,
    };
  }

  override async signMessage(payload: ICoreApiSignMsgPayload): Promise<string> {
    const { account } = payload;
    const unsignedMsg = payload.unsignedMsg as IUnsignedMessageAda;
    const signer = await this.baseGetSingleSigner({
      payload,
      curve,
    });

    const { xprv, accountIndex } = await this.getAdaXprvInfo({
      signer,
      account,
    });
    const CardanoApi = await sdk.getCardanoApi();

    const { signature, key } = await CardanoApi.dAppSignData(
      unsignedMsg.payload.addr,
      unsignedMsg.payload.payload,
      xprv,
      Number(accountIndex),
    );

    return JSON.stringify({ signature, key });
  }

  private buildAdaAddressItem({
    baseAddress,
    stakingAddress,
  }: {
    baseAddress: IAdaBaseAddressInfo;
    stakingAddress: IAdaStakingAddressInfo;
  }) {
    const { address, path, xpub } = baseAddress;

    // path:         "m/1852'/1815'/2'/0/0"
    // accountPath:  "m/1852'/1815'/2'"
    const accountPath = getUtxoAccountPrefixPath({
      fullPath: path,
    });

    const firstAddressRelPath = '0/0';
    const stakingAddressPath = '2/0';

    const result: ICoreApiGetAddressItem = {
      address,
      publicKey: '',
      path: accountPath,
      xpub,
      addresses: {
        [firstAddressRelPath]: address,
        [stakingAddressPath]: stakingAddress.address,
      },
      relPath: firstAddressRelPath,
      __hwExtraInfo__: undefined,
    };
    return result;
  }

  private async batchGetShelleyAddressInfosByRootKey({
    rootKey,
    indexes,
    networkId,
  }: {
    indexes: number[];
    networkId: EAdaNetworkId;
    rootKey: Buffer;
  }): Promise<IAdaShelleyAddressInfo[]> {
    const CardanoApi = await sdk.getCardanoApi();
    return CardanoApi.batchGetShelleyAddressByRootKeyHex({
      indexes,
      networkId,
      rootKeyHex: rootKey.toString('hex'),
    });
  }

  override async getAddressFromPrivate(
    query: ICoreApiGetAddressQueryImported,
  ): Promise<ICoreApiGetAddressItem> {
    // throw new NotImplemented();;
    const { privateKeyRaw } = query;
    const privateKey = bufferUtils.toBuffer(privateKeyRaw);

    const encodeKey = encodePrivateKey(privateKey);

    const index = parseInt(encodeKey.index, 10);
    const addressInfos = await this.batchGetShelleyAddressInfosByRootKey({
      rootKey: encodeKey.rootKey,
      indexes: [index],
      networkId: EAdaNetworkId.MAINNET,
    });
    const { baseAddress, stakingAddress } = addressInfos[0];

    const result: ICoreApiGetAddressItem = this.buildAdaAddressItem({
      baseAddress,
      stakingAddress,
    });
    return result;
  }

  override async getAddressFromPublic(): Promise<ICoreApiGetAddressItem> {
    throw new OneKeyLocalError(
      'Method not implemented. use getAddressFromPrivate instead.',
    );
  }

  override async getAddressesFromHd(
    query: ICoreApiGetAddressesQueryHd,
  ): Promise<ICoreApiGetAddressesResult> {
    const {
      hdCredential,
      password,
      indexes,
      hdCredentialCacheScopeId,
      kdfBackend,
      enablePbkdf2Cache,
    } = query;

    // const { pathPrefix, pathSuffix } = slicePathTemplate(query.template);
    // const indexFormatted = indexes.map((index) =>
    //   pathSuffix.replace('{index}', index.toString()),
    // );

    const rootKey = await getRootKey(password, hdCredential, {
      hdCredentialCacheScopeId,
      kdfBackend,
      enablePbkdf2Cache,
    });
    const addressInfos = await this.batchGetShelleyAddressInfosByRootKey({
      rootKey,
      indexes,
      networkId: EAdaNetworkId.MAINNET,
    });

    const addresses = addressInfos.map((info) => {
      const { baseAddress, stakingAddress } = info;

      const result: ICoreApiGetAddressItem = this.buildAdaAddressItem({
        baseAddress,
        stakingAddress,
      });
      return result;
    });
    return { addresses };
  }

  async getExportedCredentialHd({
    password,
    account,
    hdCredential,
    kdfBackend,
    enablePbkdf2Cache,
  }: ICoreApiGetPrivateKeysMapHdQuery): Promise<string> {
    const { path } = account;
    const kdfParams = kdfBackend
      ? { kdfBackend, enablePbkdf2Cache }
      : getPbkdf2KdfParamsForNonDbTx();

    const xprv = await generateExportedCredential(
      password,
      hdCredential,
      path,
      kdfParams,
    );
    return xprv;
  }

  override async getExportedSecretKey(
    query: ICoreApiGetExportedSecretKey,
  ): Promise<string> {
    const {
      account,
      keyType,
      // addressEncoding,

      // networkInfo,
      password,
      credentials,
    } = query;
    console.log(
      'ExportSecretKeys >>>> ada',
      this.baseGetCredentialsType({ credentials }),
    );
    const { privateKeyRaw } = await this.baseGetDefaultPrivateKey(query);

    if (!privateKeyRaw) {
      throw new OneKeyLocalError('privateKeyRaw is required');
    }

    if (keyType === ECoreApiExportedSecretKeyType.xprvt) {
      if (credentials.hd) {
        const kdfParams = query.kdfBackend
          ? {
              kdfBackend: query.kdfBackend,
              enablePbkdf2Cache: query.enablePbkdf2Cache,
            }
          : getPbkdf2KdfParamsForNonDbTx();
        return generateExportedCredential(
          password,
          checkIsDefined(credentials.hd),
          account.path,
          kdfParams,
        );
      }
      if (credentials.imported) {
        const privateKey = await decryptAsync({
          password,
          data: privateKeyRaw,
          kdfBackend: query.kdfBackend,
          enablePbkdf2Cache: query.enablePbkdf2Cache,
        });
        return generateXprvFromPrivateKey(privateKey);
      }
    }

    throw new OneKeyLocalError(`SecretKey type not support: ${keyType}`);
  }
}
