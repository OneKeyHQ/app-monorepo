/* eslint-disable @typescript-eslint/no-unused-vars */

import BigNumber from 'bignumber.js';
import * as BitcoinJS from 'bitcoinjs-lib';

import type CoreChainSoftwareBtc from '@onekeyhq/core/src/chains/btc/CoreChainSoftware';
import {
  checkBtcAddressIsUsed,
  getBtcForkNetwork,
  isTaprootPath,
} from '@onekeyhq/core/src/chains/btc/sdkBtc';
import { buildOwnedAddressesForBatchDisplay } from '@onekeyhq/core/src/chains/btc/sdkBtc/batchPsbt';
import {
  dropBtcPsbtSignaturesOutsideRequest,
  findBtcPsbtSignPolicyViolation,
} from '@onekeyhq/core/src/chains/btc/sdkBtc/psbtAuthorization';
import type {
  IBtcForkNetwork,
  IBtcInput,
  IBtcOutput,
  IEncodedTxBtc,
} from '@onekeyhq/core/src/chains/btc/types';
import type {
  ICoreApiGetAddressItem,
  ISignedMessagePro,
  ISignedTxPro,
  IUnsignedMessageBtc,
} from '@onekeyhq/core/src/types';
import {
  AddressNotSupportSignMethodError,
  OneKeyLocalError,
} from '@onekeyhq/shared/src/errors';
import {
  convertDeviceError,
  convertDeviceResponse,
} from '@onekeyhq/shared/src/errors/utils/deviceErrorUtils';
import { CoreSDKLoader } from '@onekeyhq/shared/src/hardware/instance';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { checkIsDefined } from '@onekeyhq/shared/src/utils/assertUtils';
import bufferUtils from '@onekeyhq/shared/src/utils/bufferUtils';
import { assertNoHardwareCloudSyncSigningRequest } from '@onekeyhq/shared/src/utils/hardwareCloudSyncGuards';
import type { IDeriveContextHashKeyringParams } from '@onekeyhq/shared/types/ProviderApis/ProviderApiBtc.type';

import { KeyringHardwareBase } from '../../base/KeyringHardwareBase';

import {
  type IPsbtTaprootAddressDerivation,
  resolvePsbtTaprootOwnedOutputs,
} from './resolvePsbtTaprootOwnedOutputs';
import { appendClaimedAddressPaths } from './sdkBtc/findAddressUtils';

import type VaultBtc from './Vault';
import type { IDBAccount, IDBUtxoAccount } from '../../../dbs/local/types';
import type {
  IBuildPrepareAccountsPrefixedPathParams,
  IPrepareHardwareAccountsParams,
  ISignMessageParams,
  ISignTransactionParams,
} from '../../types';
import type { HDNodeType, PROTO, RefTransaction } from '@onekeyfe/hd-core';

export abstract class KeyringHardwareBtcBase extends KeyringHardwareBase {
  abstract override coreApi: CoreChainSoftwareBtc | undefined;

  override async deriveContextHash(
    params: IDeriveContextHashKeyringParams,
  ): Promise<string> {
    const account = await this.vault.getAccount();
    const { dbDevice, deviceCommonParams } = checkIsDefined(
      params.deviceParams,
    );
    const { connectId, deviceId } = dbDevice;
    const sdk = await this.getHardwareSDKInstance({ connectId });
    const response = await sdk.btcDeriveContextHash(connectId, deviceId, {
      ...deviceCommonParams,
      path: `${account.path}/${account.relPath ?? '0/0'}`,
      appName: params.appName,
      context: params.context,
      network: params.canonicalNetworkName,
    });
    if (!response.success) {
      throw convertDeviceError(response.payload);
    }
    return response.payload.secret;
  }

  override buildPrepareAccountsPrefixedPath(
    params: IBuildPrepareAccountsPrefixedPathParams,
  ): string {
    const fullPath = accountUtils.buildPathFromTemplate({
      template: params.template,
      index: params.index,
    });
    return accountUtils.removePathLastSegment({
      path: fullPath,
      removeCount: 2,
    });
  }

