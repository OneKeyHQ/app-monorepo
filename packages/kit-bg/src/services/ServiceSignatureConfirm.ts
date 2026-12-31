import BigNumber from 'bignumber.js';

import type { IEncodedTxTon } from '@onekeyhq/core/src/chains/ton/types';
import type { IEncodedTx, IUnsignedTxPro } from '@onekeyhq/core/src/types';
import {
  backgroundClass,
  backgroundMethod,
  toastIfError,
} from '@onekeyhq/shared/src/background/backgroundDecorators';
import { IMPL_TON } from '@onekeyhq/shared/src/engine/engineConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { EOneKeyErrorClassNames } from '@onekeyhq/shared/src/errors/types/errorTypes';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import tokenRebaseUtils from '@onekeyhq/shared/src/utils/tokenRebaseUtils';
import { normalizeTokenContractAddress } from '@onekeyhq/shared/src/utils/tokenUtils';
import {
  canAttemptTransactionSecurityEncodedTx,
  canSubmitTransactionSecurityEncodedTx,
  canSubmitTransactionSecurityJsonRpc,
  createCheckFailedTransactionSecurityResult,
  createCheckUnavailableTransactionSecurityResult,
  createNetworkNotSupportedTransactionSecurityResult,
  createUnableToAssessTransactionSecurityResult,
  resolveTransactionSecurityServerResult,
} from '@onekeyhq/shared/src/utils/transactionSecurityUtils';
import {
  checkDecodedTxHasScalingBalanceMultiplier,
  convertAddressToSignatureConfirmAddress,
  convertDecodedTxActionsToSignatureConfirmTxDisplayComponents,
  convertDecodedTxActionsToSignatureConfirmTxDisplayTitle,
  convertNetworkToSignatureConfirmNetwork,
  mergeServerAddressRiskTagsIntoComponents,
} from '@onekeyhq/shared/src/utils/txActionUtils';
import { EServiceEndpointEnum } from '@onekeyhq/shared/types/endpoint';
import {
  EParseTxComponentRole,
  EParseTxComponentType,
  EParseTxType,
} from '@onekeyhq/shared/types/signatureConfirm';
import type {
  IAfterSendTxActionParams,
  IDisplayComponent,
  IDisplayComponentSimulation,
  IParseMessageParams,
  IParseMessageResp,
  IParseTransactionParams,
  IParseTransactionResp,
} from '@onekeyhq/shared/types/signatureConfirm';
import { EEarnLabels } from '@onekeyhq/shared/types/staking';
import { ESwapProvider } from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import { EProtocolOfExchange } from '@onekeyhq/shared/types/swap/types';
import type {
  ITransactionSecurityCheckResult,
  ITransactionSecurityCheckResultRaw,
  ITransactionSecurityJsonRpc,
} from '@onekeyhq/shared/types/transactionSecurity';
import {
  EApproveType,
  EDecodedTxActionType,
  type IDecodedTx,
  type ISendTxBaseParams,
} from '@onekeyhq/shared/types/tx';

import {
  type IRecentRecipientEntry,
  RECENT_RECIPIENTS_BUCKET_CAP,
} from '../dbs/simple/entity/SimpleDbEntityRecentRecipients';
import {
  devSettingsPersistAtom,
  getDevSettingsNewConfirmLayout,
} from '../states/jotai/atoms/devSettings';
import { primePersistAtom } from '../states/jotai/atoms/prime';
import { vaultFactory } from '../vaults/factory';
import {
  isLocalWalletNetwork,
  isStarknetPrivateTransaction,
} from '../vaults/localWallet/isLocalWalletNetwork';

import ServiceBase from './ServiceBase';
import { checksumDisplayComponentAddresses } from './utils/displayComponentAddressUtils';
import {
  PARSED_DISPLAY_PRICE_CURRENCY_HEADERS,
  tagDisplayComponentPriceCurrency,
} from './utils/displayComponentPriceUtils';
import {
  getPermit2ServerDisplayExtras,
  shouldUseLocalPermit2Display,
} from './utils/permit2SignatureConfirmUtils';

import type {
  IBuildDecodedTxParams,
  IPreActionsBeforeSendingParams,
} from '../vaults/types';

type ICheckTransactionSecurityParamsBase = {
  networkId: string;
  accountId: string;
  accountAddress?: string;
};

type ICheckTransactionSecurityParams = ICheckTransactionSecurityParamsBase &
  (
    | {
        encodedTx: IEncodedTx;
        jsonRpc?: never;
      }
    | {
        encodedTx?: never;
        jsonRpc: ITransactionSecurityJsonRpc;
      }
  );

const TRANSACTION_SECURITY_CHECK_UNAVAILABLE_ERROR_CODE = 31_403;
const TRANSACTION_SECURITY_NETWORK_NOT_SUPPORTED_ERROR_CODE = 31_501;

