/* eslint-disable @typescript-eslint/no-unused-vars */
import { defaultAbiCoder } from '@ethersproject/abi';
import BigNumber from 'bignumber.js';
import { chunk, isEmpty, isNil, noop } from 'lodash';
import TronWeb from 'tronweb';

import type {
  IDecodedTxExtraTron,
  IEncodedTxTron,
} from '@onekeyhq/core/src/chains/tron/types';
import coreChainApi from '@onekeyhq/core/src/instance/coreChainApi';
import type { ISignedTxPro, IUnsignedTxPro } from '@onekeyhq/core/src/types';
import { getBulkSendContractAddress } from '@onekeyhq/shared/src/consts/bulkSendContractAddress';
import {
  TRON_BATCH_ESTIMATE_MAX_TXS,
  TRON_DEFAULT_FEE_LIMIT,
  TRON_FALLBACK_ENERGY_PRICE,
  TRON_RENTAL_PAYMENT_BANDWIDTH,
  TRON_SOURCE_FLAG_MAINNET,
  TRON_SOURCE_FLAG_TESTNET,
  TRON_TX_EXPIRATION_TIME,
  tronTokenAddressMainnet,
  tronTokenAddressTestnet,
} from '@onekeyhq/shared/src/consts/chainConsts';
import {
  InsufficientBalance,
  OneKeyInternalError,
  OneKeyLocalError,
} from '@onekeyhq/shared/src/errors';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import bulkSendUtils from '@onekeyhq/shared/src/utils/bulkSendUtils';
import chainResourceUtils from '@onekeyhq/shared/src/utils/chainResourceUtils';
import chainValueUtils from '@onekeyhq/shared/src/utils/chainValueUtils';
import contractUtils from '@onekeyhq/shared/src/utils/contractUtils';
import { calculateFeeForSend } from '@onekeyhq/shared/src/utils/feeUtils';
import { isProtocolV2ProductType } from '@onekeyhq/shared/src/utils/hardwareDeviceTypes';
import { toBigIntHex } from '@onekeyhq/shared/src/utils/numberUtils';
import stringUtils from '@onekeyhq/shared/src/utils/stringUtils';
import timerUtils, {
  resolveBeforeTimeout,
} from '@onekeyhq/shared/src/utils/timerUtils';
import {
  buildTronInventoryRequest,
  buildTronRentalQuote,
  isTronFreeEnergyClaimable,
} from '@onekeyhq/shared/src/utils/tronResourceUtils';
import type { ITronFreeEnergyInventory } from '@onekeyhq/shared/src/utils/tronResourceUtils';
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
import {
  ETronResourceRentalPayType,
  type IBatchResourceFee,
  type IFeeInfoUnit,
  type ITronResourceRentalInfo,
} from '@onekeyhq/shared/types/fee';
import { type IOnChainHistoryTx } from '@onekeyhq/shared/types/history';
import { EReasonForNeedPassword } from '@onekeyhq/shared/types/setting';
import { ESwapTabSwitchType } from '@onekeyhq/shared/types/swap/types';
import type { ITronAccountResourcesRaw } from '@onekeyhq/shared/types/tron';
import {
  EDecodedTxActionType,
  EDecodedTxStatus,
} from '@onekeyhq/shared/types/tx';
import type {
  IDecodedTx,
  IDecodedTxAction,
  IDecodedTxTransferInfo,
} from '@onekeyhq/shared/types/tx';

import { VaultBase } from '../../base/VaultBase';
import { EEarlierBroadcastAttempt } from '../../types';
import { EErc20MethodSelectors } from '../evm/decoder/abi';

import {
  assertTronContractCallTx,
  assertTronTransferTx,
  getTronBulkSendFeeLimit,
  getTronBulkSendMaxTransfersPerTx,
  isTronBulkSendLimitPerLink,
} from './bulkSendUtils';
import { KeyringExternal } from './KeyringExternal';
import { KeyringHardware } from './KeyringHardware';
import { KeyringHardwareKeystone } from './KeyringHardwareKeystone';
import { KeyringHardwareLedger } from './KeyringHardwareLedger';
import { KeyringHardwareTrezor } from './KeyringHardwareTrezor';
import { KeyringHd } from './KeyringHd';
import { KeyringImported } from './KeyringImported';
import { KeyringWatching } from './KeyringWatching';
import { KeyringQr } from './KeytringQr';

import type { IDBDevice } from '../../../dbs/local/types';
import type { IKeyringMap } from '../../base/VaultBase';
import type {
  ESignedTxBroadcastStatus,
  IApproveInfo,
  IBroadcastTransactionByCustomRpcParams,
  IBuildAccountAddressDetailParams,
  IBuildDecodedTxParams,
  IBuildEncodedTxParams,
  IBuildLMSwapEncodedTxParams,
  IBuildOkxSwapEncodedTxParams,
  IBuildUnsignedTxParams,
  IGetPrivateKeyFromImportedParams,
  IGetPrivateKeyFromImportedResult,
  INativeAmountInfo,
  IPreActionsBeforeSendingParams,
  ITokenApproveInfo,
  ITransferInfo,
  IUpdateUnsignedTxParams,
  IValidateGeneralInputParams,
} from '../../types';
import type { Types } from 'tronweb';

// How long the confirm page waits to learn whether a TRX recipient still needs activating.
const TRON_RECIPIENT_LOOKUP_TIMEOUT_MS = 3000;
// How long the confirm page waits to learn whether a guest can still be offered free energy.
const TRON_FREE_ENERGY_INVENTORY_TIMEOUT_MS = 3000;

const INFINITE_AMOUNT_HEX =
  '0xffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff';
// balanceOf(address)
const TRC20_BALANCE_OF_SELECTOR = '0x70a08231';

// What a TRON tx does, apart from when it was built: a rebuild keeps the
// contract and only moves the ref block, the expiration and the timestamp.
function getTronTxContract(
  tx: Pick<IEncodedTxTron, 'raw_data'> | null | undefined,
): string | undefined {
  const contract = tx?.raw_data?.contract;
  return contract?.length ? stringUtils.stableStringify(contract) : undefined;
}

// The contract of the payload that went on the wire, read from the payload
// itself: a TRON rawTx is the signed tx as JSON.
function getSignedTronTxContract(signedTx: ISignedTxPro): string | undefined {
  try {
    return getTronTxContract(
      JSON.parse(signedTx.rawTx) as Pick<IEncodedTxTron, 'raw_data'> | null,
    );
  } catch {
    return undefined;
  }
}

// A permission update that lets a key other than the account's own sign for it: the account is someone else's from then
// on. Drainers ask for it; the wallet's own multisig setup isn't made from a site.
export function isAccountHandover(
  contract: Types.Transaction['raw_data']['contract'][number],
) {
  if (contract.type !== 'AccountPermissionUpdateContract') {
    return false;
  }
  const {
    owner_address: ownerAddress,
    owner,
    actives,
  } = contract.parameter.value as Types.AccountPermissionUpdateContract;
  const own = String(ownerAddress ?? '').toLowerCase();
  return [owner, ...(actives ?? [])].some((permission) =>
    (permission?.keys ?? []).some(
      (key) => String(key.address ?? '').toLowerCase() !== own,
    ),
  );
}

export default class Vault extends VaultBase {
  override coreApi = coreChainApi.tron.hd;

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

  override buildEncodedTx(
    params: IBuildEncodedTxParams,
  ): Promise<IEncodedTxTron> {
    const { transfersInfo, approveInfo } = params;

    if (transfersInfo && !isEmpty(transfersInfo)) {
      return this._buildEncodedTxFromTransfer(params);
    }

    if (approveInfo) {
      return this._buildEncodedTxFromApprove(params);
    }

    throw new OneKeyInternalError();
  }

  async _extendTxExpiration({
    transaction,
    expiration,
  }: {
    transaction: Types.Transaction;
    expiration: number;
  }) {
    try {
      const [extendedTransaction] =
        await this.backgroundApi.serviceAccountProfile.sendProxyRequest<Types.Transaction>(
          {
            networkId: this.networkId,
            body: [
              {
                route: 'tronweb',
                params: {
                  method: 'transactionBuilder.extendExpiration',
                  params: [transaction, expiration],
                },
              },
            ],
          },
        );
      return extendedTransaction;
    } catch (e) {
      console.error('extendTxExpiration ERROR:', e);
      return transaction;
    }
  }