  async signTransaction(params: ISignTransactionParams): Promise<ISignedTxPro> {
    const { unsignedTx } = params;

    const { psbtHex, inputsToSign } = unsignedTx.encodedTx as IEncodedTxBtc;

    if (psbtHex && inputsToSign) {
      return this.signPsbt(params);
    }

    const { inputs, outputs } = unsignedTx.encodedTx as IEncodedTxBtc;
    const { dbDevice, deviceCommonParams } = checkIsDefined(
      params.deviceParams,
    );
    const network = await this.getNetwork();
    const vault = this.vault as VaultBtc;
    const coinName = await checkIsDefined(this.coreApi).getCoinName({
      network,
    });
    const addresses = new Set(inputs.map((input) => input.address));
    const { utxoList: utxosInfo } = await vault._collectUTXOsInfoByApi();

    const signers: Record<string, string> = {};
    for (const utxo of utxosInfo) {
      const { address, path } = utxo;
      if (addresses.has(address)) {
        // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
        signers[address] = path;
      }
    }

    // btc find-address feature: inputs spending claimed off-gap addresses
    // are not in the gap-scanned utxo pool, resolve paths from findAddresses
    const dbAccountForClaimed =
      (await this.vault.getAccount()) as unknown as IDBUtxoAccount;
    appendClaimedAddressPaths({
      addressPathMap: signers,
      accountPath: dbAccountForClaimed.path,
      findAddresses: dbAccountForClaimed.findAddresses,
      filterAddresses: (address) => addresses.has(address),
    });

    const prevTxids = Array.from(new Set(inputs.map((i) => i.txid))).filter(
      Boolean,
    );
    const prevTxs = await vault.collectTxsByApi(prevTxids);
    const sdk = await this.getHardwareSDKInstance({
      connectId: dbDevice.connectId,
    });

    const { connectId, deviceId } = dbDevice;

    const response = await sdk.btcSignTransaction(connectId, deviceId, {
      coin: coinName.toLowerCase(),
      inputs: await Promise.all(
        inputs.map(async (i) => this.buildHardwareInput(i, signers[i.address])),
      ),
      outputs: await Promise.all(
        outputs.map(async (o) => this.buildHardwareOutput(o)),
      ),
      refTxs: Object.values(prevTxs).map((i) => this.buildPrevTx(i)),
      ...deviceCommonParams,
    });

    if (response.success) {
      const { serializedTx } = response.payload;
      const tx = BitcoinJS.Transaction.fromHex(serializedTx);

      return {
        txid: tx.getId(),
        rawTx: serializedTx,
        encodedTx: unsignedTx.encodedTx,
      };
    }

    throw convertDeviceError(response.payload);
  }

  private buildHardwareInput = async (
    input: IBtcInput,
    path: string,
  ): Promise<PROTO.TxInputType> => {
    const { getHDPath, getScriptType } = await CoreSDKLoader();
    const addressN = getHDPath(path);
    const scriptType = getScriptType(addressN);

    // @ts-expect-error
    return {
      prev_index: input.vout,
      prev_hash: input.txid,
      amount: new BigNumber(input.value).toFixed(),
      address_n: addressN,
      script_type: scriptType,
    };
  };

  private buildHardwareOutput = async (
    output: IBtcOutput,
  ): Promise<PROTO.TxOutputType> => {
    const { isChange, bip44Path, opReturn } = output.payload || {};

    if (opReturn && typeof opReturn === 'string' && opReturn.length > 0) {
      return {
        script_type: 'PAYTOOPRETURN',
        amount: '0',
        op_return_data: bufferUtils.bytesToHex(Buffer.from(opReturn)),
      };
    }
    if (isChange && bip44Path) {
      const { getHDPath, getOutputScriptType } = await CoreSDKLoader();
      const addressN = getHDPath(bip44Path);
      const scriptType = getOutputScriptType(addressN);
      return {
        script_type: scriptType,
        address_n: addressN,
        amount: new BigNumber(output.value).toFixed(),
      };
    }

    return {
      script_type: 'PAYTOADDRESS',
      address: output.address,
      amount: new BigNumber(output.value).toFixed(),
    };
  };

  private buildPrevTx = (rawTx: string): RefTransaction => {
    const tx = BitcoinJS.Transaction.fromHex(rawTx);

    return {
      hash: tx.getId(),
      version: tx.version,
      inputs: tx.ins.map((i) => ({
        // oxlint-disable-next-line unicorn/no-array-reverse
        prev_hash: Buffer.from(i.hash.reverse()).toString('hex'),
        prev_index: i.index,
        script_sig: Buffer.from(i.script).toString('hex'),
        sequence: i.sequence,
      })),
      bin_outputs: tx.outs.map((o) => ({
        amount: o.value.toString(),
        script_pubkey: Buffer.from(o.script).toString('hex'),
      })),
      lock_time: tx.locktime,
    };
  };