function formatScaledSimulation({
  component,
  decodedTx,
  normalizeTonAddress,
}: {
  component: IDisplayComponentSimulation;
  decodedTx: IDecodedTx;
  normalizeTonAddress?: (address: string) => string;
}): IDisplayComponentSimulation {
  const getKey = (networkId: string, address: string) => {
    const normalized =
      normalizeTonAddress &&
      networkUtils.getNetworkImpl({ networkId }) === IMPL_TON
        ? normalizeTonAddress(address)
        : normalizeTokenContractAddress({
            networkId,
            contractAddress: address,
          });
    return `${networkId}:${normalized ?? address}`;
  };
  const multipliers = new Map<string, string>();
  const unknownAllowanceAmounts = new Set<string>();
  for (const { assetTransfer, tokenApprove } of decodedTx.actions) {
    if (
      tokenApprove?.disableAllowanceEditing &&
      !tokenRebaseUtils.isScalingBalanceMultiplier(
        tokenApprove.balanceMultiplier,
      )
    ) {
      // The approval can keep a unit Review snapshot after Wallet reports scaling.
      unknownAllowanceAmounts.add(
        getKey(decodedTx.networkId, tokenApprove.tokenIdOnNetwork),
      );
    }
    const tokens = [
      ...(assetTransfer?.sends ?? []),
      ...(assetTransfer?.receives ?? []),
      ...(tokenApprove ? [{ ...tokenApprove, networkId: undefined }] : []),
    ];
    for (const token of tokens) {
      if (tokenRebaseUtils.isValidBalanceMultiplier(token.balanceMultiplier)) {
        multipliers.set(
          getKey(
            token.networkId ?? decodedTx.networkId,
            token.tokenIdOnNetwork,
          ),
          token.balanceMultiplier,
        );
      }
    }
  }

  return {
    ...component,
    assets: component.assets.flatMap(
      (asset): IDisplayComponentSimulation['assets'] => {
        if (asset.type === EParseTxComponentType.NFT) return [asset];
        if (asset.type === EParseTxComponentType.InternalAssets) {
          // Legacy rows carry no token ID. Keep the simulated effect visible.
          return [asset.isNFT ? asset : { ...asset, amountParsed: '' }];
        }
        const info = asset.token?.info;
        if (!info) return [];
        const networkId =
          asset.networkId || info.networkId || decodedTx.networkId;
        if (
          typeof info.address !== 'string' ||
          (info.address === '' && info.isNative !== true) ||
          (asset.networkId &&
            info.networkId &&
            asset.networkId !== info.networkId)
        ) {
          return [{ ...asset, amountParsed: '' }];
        }
        const key = getKey(networkId, info.address);
        const multiplier = multipliers.get(key);
        if (!tokenRebaseUtils.isScalingBalanceMultiplier(multiplier)) {
          return [
            unknownAllowanceAmounts.has(key) ||
            (multiplier === undefined &&
              tokenRebaseUtils.isScalingBalanceMultiplier(
                tokenRebaseUtils.pickBalanceMultiplier(asset.token),
              ))
              ? { ...asset, amountParsed: '' }
              : asset,
          ];
        }

        // The simulation amount is a raw integer. Starting from it also handles
        // responses whose parsed display amount has already been scaled.
        const { decimals } = info;
        if (
          typeof asset.amount !== 'string' ||
          asset.amount.length > 78 ||
          !/^\d+$/.test(asset.amount) ||
          !Number.isInteger(decimals) ||
          decimals < 0 ||
          decimals > 255
        ) {
          return [{ ...asset, amountParsed: '' }];
        }
        const amountParsed = tokenRebaseUtils.applyBalanceMultiplier({
          amount: new BigNumber(asset.amount).shiftedBy(-decimals).toFixed(),
          balanceMultiplier: multiplier,
        });
        return [{ ...asset, amountParsed }];
      },
    ),
  };
}

function mergeAddressComponentTags(
  results: IParseTransactionResp[],
): IParseTransactionResp {
  const base = results[0];

  if (!base.display?.components?.length) {
    return base;
  }

  base.display.components.forEach((component, index) => {
    if (component.type !== EParseTxComponentType.Address) {
      return;
    }

    const addressComponents = results
      .map((result) => result.display?.components?.[index])
      .filter(
        (candidate): candidate is typeof component =>
          candidate?.type === EParseTxComponentType.Address,
      );

    const preferredTags =
      addressComponents.find((candidate) =>
        candidate.tags?.some((tag) => tag.key === 'transferred'),
      )?.tags ?? addressComponents[0]?.tags;

    if (preferredTags) {
      component.tags = preferredTags;
    }
  });

  return base;
}

function getAddressKey(address?: string) {
  return address?.toLowerCase() ?? '';
}

function isPrivateSendTx({
  transferPayload,
  unsignedTx,
}: {
  transferPayload?: IBuildDecodedTxParams['transferPayload'];
  unsignedTx?: IUnsignedTxPro;
}) {
  return (
    transferPayload?.isPrivateSend === true ||
    unsignedTx?.swapInfo?.protocol === EProtocolOfExchange.PRIVATE_SEND
  );
}

function getPrivateSendTxDisplayTitle() {
  return appLocale.intl.formatMessage({
    id: ETranslations.private_send_private_send,
  });
}