  async _buildEncodedTxFromApprove(params: IBuildEncodedTxParams) {
    const { approveInfo } = params;
    const { owner, spender, amount, tokenInfo, isMax } =
      approveInfo as IApproveInfo;

    if (!tokenInfo) {
      throw new OneKeyLocalError(
        'buildEncodedTx ERROR: approveInfo.tokenInfo is missing',
      );
    }

    const amountHex = toBigIntHex(
      isMax
        ? new BigNumber(2).pow(256).minus(1)
        : new BigNumber(amount).shiftedBy(tokenInfo.decimals),
    );
    // As for a transfer: the tx comes built from the wallet proxy, so it is
    // checked against this request before it is returned, on every build
    // and rebuild of an approval or a revoke.
    const methodSignature = 'approve(address,uint256)';
    const feeLimit = TRON_DEFAULT_FEE_LIMIT;
    const parameters = [
      { type: 'address', value: spender },
      { type: 'uint256', value: amountHex },
    ];

    const [
      {
        result: { result },
        transaction,
      },
    ] = await this.backgroundApi.serviceAccountProfile.sendProxyRequest<{
      result: { result: boolean };
      transaction: Types.Transaction;
    }>({
      networkId: this.networkId,
      body: [
        {
          route: 'tronweb',
          params: {
            method: 'transactionBuilder.triggerSmartContract',
            params: [
              tokenInfo.address,
              methodSignature,
              { feeLimit },
              parameters,
              owner,
            ],
          },
        },
      ],
    });
    if (!result) {
      throw new OneKeyInternalError(
        'Unable to build token approve transaction',
      );
    }
    const approveTx = await this._extendTxExpiration({
      transaction,
      expiration: TRON_TX_EXPIRATION_TIME,
    });
    assertTronContractCallTx({
      transaction: approveTx,
      from: owner,
      contractAddress: tokenInfo.address,
      methodSignature,
      parameters,
      feeLimit,
    });
    return approveTx;
  }

  async _buildEncodedTxFromTransfer(
    params: IBuildEncodedTxParams,
  ): Promise<IEncodedTxTron> {
    const transfersInfo = params.transfersInfo as ITransferInfo[];
    if (transfersInfo.length === 1) {
      const transferInfo = transfersInfo[0];
      const { from, to, amount, tokenInfo } = transferInfo;

      if (!transferInfo.to) {
        throw new OneKeyLocalError(
          'buildEncodedTx ERROR: transferInfo.to is missing',
        );
      }

      if (!tokenInfo) {
        throw new OneKeyLocalError(
          'buildEncodedTx ERROR: transferInfo.tokenInfo is missing',
        );
      }

      // Both transfers are checked against this request before they are
      // returned: the tx comes built from the wallet proxy and a software
      // wallet signs its txID as it comes. A rebuild after the user
      // confirmed (energy rental) passes through here as well.
      if (!tokenInfo.isNative) {
        const methodSignature = 'transfer(address,uint256)';
        // What TronWeb gives a call that names none, named here so that the
        // limit of the tx can be checked against it
        const feeLimit = TRON_DEFAULT_FEE_LIMIT;
        const parameters = [
          { type: 'address', value: to },
          {
            type: 'uint256',
            value: new BigNumber(amount)
              .shiftedBy(tokenInfo.decimals)
              .toFixed(0),
          },
        ];
        const [
          {
            result: { result },
            transaction,
          },
        ] = await this.backgroundApi.serviceAccountProfile.sendProxyRequest<{
          result: { result: boolean };
          transaction: Types.Transaction;
        }>({
          networkId: this.networkId,
          body: [
            {
              route: 'tronweb',
              params: {
                method: 'transactionBuilder.triggerSmartContract',
                params: [
                  tokenInfo.address,
                  methodSignature,
                  { feeLimit },
                  parameters,
                  from,
                ],
              },
            },
          ],
        });
        if (!result) {
          throw new OneKeyInternalError(
            'Unable to build token transfer transaction',
          );
        }
        const tokenTransferTx = await this._extendTxExpiration({
          transaction,
          expiration: TRON_TX_EXPIRATION_TIME,
        });
        assertTronContractCallTx({
          transaction: tokenTransferTx,
          from,
          contractAddress: tokenInfo.address,
          methodSignature,
          parameters,
          feeLimit,
        });
        return tokenTransferTx;
      }

      try {
        const amountOnChain = chainValueUtils.convertAmountToChainValue({
          network: await this.getNetwork(),
          value: amount,
        });
        const [transaction] =
          await this.backgroundApi.serviceAccountProfile.sendProxyRequest<Types.Transaction>(
            {
              networkId: this.networkId,
              body: [
                {
                  route: 'tronweb',
                  params: {
                    method: 'transactionBuilder.sendTrx',
                    params: [to, amountOnChain, from],
                  },
                },
              ],
            },
          );
        const transferTx = await this._extendTxExpiration({
          transaction,
          expiration: TRON_TX_EXPIRATION_TIME,
        });
        assertTronTransferTx({
          transaction: transferTx,
          from,
          to,
          amount: amountOnChain,
        });
        return transferTx;
      } catch (e) {
        if (typeof e === 'string' && e.endsWith('balance is not sufficient.')) {
          throw new InsufficientBalance({
            info: {
              symbol: tokenInfo.symbol,
            },
          });
        } else if (typeof e === 'string') {
          throw new OneKeyLocalError(e);
        } else {
          throw e;
        }
      }
    }
    return this._buildEncodedTxFromBatchTransfer(transfersInfo);
  }

  async _buildEncodedTxFromBatchTransfer(
    transfersInfo: ITransferInfo[],
  ): Promise<IEncodedTxTron> {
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

    const firstTransfer = transfersInfo[0];
    const { from, tokenInfo } = firstTransfer;

    if (!tokenInfo) {
      throw new OneKeyLocalError(
        'buildEncodedTx ERROR: transferInfo.tokenInfo is missing',
      );
    }

    const isSameAmount = bulkSendUtils.isSameAmountTransfers(transfersInfo);

    if (tokenInfo.isNative) {
      return this._buildNativeBatchTransfer({
        transfersInfo,
        from,
        contractAddress,
        isSameAmount,
      });
    }

    return this._buildTokenBatchTransfer({
      transfersInfo,
      from,
      contractAddress,
      tokenInfo,
      isSameAmount,
    });
  }

  override async getBulkSendMaxTransfersPerTx(params: {
    isNativeToken: boolean;
    isSameAmount: boolean;
  }): Promise<number | undefined> {
    const { bulkSendMaxTransfersPerTx } = await this.getVaultSettings();
    const device = accountUtils.isHwAccount({ accountId: this.accountId })
      ? await this.backgroundApi.serviceAccount.getAccountDeviceSafe({
          accountId: this.accountId,
        })
      : null;
    return getTronBulkSendMaxTransfersPerTx({
      maxTransfersPerTx: bulkSendMaxTransfersPerTx,
      deviceType: device?.deviceType,
      vendor: device?.vendor,
      isDeviceOnUsb:
        device && isTronBulkSendLimitPerLink(device.deviceType)
          ? await this._isDeviceOnUsb(device)
          : false,
      ...params,
    });
  }

  // The link a device signs over decides how large a tx it takes: a Pro 2 or
  // Neo takes less in over Bluetooth, a Pro, Touch or Classic answers with
  // less. Mobile only has Bluetooth; the extension, the web app and Linux
  // desktop only USB. Desktop on macOS and Windows picks per hardware call:
  // USB when the device is plugged in, Bluetooth otherwise. This asks what
  // that pick asks, and counts a device it cannot find on USB as on
  // Bluetooth.
  private async _isDeviceOnUsb(device: IDBDevice): Promise<boolean> {
    if (platformEnv.isNative) {
      return false;
    }
    if (!platformEnv.isSupportDesktopBle) {
      return true;
    }
    try {
      return await this.backgroundApi.serviceHardware.connectionManager.detectUSBDeviceAvailability(
        device.connectId,
        isProtocolV2ProductType(device.deviceType) ? 'V2' : 'V1',
      );
    } catch (e) {
      console.error('detect device on USB ERROR:', e);
      return false;
    }
  }

  private _energyPriceCache:
    | { price: Promise<number | undefined>; fetchedAt: number }
    | undefined;

  // sun per energy. A large list builds its txs in parallel, so they share
  // one lookup.
  private async _getEnergyPrice(): Promise<number> {
    let cache = this._energyPriceCache;
    if (
      !cache ||
      Date.now() - cache.fetchedAt >=
        timerUtils.getTimeDurationMs({ minute: 1 })
    ) {
      cache = { price: this._fetchEnergyPrice(), fetchedAt: Date.now() };
      this._energyPriceCache = cache;
    }
    const price = await cache.price;
    if (price === undefined && this._energyPriceCache === cache) {
      // A failed lookup is not kept: the next tx asks the node again
      this._energyPriceCache = undefined;
    }
    return price ?? TRON_FALLBACK_ENERGY_PRICE;
  }

  private async _fetchEnergyPrice(): Promise<number | undefined> {
    try {
      const [price] =
        await this.backgroundApi.serviceAccountProfile.sendProxyRequest<string>(
          {
            networkId: this.networkId,
            body: [
              {
                route: 'rpc',
                params: { method: 'eth_gasPrice', params: [] },
              },
            ],
          },
        );
      const energyPrice = new BigNumber(price);
      if (energyPrice.isFinite() && energyPrice.gt(0)) {
        return energyPrice.toNumber();
      }
    } catch (e) {
      console.error('fetchEnergyPrice ERROR:', e);
    }
    return undefined;
  }