  // Shared by OneKey and Ledger PSBT signing: map each PSBT address to its
  // real derivation path/pubkey via prepareBtcSignExtraInfo (which already
  // covers fresh and claimed find-address paths), falling back to the
  // account-level path/pubkey for unknown addresses.
  protected async resolvePsbtAddressDerivation({
    unsignedTx,
    dbAccount,
    btcNetwork,
    addresses,
  }: {
    unsignedTx: ISignTransactionParams['unsignedTx'];
    dbAccount: IDBUtxoAccount;
    btcNetwork: IBtcForkNetwork;
    addresses: Array<string | undefined>;
  }): Promise<{
    resolvePubkeyHexByAddress: (params: {
      address: string | undefined;
      fallbackPubkeyHex: string;
    }) => string;
    resolvePathByAddress: (address: string | undefined) => string;
    resolveOwnedAddressDerivation: (params: {
      address: string | undefined;
      fallbackPubkeyHex: string | undefined;
    }) => IPsbtTaprootAddressDerivation | undefined;
  }> {
    const vault = this.vault as VaultBtc;
    const { btcExtraInfo } = await vault.prepareBtcSignExtraInfo({
      unsignedTx,
    });
    const addressToPath = btcExtraInfo?.addressToPath ?? {};
    const fallbackPath = `${dbAccount.path}/${dbAccount.relPath ?? '0/0'}`;

    const relPathsToDerive = new Set<string>();
    addresses.forEach((address) => {
      const relPath = address ? addressToPath[address]?.relPath : undefined;
      if (relPath) {
        relPathsToDerive.add(relPath);
      }
    });

    let derivedPublicKeys: Record<string, string> = {};
    if (relPathsToDerive.size && dbAccount.xpub) {
      try {
        const { encoding } = await vault.validateAddress(dbAccount.address);
        const xpubAddressInfo = await checkIsDefined(
          this.coreApi,
        ).getAddressFromXpub({
          network: btcNetwork,
          xpub: dbAccount.xpub,
          relativePaths: Array.from(relPathsToDerive),
          addressEncoding: encoding,
        });
        derivedPublicKeys = xpubAddressInfo.publicKeys;
      } catch (e) {
        // fall back to the account-level pubkey/path below. log the message
        // only: the raw error may embed request context (addresses) that
        // must stay out of local logs
        console.error(
          'resolvePsbtAddressDerivation ERROR:',
          (e as Error | undefined)?.message,
        );
      }
    }

    const resolvePubkeyHexByAddress = ({
      address,
      fallbackPubkeyHex,
    }: {
      address: string | undefined;
      fallbackPubkeyHex: string;
    }): string => {
      const relPath = address ? addressToPath[address]?.relPath : undefined;
      const derivedPubkey = relPath ? derivedPublicKeys[relPath] : undefined;
      return derivedPubkey ?? fallbackPubkeyHex;
    };
    const resolvePathByAddress = (address: string | undefined): string =>
      (address ? addressToPath[address]?.fullPath : undefined) ?? fallbackPath;

    const resolveOwnedAddressDerivation = ({
      address,
      fallbackPubkeyHex,
    }: {
      address: string | undefined;
      fallbackPubkeyHex: string | undefined;
    }): IPsbtTaprootAddressDerivation | undefined => {
      if (!address) {
        return undefined;
      }

      if (address === dbAccount.address) {
        if (!fallbackPubkeyHex) {
          return undefined;
        }

        return {
          fullPath: fallbackPath,
          pubkey: fallbackPubkeyHex,
        };
      }

      const addressPath = addressToPath[address];
      if (!addressPath) {
        return undefined;
      }

      const derivedPubkey = derivedPublicKeys[addressPath.relPath];
      if (!derivedPubkey) {
        return undefined;
      }

      return {
        fullPath: addressPath.fullPath,
        pubkey: derivedPubkey,
      };
    };

    return {
      resolvePubkeyHexByAddress,
      resolvePathByAddress,
      resolveOwnedAddressDerivation,
    };
  }