function fixPrivateSendRecipientDisplay({
  decodedTx,
  unsignedTx,
  transferPayload,
}: {
  decodedTx: IDecodedTx;
  unsignedTx: IUnsignedTxPro;
  transferPayload?: IBuildDecodedTxParams['transferPayload'];
}) {
  const originalRecipient =
    transferPayload?.originalRecipient || unsignedTx.swapInfo?.receivingAddress;
  const isPrivateSend = isPrivateSendTx({ transferPayload, unsignedTx });
  if (decodedTx.txDisplay && isPrivateSend) {
    decodedTx.txDisplay.title = getPrivateSendTxDisplayTitle();
  }

  if (
    !isPrivateSend ||
    !decodedTx.txDisplay?.components?.length ||
    !originalRecipient
  ) {
    return;
  }

  const originalRecipientKey = getAddressKey(originalRecipient);
  const payinAddresses = new Set<string>();
  const addPayinAddress = (address?: string) => {
    const key = getAddressKey(address);
    if (key && key !== originalRecipientKey) {
      payinAddresses.add(key);
    }
  };

  addPayinAddress(transferPayload?.privateSend?.payinAddress);
  addPayinAddress(
    unsignedTx.swapInfo?.swapBuildResData.changellyOrder?.payinAddress,
  );
  // EVM token/private-send transactions target token or router contracts; only
  // explicit transfer recipients should be rewritten to the original recipient.
  decodedTx.actions.forEach((action) => {
    if (action.assetTransfer) {
      action.assetTransfer.sends.forEach((send) => addPayinAddress(send.to));
    }
  });
  decodedTx.outputActions?.forEach((action) => {
    if (action.assetTransfer) {
      action.assetTransfer.sends.forEach((send) => addPayinAddress(send.to));
    }
  });

  let hasOriginalRecipientDisplay = false;
  const components: IDisplayComponent[] = [];
  for (const component of decodedTx.txDisplay.components) {
    if (component.type !== EParseTxComponentType.Address) {
      components.push(component);
    } else {
      const addressKey = getAddressKey(component.address);
      const isRecipientAddress =
        component.role === EParseTxComponentRole.SwapReceiver ||
        (component.highlight === true && addressKey === originalRecipientKey);
      const shouldUseOriginalRecipient =
        component.role === EParseTxComponentRole.SwapReceiver ||
        payinAddresses.has(addressKey);

      if (!shouldUseOriginalRecipient) {
        if (!isRecipientAddress) {
          components.push(component);
        } else if (!hasOriginalRecipientDisplay) {
          hasOriginalRecipientDisplay = true;
          components.push(component);
        }
      } else if (!hasOriginalRecipientDisplay) {
        // Private Send fallback displays the recipient once, then displays the
        // provider pay-in address. After rewriting the pay-in row it becomes a
        // duplicate recipient row, so keep only the first recipient display.
        hasOriginalRecipientDisplay = true;
        components.push({
          ...component,
          label: appLocale.intl.formatMessage({ id: ETranslations.global_to }),
          address: originalRecipient,
          tags: [],
          isNavigable: false,
          highlight: true,
        });
      }
    }
  }

  decodedTx.txDisplay.components = components;
}

@backgroundClass()
class ServiceSignatureConfirm extends ServiceBase {
  constructor({ backgroundApi }: { backgroundApi: any }) {
    super({ backgroundApi });
  }

  @backgroundMethod()
  async buildDecodedTxs(
    params: ISendTxBaseParams &
      Omit<IBuildDecodedTxParams, 'unsignedTx'> & {
        unsignedTxs: IUnsignedTxPro[];
      },
  ) {
    const { unsignedTxs, accountId, networkId, ...rest } = params;
    const requiresPrivacyReview =
      unsignedTxs.some(({ encodedTx }) =>
        isStarknetPrivateTransaction(networkId, encodedTx),
      ) || (await isLocalWalletNetwork({ networkId }));

    let accountAddress = params.accountAddress;
    if (!accountAddress) {
      accountAddress =
        await this.backgroundApi.serviceAccount.getAccountAddressForApi({
          accountId,
          networkId,
        });
    }
    const isMultiTxs = unsignedTxs.length > 1;
    const r = await Promise.all(
      params.unsignedTxs.map((unsignedTx) =>
        this.buildDecodedTx({
          ...rest,
          accountId,
          networkId,
          accountAddress,
          unsignedTx,
          isMultiTxs,
          sourceInfo: params.sourceInfo,
        }),
      ),
    );

    if (r[0] && r[0].txDisplay && r[0].isLocalParsed) {
      // add network and account info as leading components

      if (r[0].txDisplay.components.length > 0) {
        r[0].txDisplay.components.unshift({
          type: EParseTxComponentType.Divider,
        });
      }

      r[0].txDisplay.components.unshift(
        convertAddressToSignatureConfirmAddress({
          address: requiresPrivacyReview ? r[0].signer : accountAddress,
          showAccountName:
            networkUtils.isLightningNetworkByNetworkId(networkId),
          // Named as the account, so no page has to match its address against the transaction's signer to tell it
          // from who is paid: a Lightning transaction names no signer, and its account row read as a second recipient.
          role: EParseTxComponentRole.Account,
        }),
      );

      r[0].txDisplay.components.unshift(
        convertNetworkToSignatureConfirmNetwork({
          networkId,
        }),
      );

      if (r.length !== 1 || !r[0].isLocalParsed || !r[0].txDisplay.title) {
        r[0].txDisplay.title =
          convertDecodedTxActionsToSignatureConfirmTxDisplayTitle({
            decodedTxs: r,
            unsignedTxs: requiresPrivacyReview
              ? unsignedTxs.map((unsignedTx) => ({
                  encodedTx: unsignedTx.encodedTx,
                }))
              : unsignedTxs,
          });
      }
    }

    if (
      r[0]?.txDisplay &&
      !requiresPrivacyReview &&
      params.unsignedTxs.some((unsignedTx) =>
        isPrivateSendTx({
          transferPayload: params.transferPayload,
          unsignedTx,
        }),
      )
    ) {
      r[0].txDisplay.title = getPrivateSendTxDisplayTitle();
    }

    return r;
  }

