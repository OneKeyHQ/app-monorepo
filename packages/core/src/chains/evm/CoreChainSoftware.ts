// TODO move to core
import { hexZeroPad } from '@ethersproject/bytes';
import { keccak256 } from '@ethersproject/keccak256';
import * as ethUtil from 'ethereumjs-util';
import { isString } from 'lodash';

import { decryptAsync, uncompressPublicKey } from '@onekeyhq/core/src/secret';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import bufferUtils from '@onekeyhq/shared/src/utils/bufferUtils';

import { CoreChainApiBase } from '../../base/CoreChainApiBase';
import {
  ECoreApiExportedSecretKeyType,
  type ICoreApiGetAddressItem,
  type ICoreApiGetAddressQueryImported,
  type ICoreApiGetAddressQueryPublicKey,
  type ICoreApiGetAddressesQueryHd,
  type ICoreApiGetAddressesResult,
  type ICoreApiGetExportedSecretKey,
  type ICoreApiPrivateKeysMap,
  type ICoreApiSignBasePayload,
  type ICoreApiSignMsgPayload,
  type ICoreApiSignTxPayload,
  type ICurveName,
  type ISignedTxPro,
  type IUnsignedMessageEth,
} from '../../types';

import { hashMessage } from './message';
import {
  buildSignedTxFromSignatureEvm,
  getPublicKeyFromPrivateKey,
  packUnsignedTxForSignEvm,
} from './sdkEvm';

import type { IEncodedTxEvm } from './types';

const curve: ICurveName = 'secp256k1';

export default class CoreChainSoftware extends CoreChainApiBase {
  override async getExportedSecretKey(
    query: ICoreApiGetExportedSecretKey,
  ): Promise<string> {
    const {
      // networkInfo,

      password,
      keyType,
      credentials,
      // addressEncoding,
    } = query;
    console.log(
      'ExportSecretKeys >>>> evm',
      this.baseGetCredentialsType({ credentials }),
    );

    const { privateKeyRaw } = await this.baseGetDefaultPrivateKey(query);

    if (!privateKeyRaw) {
      throw new OneKeyLocalError('privateKeyRaw is required');
    }
    if (keyType === ECoreApiExportedSecretKeyType.privateKey) {
      return `0x${(
        await decryptAsync({
          password,
          data: privateKeyRaw,
          kdfBackend: query.kdfBackend,
          enablePbkdf2Cache: query.enablePbkdf2Cache,
        })
      ).toString('hex')}`;
    }
    throw new OneKeyLocalError(`SecretKey type not support: ${keyType}`);
  }

  override async getPrivateKeys(
    payload: ICoreApiSignBasePayload,
  ): Promise<ICoreApiPrivateKeysMap> {
    return this.baseGetPrivateKeys({
      payload,
      curve,
    });
  }

  override async signTransaction(
    payload: ICoreApiSignTxPayload,
  ): Promise<ISignedTxPro> {
    const { unsignedTx } = payload;
    const signer = await this.baseGetSingleSigner({
      payload,
      curve,
    });

    const encodedTx = unsignedTx.encodedTx as IEncodedTxEvm;
    if (unsignedTx.revokeDelegation) {
      const { signDelegationRevocation } =
        await import('./sdkEvm/revokeDelegation');
      return signDelegationRevocation(
        encodedTx,
        payload.account.address,
        payload.networkInfo.chainId,
        signer,
      );
    }

    const { digest, tx } = packUnsignedTxForSignEvm(unsignedTx);

    const [sig, recoveryParam] = await signer.sign(
      Buffer.from(digest.slice(2), 'hex'),
    );
    const [r, s]: [Buffer, Buffer] = [sig.slice(0, 32), sig.slice(32)];

    // const signature = splitSignature({
    //   recoveryParam,
    //   r: hexZeroPad(`0x${r.toString('hex')}`, 32),
    //   s: hexZeroPad(`0x${s.toString('hex')}`, 32),
    // });

    // const rawTx: string = serialize(tx, signature);
    // const txid: string = keccak256(rawTx);

    const { rawTx, txid } = buildSignedTxFromSignatureEvm({
      tx,
      signature: {
        v: recoveryParam,
        r: hexZeroPad(`0x${r.toString('hex')}`, 32),
        s: hexZeroPad(`0x${s.toString('hex')}`, 32),
      },
    });
    return { encodedTx: unsignedTx.encodedTx, txid, rawTx };
  }

  override async signMessage(payload: ICoreApiSignMsgPayload): Promise<string> {
    const unsignedMsg = payload.unsignedMsg as IUnsignedMessageEth;
    const signer = await this.baseGetSingleSigner({
      payload,
      curve,
    });
    let finalMessage: any = unsignedMsg.message;

    if (isString(unsignedMsg.message)) {
      // Special temporary fix for attribute name error on SpaceSwap
      // https://onekeyhq.atlassian.net/browse/OK-18748
      try {
        const finalMessageParsed: {
          message: { value1?: string; value?: string };
        } = JSON.parse(unsignedMsg.message);
        if (
          finalMessageParsed?.message?.value1 !== undefined &&
          finalMessageParsed?.message?.value === undefined &&
          finalMessageParsed?.message
        ) {
          finalMessageParsed.message.value =
            finalMessageParsed?.message?.value1;
          finalMessage = JSON.stringify(finalMessageParsed);
        } else {
          finalMessage = unsignedMsg.message;
        }
      } catch (_e) {
        finalMessage = unsignedMsg.message;
      }
    }

    const messageHash = hashMessage({
      messageType: unsignedMsg.type,
      message: finalMessage,
    });

    const [sig, recId] = await signer.sign(ethUtil.toBuffer(messageHash));
    const result = ethUtil.addHexPrefix(
      Buffer.concat([sig, Buffer.from([recId + 27])]).toString('hex'),
    );
    if (
      typeof finalMessage === 'string' &&
      finalMessage !== unsignedMsg.message
    ) {
      payload.onSpaceSwapMessageSigned?.(finalMessage);
    }
    return result;
  }

  override async getAddressFromPrivate(
    query: ICoreApiGetAddressQueryImported,
  ): Promise<ICoreApiGetAddressItem> {
    const { privateKeyRaw } = query;
    const { publicKey } = await getPublicKeyFromPrivateKey({ privateKeyRaw });
    const { address } = await this.getAddressFromPublic({
      publicKey,
      networkInfo: query.networkInfo,
    });
    return {
      address,
      publicKey,
      __hwExtraInfo__: undefined,
    };
  }

  override async getAddressFromPublic(
    query: ICoreApiGetAddressQueryPublicKey,
  ): Promise<ICoreApiGetAddressItem> {
    const { publicKey } = query;
    const compressedPublicKey = bufferUtils.toBuffer(publicKey);
    const uncompressedPublicKey = uncompressPublicKey(
      curve,
      compressedPublicKey,
    );
    const address = `0x${keccak256(uncompressedPublicKey.slice(-64)).slice(
      -40,
    )}`;
    return Promise.resolve({
      address,
      publicKey,
      __hwExtraInfo__: undefined,
    });
  }

  override async getAddressesFromHd(
    query: ICoreApiGetAddressesQueryHd,
  ): Promise<ICoreApiGetAddressesResult> {
    return this.baseGetAddressesFromHd(query, {
      curve,
    });
  }
}