  // Last check before a device is asked to sign. The device decides which
  // inputs it signs and with which sighash type. A SIGHASH_SINGLE request
  // relies on both being exactly as requested, so it is refused here, and so
  // is an account input outside the request that does not commit to every
  // output; the remaining sighash rules are the ones the software signer
  // applies.
  protected assertPsbtSignPolicy({
    psbt,
    btcNetwork,
    inputsToSign,
    dbAccount,
  }: {
    psbt: BitcoinJS.Psbt;
    btcNetwork: IBtcForkNetwork;
    inputsToSign: NonNullable<IEncodedTxBtc['inputsToSign']>;
    dbAccount: IDBUtxoAccount;
  }) {
    const violation = findBtcPsbtSignPolicyViolation({
      psbt,
      psbtNetwork: btcNetwork,
      inputsToSign,
      ownedAddresses: buildOwnedAddressesForBatchDisplay({
        primaryAddress: dbAccount.address,
        addressMaps: [
          dbAccount.addresses,
          dbAccount.customAddresses,
          dbAccount.findAddresses,
        ],
      }),
      isSignerBoundToRequest: false,
    });
    if (violation) {
      throw new OneKeyLocalError(violation.message);
    }
  }

  async signPsbt(params: ISignTransactionParams): Promise<ISignedTxPro> {
    const { unsignedTx, signOnly } = params;
    const { psbtHex, inputsToSign } = unsignedTx.encodedTx as IEncodedTxBtc;
    if (!psbtHex || !inputsToSign) {
      throw new OneKeyLocalError('invalid psbt');
    }

    const dbAccount = (await this.vault.getAccount()) as IDBUtxoAccount;
    if (!isTaprootPath(dbAccount.path)) {
      throw new AddressNotSupportSignMethodError({
        info: {
          type: 'Taproot',
        },
      });
    }

    const network = await this.getNetwork();
    const coinName = await checkIsDefined(this.coreApi).getCoinName({
      network,
    });
    const sdk = await this.getHardwareSDKInstance({
      connectId: params.deviceParams?.dbDevice?.connectId || '',
    });
    const { dbDevice, deviceCommonParams } = checkIsDefined(
      params.deviceParams,
    );
    const { connectId, deviceId } = dbDevice;
    // get fingerprint from device
    const pubkeyResult = await convertDeviceResponse(() =>
      sdk.btcGetPublicKey(connectId, deviceId, {
        ...deviceCommonParams,
        path: dbAccount.path,
        showOnOneKey: false,
      }),
    );

    const fingerprint = Number(pubkeyResult.root_fingerprint || 0)
      .toString(16)
      .padStart(8, '0');

    const networkInfo = await this.getCoreApiNetworkInfo();
    const btcNetwork = getBtcForkNetwork(networkInfo.networkChainCode);
    const psbt = BitcoinJS.Psbt.fromHex(psbtHex, {
      network: btcNetwork,
      maximumFeeRate: btcNetwork.maximumFeeRate,
    });
    this.assertPsbtSignPolicy({ psbt, btcNetwork, inputsToSign, dbAccount });

    // Resolve per-address paths/pubkeys instead of assuming every input
    // spends from the account's main address. Inputs from fresh or claimed
    // (find-address) addresses would otherwise be fed the wrong derivation
    // path and the device would produce an invalid signature.
    const {
      resolvePubkeyHexByAddress,
      resolvePathByAddress,
      resolveOwnedAddressDerivation,
    } = await this.resolvePsbtAddressDerivation({
      unsignedTx,
      dbAccount,
      btcNetwork,
      addresses: [
        ...inputsToSign.map((input) => input.address),
        ...psbt.txOutputs.map((output) => output.address),
      ],
    });

    const resolveTapBip32Derivation = ({
      address,
      fallbackPubkeyHex,
    }: {
      address: string | undefined;
      fallbackPubkeyHex: string;
    }) => {
      const pubkeyHex = resolvePubkeyHexByAddress({
        address,
        fallbackPubkeyHex,
      });
      return [
        {
          masterFingerprint: Buffer.from(fingerprint, 'hex'),
          pubkey: Buffer.from(pubkeyHex, 'hex').subarray(1, 33),
          path: resolvePathByAddress(address),
          leafHashes: [],
        },
      ];
    };

    for (let i = 0, len = inputsToSign.length; i < len; i += 1) {
      const input = inputsToSign[i];
      psbt.updateInput(input.index, {
        tapBip32Derivation: resolveTapBip32Derivation({
          address: input.address,
          fallbackPubkeyHex: input.publicKey,
        }),
      });
    }

    const ownedOutputs = resolvePsbtTaprootOwnedOutputs({
      outputAddresses: psbt.txOutputs.map((output) => output.address),
      encodedOutputs: (unsignedTx.encodedTx as IEncodedTxBtc).outputs,
      accountAddress: dbAccount.address,
      resolveAddressDerivation: (address) =>
        resolveOwnedAddressDerivation({
          address,
          fallbackPubkeyHex: dbAccount.pub,
        }),
    });

    for (const ownedOutput of ownedOutputs) {
      const taprootPubkey = Buffer.from(ownedOutput.pubkey, 'hex').subarray(
        1,
        33,
      );
      psbt.updateOutput(ownedOutput.index, {
        tapInternalKey: taprootPubkey,
        tapBip32Derivation: [
          {
            masterFingerprint: Buffer.from(fingerprint, 'hex'),
            pubkey: taprootPubkey,
            path: ownedOutput.fullPath,
            leafHashes: [],
          },
        ],
      });
    }

    const response = await convertDeviceResponse(() =>
      sdk.btcSignPsbt(connectId, deviceId, {
        ...deviceCommonParams,
        psbt: psbt.toHex(),
        coin: coinName?.toLowerCase(),
      }),
    );

    // The firmware signs every input that carries one of its key derivations.
    const signedPsbt = dropBtcPsbtSignaturesOutsideRequest({
      unsignedPsbt: psbt,
      signedPsbtHex: response.psbt,
      inputsToSign,
      network: btcNetwork,
    });

    let rawTx = '';
    let finalizedPsbtHex = '';

    try {
      const finalizedPsbt = BitcoinJS.Psbt.fromHex(signedPsbt, {
        network: btcNetwork,
      });
      inputsToSign.forEach((v) => {
        finalizedPsbt.finalizeInput(v.index);
      });

      if (!signOnly) {
        rawTx = finalizedPsbt.extractTransaction().toHex();
      }
      finalizedPsbtHex = finalizedPsbt.toHex();
    } catch (error) {
      console.error('Failed to finalize hardware PSBT:', error);
      // if can't finalize, use original signedPsbt
      finalizedPsbtHex = signedPsbt;
    }

    return {
      encodedTx: unsignedTx.encodedTx,
      txid: '',
      rawTx,
      psbtHex: signedPsbt,
      finalizedPsbtHex,
    };
  }