  private async _getBatchTransferFeeLimit(params: {
    encodedTx: IEncodedTxTron;
    from: string;
    transferCount: number;
  }): Promise<number> {
    const { encodedTx, from, transferCount } = params;
    const [energyPrice, requiredEnergy] = await Promise.all([
      this._getEnergyPrice(),
      // The simulation behind the estimate fails while the approval this
      // call spends is not on chain yet; the limit then assumes the most a
      // transfer is known to cost.
      this.estimateFee({
        accountId: this.accountId,
        networkId: this.networkId,
        accountAddress: from,
        encodedTx,
      }).then(
        (resp) => resp.data.data.feeTron?.[0]?.requiredEnergy,
        () => undefined,
      ),
    ]);
    return getTronBulkSendFeeLimit({
      requiredEnergy,
      transferCount,
      energyPrice,
    });
  }

  // Builds a call of the bulk send contract whose fee limit follows the
  // batch. The limit caps the energy of the whole tx, staked and rented
  // energy included, so under the 150 TRX TronWeb gives by default a larger
  // batch ends in OUT_OF_ENERGY however much energy the account holds
  // (OK-68314).
  private async _buildBatchTransferTx(params: {
    contractAddress: string;
    methodSignature: string;
    callValue?: string;
    parameters: { type: string; value: unknown }[];
    from: string;
    transferCount: number;
    errorMessage: string;
  }): Promise<IEncodedTxTron> {
    const {
      contractAddress,
      methodSignature,
      callValue,
      parameters,
      from,
      transferCount,
      errorMessage,
    } = params;

    const build = async (feeLimit?: number) => {
      const [
        {
          result: { result },
          transaction,
        },
      ] = await this.backgroundApi.serviceAccountProfile.sendProxyRequest<{
        result: { result: boolean };
        transaction: Types.Transaction;
      }>({
        networkId: this.networkId,
        body: [
          {
            route: 'tronweb',
            params: {
              method: 'transactionBuilder.triggerSmartContract',
              params: [
                contractAddress,
                methodSignature,
                {
                  ...(callValue ? { callValue } : null),
                  ...(feeLimit ? { feeLimit } : null),
                },
                parameters,
                from,
              ],
            },
          },
        ],
      });
      if (!result) {
        throw new OneKeyInternalError(errorMessage);
      }
      return transaction;
    };

    // The fee limit is no input of the simulation, so the call is built
    // first and built again when it did not come with the limit computed
    // here.
    let transaction = await build();
    const feeLimit = await this._getBatchTransferFeeLimit({
      encodedTx: transaction,
      from,
      transferCount,
    });
    if (Number(transaction.raw_data.fee_limit ?? 0) !== feeLimit) {
      transaction = await build(feeLimit);
    }

    const finalTransaction = await this._extendTxExpiration({
      transaction,
      expiration: TRON_TX_EXPIRATION_TIME,
    });
    // Checked last, on the tx that goes to the signer. A rebuild after the
    // user confirmed (energy rental) passes through here as well.
    assertTronContractCallTx({
      transaction: finalTransaction,
      from,
      contractAddress,
      methodSignature,
      parameters,
      callValue,
      feeLimit,
    });
    return finalTransaction;
  }

  private async _buildNativeBatchTransfer(params: {
    transfersInfo: ITransferInfo[];
    from: string;
    contractAddress: string;
    isSameAmount: boolean;
  }): Promise<IEncodedTxTron> {
    const { transfersInfo, from, contractAddress, isSameAmount } = params;

    const network = await this.getNetwork();

    const recipients = transfersInfo.map((t) => t.to);
    const errorMessage = 'Unable to build native batch transfer transaction';

    if (isSameAmount) {
      // Use sendTRXSameAmount for better energy efficiency
      const amountOnChain = chainValueUtils.convertAmountToChainValue({
        network,
        value: transfersInfo[0].amount,
      });
      const totalValue = new BigNumber(amountOnChain)
        .times(transfersInfo.length)
        .toFixed();

      return this._buildBatchTransferTx({
        contractAddress,
        methodSignature: 'sendTRXSameAmount(address[],uint256)',
        callValue: totalValue,
        parameters: [
          { type: 'address[]', value: recipients },
          { type: 'uint256', value: amountOnChain },
        ],
        from,
        transferCount: transfersInfo.length,
        errorMessage,
      });
    }

    // Use sendTRX for different amounts
    const transfers = transfersInfo.map((t) => ({
      recipient: t.to,
      amount: chainValueUtils.convertAmountToChainValue({
        network,
        value: t.amount,
      }),
    }));

    const totalValue = transfers
      .reduce((sum, t) => sum.plus(t.amount), new BigNumber(0))
      .toFixed();

    // Build tuple array for (address recipient, uint256 amount)[]
    // Addresses inside tuples must be hex (0x-prefixed) because TronWeb
    // only auto-converts standalone address / address[] params, not nested ones.
    const transferTuples = transfers.map((t) => [
      TronWeb.utils.address.toHex(t.recipient).replace(/^41/, '0x'),
      t.amount,
    ]);

    return this._buildBatchTransferTx({
      contractAddress,
      methodSignature: 'sendTRX((address,uint256)[])',
      callValue: totalValue,
      parameters: [{ type: '(address,uint256)[]', value: transferTuples }],
      from,
      transferCount: transfersInfo.length,
      errorMessage,
    });
  }

  private async _buildTokenBatchTransfer(params: {
    transfersInfo: ITransferInfo[];
    from: string;
    contractAddress: string;
    tokenInfo: NonNullable<ITransferInfo['tokenInfo']>;
    isSameAmount: boolean;
  }): Promise<IEncodedTxTron> {
    const { transfersInfo, from, contractAddress, tokenInfo, isSameAmount } =
      params;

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

    const USDTAddress = (await this.getNetwork()).isTestnet
      ? tronTokenAddressTestnet.USDT
      : tronTokenAddressMainnet.USDT;

    const isUSDT = tokenInfo.address === USDTAddress;

    const recipients = transfersInfo.map((t) => t.to);
    const errorMessage = 'Unable to build token batch transfer transaction';

    // Use ViaContract by default (fewer notifications for sender).
    // Fall back to direct transferFrom for fee-on-transfer tokens.
    const isFeeOnTransfer = transfersInfo[0].isFeeOnTransferToken ?? false;

    if (isSameAmount) {
      const amountOnChain = chainValueUtils.convertTokenAmountToChainValue({
        token: tokenInfo,
        value: transfersInfo[0].amount,
      });

      return this._buildBatchTransferTx({
        contractAddress,
        methodSignature:
          isFeeOnTransfer || isUSDT
            ? 'sendTRC20SameAmount(address,address[],uint256)'
            : 'sendTRC20SameAmountViaContract(address,address[],uint256)',
        parameters: [
          { type: 'address', value: tokenInfo.address },
          { type: 'address[]', value: recipients },
          { type: 'uint256', value: amountOnChain },
        ],
        from,
        transferCount: transfersInfo.length,
        errorMessage,
      });
    }

    const transfers = transfersInfo.map((t) => ({
      recipient: t.to,
      amount: chainValueUtils.convertTokenAmountToChainValue({
        token: tokenInfo,
        value: t.amount,
      }),
    }));

    // Build tuple array for (address recipient, uint256 amount)[]
    // Addresses inside tuples must be hex (0x-prefixed) because TronWeb
    // only auto-converts standalone address / address[] params, not nested ones.
    const transferTuples = transfers.map((t) => [
      TronWeb.utils.address.toHex(t.recipient).replace(/^41/, '0x'),
      t.amount,
    ]);

    return this._buildBatchTransferTx({
      contractAddress,
      methodSignature:
        isFeeOnTransfer || isUSDT
          ? 'sendTRC20(address,(address,uint256)[])'
          : 'sendTRC20ViaContract(address,(address,uint256)[])',
      parameters: [
        { type: 'address', value: tokenInfo.address },
        { type: '(address,uint256)[]', value: transferTuples },
      ],
      from,
      transferCount: transfersInfo.length,
      errorMessage,
    });
  }

  // The signer signs `txID`, and the decode reads `raw_data`: the wallet RPC
  // sends both. Re-encodes `raw_data` and holds the result against `txID`
  // and `raw_data_hex`.
  override async verifyUnsignedTxDigest(
    unsignedTx: IUnsignedTxPro,
  ): Promise<boolean> {
    try {
      return TronWeb.utils.transaction.txCheck(
        unsignedTx.encodedTx as IEncodedTxTron,
      );
    } catch {
      // A contract the library cannot re-encode is not confirmed.
      return false;
    }
  }