  @backgroundMethod()
  async buildDecodedTx(
    params: ISendTxBaseParams &
      IBuildDecodedTxParams & {
        isMultiTxs?: boolean;
      },
  ): Promise<IDecodedTx> {
    const {
      networkId,
      accountId,
      accountAddress,
      unsignedTx,
      feeInfo,
      transferPayload,
      saveToLocalHistory,
      isMultiTxs,
      sourceInfo,
    } = params;

    let parsedTx: IParseTransactionResp | null = null;

    const requiresPrivacyReview =
      isStarknetPrivateTransaction(networkId, unsignedTx.encodedTx) ||
      (await isLocalWalletNetwork({ networkId }));
    // The local proposal may contain private viewing material; it must never reach the server parser.
    let disableParseTxThroughApi = requiresPrivacyReview;

    const swapInfo = unsignedTx.swapInfo;

    if (isMultiTxs) {
      disableParseTxThroughApi = true;
    }

    if (swapInfo) {
      const isBridge =
        swapInfo.sender.accountInfo.networkId !==
        swapInfo.receiver.accountInfo.networkId;

      const isSwftOrder = swapInfo.swapBuildResData.swftOrder?.orderId;
      const isChangellyOrder =
        swapInfo.swapBuildResData.changellyOrder?.orderId;

      if (isBridge && (isSwftOrder || isChangellyOrder)) {
        disableParseTxThroughApi = true;
      } else if (
        networkUtils.isTronNetworkByNetworkId(networkId) &&
        (isSwftOrder || isChangellyOrder)
      ) {
        disableParseTxThroughApi = true;
      }
    }

    // if the network is custom network, disable parse tx through api
    if (
      !disableParseTxThroughApi &&
      (await this.backgroundApi.serviceNetwork.isCustomNetwork({ networkId }))
    ) {
      disableParseTxThroughApi = true;
    }

    // try to parse tx through background api
    // multi txs not supported by api for now, will support in future versions
    if (!disableParseTxThroughApi) {
      try {
        parsedTx = await this.parseTransaction({
          networkId,
          accountId,
          accountAddress,
          encodedTx: unsignedTx.encodedTx,
          origin: sourceInfo?.origin,
        });
      } catch (e) {
        console.log('parse tx through api failed', e);
      }
    }

    if (
      unsignedTx.revokeDelegation &&
      (parsedTx?.type !== EParseTxType.RevokeDelegation ||
        !parsedTx.display?.title)
    ) {
      throw new OneKeyLocalError({
        message:
          'EIP-7702 revocation could not be verified by the transaction parser',
        key: ETranslations.feedback_failed_to_parse_transaction,
      });
    }

    const shouldUseLocalTxDisplay = Boolean(
      parsedTx &&
      (unsignedTx.stakingInfo || unsignedTx.swapInfo) &&
      parsedTx.type === EParseTxType.Unknown &&
      !unsignedTx.stakingInfo?.tags?.includes(EEarnLabels.Borrow),
    );

    const useLocalPermit2Display = shouldUseLocalPermit2Display({
      hasPermit2ApproveInfo: Boolean(unsignedTx.approveInfo?.permit2Info),
      parsedTx,
    });

    const shouldUseLocalDisplay =
      shouldUseLocalTxDisplay || useLocalPermit2Display;
    const localDisplayExtras = getPermit2ServerDisplayExtras(
      shouldUseLocalDisplay ? parsedTx?.display : undefined,
    );
    // Earn fallback and locally validated Permit2 both retain server risk
    // alerts. Staking fallback and Permit2 also retain the simulation below.
    const serverSimulationComponents =
      useLocalPermit2Display ||
      (shouldUseLocalTxDisplay && Boolean(unsignedTx.stakingInfo))
        ? localDisplayExtras.simulationComponents
        : [];
    const serverAlerts = localDisplayExtras.alerts;

    const vault = await vaultFactory.getVault({ networkId, accountId });
    const devSettings = await devSettingsPersistAtom.get();
    const decodedTx = await vault.buildDecodedTx({
      unsignedTx,
      transferPayload,
      saveToLocalHistory,
      isToContract: parsedTx?.parsedTx?.to?.isContract,
      // Only the new page shows it, and only before the transaction is sent.
      withRecipientActivation:
        !saveToLocalHistory && getDevSettingsNewConfirmLayout(devSettings),
    });

    if (feeInfo && !requiresPrivacyReview) {
      decodedTx.totalFeeInNative =
        feeInfo.totalNativeForDisplay ?? feeInfo.totalNative;
      decodedTx.totalFeeFiatValue =
        feeInfo.totalFiatForDisplay ?? feeInfo.totalFiat;
      decodedTx.feeInfo = feeInfo.feeInfo;
    }

    if (parsedTx) {
      decodedTx.isConfirmationRequired = parsedTx.isConfirmationRequired;
      decodedTx.txParseType = parsedTx.type;
    }

    if (parsedTx && parsedTx.parsedTx?.data) {
      decodedTx.txABI = parsedTx.parsedTx?.data;
    }

    // Scaled-UI (rebase) tokens: the server display would carry raw
    // amounts (and editable approve components) for scaling tokens; the
    // local decode is display-correct and fail-closes approve editing, so
    // force the local path. Server risk alerts are retained below.
    const requiresLocalRebaseDisplay =
      checkDecodedTxHasScalingBalanceMultiplier(decodedTx) ||
      decodedTx.actions.some(
        (action) => action.tokenApprove?.disableAllowanceEditing,
      );
    const forceLocalTonTransfer =
      networkUtils.getNetworkImpl({ networkId }) === IMPL_TON &&
      decodedTx.actions.some((action) => Boolean(action.assetTransfer));
    // What a PSBT signature authorizes depends on its sighash type, which the
    // local decode accounts for. A server display built from the outputs as
    // presented must not replace it; its risk findings are retained below.
    // PSBTs built by the wallet's own swap / staking flows keep their path.
    const forceLocalBtcPsbt =
      Boolean(decodedTx.isPsbt) &&
      !unsignedTx.swapInfo &&
      !unsignedTx.stakingInfo;

    const forceLocalVaultDisplay = Boolean(
      decodedTx.isLocalParsed && decodedTx.txDisplay,
    );

    if (unsignedTx.revokeDelegation && parsedTx?.display) {
      const { delegateAddress, title } = unsignedTx.revokeDelegation;
      const addresses = new Set([
        decodedTx.owner.toLowerCase(),
        delegateAddress.toLowerCase(),
      ]);
      const serverComponents = parsedTx.display.components;
      decodedTx.txDisplay = {
        title,
        alerts: parsedTx.display.alerts,
        components: [
          ...mergeServerAddressRiskTagsIntoComponents({
            localComponents: [
              convertNetworkToSignatureConfirmNetwork({ networkId }),
              convertAddressToSignatureConfirmAddress({
                address: decodedTx.owner,
              }),
              {
                type: EParseTxComponentType.Address,
                label: appLocale.intl.formatMessage({
                  id: ETranslations.approval__eip7702_current_delegate__title,
                }),
                address: delegateAddress,
                networkId,
                tags: [],
              },
            ],
            serverComponents: serverComponents.filter(
              (component) =>
                component.type === EParseTxComponentType.Address &&
                addresses.has(component.address.toLowerCase()),
            ),
          }),
          // Only plain-text server copy is appended. Network, owner and
          // delegate stay local, so a wrong parse cannot restate what is signed.
          ...serverComponents.filter(
            (component) => component.type === EParseTxComponentType.Default,
          ),
        ],
      };
      decodedTx.hasServerSecurityAnalysis = true;
    } else if (
      parsedTx?.display &&
      !forceLocalVaultDisplay &&
      !shouldUseLocalDisplay &&
      !requiresLocalRebaseDisplay &&
      !forceLocalTonTransfer &&
      !forceLocalBtcPsbt
    ) {
      decodedTx.txDisplay = parsedTx.display;
    } else {
      const vaultSettings =
        await this.backgroundApi.serviceNetwork.getVaultSettings({
          networkId,
        });
      // convert decodedTx actions to signatureConfirm txDisplay as fallback
      let txDisplayComponents =
        decodedTx.txDisplay?.components ??
        convertDecodedTxActionsToSignatureConfirmTxDisplayComponents({
          decodedTx,
          isMultiTxs,
          unsignedTx: requiresPrivacyReview
            ? { encodedTx: decodedTx.encodedTx ?? unsignedTx.encodedTx }
            : unsignedTx,
          isUTXO: vaultSettings.isUtxo,
        });

      // Signed TON transfer facts and scaled amounts remain local. Partial
      // TON decoding also retains identifiable server effects below.
      const isPayloadForcedLocal =
        ((requiresLocalRebaseDisplay && !shouldUseLocalDisplay) ||
          forceLocalTonTransfer ||
          forceLocalVaultDisplay ||
          forceLocalBtcPsbt) &&
        Boolean(parsedTx?.display);

      const rebaseDisplayExtras =
        isPayloadForcedLocal || requiresLocalRebaseDisplay
          ? getPermit2ServerDisplayExtras(parsedTx?.display)
          : undefined;

      // Permit2 and payload-forced local displays must retain address-only server
      // risks even when display.alerts is empty.
      // Load TON address handling only when needed, outside background startup.
      const hasTonSimulationAsset =
        rebaseDisplayExtras?.simulationComponents.some(({ assets }) =>
          assets.some(
            (asset) =>
              asset.type === EParseTxComponentType.Token &&
              networkUtils.getNetworkImpl({
                networkId:
                  asset.networkId || asset.token?.info?.networkId || networkId,
              }) === IMPL_TON,
          ),
        );
      const normalizeTonAddress =
        forceLocalTonTransfer || hasTonSimulationAsset
          ? (await import('../vaults/impls/ton/sdkTon/transactionParser'))
              .normalizeTonAddress
          : undefined;
      const mergeUnknownTonEffects =
        forceLocalTonTransfer &&
        Boolean(parsedTx?.display) &&
        decodedTx.actions.some(
          (action) => action.type === EDecodedTxActionType.UNKNOWN,
        );
      if (mergeUnknownTonEffects && parsedTx?.display) {
        const { mergeTonUnknownServerDisplay } =
          await import('./utils/tonSignatureConfirmUtils');
        txDisplayComponents = mergeTonUnknownServerDisplay({
          decodedTx,
          encodedTx: decodedTx.encodedTx as IEncodedTxTon | undefined,
          localComponents: txDisplayComponents,
          serverComponents: parsedTx.display.components,
        });
      }
      const mergedComponents =
        isPayloadForcedLocal || useLocalPermit2Display
          ? mergeServerAddressRiskTagsIntoComponents({
              localComponents: txDisplayComponents,
              serverComponents: parsedTx?.display?.components,
              normalizeAddress: forceLocalTonTransfer
                ? normalizeTonAddress
                : undefined,
              unmatchedAddressLabel: forceLocalTonTransfer
                ? appLocale.intl.formatMessage({
                    id: ETranslations.global_address,
                  })
                : undefined,
            })
          : txDisplayComponents;

      const previewComponents = requiresLocalRebaseDisplay
        ? (rebaseDisplayExtras?.simulationComponents ?? [])
        : serverSimulationComponents;
      const components = [
        ...mergedComponents,
        ...(mergeUnknownTonEffects ? [] : previewComponents),
      ];
      decodedTx.txDisplay = {
        title: decodedTx.txDisplay?.title ?? '',
        components: requiresLocalRebaseDisplay
          ? components.map((component) =>
              component.type === EParseTxComponentType.Simulation
                ? formatScaledSimulation({
                    component,
                    decodedTx,
                    normalizeTonAddress,
                  })
                : component,
            )
          : components,
        alerts: rebaseDisplayExtras?.alerts?.length
          ? rebaseDisplayExtras.alerts
          : serverAlerts,
      };
      decodedTx.isLocalParsed = true;
      // Scaled-UI forced-local: the server parse ran and its alerts are
      // retained above — mark it so SecurityCheckCard does not report a
      // false "Unverified" for this tx.
      if (isPayloadForcedLocal) {
        decodedTx.hasServerSecurityAnalysis = true;
      }
    }

    // Backfill approveType/spender/amount on server-built Approve components
    // from the local decoder, which always reflects current calldata (the
    // server's amountParsed lags re-encoding after the user edits the delta).
    if (decodedTx.txDisplay?.components) {
      const localApproves = decodedTx.actions
        .map((a) => a.tokenApprove)
        .filter((a): a is NonNullable<typeof a> => Boolean(a));
      if (localApproves.length > 0) {
        const localByToken = new Map<string, (typeof localApproves)[number]>();
        for (const a of localApproves) {
          if (a.tokenIdOnNetwork) {
            localByToken.set(a.tokenIdOnNetwork.toLowerCase(), a);
          }
        }
        // Prevent double-attribution: token-keyed hits must not be re-handed
        // out by the positional fallback to a later component.
        const usedLocal = new Set<(typeof localApproves)[number]>();
        let fallbackIdx = 0;
        for (const c of decodedTx.txDisplay.components) {
          if (c.type === EParseTxComponentType.Approve) {
            const tokenAddr = c.token?.info?.address?.toLowerCase();
            let localApprove: (typeof localApproves)[number] | undefined;
            const byToken = tokenAddr ? localByToken.get(tokenAddr) : undefined;
            if (byToken && !usedLocal.has(byToken)) {
              localApprove = byToken;
            } else {
              while (
                fallbackIdx < localApproves.length &&
                usedLocal.has(localApproves[fallbackIdx])
              ) {
                fallbackIdx += 1;
              }
              localApprove = localApproves[fallbackIdx];
              fallbackIdx += 1;
            }
            if (localApprove) {
              usedLocal.add(localApprove);
              if (!c.approveType && localApprove.approveType) {
                c.approveType = localApprove.approveType;
              }
              if (!c.spender && localApprove.spender) {
                c.spender = localApprove.spender;
              }
              const localApproveType =
                localApprove.approveType ?? c.approveType;
              if (
                localApproveType === EApproveType.IncreaseAllowance ||
                localApproveType === EApproveType.IncreaseApproval
              ) {
                c.amountParsed = localApprove.amount;
              }
            }
          }
        }
      }
    }

    if (!requiresPrivacyReview) {
      fixPrivateSendRecipientDisplay({
        decodedTx,
        unsignedTx,
        transferPayload,
      });
    }

    if (transferPayload?.isCustomHexData) {
      decodedTx.isCustomHexData = true;
    }

    // Display-only: align EVM addresses with the checksum form hardware
    // devices render. Runs last so server, local-fallback and private-send
    // rewrites are all covered.
    if (decodedTx.txDisplay?.components) {
      decodedTx.txDisplay.components = await checksumDisplayComponentAddresses({
        networkId,
        components: decodedTx.txDisplay.components,
      });
    }

    return decodedTx;
  }

