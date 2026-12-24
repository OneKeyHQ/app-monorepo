import {
  backgroundClass,
  backgroundMethod,
} from '@onekeyhq/shared/src/background/backgroundDecorators';
import { InvalidAddress, NotImplemented } from '@onekeyhq/shared/src/errors';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { memoizee } from '@onekeyhq/shared/src/utils/cacheUtils';
import {
  getLightningInvoiceNetwork,
  normalizeLightningInput,
} from '@onekeyhq/shared/src/utils/lnUrlUtils';
import { noopObject } from '@onekeyhq/shared/src/utils/miscUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { isHex64KeyFormat } from '@onekeyhq/shared/src/utils/privateKeyFormatUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import type {
  IAddressValidateBaseStatus,
  IAddressValidation,
} from '@onekeyhq/shared/types/address';
import { EServiceEndpointEnum } from '@onekeyhq/shared/types/endpoint';

import { isWalletSecretSearchInput } from '../utils/walletSecretSearchUtils';
import { vaultFactory } from '../vaults/factory';
import {
  isLocalWalletNetwork,
  mayBeLocalWalletAddress,
} from '../vaults/localWallet/isLocalWalletNetwork';

import ServiceBase from './ServiceBase';

@backgroundClass()
class ServiceValidator extends ServiceBase {
  constructor({ backgroundApi }: { backgroundApi: any }) {
    super({ backgroundApi });
  }

  @backgroundMethod()
  public async validateAddress(params: {
    networkId: string;
    address: string;
  }): Promise<IAddressValidateBaseStatus> {
    // Both server and local validation are required. If server-level validation fails due to a network issue, we will fall back to local validation."
    // The local one runs first: the server is asked only about text it accepts.
    // For a Lightning invoice the server comes first, because the local check
    // asks the decoder server about it.
    const { networkId, address } = params;
    if (!networkId) {
      return 'invalid';
    }
    // A privacy chain's local SDK owns recipient support; server indexing support must not veto it.
    const isLocalWallet = await isLocalWalletNetwork({ networkId });
    const isLightning = networkUtils.isLightningNetworkByNetworkId(networkId);
    let localValidation: IAddressValidation | undefined;
    if (
      !isLightning ||
      !getLightningInvoiceNetwork(normalizeLightningInput(address))
    ) {
      try {
        localValidation = await this.localValidateAddress(params);
        if (isLocalWallet || !localValidation.isValid) {
          return localValidation.isValid ? 'valid' : 'invalid';
        }
      } catch (localError) {
        // The check itself failed, so it says nothing about the address. The
        // server is still asked below, except about text that the batch check
        // answers locally too, and on Lightning, where the check also throws
        // for text it refuses.
        if (
          isLocalWallet ||
          isLightning ||
          isWalletSecretSearchInput(address)
        ) {
          defaultLogger.addressInput.validation.failWithUnknownError({
            networkId,
            serverError: '',
            localError: String(localError),
          });
          return 'unknown';
        }
      }
    }
    try {
      const isCustomNetwork =
        await this.backgroundApi.serviceNetwork.isCustomNetwork({
          networkId,
        });
      if (isCustomNetwork) {
        throw new NotImplemented(
          'Custom network is not supported validate address online',
        );
      }
      const resp = await this.serverValidateAddress(params);
      const serverValid = resp.data.data.isValid;
      if (!serverValid) {
        return 'invalid';
      }
      localValidation ??= await this.localValidateAddress(params);
      return localValidation.isValid ? 'valid' : 'invalid';
    } catch (serverError) {
      try {
        localValidation ??= await this.localValidateAddress(params);
        return localValidation.isValid ? 'valid' : 'invalid';
      } catch (localError) {
        console.error('failed to validateAddress', serverError, localError);
        defaultLogger.addressInput.validation.failWithUnknownError({
          networkId,
          serverError: (serverError as Error).message,
          localError: (localError as Error).message,
        });
        return 'unknown';
      }
    }
  }

  public serverValidateAddress = memoizee(
    async (params: { networkId: string; address: string }) => {
      const { networkId, address } = params;
      try {
        const client = await this.getClient(EServiceEndpointEnum.Wallet);
        const resp = await client.get<{
          data: IAddressValidation;
        }>('/wallet/v1/account/validate-address', {
          params: { networkId, accountAddress: address },
        });
        return resp;
      } catch (error) {
        // Clear cache on network errors to allow retry when network recovers
        this.serverValidateAddress.clear();
        throw error;
      }
    },
    {
      maxAge: timerUtils.getTimeDurationMs({ seconds: 10 }),
      promise: true,
    },
  );