  async signMessage(params: ISignMessageParams): Promise<ISignedMessagePro> {
    for (const { message } of params.messages as IUnsignedMessageBtc[])
      assertNoHardwareCloudSyncSigningRequest(message);
    const network = await this.getNetwork();
    const coinName = await checkIsDefined(this.coreApi).getCoinName({
      network,
    });
    const dbAccount = await this.vault.getAccount();
    const deviceParams = checkIsDefined(params.deviceParams);
    const { connectId, deviceId } = deviceParams.dbDevice;
    const { receiveAddressPath } = params.chainExtraParams || {};
    const sdk = await this.getHardwareSDKInstance({
      connectId: deviceParams.dbDevice.connectId,
    });
    const result = await Promise.all(
      (params.messages as IUnsignedMessageBtc[]).map(
        async ({ message, type, payload, sigOptions }) => {
          const dAppSignType = (type as 'ecdsa' | 'bip322-simple') || undefined;

          const isFromDapp = payload?.isFromDApp;
          const noScriptType = sigOptions?.noScriptType;
          // Allow ECDSA signature for non-DApp requests even with non-Taproot paths
          if (dAppSignType && !isTaprootPath(dbAccount.path)) {
            // Skip validation if it's not from DApp and using ECDSA signing
            const isEcdsaSignature = dAppSignType === 'ecdsa';

            if (isFromDapp || !isEcdsaSignature) {
              throw new AddressNotSupportSignMethodError({
                info: {
                  type: 'Taproot',
                },
              });
            }
          }

          const messageHex = Buffer.from(message).toString('hex');
          assertNoHardwareCloudSyncSigningRequest(messageHex, 'hex');
          const response = await sdk.btcSignMessage(connectId, deviceId, {
            ...params.deviceParams?.deviceCommonParams,
            path:
              receiveAddressPath ??
              `${dbAccount.path}/${dbAccount.relPath ?? '0/0'}`,
            coin: coinName,
            messageHex,
            dAppSignType:
              !isFromDapp && dAppSignType === 'ecdsa'
                ? undefined
                : dAppSignType,
            noScriptType,
          });
          if (!response.success) {
            throw convertDeviceError(response.payload);
          }
          return { message, signature: response.payload.signature };
        },
      ),
    );
    return result.map((ret) => ret.signature);
  }