  override async buildDecodedTx(
    params: IBuildDecodedTxParams,
  ): Promise<IDecodedTx> {
    const { unsignedTx } = params;
    const accountAddress = await this.getAccountAddress();

    const encodedTx = unsignedTx.encodedTx as IEncodedTxTron;

    const { swapInfo } = unsignedTx;

    let action: IDecodedTxAction = {
      type: EDecodedTxActionType.UNKNOWN,
      unknownAction: {
        from: accountAddress,
        to: '',
      },
    };
    let toAddress = '';

    if (encodedTx.raw_data.contract[0].type === 'TransferContract') {
      const actionFromNativeTransfer =
        await this._buildTxTransferNativeTokenAction({
          encodedTx,
        });
      if (actionFromNativeTransfer?.action) {
        action = actionFromNativeTransfer.action;
        toAddress = actionFromNativeTransfer.toAddress;
      }
    } else if (encodedTx.raw_data.contract[0].type === 'TriggerSmartContract') {
      const actionFromContract = await this._buildTxActionFromContract({
        encodedTx,
      });
      if (actionFromContract?.action) {
        action = actionFromContract.action;
        toAddress = actionFromContract.toAddress;
      }
    }

    if (swapInfo) {
      action = await this.buildInternalSwapAction({
        swapInfo,
        swapToAddress: toAddress,
      });
    }

    // A plain TRX transfer to an address the chain has never seen activates it, and its network fee is what that costs.
    // Not with a memo, which TRON charges for on top. Only the new confirm page asks: it is a network round trip.
    const isRecipientInactive =
      Boolean(params.withRecipientActivation) &&
      !swapInfo &&
      Boolean(toAddress) &&
      encodedTx.raw_data.contract.length === 1 &&
      encodedTx.raw_data.contract[0].type === 'TransferContract' &&
      !encodedTx.raw_data.data &&
      (await this._isTronAddressUnseen(toAddress));
    const extraInfo: IDecodedTxExtraTron | null = isRecipientInactive
      ? { isRecipientInactive }
      : null;

    const owner = await this.getAccountAddress();
    return {
      txid: encodedTx.txID,
      owner,
      signer: owner,
      to: toAddress,
      nonce: 0,
      actions: [action],
      status: EDecodedTxStatus.Pending,
      networkId: this.networkId,
      accountId: this.accountId,

      extraInfo,
      encodedTx,
      handsOverAccount: encodedTx.raw_data.contract.some(isAccountHandover),
    };
  }

  // Every account the chain knows comes back with at least its free bandwidth; one it has never seen comes back empty.
  // A lookup that fails says nothing either way.
  async _isTronAddressUnseen(address: string): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      // The confirm page waits on this, so a slow answer counts as no answer: the note is left out.
      const response = await Promise.race([
        this.backgroundApi.serviceAccountProfile.sendProxyRequest<ITronAccountResourcesRaw>(
          {
            networkId: this.networkId,
            body: [
              {
                route: 'tronweb',
                params: {
                  method: 'trx.getAccountResources',
                  params: [address],
                },
              },
            ],
          },
        ),
        new Promise<undefined>((resolve) => {
          timer = setTimeout(
            () => resolve(undefined),
            TRON_RECIPIENT_LOOKUP_TIMEOUT_MS,
          );
        }),
      ]);
      const resources = response?.[0];
      return Boolean(resources) && isEmpty(resources);
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  async _buildTxTransferNativeTokenAction({
    encodedTx,
  }: {
    encodedTx: IEncodedTxTron;
  }) {
    const {
      amount,
      owner_address: fromAddressHex,
      to_address: toAddressHex,
    } = encodedTx.raw_data.contract[0].parameter
      .value as Types.TransferContract;

    const accountAddress = await this.getAccountAddress();
    const nativeToken = await this.backgroundApi.serviceToken.getToken({
      accountId: this.accountId,
      networkId: this.networkId,
      tokenIdOnNetwork: '',
    });

    if (!nativeToken) return;

    const from =
      TronWeb.utils.address.fromHex(fromAddressHex) ?? accountAddress;
    const to = TronWeb.utils.address.fromHex(toAddressHex);
    const transfer: IDecodedTxTransferInfo = {
      from,
      to,
      tokenIdOnNetwork: nativeToken.address,
      icon: nativeToken.logoURI ?? '',
      name: nativeToken.name,
      symbol: nativeToken.symbol,
      amount: new BigNumber(amount).shiftedBy(-nativeToken.decimals).toFixed(),
      isNFT: false,
      isNative: true,
    };

    const action = await this.buildTxTransferAssetAction({
      from,
      to,
      transfers: [transfer],
    });

    return {
      toAddress: to,
      action,
    };
  }

  async _buildTxActionFromContract({
    encodedTx,
  }: {
    encodedTx: IEncodedTxTron;
  }) {
    const {
      contract_address: contractAddressHex,
      data = '',
      owner_address: fromAddressHex,
    } = encodedTx.raw_data.contract[0].parameter
      .value as Types.TriggerSmartContract;

    let action;

    try {
      const fromAddress = TronWeb.utils.address.fromHex(fromAddressHex);
      const tokenAddress = TronWeb.utils.address.fromHex(contractAddressHex);

      const token = await this.backgroundApi.serviceToken.getToken({
        accountId: this.accountId,
        networkId: this.networkId,
        tokenIdOnNetwork: tokenAddress,
      });

      if (!token) return;

      const methodSelector = `0x${data.slice(0, 8)}`;

      if (methodSelector === EErc20MethodSelectors.tokenTransfer) {
        const [toAddressHex, decodedAmount] = defaultAbiCoder.decode(
          ['address', 'uint256'],
          `0x${data.slice(8)}`,
        );

        const amountBN = new BigNumber(
          (decodedAmount as { _hex: string })._hex,
        );

        const transfer: IDecodedTxTransferInfo = {
          from: fromAddress,
          to: TronWeb.utils.address.fromHex(toAddressHex),
          tokenIdOnNetwork: token.address,
          icon: token.logoURI ?? '',
          name: token.name,
          symbol: token.symbol,
          amount: amountBN.shiftedBy(-token.decimals).toFixed(),
          isNFT: false,
        };

        action = await this.buildTxTransferAssetAction({
          from: fromAddress,
          to: TronWeb.utils.address.fromHex(toAddressHex),
          transfers: [transfer],
        });
      }
      if (methodSelector === EErc20MethodSelectors.tokenApprove) {
        const [spenderAddressHex, decodedAmount] = defaultAbiCoder.decode(
          ['address', 'uint256'],
          `0x${data.slice(8)}`,
        );
        const amountBN = new BigNumber(
          (decodedAmount as { _hex: string })._hex,
        );
        action = {
          type: EDecodedTxActionType.TOKEN_APPROVE,
          tokenApprove: {
            from: fromAddress,
            to: tokenAddress,
            spender: TronWeb.utils.address.fromHex(spenderAddressHex),
            amount: amountBN.shiftedBy(-token.decimals).toFixed(),
            icon: token.logoURI ?? '',
            name: token.name,
            symbol: token.symbol,
            decimals: token.decimals,
            tokenIdOnNetwork: token.address,
            isInfiniteAmount: toBigIntHex(amountBN) === INFINITE_AMOUNT_HEX,
          },
        };
      }

      return {
        toAddress: tokenAddress,
        action,
      };
    } catch (e) {
      console.error('buildTxActionFromContract ERROR:', e);
      // Unable to parse, will be a unknown action
    }
  }

  override async buildUnsignedTx(
    params: IBuildUnsignedTxParams,
  ): Promise<IUnsignedTxPro> {
    const encodedTx = params.encodedTx ?? (await this.buildEncodedTx(params));
    if (encodedTx) {
      return this._buildUnsignedTxFromEncodedTx({
        encodedTx: encodedTx as IEncodedTxTron,
        transfersInfo: params.transfersInfo ?? [],
      });
    }
    throw new OneKeyInternalError();
  }

  async _buildUnsignedTxFromEncodedTx({
    encodedTx,
    transfersInfo,
  }: {
    encodedTx: IEncodedTxTron;
    transfersInfo: ITransferInfo[];
  }) {
    return Promise.resolve({ encodedTx, transfersInfo });
  }

  override async updateUnsignedTx(
    params: IUpdateUnsignedTxParams,
  ): Promise<IUnsignedTxPro> {
    const {
      unsignedTx,
      nativeAmountInfo,
      tokenApproveInfo,
      tronResourceRentalInfo,
    } = params;
    let encodedTxNew = unsignedTx.encodedTx as IEncodedTxTron;
    let updated = false;
    if (tokenApproveInfo) {
      encodedTxNew = await this._updateTokenApproveInfo({
        encodedTx: encodedTxNew,
        tokenApproveInfo,
      });
      updated = true;
    }

    if (nativeAmountInfo) {
      encodedTxNew = await this._updateNativeTokenAmount({
        encodedTx: encodedTxNew,
        nativeAmountInfo,
      });
      updated = true;
    }

    if (
      unsignedTx.transfersInfo &&
      unsignedTx.transfersInfo.length > 0 &&
      tronResourceRentalInfo &&
      !updated
    ) {
      encodedTxNew = await this._updateTxAfterResourceRental({
        encodedTx: encodedTxNew,
        tronResourceRentalInfo,
        transfersInfo: unsignedTx.transfersInfo,
      });
      updated = true;
    }
    unsignedTx.encodedTx = encodedTxNew;
    return unsignedTx;
  }