  @backgroundMethod()
  async parseTransaction(params: IParseTransactionParams) {
    const { accountId, networkId, encodedTx, origin } = params;
    if (
      isStarknetPrivateTransaction(networkId, encodedTx) ||
      (await isLocalWalletNetwork({ networkId }))
    ) {
      throw new OneKeyLocalError(
        'Privacy transactions must be reviewed locally',
      );
    }
    const vault = await vaultFactory.getVault({
      networkId,
      accountId,
    });
    let accountAddress = params.accountAddress;
    if (!accountAddress) {
      accountAddress =
        await this.backgroundApi.serviceAccount.getAccountAddressForApi({
          accountId,
          networkId,
        });
    }

    const { encodedTx: encodedTxToParse } =
      await vault.buildParseTransactionParams({
        encodedTx,
      });

    // For BTC/LTC merge-derive accounts, the server's parse-transaction
    // API only accepts a single xpub per call. Call once per derive type
    // and merge interaction results (same as fetchBadgesDeduped).
    let xpubs: string[] = [];
    try {
      const xpubEntries =
        await this.backgroundApi.serviceAccount.safeGetAccountXpubsForAllDeriveTypes(
          { accountId, networkId },
        );
      xpubs = xpubEntries.map((e) => e.xpub).filter((x): x is string => !!x);
    } catch {
      // non-fatal
    }
    if (xpubs.length === 0) {
      try {
        const singleXpub =
          (await this.backgroundApi.serviceAccount.getAccountXpub({
            accountId,
            networkId,
          })) || undefined;
        if (singleXpub) {
          xpubs = [singleXpub];
        }
      } catch {
        // non-fatal
      }
    }

    const client = await this.backgroundApi.serviceGas.getClient(
      EServiceEndpointEnum.Wallet,
    );
    const walletTypeHeaders =
      await this.backgroundApi.serviceAccountProfile._getWalletTypeHeader({
        accountId,
      });

    const callParseTransaction = async (xpub?: string) => {
      const resp = await client.post<{ data: IParseTransactionResp }>(
        '/wallet/v1/account/parse-transaction',
        {
          networkId,
          accountAddress,
          encodedTx: encodedTxToParse,
          xpub,
          origin,
        },
        {
          headers: {
            ...walletTypeHeaders,
            ...PARSED_DISPLAY_PRICE_CURRENCY_HEADERS,
          },
        },
      );
      const parsedTx = resp.data.data;
      if (parsedTx?.display?.components) {
        parsedTx.display.components = tagDisplayComponentPriceCurrency(
          parsedTx.display.components,
        );
      }
      return parsedTx;
    };

    if (xpubs.length <= 1) {
      return callParseTransaction(xpubs[0]);
    }

    // Multiple xpubs: call once per xpub, merge interaction results.
    const settled = await Promise.allSettled(
      xpubs.map((xpub) => callParseTransaction(xpub)),
    );
    const validResults = settled
      .filter(
        (r): r is PromiseFulfilledResult<IParseTransactionResp> =>
          r.status === 'fulfilled',
      )
      .map((r) => r.value);
    if (validResults.length === 0) {
      // All xpub-scoped calls failed; retry without xpub so the server
      // still parses the tx from encodedTx alone.
      return callParseTransaction(undefined);
    }
    // Use the first result as base, merge riskLevel across xpubs
    // (take the highest risk seen from any derive path).
    const base = mergeAddressComponentTags(validResults);
    if (base.parsedTx?.to) {
      const maxRiskLevel = Math.max(
        ...validResults.map((r) => r.parsedTx?.to?.riskLevel ?? 0),
      );
      if (maxRiskLevel > (base.parsedTx.to.riskLevel ?? 0)) {
        base.parsedTx.to.riskLevel = maxRiskLevel;
      }
    }
    return base;
  }