  public serverBatchValidateAddress = memoizee(
    async (params: {
      networkIdList: string[];
      accountAddress: string;
    }): Promise<{ isValid: boolean; networkIds: string[] }> => {
      const { networkIdList, accountAddress } = params;
      try {
        const client = await this.getClient(EServiceEndpointEnum.Wallet);
        const resp = await client.post<{
          data: Record<string, IAddressValidation>;
        }>('/wallet/v1/account/validate-address-batch', {
          networkIdList,
          accountAddress,
        });
        const validateResult = resp.data.data || {};
        const validItems = Object.entries(validateResult)
          .map(([networkId, validation]) => ({
            networkId,
            validation,
          }))
          .filter(({ validation }) => validation.isValid);
        return {
          isValid: validItems.length > 0,
          networkIds: validItems.map(({ networkId }) => networkId),
        };
      } catch (error) {
        // Clear cache on network errors to allow retry when network recovers
        this.serverBatchValidateAddress.clear();
        throw error;
      }
    },
    {
      maxAge: timerUtils.getTimeDurationMs({ minute: 5 }),
      promise: true,
    },
  );

  async validateAddressBatch(params: {
    networkIdList: string[];
    accountAddress: string;
    // For an address that code supplies, never for typed text.
    allowHex64Address?: boolean;
  }): Promise<{ isValid: boolean; networkIds: string[] }> {
    // Search text that is a wallet credential stays on the device: only the
    // local checks below run for it. A supplied address is let through only
    // when it is 32-byte hex as a whole, with nothing around it.
    const serverRequest = isWalletSecretSearchInput(params.accountAddress, {
      allowHex64:
        params.allowHex64Address &&
        isHex64KeyFormat(params.accountAddress.trim()),
    })
      ? Promise.resolve({ isValid: false, networkIds: [] as string[] })
      : this.serverBatchValidateAddress({
          networkIdList: params.networkIdList,
          accountAddress: params.accountAddress,
        });
    serverRequest.catch(() => undefined);
    const isLocalWallet = await Promise.all(
      params.networkIdList.map((networkId) =>
        isLocalWalletNetwork({ networkId }),
      ),
    );
    const localNetworkIds = params.networkIdList.filter(
      (_, index) => isLocalWallet[index],
    );
    const [server, ...local] = await Promise.allSettled([
      serverRequest,
      ...localNetworkIds.map(async (networkId) => {
        // Search runs this per keystroke; do not load a chain runtime for input that cannot be its address.
        if (
          !(await mayBeLocalWalletAddress({
            networkId,
            address: params.accountAddress,
          }))
        ) {
          return undefined;
        }
        const validation = await this.localValidateAddress({
          networkId,
          address: params.accountAddress,
        });
        return validation.isValid ? networkId : undefined;
      }),
    ]);
    const localMatches = local.flatMap((result) =>
      result.status === 'fulfilled' && result.value ? [result.value] : [],
    );
    if (server.status === 'rejected' && localMatches.length === 0) {
      throw server.reason;
    }
    const networkIds = [
      ...(server.status === 'fulfilled'
        ? server.value.networkIds.filter(
            (networkId) => !localNetworkIds.includes(networkId),
          )
        : []),
      ...localMatches,
    ];
    return { isValid: networkIds.length > 0, networkIds };
  }

  @backgroundMethod()
  async localValidateAddress({
    networkId,
    address,
  }: {
    networkId: string;
    address: string;
  }): Promise<IAddressValidation> {
    noopObject(networkId);
    const vault = await vaultFactory.getChainOnlyVault({ networkId });
    return this.returnInvalidOnInvalidAddress(() =>
      vault.validateAddress(address),
    );
  }

  @backgroundMethod()
  async localValidateWatchingAddress({
    networkId,
    address,
  }: {
    networkId: string;
    address: string;
  }): Promise<IAddressValidation> {
    const vault = await vaultFactory.getChainOnlyVault({ networkId });
    return this.returnInvalidOnInvalidAddress(() =>
      vault.validateWatchingAddress(address),
    );
  }

  private async returnInvalidOnInvalidAddress(
    validate: () => Promise<IAddressValidation>,
  ): Promise<IAddressValidation> {
    try {
      return await validate();
    } catch (error) {
      if (error instanceof InvalidAddress) {
        return {
          isValid: false,
          normalizedAddress: '',
          displayAddress: '',
        };
      }
      throw error;
    }
  }

  @backgroundMethod()
  async validateSendAmount({
    accountId,
    networkId,
    amount,
    tokenBalance,
    to,
    isNative,
  }: {
    accountId: string;
    networkId: string;
    amount: string;
    tokenBalance: string;
    to: string;
    isNative?: boolean;
  }): Promise<boolean> {
    const vault = await vaultFactory.getVault({
      networkId,
      accountId,
    });
    const validation = await vault.validateSendAmount({
      amount,
      tokenBalance,
      to,
      isNative,
    });
    return validation;
  }

  @backgroundMethod()
  async validateAmountInputShown({
    networkId,
    toAddress,
  }: {
    networkId: string;
    toAddress: string;
  }) {
    const vault = await vaultFactory.getChainOnlyVault({ networkId });
    const validation = await vault.validateAmountInputShown({ toAddress });
    return validation;
  }
}

export default ServiceValidator;