  async _updateTokenApproveInfo(params: {
    encodedTx: IEncodedTxTron;
    tokenApproveInfo: ITokenApproveInfo;
  }) {
    const { encodedTx, tokenApproveInfo } = params;
    const actionFromContract = await this._buildTxActionFromContract({
      encodedTx,
    });
    if (
      actionFromContract &&
      actionFromContract.action &&
      actionFromContract.action.type === EDecodedTxActionType.TOKEN_APPROVE &&
      actionFromContract.action.tokenApprove
    ) {
      const accountAddress = await this.getAccountAddress();
      const { allowance, isUnlimited } = tokenApproveInfo;
      const { spender, decimals, tokenIdOnNetwork } =
        actionFromContract.action.tokenApprove;

      const amountHex = toBigIntHex(
        isUnlimited
          ? new BigNumber(2).pow(256).minus(1)
          : new BigNumber(allowance).shiftedBy(decimals),
      );

      try {
        const [
          {
            result: { result },
            transaction,
          },
        ] = await this.backgroundApi.serviceAccountProfile.sendProxyRequest<{
          result: { result: boolean };
          transaction: Types.Transaction;
        }>({
          networkId: this.networkId,
          body: [
            {
              route: 'tronweb',
              params: {
                method: 'transactionBuilder.triggerSmartContract',
                params: [
                  tokenIdOnNetwork,
                  'approve(address,uint256)',
                  {},
                  [
                    { type: 'address', value: spender },
                    {
                      type: 'uint256',
                      value: amountHex,
                    },
                  ],
                  accountAddress,
                ],
              },
            },
          ],
        });
        if (!result) {
          throw new OneKeyInternalError(
            'Unable to build token approve transaction',
          );
        }
        return await this._extendTxExpiration({
          transaction,
          expiration: TRON_TX_EXPIRATION_TIME,
        });
      } catch (e) {
        console.error('updateTokenApproveInfo ERROR:', e);
        return encodedTx;
      }
    }
    return encodedTx;
  }