  @backgroundMethod()
  async checkTransactionSecurity(
    params: ICheckTransactionSecurityParams,
  ): Promise<ITransactionSecurityCheckResult | undefined> {
    const { accountId, networkId, encodedTx, jsonRpc } = params;
    if ((!encodedTx && !jsonRpc) || (encodedTx && jsonRpc)) {
      return undefined;
    }

    const { isLoggedIn, isLoggedInOnServer, primeSubscription } =
      await primePersistAtom.get();
    if (!isLoggedIn || !isLoggedInOnServer || !primeSubscription?.isActive) {
      return createCheckUnavailableTransactionSecurityResult();
    }

    if (
      await this.backgroundApi.serviceNetwork.isCustomNetwork({ networkId })
    ) {
      return createNetworkNotSupportedTransactionSecurityResult();
    }

    if (jsonRpc && !canSubmitTransactionSecurityJsonRpc(jsonRpc)) {
      return undefined;
    }

    let authHeaders;
    try {
      authHeaders = await this.getOneKeyIdAuthHeaders();
    } catch {
      return createCheckFailedTransactionSecurityResult();
    }
    const authToken = authHeaders['X-Onekey-Request-Token']?.trim();
    if (!authToken) {
      return createCheckFailedTransactionSecurityResult();
    }

    try {
      let accountAddress = params.accountAddress;
      if (!accountAddress) {
        accountAddress =
          await this.backgroundApi.serviceAccount.getAccountAddressForApi({
            accountId,
            networkId,
          });
      }

      const body: {
        networkId: string;
        accountAddress: string;
        encodedTx?: unknown;
        jsonRpc?: ITransactionSecurityJsonRpc;
      } = {
        networkId,
        accountAddress,
      };

      if (encodedTx) {
        const vault = await vaultFactory.getVault({
          networkId,
          accountId,
        });
        const { encodedTx: encodedTxToCheck } =
          await vault.buildParseTransactionParams({
            encodedTx,
          });
        // The UI starts a scan when the raw payload looks attemptable
        // (EVM objects still carry gas). After vault normalize, leftover
        // extra keys must not skip back to a silent success.
        if (!canSubmitTransactionSecurityEncodedTx(encodedTxToCheck)) {
          return canAttemptTransactionSecurityEncodedTx(encodedTx)
            ? createUnableToAssessTransactionSecurityResult()
            : undefined;
        }
        body.encodedTx = encodedTxToCheck;
      } else if (jsonRpc) {
        body.jsonRpc = jsonRpc;
      }
      const walletTypeHeaders =
        await this.backgroundApi.serviceAccountProfile._getWalletTypeHeader({
          accountId,
        });
      const client = await this.getClient(EServiceEndpointEnum.Utility);
      const resp = await client.post<{
        data: ITransactionSecurityCheckResultRaw;
      }>('/utility/v1/transaction/check', body, {
        timeout: 5000,
        headers: {
          ...walletTypeHeaders,
          'X-Onekey-Request-Token': authToken,
        },
      });
      return resolveTransactionSecurityServerResult(resp.data.data);
    } catch (error) {
      const serverError = error as { className?: string; code?: number };
      if (
        serverError.className === EOneKeyErrorClassNames.OneKeyServerApiError &&
        serverError.code === TRANSACTION_SECURITY_CHECK_UNAVAILABLE_ERROR_CODE
      ) {
        return createCheckUnavailableTransactionSecurityResult();
      }
      if (
        serverError.className === EOneKeyErrorClassNames.OneKeyServerApiError &&
        serverError.code ===
          TRANSACTION_SECURITY_NETWORK_NOT_SUPPORTED_ERROR_CODE
      ) {
        return createNetworkNotSupportedTransactionSecurityResult();
      }
      return createCheckFailedTransactionSecurityResult();
    }
  }