  override async prepareAccounts(
    params: IPrepareHardwareAccountsParams,
  ): Promise<IDBAccount[]> {
    const networkInfo = await this.getCoreApiNetworkInfo();
    const network = getBtcForkNetwork(networkInfo.networkChainCode);
    const addressEncoding = params.deriveInfo?.addressEncoding;
    const addressRelPath = accountUtils.buildUtxoAddressRelPath();

    return this.basePrepareHdUtxoAccounts(params, {
      checkIsAccountUsed: checkBtcAddressIsUsed,
      buildAddressesInfo: async ({ usedIndexes }) => {
        const publicKeys = await this.baseGetDeviceAccountPublicKeys({
          params,
          usedIndexes,
          sdkGetPublicKeysFn: async ({
            connectId,
            deviceId,
            template,
            coinName,
            showOnOnekeyFn,
          }) => {
            const buildFullPath = (p: { index: number }) =>
              accountUtils.buildPathFromTemplate({
                template,
                index: p.index,
              });
            const buildPrefixedPath = (p: { index: number }) =>
              this.buildPrepareAccountsPrefixedPath({
                template,
                index: p.index,
              });

            const allNetworkAccounts = await this.getAllNetworkPrepareAccounts({
              params,
              usedIndexes,
              hwSdkNetwork: this.hwSdkNetwork,
              buildPath: buildPrefixedPath,
              buildResultAccount: ({ account, index }) => ({
                path: account.path,
                xpub: account.payload?.xpub || '',
                xpubSegwit: account.payload?.xpubSegwit || '',
                node: account.payload?.node || ({} as HDNodeType),
                __hwExtraInfo__: undefined,
              }),
            });
            if (allNetworkAccounts) {
              return allNetworkAccounts;
            }
            throw new OneKeyLocalError('use sdk allNetworkGetAddress instead');

            // const sdk = await this.getHardwareSDKInstance();
            // defaultLogger.account.accountCreatePerf.sdkBtcGetPublicKey();
            // const response = await sdk.btcGetPublicKey(connectId, deviceId, {
            //   ...params.deviceParams.deviceCommonParams, // passpharse params
            //   bundle: usedIndexes.map((index, arrIndex) => ({
            //     path: `${pathPrefix}/${index}'`,
            //     coin: coinName?.toLowerCase(),
            //     showOnOneKey: showOnOnekeyFn(arrIndex),
            //   })),
            // });
            // defaultLogger.account.accountCreatePerf.sdkBtcGetPublicKeyDone({
            //   deriveTypeLabel: params.deriveInfo?.label ?? '',
            //   indexes: usedIndexes,
            //   coinName,
            // });
            // return response;
          },
        });

        const ret: ICoreApiGetAddressItem[] = [];
        for (let i = 0; i < publicKeys.length; i += 1) {
          const item = publicKeys[i];
          const { path, xpub, xpubSegwit, __hwExtraInfo__ } = item;

          const { addresses: addressFromXpub, publicKeys: publicKeysMap } =
            await checkIsDefined(this.coreApi).getAddressFromXpub({
              network,
              xpub,
              relativePaths: [addressRelPath],
              addressEncoding,
            });
          const { [addressRelPath]: publicKey } = publicKeysMap;
          const { [addressRelPath]: address } = addressFromXpub;

          const addressInfo: ICoreApiGetAddressItem = {
            address,
            publicKey,
            path,
            relPath: addressRelPath,
            xpub,
            xpubSegwit,
            addresses: {
              [addressRelPath]: address,
            },
            __hwExtraInfo__,
          };
          ret.push(addressInfo);
        }
        return ret;
      },
    });
  }

  override async batchGetAddresses(params: IPrepareHardwareAccountsParams) {
    const { indexes } = params;
    const addresses = await this.baseGetDeviceAccountAddresses({
      params,
      usedIndexes: indexes,
      sdkGetAddressFn: async ({
        connectId,
        deviceId,
        pathPrefix,
        pathSuffix,
        coinName,
        receiveAddressPath,
        showOnOnekeyFn,
      }) => {
        const sdk = await this.getHardwareSDKInstance({
          connectId,
        });

        const response = await sdk.btcGetAddress(connectId, deviceId, {
          ...params.deviceParams.deviceCommonParams,
          bundle: indexes.map((index, arrIndex) => ({
            path:
              receiveAddressPath ??
              `${pathPrefix}/${pathSuffix.replace('{index}', `${index}`)}`,
            coin: coinName?.toLowerCase(),
            showOnOneKey: showOnOnekeyFn(arrIndex),
          })),
        });
        return response;
      },
    });

    return addresses.map((item) => ({
      path: item.path ?? '',
      address: item.address ?? '',
    }));
  }
}