  // An approval's Wallet balance choice, read as the EVM vault reads it: the TRC-20 contract's balanceOf for the signer
  // through the node's JSON-RPC eth_call rather than any service's figure, in the decimals the allowance is encoded with
  // (_updateTokenApproveInfo). Nothing unless the request is the account's own approval.
  override async getTokenApproveBalanceOnChain({
    encodedTx,
  }: {
    encodedTx: IEncodedTxTron;
  }): Promise<string | undefined> {
    if (encodedTx.raw_data?.contract?.[0]?.type !== 'TriggerSmartContract') {
      return undefined;
    }
    const owner = await this.getAccountAddress();
    const actionFromContract = await this._buildTxActionFromContract({
      encodedTx,
    });
    const tokenApprove =
      actionFromContract?.action?.type === EDecodedTxActionType.TOKEN_APPROVE
        ? actionFromContract.action.tokenApprove
        : undefined;
    // The node's JSON-RPC takes an address as its 20 bytes, without TRON's 41 prefix
    const toRpcAddress = (address: string) =>
      TronWeb.utils.address.toHex(address).replace(/^41/, '0x');
    if (
      !tokenApprove ||
      !owner ||
      toRpcAddress(tokenApprove.from) !== toRpcAddress(owner)
    ) {
      return undefined;
    }
    const data = `${TRC20_BALANCE_OF_SELECTOR}${defaultAbiCoder
      .encode(['address'], [toRpcAddress(owner)])
      .slice(2)}`;
    const [raw] =
      await this.backgroundApi.serviceAccountProfile.sendProxyRequest<string>({
        networkId: this.networkId,
        body: [
          {
            route: 'rpc',
            params: {
              method: 'eth_call',
              params: [{ to: toRpcAddress(tokenApprove.to), data }, 'latest'],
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

  async _updateNativeTokenAmount(params: {
    encodedTx: IEncodedTxTron;
    nativeAmountInfo: INativeAmountInfo;
  }) {
    const { encodedTx, nativeAmountInfo } = params;
    const network = await this.getNetwork();

    if (
      encodedTx.raw_data.contract[0].type === 'TransferContract' &&
      !isNil(nativeAmountInfo.maxSendAmount)
    ) {
      const { owner_address: fromAddressHex, to_address: toAddressHex } =
        encodedTx.raw_data.contract[0].parameter
          .value as Types.TransferContract;
      const amountOnChain = chainValueUtils.convertAmountToChainValue({
        network,
        value: nativeAmountInfo.maxSendAmount,
      });

      const [transaction] =
        await this.backgroundApi.serviceAccountProfile.sendProxyRequest<Types.Transaction>(
          {
            networkId: this.networkId,
            body: [
              {
                route: 'tronweb',
                params: {
                  method: 'transactionBuilder.sendTrx',
                  params: [
                    TronWeb.utils.address.fromHex(toAddressHex),
                    amountOnChain,
                    TronWeb.utils.address.fromHex(fromAddressHex),
                  ],
                },
              },
            ],
          },
        );
      const transferTx = await this._extendTxExpiration({
        transaction,
        expiration: TRON_TX_EXPIRATION_TIME,
      });
      // Built again after the user confirmed: it has to be the transfer it
      // replaces, with the max amount worked out here.
      assertTronTransferTx({
        transaction: transferTx,
        from: fromAddressHex,
        to: toAddressHex,
        amount: amountOnChain,
      });
      return transferTx;
    }

    return Promise.resolve(encodedTx);
  }

  async _updateTxAfterResourceRental(params: {
    encodedTx: IEncodedTxTron;
    tronResourceRentalInfo: ITronResourceRentalInfo;
    transfersInfo: ITransferInfo[];
  }) {
    const { encodedTx, tronResourceRentalInfo, transfersInfo } = params;

    if (
      !tronResourceRentalInfo.isResourceRentalEnabled ||
      !tronResourceRentalInfo.isResourceRentalNeeded
    ) {
      return encodedTx;
    }

    return this._buildEncodedTxFromTransfer({
      transfersInfo,
    });
  }

  override validateAddress(address: string): Promise<IAddressValidation> {
    if (TronWeb.utils.address.isAddress(address)) {
      const resolvedAddress = TronWeb.utils.address.fromHex(address);
      return Promise.resolve({
        isValid: true,
        normalizedAddress: resolvedAddress,
        displayAddress: resolvedAddress,
        address,
      });
    }
    return Promise.resolve({
      isValid: false,
      normalizedAddress: '',
      displayAddress: '',
    });
  }

  override validateXpub(xpub: string): Promise<IXpubValidation> {
    return Promise.resolve({
      isValid: false,
    });
  }

  override getPrivateKeyFromImported(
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
    return this.baseValidatePrivateKey(privateKey);
  }

  override async validateGeneralInput(
    params: IValidateGeneralInputParams,
  ): Promise<IGeneralInputValidation> {
    const { result } = await this.baseValidateGeneralInput(params);
    return result;
  }

  override async buildOnChainHistoryTxExtraInfo({
    onChainHistoryTx,
  }: {
    onChainHistoryTx: IOnChainHistoryTx;
  }): Promise<IDecodedTxExtraTron> {
    const receipt = onChainHistoryTx.receipt;
    return Promise.resolve({
      energyUsage: receipt?.energyUsage,
      energyFee: receipt?.energyFee,
      energyUsageTotal: receipt?.energyUsageTotal,
      netUsage: receipt?.netUsage,
    });
  }

  override async getCustomRpcEndpointStatus(
    params: IMeasureRpcStatusParams,
  ): Promise<IMeasureRpcStatusResult> {
    const tronWeb = new TronWeb.TronWeb({ fullHost: params.rpcUrl });
    const start = performance.now();
    const {
      result: { number: blockNumber },
    } = await tronWeb.fullNode.request<{
      result: { number: string };
    }>(
      'jsonrpc',
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'eth_getBlockByNumber',
        params: ['latest', false],
      },
      'post',
    );
    const bestBlockNumber = parseInt(blockNumber, 10);
    return {
      responseTime: Math.floor(performance.now() - start),
      bestBlockNumber,
    };
  }

  // A TRON tx has no nonce and spends no inputs: the chain refuses a second
  // tx only when it is the same one, i.e. has the same txID. A tx built
  // again for the retry (energy rental and a max TRX send both build a new
  // one, on a later ref block and expiration) would execute next to the
  // first, so it is not signed: the stored payload is sent again instead,
  // and the chain takes that one at most once (OK-67168).
  // That stands only while the stored payload still does what the page
  // shows. A tx edited since (an approve with another allowance) can be
  // neither: signing it lets the earlier payload land next to it, and the
  // stored payload would carry out what the user changed away from. The
  // retry stops, and the record stays until the earlier attempt is settled.
  override async isUnsignedTxConflictingWithSignedTx({
    unsignedTx,
    signedTx,
  }: {
    unsignedTx: IUnsignedTxPro;
    signedTx: ISignedTxPro;
  }): Promise<boolean> {
    const encodedTx = unsignedTx.encodedTx as IEncodedTxTron | null;
    const txid = encodedTx?.txID;
    if (Boolean(txid) && txid?.toLowerCase() === signedTx.txid?.toLowerCase()) {
      return true;
    }
    const contract = getTronTxContract(encodedTx);
    if (!contract || contract !== getSignedTronTxContract(signedTx)) {
      throw new OneKeyLocalError(
        'An earlier attempt of this transaction may still go through, and it differs from what is shown now. Check your transaction history before sending again.',
      );
    }
    return false;
  }

  // Only the positive verdict is taken here. A lookup that cannot find the
  // tx answers with a pending placeholder, so nothing tells a payload that
  // never arrived from one still in flight; it stays on record and is the
  // one a retry sends again (`isUnsignedTxConflictingWithSignedTx`). Once
  // it is past its expiration (TRON_TX_EXPIRATION_TIME) the node refuses it
  // and the send has to be started over.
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

  override async broadcastTransactionFromCustomRpc(
    params: IBroadcastTransactionByCustomRpcParams,
  ): Promise<ISignedTxPro> {
    const { customRpcInfo, signedTx } = params;
    const rpcUrl = customRpcInfo.rpc;
    if (!rpcUrl) {
      throw new OneKeyInternalError('Invalid rpc url');
    }
    const tronWeb = new TronWeb.TronWeb({ fullHost: rpcUrl });
    const ret = await tronWeb.trx.sendRawTransaction(
      JSON.parse(signedTx.rawTx),
    );

    if (typeof ret.code !== 'undefined') {
      throw new OneKeyInternalError(
        `${ret.code} ${Buffer.from(ret.message || '', 'hex').toString()}`,
      );
    }
    console.log('broadcastTransaction END:', {
      txid: signedTx.txid,
      rawTx: signedTx.rawTx,
    });
    return {
      ...params.signedTx,
      txid: signedTx.txid,
    };
  }

  override async buildOkxSwapEncodedTx(
    params: IBuildOkxSwapEncodedTxParams,
  ): Promise<IEncodedTxTron> {
    const { okxTx, fromTokenInfo, type } = params;
    const { from, to, value, data, signatureData: _signatureData } = okxTx;
    const signatureData: { functionSelector: string } = JSON.parse(
      (_signatureData as string[])[0] ?? '{}',
    );

    const isSwapBridge = type === ESwapTabSwitchType.BRIDGE;

    let signatureDataHex = '';

    if (signatureData) {
      signatureDataHex = signatureData.functionSelector ?? '';
    }

    let buildTxParams = [];
    const functionParams =
      contractUtils.parseSignatureParameters(signatureDataHex);
    const functionParamValues = contractUtils.flattenBigNumbers(
      defaultAbiCoder.decode(functionParams, `0x${data.slice(10)}`),
    ) as unknown[];
    buildTxParams = functionParams.map((param, index) => ({
      type: param,
      value: functionParamValues[index],
    }));

    const [{ result, transaction }] =
      await this.backgroundApi.serviceAccountProfile.sendProxyRequest<{
        result: { result: boolean };
        transaction: Types.Transaction;
      }>({
        networkId: this.networkId,
        body: [
          {
            route: 'tronweb',
            params: {
              method: 'transactionBuilder.triggerSmartContract',
              params: [
                to,
                signatureDataHex,
                {
                  feeLimit: 300_000_000,
                  callValue: new BigNumber(value).toFixed(),
                },
                buildTxParams,
                from,
              ],
            },
          },
        ],
      });

    if (!result) {
      throw new OneKeyInternalError(
        'Unable to build token transfer transaction',
      );
    }

    if (!isSwapBridge) {
      (
        transaction.raw_data.contract[0].parameter
          .value as Types.TriggerSmartContract
      ).data = data.slice(2);

      const txPb = TronWeb.utils.transaction.txJsonToPb(transaction);

      const txRawDataHex = TronWeb.utils.transaction.txPbToRawDataHex(txPb);
      const txID = TronWeb.utils.transaction.txPbToTxID(txPb);

      transaction.raw_data_hex = txRawDataHex;
      transaction.txID = txID.slice(2);
    }

    return this._extendTxExpiration({
      transaction,
      expiration: TRON_TX_EXPIRATION_TIME,
    });
  }

  override async buildLiquidMeshSwapEncodedTx(
    params: IBuildLMSwapEncodedTxParams,
  ): Promise<IEncodedTxTron> {
    const { lmTx } = params;
    const { from, to, value, data } = lmTx;

    const convertEvmToTronAddress = (address: string): string => {
      if (address.toLowerCase().startsWith('0x')) {
        return TronWeb.utils.address.fromHex(`41${address.slice(2)}`);
      }
      return address;
    };

    const ownerAddress = convertEvmToTronAddress(from);
    const contractAddress = convertEvmToTronAddress(to);

    // value is hex string from LiquidMesh API, ensure proper hex parsing
    const callValue = new BigNumber(
      value.startsWith('0x') ? value : `0x${value}`,
    ).toFixed();

    const functionSelector = data.slice(2, 10);

    const signatureDataHex = functionSelector;

    const [{ result, transaction }] =
      await this.backgroundApi.serviceAccountProfile.sendProxyRequest<{
        result: { result: boolean };
        transaction: Types.Transaction;
      }>({
        networkId: this.networkId,
        body: [
          {
            route: 'tronweb',
            params: {
              method: 'transactionBuilder.triggerSmartContract',
              params: [
                contractAddress,
                signatureDataHex,
                {
                  feeLimit: 300_000_000,
                  callValue,
                },
                [],
                ownerAddress,
              ],
            },
          },
        ],
      });

    if (!result) {
      throw new OneKeyInternalError(
        'Unable to build LiquidMesh swap transaction',
      );
    }

    (
      transaction.raw_data.contract[0].parameter
        .value as Types.TriggerSmartContract
    ).data = data.slice(2);

    const txPb = TronWeb.utils.transaction.txJsonToPb(transaction);
    const txRawDataHex = TronWeb.utils.transaction.txPbToRawDataHex(txPb);
    const txID = TronWeb.utils.transaction.txPbToTxID(txPb);

    transaction.raw_data_hex = txRawDataHex;
    transaction.txID = txID.slice(2);

    return this._extendTxExpiration({
      transaction,
      expiration: TRON_TX_EXPIRATION_TIME,
    });
  }

  async _createResourceRentalOrder(params: {
    tronResourceRentalInfo: ITronResourceRentalInfo;
  }) {
    const { tronResourceRentalInfo } = params;

    const createOrderParams = tronResourceRentalInfo.createOrderParams;

    if (
      createOrderParams &&
      tronResourceRentalInfo.payType === ETronResourceRentalPayType.Token &&
      !tronResourceRentalInfo.isSwapTrxEnabled
    ) {
      createOrderParams.extraTrxNum = 0;
    }

    const resp =
      await this.backgroundApi.serviceAccountProfile.sendProxyRequestWithTrxRes<{
        transaction: Types.Transaction;
        orderId: string;
        success: boolean;
        error?: string;
      }>({
        networkId: this.networkId,
        body: {
          method: 'post',
          url: '/api/v1/order/create',
          data: {
            ...createOrderParams,
            sourceFlag: (await this.getNetwork()).isTestnet
              ? TRON_SOURCE_FLAG_TESTNET
              : TRON_SOURCE_FLAG_MAINNET,
          },
          params: {},
        },
      });
    return resp;
  }

  async _uploadResourceRentalOrder(params: {
    orderId: string;
    signedTx: ISignedTxPro;
  }) {
    const { orderId, signedTx } = params;
    const resp =
      await this.backgroundApi.serviceAccountProfile.sendProxyRequestWithTrxRes<{
        tx_ids: string[];
        success: boolean;
        error?: string;
      }>({
        networkId: this.networkId,
        body: {
          method: 'post',
          url: '/api/tronRent/uploadHash',
          data: {
            orderId,
            fromHash: signedTx.txid,
            signedData: JSON.parse(signedTx.rawTx),
            sourceFlag: (await this.getNetwork()).isTestnet
              ? TRON_SOURCE_FLAG_TESTNET
              : TRON_SOURCE_FLAG_MAINNET,
          },
          params: {},
        },
      });
    return resp;
  }

  async _signRentalTx(params: {
    unsignedTx: IUnsignedTxPro;
    reviewQuoteValidUntil?: number;
  }) {
    const { unsignedTx, reviewQuoteValidUntil } = params;
    const { password, deviceParams } =
      await this.backgroundApi.servicePassword.promptPasswordVerifyByAccount({
        accountId: this.accountId,
        reason: EReasonForNeedPassword.CreateTransaction,
      });
    if (
      reviewQuoteValidUntil !== undefined &&
      (!Number.isFinite(reviewQuoteValidUntil) ||
        Date.now() >= reviewQuoteValidUntil)
    ) {
      return undefined;
    }
    const tx =
      await this.backgroundApi.serviceHardwareUI.withHardwareProcessing(
        async () => {
          if (
            reviewQuoteValidUntil !== undefined &&
            (!Number.isFinite(reviewQuoteValidUntil) ||
              Date.now() >= reviewQuoteValidUntil)
          ) {
            return undefined;
          }
          const signedTx = await this.signTransaction({
            unsignedTx,
            password,
            deviceParams,
            signOnly: true,
          });
          if (process.env.NODE_ENV !== 'production') {
            console.log('signTx@vault.signTransaction', signedTx);
          }
          return signedTx;
        },
        { deviceParams, debugMethodName: 'tron.signRentalTx' },
      );
    return tx;
  }

  // Whether no tx of the send that follows waits for energy from a new
  // order (OK-67168). A tx signed as new does. One a node already took is
  // only replayed, so a rental ordered now would pay for a tx that is never
  // sent. One that left the device with no verdict is sent again as it was
  // signed (`isUnsignedTxConflictingWithSignedTx`) and still needs energy:
  // an earlier attempt's order covers it, and without one (the rental was
  // switched on since) it is ordered now.
  async _isRentalSettledByEarlierAttempts({
    unsignedTxs,
    signOnly,
    beforeBroadcastAction,
    wcPayPreBroadcastRecord,
  }: IPreActionsBeforeSendingParams): Promise<boolean> {
    if (!unsignedTxs.length) {
      return false;
    }
    const { serviceSend, simpleDb } = this.backgroundApi;
    for (const unsignedTx of unsignedTxs) {
      const hasRentalOrder = unsignedTx.uuid
        ? await simpleDb.chainResource.hasTronRentalOrder({
            uuid: unsignedTx.uuid,
          })
        : false;
      const attempt = await serviceSend.getEarlierBroadcastAttempt({
        accountId: this.accountId,
        networkId: this.networkId,
        unsignedTx,
        signOnly,
        beforeBroadcastAction,
        wcPayPreBroadcastRecord,
        // With an order on record the answer is the same whether or not the
        // payload landed, and a TRON lookup never rules a payload out
        // (`checkSignedTxBroadcastStatus`), so the record on the device is
        // enough and the send's own lookup stays the only request. Without
        // one the chain decides whether an order is still worth paying for.
        askChain: !hasRentalOrder,
      });
      const isSettled =
        attempt === EEarlierBroadcastAttempt.OnNetwork ||
        (attempt === EEarlierBroadcastAttempt.NoVerdict && hasRentalOrder);
      if (!isSettled) {
        return false;
      }
    }
    return true;
  }

  override async preActionsBeforeSending(
    params: IPreActionsBeforeSendingParams & { feeInfo?: IFeeInfoUnit },
  ) {
    const { unsignedTxs, tronResourceRentalInfo, reviewQuoteValidUntil } =
      params;

    const isReviewQuoteExpired = () =>
      reviewQuoteValidUntil !== undefined &&
      (!Number.isFinite(reviewQuoteValidUntil) ||
        Date.now() >= reviewQuoteValidUntil);

    if (!tronResourceRentalInfo) {
      return;
    }

    const { isResourceRentalNeeded, isResourceRentalEnabled } =
      tronResourceRentalInfo;

    if (!isResourceRentalNeeded || !isResourceRentalEnabled) {
      return;
    }

    if (await this._isRentalSettledByEarlierAttempts(params)) {
      return { preActionsOutcome: 'unknown' as const };
    }

    if (isReviewQuoteExpired()) {
      return { reviewQuoteExpiredBeforeSubmit: true };
    }

    const rentalOrder = await this._createResourceRentalOrder({
      tronResourceRentalInfo,
    });

    if (isReviewQuoteExpired()) {
      return {
        reviewQuoteExpiredBeforeSubmit: true,
        preActionsOutcome: 'sideEffect' as const,
      };
    }

    const signedRentalTx = await this._signRentalTx({
      unsignedTx: {
        encodedTx: rentalOrder.transaction,
      },
      reviewQuoteValidUntil,
    });

    if (!signedRentalTx || isReviewQuoteExpired()) {
      return {
        reviewQuoteExpiredBeforeSubmit: true,
        preActionsOutcome: 'sideEffect' as const,
      };
    }

    const uploadResult = await this._uploadResourceRentalOrder({
      orderId: rentalOrder.orderId,
      signedTx: signedRentalTx,
    });

    // The order is paid for from here on. A failure to note it must not
    // stop the send it was paid for; a retry would then order once more.
    try {
      await this.backgroundApi.simpleDb.chainResource.addTronRentalOrders({
        uuids: unsignedTxs.flatMap(({ uuid }) => (uuid ? [uuid] : [])),
      });
    } catch (error) {
      console.error('addTronRentalOrders ERROR:', error);
    }

    return {
      preSendTx: {
        txid: uploadResult?.tx_ids?.[0] || signedRentalTx.txid,
        orderId: rentalOrder.orderId,
      },
    };
  }

  // The node refuses a tx once it is past its expiration, which is
  // TRON_TX_EXPIRATION_TIME after the tx was built. Approvals that are revoked
  // together are built together and signed one after another, so a later one
  // can be past it when its turn comes. An approve is built again from its
  // approveInfo; everything else of the tx stays, the uuid included, so what
  // was recorded or offered for this tx still matches it.
  override async refreshExpiringUnsignedTx({
    unsignedTx,
  }: {
    unsignedTx: IUnsignedTxPro;
  }): Promise<IUnsignedTxPro> {
    const { approveInfo } = unsignedTx;
    if (!approveInfo) {
      return unsignedTx;
    }
    const encodedTx = await this.buildEncodedTx({ approveInfo });
    return { ...unsignedTx, encodedTx };
  }

  // What the txs of a batch need together, read from the batch estimate: the
  // account's energy and bandwidth are counted once for all of them. A batch
  // too long for one estimate is read in parts; each part sees the same
  // account, so the parts are summed against what the first one reports.
  // Throws when the batch can't be estimated, as when one of its txs fails
  // its simulation.
  async _estimateBatchFee(unsignedTxs: IUnsignedTxPro[]) {
    const parts = await Promise.all(
      chunk(unsignedTxs, TRON_BATCH_ESTIMATE_MAX_TXS).map(async (partTxs) => {
        const { common, feeTron } =
          await this.backgroundApi.serviceGas.batchEstimateFee({
            networkId: this.networkId,
            accountId: this.accountId,
            encodedTxs: partTxs.map((tx) => tx.encodedTx),
          });
        const summary = feeTron?.[0];
        if (!summary) {
          throw new OneKeyLocalError('No resources in the batch fee estimate');
        }
        return { common, summary };
      }),
    );
    const [first] = parts;
    const sumOf = (read: (part: (typeof parts)[number]) => BigNumber.Value) =>
      BigNumber.sum(...parts.map((part) => read(part) ?? 0));
    const requiredEnergy = sumOf((part) => part.summary.requiredEnergy);
    const availableEnergy = new BigNumber(
      first.summary.accountInfo?.energyTotal ?? 0,
    ).minus(first.summary.accountInfo?.energyUsed ?? 0);
    const feeInfo: IFeeInfoUnit = {
      common: {
        ...first.common,
        baseFee: sumOf((part) => part.common.baseFee ?? 0).toFixed(),
      },
      feeTron: first.summary,
    };
    return {
      // The one estimate the whole batch fits in, which is also the only
      // kind that carries a rental quote.
      summary: parts.length === 1 ? first.summary : undefined,
      feeInfo,
      nativeTokenPrice: first.common.nativeTokenPrice ?? 0,
      requiredEnergy: requiredEnergy.toNumber(),
      requiredBandwidth: sumOf(
        (part) => part.summary.requiredBandwidth,
      ).toNumber(),
      isEnergyShort:
        parts.length === 1 && !isNil(first.summary.energyDeficit)
          ? first.summary.energyDeficit > 0
          : requiredEnergy.gt(availableEnergy),
    };
  }

  // The same for the first tx alone, as a confirm page that shows one tx
  // judges it.
  async _estimateFirstTxFee({
    encodedTx,
    accountAddress,
  }: {
    encodedTx: IEncodedTxTron;
    accountAddress: string;
  }) {
    const feeResp = await this.backgroundApi.serviceGas.estimateFee({
      networkId: this.networkId,
      accountId: this.accountId,
      accountAddress,
      encodedTx,
    });
    const feeTron = feeResp.feeTron?.[1] ?? feeResp.feeTron?.[0];
    if (!feeTron) {
      return undefined;
    }
    const availableEnergy = new BigNumber(
      feeTron.accountInfo?.energyTotal ?? 0,
    ).minus(feeTron.accountInfo?.energyUsed ?? 0);
    return {
      feeInfo: { common: feeResp.common, feeTron } as IFeeInfoUnit,
      nativeTokenPrice: feeResp.common.nativeTokenPrice ?? 0,
      isEnergyShort: availableEnergy.lt(feeTron.requiredEnergy),
    };
  }

  override async estimateBatchResourceFee({
    unsignedTxs,
  }: {
    unsignedTxs: IUnsignedTxPro[];
  }): Promise<IBatchResourceFee | undefined> {
    const { summary, feeInfo, ...batch } =
      await this._estimateBatchFee(unsignedTxs);
    const { common } = feeInfo;
    const fee: IBatchResourceFee = {
      nativeSymbol: common.nativeSymbol,
      nativeTokenPrice: batch.nativeTokenPrice,
      requiredEnergy: batch.requiredEnergy,
      requiredBandwidth: batch.requiredBandwidth,
      selfPaidFee: common.baseFee ?? '0',
    };
    const quote = buildTronRentalQuote({
      feeTron: summary,
      isTestnet: (await this.getNetwork()).isTestnet,
    });
    const payTokenInfo = quote?.rentalInfo.payTokenInfo;
    if (!summary || !quote || !payTokenInfo) {
      return fee;
    }

    // The quote leaves out the bandwidth its own payment takes. A tx takes
    // its bandwidth whole from the staked or the free pool, or burns for all
    // of it. So the payment burns for its own, or takes it from a pool and
    // pushes at most its size plus one tx out of the cover the quote counts
    // on. Nothing is reserved when the account has bandwidth to spare for
    // the txs and the payment. The estimate reports the two pools as one
    // sum, so that takes room for the largest tx to fall short in each.
    const paymentBandwidth = TRON_RENTAL_PAYMENT_BANDWIDTH;
    const txBandwidth = Math.ceil(
      summary.requiredBandwidth / unsignedTxs.length,
    );
    const availableBandwidth =
      (summary.accountInfo?.netTotal ?? 0) -
      (summary.accountInfo?.netUsed ?? 0);
    const coveredBandwidth =
      summary.requiredBandwidth - (summary.bandwidthDeficit ?? 0);
    const reservedBandwidth =
      availableBandwidth >=
      summary.requiredBandwidth +
        paymentBandwidth +
        2 * Math.max(paymentBandwidth, txBandwidth)
        ? 0
        : Math.min(
            Math.max(coveredBandwidth, paymentBandwidth),
            paymentBandwidth + txBandwidth,
          );
    const energyPrice = await this._getEnergyPrice();
    const bandwidthPrice = BigNumber.max(
      new BigNumber(summary.originalFee)
        .minus(new BigNumber(summary.requiredEnergy).times(energyPrice))
        .div(summary.requiredBandwidth),
      0,
    );
    const paymentReserve = bandwidthPrice
      .times(reservedBandwidth)
      .shiftedBy(-common.nativeDecimals);

    fee.rental = {
      rentalInfo: {
        ...quote.rentalInfo,
        isResourceRentalEnabled: true,
        // Only the rental is paid for: no TRX is bought on top.
        isSwapTrxEnabled: false,
      },
      payAmount: quote.payToken
        ? payTokenInfo.payTxFeeAmount
        : payTokenInfo.totalAmount,
      paySymbol: payTokenInfo.symbol,
      payPrice: payTokenInfo.price,
      payTokenBalance: quote.payToken?.balance,
      feeAfterRental: summary.baseFeeAfterRental ?? '0',
      paymentReserve: paymentReserve.isFinite()
        ? paymentReserve.toFixed()
        : '0',
    };
    return fee;
  }

  override async preActionsBeforeConfirm({
    unsignedTxs,
    estimateAsBatch,
  }: {
    unsignedTxs: IUnsignedTxPro[];
    estimateAsBatch?: boolean;
  }) {
    // disable auto claim energy for watching account
    if (accountUtils.isWatchingAccount({ accountId: this.accountId })) {
      return;
    }

    const unsignedTx = unsignedTxs[0];
    const encodedTx = unsignedTx.encodedTx as IEncodedTxTron;

    const accountAddress = await this.getAccountAddress();

    // 1. Check if the transaction requires consuming additional energy
    if (encodedTx.raw_data.contract[0].type === 'TransferContract') {
      return;
    }

    // Txs signed together are judged by what they need together. When the
    // batch can't be estimated, the first tx is judged on its own, as before.
    const estimate =
      (estimateAsBatch
        ? await this._estimateBatchFee(unsignedTxs).catch((error: unknown) => {
            defaultLogger.approval.revoke.stepFailed({
              step: 'batchEstimateForClaim',
              networkId: this.networkId,
              error,
            });
            return undefined;
          })
        : undefined) ??
      (await this._estimateFirstTxFee({ encodedTx, accountAddress }));

    // Energy that exactly covers the txs is enough: a claim would spend the
    // address's daily allowance for nothing.
    if (!estimate?.isEnergyShort) {
      return;
    }

    const feeResult = calculateFeeForSend({
      feeInfo: estimate.feeInfo,
      nativeTokenPrice: estimate.nativeTokenPrice,
    });

    // 2. Check if the address has attempted to claim the subsidy within the last 24 hours
    const tronClaimResourceInfo =
      await this.backgroundApi.simpleDb.chainResource.getTronClaimResourceInfo({
        accountAddress,
      });

    if (
      tronClaimResourceInfo &&
      tronClaimResourceInfo.lastClaimTime &&
      Date.now() - tronClaimResourceInfo.lastClaimTime <
        timerUtils.getTimeDurationMs({ hour: 24 })
    ) {
      return;
    }

    // A guest can sign in on the confirm page. Only an authenticated claim
    // should send the request and start the address cooldown. The offer is
    // made only while a claim for this address could still go through, so a
    // sign-in is never asked for a claim the server would turn down.
    const member = await this.backgroundApi.servicePrime.getLocalUserInfo();
    if (
      !member.isLoggedIn ||
      !member.isLoggedInOnServer ||
      !member.onekeyUserId
    ) {
      const { isTestnet } = await this.getNetwork();
      // The confirm page waits for this read before it opens: an answer that
      // is slow to come counts as no offer rather than holding the page back.
      const inventory = await resolveBeforeTimeout(
        this.backgroundApi.serviceAccountProfile
          .sendProxyRequestWithTrxRes<ITronFreeEnergyInventory>({
            networkId: this.networkId,
            body: buildTronInventoryRequest(
              accountAddress,
              isTestnet ? TRON_SOURCE_FLAG_TESTNET : TRON_SOURCE_FLAG_MAINNET,
            ),
          })
          .catch(() => undefined),
        TRON_FREE_ENERGY_INVENTORY_TIMEOUT_MS,
      );
      if (isTronFreeEnergyClaimable(inventory)) {
        return { tronResourceLoginTxUuid: unsignedTx.uuid };
      }
      return;
    }

    // 3. If more than 24 hours have passed since the last attempt, try to claim the subsidy again
    const { timestamp, signed, claimSource } =
      chainResourceUtils.buildTronClaimResourceParams({
        accountAddress,
        isTestnet: (await this.getNetwork()).isTestnet,
      });

    try {
      const resp =
        await this.backgroundApi.serviceAccountProfile.sendProxyRequestWithTrxRes<{
          code: number;
          message: string;
          data?: { success?: boolean } | null;
        }>({
          networkId: this.networkId,
          body: {
            method: 'post',
            url: '/api/tronRent/addFreeTronRentRecord',
            data: {
              fromAddress: accountAddress,
              sourceFlag: claimSource,
              timestamp,
              signed,
            },
            params: {},
          },
          returnRawData: true,
          issuedTo: { onekeyUserId: member.onekeyUserId },
        });

      // 4. Update the local tron claim resource state
      await this.backgroundApi.simpleDb.chainResource.updateTronClaimResourceInfo(
        {
          accountAddress,
          lastClaimTime: timestamp,
        },
      );

      // A delivered claim comes back with an empty body, and the proxy turns
      // a supplier rejection into a thrown error. A body that says so
      // explicitly is still a rejection, as the manual claim reads it.
      const isClaimed = resp.code === 0 && resp.data?.success !== false;

      defaultLogger.reward.tronReward.claimResource({
        networkId: this.networkId,
        address: accountAddress,
        sourceFlag: claimSource ?? '',
        isSuccess: isClaimed,
        resourceType: 'energy',
        isAutoClaimed: true,
      });

      if (isClaimed) {
        await timerUtils.wait(1000);
      }

      // 5. Return the claim flag, which will be used for special status display at the transaction confirm page
      return {
        isTronResourceAutoClaimed: isClaimed,
        txOriginalFee: {
          totalNative: feeResult.totalNative,
          totalFiat: feeResult.totalFiat,
        },
      };
    } catch (error) {
      console.log(JSON.stringify(error));
      noop();
    }
  }
}