  @backgroundMethod()
  async parseMessage(params: IParseMessageParams) {
    const { accountId, networkId, message, swapInfo, origin } = params;

    // if the network is custom network, disable parse message through api
    if (
      await this.backgroundApi.serviceNetwork.isCustomNetwork({ networkId })
    ) {
      return null;
    }

    let accountAddress = params.accountAddress;
    if (!accountAddress) {
      accountAddress =
        await this.backgroundApi.serviceAccount.getAccountAddressForApi({
          accountId,
          networkId,
        });
    }

    let messageToParse = message;
    try {
      messageToParse = JSON.parse(messageToParse);
    } catch (_e) {
      // ignore
    }

    const client = await this.backgroundApi.serviceGas.getClient(
      EServiceEndpointEnum.Wallet,
    );
    try {
      const resp = await client.post<{ data: IParseMessageResp }>(
        '/wallet/v1/account/parse-signature',
        {
          networkId,
          accountAddress,
          data: messageToParse,
          origin,
        },
        {
          headers: {
            ...(await this.backgroundApi.serviceAccountProfile._getWalletTypeHeader(
              {
                accountId,
              },
            )),
            ...PARSED_DISPLAY_PRICE_CURRENCY_HEADERS,
          },
        },
      );

      const parsedMessage = resp.data.data;
      if (parsedMessage?.display?.components) {
        parsedMessage.display.components = tagDisplayComponentPriceCurrency(
          parsedMessage.display.components,
        );
      }

      if (
        swapInfo &&
        swapInfo.swapBuildResData.result.info.provider ===
          ESwapProvider.Swap1inchFusion
      ) {
        // fix: 1inch fusion receiver address
        parsedMessage?.display?.components?.forEach((component) => {
          if (
            component.type === EParseTxComponentType.Address &&
            component.role === EParseTxComponentRole.SwapReceiver
          ) {
            component.address = swapInfo.receivingAddress;
            component.tags = [];
          }
        });
      }

      if (parsedMessage?.display?.components) {
        parsedMessage.display.components =
          await checksumDisplayComponentAddresses({
            networkId,
            components: parsedMessage.display.components,
          });
      }

      return parsedMessage;
    } catch (e) {
      console.log('parse message failed', e);
      return null;
    }
  }

  @toastIfError()
  @backgroundMethod()
  async preActionsBeforeSending(
    params: {
      accountId: string;
      networkId: string;
    } & IPreActionsBeforeSendingParams,
  ) {
    const {
      accountId,
      networkId,
      unsignedTxs,
      tronResourceRentalInfo,
      signOnly,
      beforeBroadcastAction,
      wcPayPreBroadcastRecord,
      reviewQuoteValidUntil,
    } = params;
    const vault = await vaultFactory.getVault({
      networkId,
      accountId,
    });
    return vault.preActionsBeforeSending({
      unsignedTxs,
      tronResourceRentalInfo,
      signOnly,
      beforeBroadcastAction,
      wcPayPreBroadcastRecord,
      reviewQuoteValidUntil,
    });
  }

  @backgroundMethod()
  async preActionsBeforeConfirm(params: {
    accountId: string;
    networkId: string;
    unsignedTxs: IUnsignedTxPro[];
    estimateAsBatch?: boolean;
  }) {
    const { accountId, networkId, unsignedTxs, estimateAsBatch } = params;
    const vault = await vaultFactory.getVault({ networkId, accountId });
    return vault.preActionsBeforeConfirm({
      unsignedTxs,
      estimateAsBatch,
    });
  }

  @backgroundMethod()
  async afterSendTxAction(
    params: IAfterSendTxActionParams & {
      networkId: string;
      accountId: string;
    },
  ) {
    const { networkId, accountId, result } = params;
    const vault = await vaultFactory.getVault({ networkId, accountId });
    await vault.afterSendTxAction({
      result,
    });
  }

  @backgroundMethod()
  async updateRecentRecipients({
    networkId,
    accountId,
    address,
    memo,
  }: {
    networkId: string;
    accountId: string;
    address: string;
    memo?: string;
  }) {
    // Resolve to xpub-or-address so two HD wallets wrapping the same mnemonic
    // share the same recent-recipient bucket (OK-53307). Writes land in the
    // currently-active derive type's bucket; getRecentRecipients fans out
    // across all derive types on read.
    const accountIdentity =
      await this.backgroundApi.serviceAccount.getAccountXpubOrAddress({
        accountId,
        networkId,
      });
    if (!accountIdentity) {
      defaultLogger.transaction.send.recentRecipientsSkipWrite({
        accountId,
        networkId,
        reason: 'unresolvedIdentity',
      });
      return;
    }
    await this.backgroundApi.simpleDb.recentRecipients.updateRecentRecipients({
      networkId,
      accountIdentity,
      address,
      updatedAt: Date.now(),
      memo,
    });
  }

  @backgroundMethod()
  async getRecentRecipients({
    networkId,
    accountId,
    limit = 5,
  }: {
    networkId: string;
    accountId: string;
    limit?: number;
  }) {
    // For BTC/LTC merge-derive chains, one user-facing account spans multiple
    // xpubs (Taproot / Native SegWit / ...). Fan out across all of them and
    // merge so the local fallback list isn't bound to whichever derive type
    // is currently active. Mirrors ServiceHistory.fetchTransferRecipients.
    const xpubEntries =
      await this.backgroundApi.serviceAccount.safeGetAccountXpubsForAllDeriveTypes(
        {
          accountId,
          networkId,
        },
      );

    const identities: string[] = xpubEntries
      .map((entry) => entry.xpub)
      .filter((xpub): xpub is string => !!xpub);

    if (identities.length === 0) {
      const fallbackIdentity =
        await this.backgroundApi.serviceAccount.getAccountXpubOrAddress({
          accountId,
          networkId,
        });
      if (!fallbackIdentity) return [];
      identities.push(fallbackIdentity);
    }

    if (identities.length === 1) {
      return this.backgroundApi.simpleDb.recentRecipients.getRecentRecipients({
        networkId,
        accountIdentity: identities[0],
        limit,
      });
    }

    // Read the full per-bucket cap from each xpub so concentration on a single
    // derive path can't starve the merge (mirrors ServiceHistory.fetchTransfer
    // Recipients which fetches `limit` per xpub for the same reason).
    const buckets = await Promise.all(
      identities.map((accountIdentity) =>
        this.backgroundApi.simpleDb.recentRecipients.getRecentRecipients({
          networkId,
          accountIdentity,
          limit: RECENT_RECIPIENTS_BUCKET_CAP,
        }),
      ),
    );

    // Dedupe by recipient address keeping the latest updatedAt. EVM addresses
    // are case-insensitive (checksum variants), so lowercase the dedupe key
    // there. Other chains keep the original case — Solana base58 and Sui /
    // Aptos / TON hex addresses would lose distinct addresses if collapsed.
    const merged = new Map<string, IRecentRecipientEntry>();
    const isEvm = networkUtils.isEvmNetwork({ networkId });
    for (const bucket of buckets) {
      for (const entry of bucket) {
        const key = isEvm ? entry.address.toLowerCase() : entry.address;
        const existing = merged.get(key);
        if (!existing || entry.updatedAt > existing.updatedAt) {
          merged.set(key, entry);
        }
      }
    }

    return [...merged.values()]
      .toSorted((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, limit);
  }
}

export default ServiceSignatureConfirm;
