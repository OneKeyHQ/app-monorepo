import {
  ExchangeClient,
  HttpRequestError,
  HttpTransport,
} from '@nktkas/hyperliquid';
import { BigNumber } from 'bignumber.js';
import { isNumber } from 'lodash';

import type { ICoreHyperLiquidAgentCredential } from '@onekeyhq/core/src/types';
import {
  backgroundClass,
  backgroundMethod,
} from '@onekeyhq/shared/src/background/backgroundDecorators';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import {
  DEFAULT_PERPS_SLIPPAGE,
  DISABLE_PERPS_WALLET_BIND,
  PERPS_EMPTY_ADDRESS,
  PERPS_EVM_CHAIN_ID_HEX,
} from '@onekeyhq/shared/src/consts/perp';
import {
  OneKeyLocalError,
  WatchedAccountTradeError,
} from '@onekeyhq/shared/src/errors';
import { isLocalSignCancellation } from '@onekeyhq/shared/src/errors/utils/errorUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  buildHyperLiquidLogResult,
  dispatchHyperLiquidOrderLog,
  extractHyperLiquidErrorResponse,
  serializeHyperLiquidError,
} from '@onekeyhq/shared/src/logger/scopes/perp/scenes/hyperliquid';
import type {
  IHyperLiquidOrderAction,
  IHyperLiquidOrderRequestPayload,
} from '@onekeyhq/shared/src/logger/scopes/perp/scenes/hyperliquid';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import cacheUtils from '@onekeyhq/shared/src/utils/cacheUtils';
import {
  convertHyperLiquidResponse,
  isPlainWalletError,
  markLeverageUpdateNotApplied,
} from '@onekeyhq/shared/src/utils/hyperLiquidErrorResolver';
import { isUnifiedPortfolioMode } from '@onekeyhq/shared/src/utils/hyperliquidPortfolioUtils';
import {
  assertValidScaleOrderLegs,
  buildScaleOrderLegs,
  getScaleOrderReferencePrice,
} from '@onekeyhq/shared/src/utils/hyperliquidScaleOrderUtils';
import {
  formatTwapMinimumOrderNotional,
  formatTwapPriceForOrder,
  getTwapStopPriceErrorKey,
  getTwapTriggerAbove,
  isTwapStopPriceValid,
  isTwapTotalNotionalValid,
} from '@onekeyhq/shared/src/utils/hyperliquidTwapUtils';
import { normalizeDexCoin } from '@onekeyhq/shared/src/utils/perpsDexUtils';
import {
  MAX_DECIMALS_PERP,
  computeMaxTradeSize,
  formatHlPrice,
  formatHlSize,
  formatPriceToSignificantDigits,
  formatSpotPriceToValid,
  getValidPerpsPrice,
  getValidPriceDecimals,
  inferTpsl,
  mapTriggerOrderType,
  parseDexCoin,
  parseSignatureToRSV,
} from '@onekeyhq/shared/src/utils/perpsUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import {
  DEFAULT_USDC_WITHDRAW_DESTINATION_ID,
  HYPEREVM_SYSTEM_ADDRESS,
  SPOT_ASSET_ID_OFFSET,
  USDC_TOKEN_INFO,
  USDC_WITHDRAW_GAS_RESERVE,
  getUsdcWithdrawDestination,
} from '@onekeyhq/shared/types/hyperliquid/perp.constants';
import type {
  IUsdcWithdrawDestinationId,
  IUsdcWithdrawFeeQuote,
} from '@onekeyhq/shared/types/hyperliquid/perp.constants';
import type {
  IApiErrorResponse,
  IApiRequestResult,
  ICancelResponse,
  IHex,
  IModifyResponse,
  IOrderParams,
  IOrderRequest,
  IOrderResponse,
  ISuccessResponse,
  ITIF,
  ITwapCancelResponse,
  ITwapOrderResponse,
} from '@onekeyhq/shared/types/hyperliquid/sdk';
import type {
  IAgentApprovalRequest,
  IBuilderFeeRequest,
  ICancelOrderParams,
  ICancelTwapOrderParams,
  ILeverageUpdateRequest,
  IModifyOrderParams,
  IOrderAmendKind,
  IOrderCloseParams,
  IOrderOpenParams,
  IPerpsTradeAnalyticsContext,
  IPerpsTradingUiMode,
  IPlaceOrderByCoinParams,
  IPlaceOrderParams,
  IPlaceScaleOrderParams,
  IPlaceTwapOrderParams,
  IPositionTpslOrderParams,
  ISetReferrerRequest,
  ISpotDustingOptOutRequest,
  ISpotOrderParams,
  ITriggerOrderParams,
  IUpdateIsolatedMarginRequest,
  IWithdrawParams,
} from '@onekeyhq/shared/types/hyperliquid/types';
import type { IHyperLiquidSignatureRSV } from '@onekeyhq/shared/types/hyperliquid/webview';
import { ERookieTaskType } from '@onekeyhq/shared/types/rookieGuide';

import {
  type IPerpsOrderSigner,
  perpsAbstractionModeAtom,
  perpsActiveAccountAtom,
  perpsActiveAccountStatusAtom,
  perpsActiveAccountSummaryAtom,
  perpsActiveAssetAtom,
  perpsActiveAssetCtxAtom,
  perpsActiveAssetDataAtom,
  perpsCommonConfigPersistAtom,
  perpsComputedAccountValueAtom,
  perpsCustomSettingsAtom,
  perpsSpotBalancesAtom,
  spotActiveAssetAtom,
  spotActiveAssetCtxAtom,
  spotBalancesAtom,
  tradingModeAtom,
} from '../../states/jotai/atoms';
import { jotaiDefaultStore } from '../../states/jotai/utils/jotaiDefaultStore';
import ServiceBase from '../ServiceBase';

import {
  buildCctpWithdrawDestination,
  getLiveUsdcWithdrawFee,
  getUsdcWithdrawFee,
  requireUsdcWithdrawDestination,
} from './cctpWithdraw';
import { hyperLiquidApiClients } from './hyperLiquidApiClients';
import hyperLiquidCache from './hyperLiquidCache';
import {
  createStaleReferrerBindingError,
  isReferrerAlreadySetError,
} from './referrerCodeBinding';
import {
  getLiveUsdcWithdrawRoute,
  getUsdcWithdrawRoute,
} from './usdcWithdrawRoute';
import {
  buildCoinScopedOrderOpenParams,
  getOrderOpenGrouping,
} from './utils/coinScopedOrder';
import {
  createLoggedHyperLiquidClient,
  isHyperLiquidErrorResult,
} from './utils/logHyperLiquidApiFailure';
import { PERPS_MARKET_ORDER_REFERENCE_PRICE_STALE_MS } from './utils/marketOrderReferencePrice';
import {
  buildHyperliquidModifyOrder,
  buildHyperliquidModifyRequest,
} from './utils/orderAmend';

import type { IHyperEvmRpcCall } from './cctpWithdraw';
import type {
  WalletHyperliquidOnekey,
  WalletHyperliquidProxy,
} from './ServiceHyperliquidWallet';
import type { IUsdcWithdrawRoute } from './usdcWithdrawRoute';
import type { IBackgroundApi } from '../../apis/IBackgroundApi';

type IHyperLiquidAgentCredentialInfo = Omit<
  ICoreHyperLiquidAgentCredential,
  'privateKey'
>;

interface IOrderLogOptions {
  tradingUiMode?: IPerpsTradingUiMode;
  expectedAccountAddress?: string;
  action?: IHyperLiquidOrderAction;
  originalParams?: unknown;
  extra?: Record<string, unknown>;
}

interface IOrderAccountGuardOptions extends IPerpsTradeAnalyticsContext {
  // Account the user confirmed; the signing client must still belong to it.
  expectedAccountAddress?: string;
  expectedSigner?: IPerpsOrderSigner;
}

interface IPerpOrderOptions extends IOrderAccountGuardOptions {
  fromPerpSlider?: boolean;
}

interface IAccountStatusSigningOptions {
  expectedAccountAddress: string;
  checkSeq: number;
}

type IPlaceOrderRawOptions = IOrderLogOptions &
  IOrderAccountGuardOptions &
  Pick<IOrderOpenParams, 'reviewedMarket'> & {
    spotLimitSize?: string;
    sliderReview?:
      | { size: string; price: string; market?: boolean }
      | { size: string; trigger: true };
  };

interface IOrderAssetPrecision {
  szDecimals: number;
  type: 'perp' | 'spot';
  coin?: string;
}

// Hyperliquid treats FrontendMarket as its own market-order TIF: it never rests,
// so it survives the open-interest-cap guard that rejects orders priced beyond
// the oracle band, and the fill is labelled Market instead of Limit IOC.
const MARKET_ORDER_TIF = 'FrontendMarket' as const;

function isUserLimitTif(value: unknown): value is ITIF {
  return value === 'Gtc' || value === 'Ioc' || value === 'Alo';
}

function normalizeUserLimitTif(value: unknown): ITIF {
  return isUserLimitTif(value) ? value : 'Gtc';
}

type IOrderAssetId = IOrderParams['a'];

interface IOrderLogContext {
  accountAddress: string | null;
  exchangeAccountAddress: string | null;
}

function throwOrderError(error: unknown, message: string): never {
  // Keep cancellation recognizable by the trading UI across the background bridge.
  if (isLocalSignCancellation(error)) throw error;
  throw new OneKeyLocalError(`${message}: ${String(error)}`);
}

@backgroundClass()
export default class ServiceHyperliquidExchange extends ServiceBase {
  constructor({ backgroundApi }: { backgroundApi: IBackgroundApi }) {
    super({ backgroundApi });
  }

  private _account: string | null = null;

  // The signer can be an agent; order guards must compare the user it serves.
  private _userAddress: string | null = null;

  private _userAccountId?: string;

  private _agentName?: string;

  private _exchangeClient: ExchangeClient | null = null;

  private _wallet: WalletHyperliquidProxy | WalletHyperliquidOnekey | null =
    null;

  private _builderFeeInfo:
    | {
        b: `0x${string}`;
        f: number;
      }
    | undefined = undefined;

  // TODO: Apply to all trades and allow user configuration
  public slippage = DEFAULT_PERPS_SLIPPAGE;

  private get exchangeClient(): ExchangeClient {
    if (!this._account || !this._exchangeClient) {
      throw new OneKeyLocalError(
        'Exchange client not setup. Call setup() first.',
      );
    }
    return this._exchangeClient;
  }

  private _createLoggedExchangeClient(client: ExchangeClient): ExchangeClient {
    return createLoggedHyperLiquidClient(client, {
      endpoint: 'exchange',
      context: () => this._buildLogContext(),
      extra: { source: 'ServiceHyperliquidExchange' },
      shouldLogFailure: ({ action, error }) =>
        !(action === 'setReferrer' && isReferrerAlreadySetError(error)),
    });
  }

  private _calculateSlippagePrice(params: {
    markPrice: string;
    isBuy: boolean;
    slippage: number;
    szDecimals?: number;
  }): string {
    const price = new BigNumber(params.markPrice);
    const slippageMultiplier = params.isBuy
      ? new BigNumber(1).plus(params.slippage)
      : new BigNumber(1).minus(params.slippage);
    const adjustedPrice = price.multipliedBy(slippageMultiplier);
    return formatHlPrice(adjustedPrice, params.szDecimals ?? 0) || '0';
  }

  private async _getOrderAssetPrecisionMap(
    assetIds: IOrderAssetId[],
  ): Promise<Map<IOrderAssetId, IOrderAssetPrecision>> {
    const idSet = new Set(assetIds);
    const precisionMap = new Map<IOrderAssetId, IOrderAssetPrecision>();
    if (idSet.size === 0) {
      return precisionMap;
    }

    const [{ universesByDex }, { universes: spotUniverses }] =
      await Promise.all([
        this.backgroundApi.simpleDb.perp.getTradingUniverse(),
        this.backgroundApi.simpleDb.perp.getSpotMeta(),
      ]);

    for (const universes of universesByDex) {
      for (const universe of universes ?? []) {
        if (idSet.has(universe.assetId)) {
          precisionMap.set(universe.assetId, {
            szDecimals: universe.szDecimals,
            type: 'perp',
            coin: universe.name,
          });
        }
      }
    }

    for (const universe of spotUniverses) {
      if (idSet.has(universe.assetId)) {
        precisionMap.set(universe.assetId, {
          szDecimals: universe.baseSzDecimals,
          type: 'spot',
          coin: universe.name,
        });
      }
    }

    return precisionMap;
  }

  private async _formatOrdersForHyperLiquid(
    orders: IOrderParams[],
    options?: {
      allowZeroSize?: boolean;
    },
  ) {
    const precisionMap = await this._getOrderAssetPrecisionMap(
      orders.map((order) => order.a),
    );

    const formattedOrders: IOrderParams[] = orders.map((order) => {
      const precision = precisionMap.get(order.a);
      if (!precision) {
        return order;
      }

      const price = formatHlPrice(
        order.p,
        precision.szDecimals,
        precision.type,
      );
      const size =
        options?.allowZeroSize && new BigNumber(order.s).isZero()
          ? '0'
          : formatHlSize(order.s, precision.szDecimals);
      if (!price) {
        throw new OneKeyLocalError(
          appLocale.intl.formatMessage({
            id: ETranslations.perp_order_price_too_small__msg,
          }),
        );
      }
      if (!size) {
        throw new OneKeyLocalError('Order size is too small for HL lot size');
      }
      const t =
        'trigger' in order.t
          ? {
              trigger: {
                ...order.t.trigger,
                triggerPx: formatHlPrice(
                  order.t.trigger.triggerPx,
                  precision.szDecimals,
                  precision.type,
                ),
              },
            }
          : order.t;

      if ('trigger' in t && !t.trigger.triggerPx) {
        throw new OneKeyLocalError(
          'Trigger price is too small for HL tick size',
        );
      }

      return {
        ...order,
        p: price,
        s: size,
        t,
      };
    });
    return { formattedOrders, precisionMap };
  }

  // Read the background's own capacity frame after all asynchronous checks.
  // TWAP uses the same live mark for both sides of the price conversion.
  private _assertSliderCapacity(
    orders: Pick<IOrderParams, 'a' | 'b' | 's'>[],
    precision: IOrderAssetPrecision | undefined,
    owner: string | undefined,
    review: { size: string; price?: string; trigger?: boolean },
  ) {
    const active = jotaiDefaultStore.get(perpsActiveAssetAtom.atom());
    const data = jotaiDefaultStore.get(perpsActiveAssetDataAtom.atom());
    const first = orders[0];
    const markPrice = getValidPerpsPrice(data?.markPx);
    const price =
      review.price === undefined ? markPrice : getValidPerpsPrice(review.price);
    if (
      first &&
      owner &&
      jotaiDefaultStore.get(tradingModeAtom.atom()) === 'perp' &&
      precision?.type === 'perp' &&
      precision.coin &&
      active?.assetId === first.a &&
      active.coin === precision.coin &&
      data?.assetId === first.a &&
      data.coin === precision.coin &&
      data.accountAddress?.toLowerCase() === owner.toLowerCase() &&
      markPrice &&
      price
    ) {
      const size = orders.reduce(
        (total, order) => total.plus(order.s),
        new BigNumber(0),
      );
      const maxSize = computeMaxTradeSize({
        side: first.b ? 'long' : 'short',
        price,
        markPrice,
        availableToTrade: review.trigger
          ? (data.availableToTrade ?? [])
          : undefined,
        maxTradeSzs: data.maxTradeSzs,
        leverageValue: data.leverage?.value,
        szDecimals: precision.szDecimals,
      });
      if (size.gt(0) && size.eq(review.size) && size.lte(maxSize)) return;
    }
    throw new OneKeyLocalError(
      appLocale.intl.formatMessage({
        id: ETranslations.target_market_data_changed__msg,
      }),
    );
  }

  private async _getOrderMid(
    assetId: IOrderAssetId,
    coin: string | undefined,
    preferActive: boolean,
  ) {
    const activeMid = () => {
      const active = jotaiDefaultStore.get(perpsActiveAssetCtxAtom.atom());
      return active && active.assetId === assetId && active.coin === coin
        ? getValidPerpsPrice(active.ctx.midPrice)
        : undefined;
    };
    // The trading form prefers the selected instrument. Position actions
    // can target a different market and prefer its allMids quote.
    let mid = preferActive ? activeMid() : undefined;
    if (!mid && coin) {
      const reference = getValidPerpsPrice(
        await this.backgroundApi.serviceHyperliquid.getMarketOrderReferencePrice(
          coin,
        ),
      );
      // A new allMids frame may have crossed the trigger during the REST lookup.
      const liveMid =
        Date.now() - hyperLiquidCache.allMidsUpdatedAt <=
        PERPS_MARKET_ORDER_REFERENCE_PRICE_STALE_MS
          ? getValidPerpsPrice(hyperLiquidCache.allMids?.mids?.[coin])
          : undefined;
      const quote = liveMid ?? reference;
      mid = preferActive ? (activeMid() ?? quote) : (quote ?? activeMid());
    }
    if (!mid) {
      throw new OneKeyLocalError(
        appLocale.intl.formatMessage({
          id: ETranslations.wallet_price_unavailable,
        }),
      );
    }
    return mid;
  }

  // Recheck the rounded trigger(s) as a unit. Attached entry brackets have
  // their own reference price and must not be compared to the current mid.
  private async _assertTriggerDirections(
    orders: IOrderParams[],
    coin: string | undefined,
    standalone = false,
  ) {
    const assetId = orders[0]?.a;
    const mid = await this._getOrderMid(assetId, coin, standalone);
    const currentPrice = new BigNumber(mid);
    const valid = orders.every((order) => {
      if (!('trigger' in order.t) || order.a !== assetId) return false;
      const { triggerPx, tpsl } = order.t.trigger;
      const triggerPrice = new BigNumber(triggerPx);
      return (
        !triggerPrice.eq(currentPrice) &&
        inferTpsl({
          side: order.b ? 'long' : 'short',
          triggerPrice,
          currentPrice,
        }) === tpsl
      );
    });
    if (!valid) {
      throw new OneKeyLocalError(
        appLocale.intl.formatMessage({
          id: ETranslations.target_market_data_changed__msg,
        }),
      );
    }
    return mid;
  }

  private async _buildLogContext(includeDeviceType = false) {
    const activeAccount = await perpsActiveAccountAtom.get();
    const device =
      includeDeviceType && activeAccount?.accountId
        ? await this.backgroundApi.serviceAccount
            .getAccountDeviceSafe({ accountId: activeAccount.accountId })
            .catch(() => undefined)
        : undefined;
    return {
      deviceType: device?.deviceType,
      accountAddress: activeAccount?.accountAddress ?? null,
      exchangeAccountAddress: this._account,
      walletType: activeAccount?.walletType ?? 'unknown',
    };
  }

  private _getOrderOpenFirstTimeKey(context: IOrderLogContext) {
    return (
      context.accountAddress ??
      context.exchangeAccountAddress ??
      ''
    ).toLowerCase();
  }

  private async _resolveOrderOpenIsFirstTime(
    options: IOrderLogOptions,
    context: IOrderLogContext,
  ) {
    if (options.action !== 'orderOpen') {
      return undefined;
    }
    try {
      const key = this._getOrderOpenFirstTimeKey(context);
      if (!key) {
        return true;
      }
      return await this.backgroundApi.simpleDb.perp.isFirstPerpOrderOpen(key);
    } catch (error) {
      console.error(error);
      return undefined;
    }
  }

  private async _markOrderOpenSucceeded(
    options: IOrderLogOptions,
    context: IOrderLogContext,
    isFirstTime: boolean | undefined,
  ) {
    if (options.action !== 'orderOpen' || !isFirstTime) {
      return;
    }
    const key = this._getOrderOpenFirstTimeKey(context);
    if (!key) {
      return;
    }
    try {
      await this.backgroundApi.simpleDb.perp.markPerpOrderOpen(key);
    } catch (error) {
      console.error(error);
    }
  }

  private _composeOrderLogExtra(options: IOrderLogOptions) {
    const extra: Record<string, unknown> = {
      ...options.extra,
    };
    if (typeof options.originalParams !== 'undefined') {
      extra.originalParams = options.originalParams;
    }
    return Object.keys(extra).length > 0 ? extra : undefined;
  }

  @backgroundMethod()
  async setup(params: {
    userAddress: IHex | undefined;
    userAccountId?: string;
    agentCredential?: IHyperLiquidAgentCredentialInfo;
    checkSeq?: number;
    assertBeforeSign?: (signerAddress: string) => void;
    verifyAgentApproval?: (name: string) => Promise<void>;
  }): Promise<void> {
    try {
      const { hyperliquidBuilderAddress, hyperliquidMaxBuilderFee } =
        await this.backgroundApi.simpleDb.perp.getPerpData();
      if (!params.userAddress) {
        throw new OneKeyLocalError(
          'ServiceHyperliquidExchange.setup Error: User address is required',
        );
      }

      const { userAccountId, userAddress, agentCredential, checkSeq } = params;
      if (
        agentCredential &&
        agentCredential.userAddress.toLowerCase() !== userAddress.toLowerCase()
      ) {
        throw new OneKeyLocalError(
          appLocale.intl.formatMessage({
            id: ETranslations.perp_agent_signer_mismatch__msg,
          }),
        );
      }
      const isCurrent = () =>
        checkSeq === undefined ||
        this.backgroundApi.serviceHyperliquid.isAccountStatusCheckCurrent(
          checkSeq,
        );
      if (!isCurrent()) return;
      const builderFeeInfo =
        hyperliquidBuilderAddress &&
        isNumber(hyperliquidMaxBuilderFee) &&
        !Number.isNaN(hyperliquidMaxBuilderFee)
          ? {
              b: hyperliquidBuilderAddress.toLowerCase() as IHex,
              f: hyperliquidMaxBuilderFee,
            }
          : undefined;

      // Keep in-flight signatures valid across a passive refresh. A different
      // wallet record, signing mode or agent must still replace the client.
      if (
        !params.assertBeforeSign &&
        !params.verifyAgentApproval &&
        this._exchangeClient &&
        this._userAccountId === userAccountId &&
        this._userAddress?.toLowerCase() === userAddress.toLowerCase() &&
        this._agentName === agentCredential?.agentName &&
        this._account?.toLowerCase() ===
          (agentCredential?.agentAddress ?? userAddress).toLowerCase()
      ) {
        this._builderFeeInfo = builderFeeInfo;
        return;
      }

      let wallet: WalletHyperliquidProxy | WalletHyperliquidOnekey;
      let account: string;
      const assertCurrentSigner = (address: string) => {
        if (this._wallet !== wallet) {
          throw new OneKeyLocalError(
            appLocale.intl.formatMessage({
              id: ETranslations.active_trading_account_changed__msg,
            }),
          );
        }
        if (userAccountId) {
          this.assertCurrentAccount(userAccountId, userAddress);
        } else {
          this._assertSelectedAccountAddress(userAddress);
        }
        params.assertBeforeSign?.(address);
      };

      if (userAccountId && !agentCredential) {
        wallet =
          await this.backgroundApi.serviceHyperliquidWallet.getOnekeyWallet({
            userAccountId,
            expectedUserAddress: userAddress,
            assertBeforeSign: assertCurrentSigner,
            verifyAgentApproval: params.verifyAgentApproval,
          });
        account = userAddress;
      } else {
        const proxyWallet =
          await this.backgroundApi.serviceHyperliquidWallet.getProxyWallet({
            agentCredential,
            assertBeforeSign: assertCurrentSigner,
          });
        wallet = proxyWallet.wallet;
        account = proxyWallet.address;
      }

      // A newer account check can finish while either wallet is being prepared.
      if (!isCurrent()) return;

      this._builderFeeInfo = builderFeeInfo;
      this._exchangeClient = this._createLoggedExchangeClient(
        new ExchangeClient({
          transport: new HttpTransport(),
          wallet,
          signatureChainId: PERPS_EVM_CHAIN_ID_HEX,
        }),
      );

      this._account = account;
      this._userAddress = userAddress;
      this._userAccountId = userAccountId;
      this._agentName = agentCredential?.agentName;
      this._wallet = wallet;
    } catch (error) {
      throw new OneKeyLocalError(
        `Failed to setup exchange client: ${String(error)}`,
      );
    }
  }

  private async getExchangeClientForTrading(
    options: IOrderAccountGuardOptions & {
      expectedClient?: ExchangeClient | null;
    } = {},
  ): Promise<ExchangeClient> {
    const status = await perpsActiveAccountStatusAtom.get();
    if (!status?.canTrade) {
      throw new OneKeyLocalError(
        appLocale.intl.formatMessage({ id: ETranslations.perp_error_enable }),
      );
    }

    // A switch during order preparation can replace both the client and its ready status.
    const client = this.exchangeClient;
    this._assertExchangeUserAddress(options.expectedAccountAddress);
    this._assertExchangeUserAddress(status.accountAddress ?? undefined);
    const mainSigner =
      this._account?.toLowerCase() === this._userAddress?.toLowerCase();
    if (options.expectedClient !== undefined) {
      this.assertOrderClientUnchanged(options.expectedClient);
    }
    // A different extension page can finish a switch before the confirming
    // page receives the new account or mode.
    const { expectedSigner, expectedAccountAddress } = options;
    if (expectedSigner && expectedAccountAddress) {
      this.assertCurrentAccount(
        expectedSigner.accountId,
        expectedAccountAddress,
      );
    }
    if (
      mainSigner !== (status.details?.signingMode === 'main') ||
      (expectedSigner &&
        (expectedSigner.accountId !== this._userAccountId ||
          expectedSigner.mode !== status.details?.signingMode))
    ) {
      throw new OneKeyLocalError(
        appLocale.intl.formatMessage({
          id: ETranslations.active_trading_account_changed__msg,
        }),
      );
    }
    return client;
  }

  private async _resolveExpectedAccountAddress(
    options: IOrderAccountGuardOptions,
  ): Promise<string | undefined> {
    if (options.expectedAccountAddress) {
      return options.expectedAccountAddress;
    }
    const activeAccount = await perpsActiveAccountAtom.get();
    return activeAccount?.accountAddress || undefined;
  }

  private _assertExchangeUserAddress(expectedAccountAddress?: string) {
    if (!expectedAccountAddress) {
      return;
    }
    if (
      this._userAddress?.toLowerCase() !== expectedAccountAddress.toLowerCase()
    ) {
      throw new OneKeyLocalError(
        appLocale.intl.formatMessage({
          id: ETranslations.active_trading_account_changed__msg,
        }),
      );
    }
  }

  private _assertSelectedAccountAddress(owner?: string) {
    if (!owner) return;
    const account = jotaiDefaultStore.get(perpsActiveAccountAtom.atom());
    if (account.accountAddress?.toLowerCase() !== owner.toLowerCase()) {
      throw new OneKeyLocalError(
        appLocale.intl.formatMessage({
          id: ETranslations.active_trading_account_changed__msg,
        }),
      );
    }
  }

  private async _getSubmissionLeverage(
    user: IHex,
    { coin, addToPosition }: NonNullable<IOrderOpenParams['reviewedMarket']>,
    isBuy: boolean,
  ) {
    if (addToPosition) {
      // One venue snapshot binds the position direction and its leverage.
      const state = await hyperLiquidApiClients.infoClient.clearinghouseState({
        user,
        dex: parseDexCoin(coin).dexLabel,
      });
      const position = state.assetPositions.find(
        (item) => item.position.coin === coin,
      )?.position;
      const size = new BigNumber(position?.szi ?? '0');
      if (!position || !size.isFinite() || !(isBuy ? size.gt(0) : size.lt(0))) {
        throw new OneKeyLocalError(
          appLocale.intl.formatMessage({
            id: ETranslations.position_or_account_changed__msg,
          }),
        );
      }
      return position.leverage;
    }
    const data =
      await this.backgroundApi.serviceHyperliquid.getActiveAssetDataByCoin({
        coin,
        user,
      });
    return data?.user?.toLowerCase() === user.toLowerCase() &&
      data.coin === coin
      ? data.leverage
      : undefined;
  }

  private async _assertReviewedMarket(
    order: IOrderParams | undefined,
    owner: string | undefined,
    reviewed: IOrderOpenParams['reviewedMarket'],
  ) {
    const { accountAddress } = jotaiDefaultStore.get(
      perpsActiveAccountAtom.atom(),
    );
    if (
      order &&
      reviewed &&
      accountAddress &&
      owner?.toLowerCase() === accountAddress.toLowerCase()
    ) {
      const meta = await this.backgroundApi.serviceHyperliquid.getSymbolMeta({
        coin: reviewed.coin,
      });
      if (meta && !meta.isSpot && meta.assetId === order.a) {
        const leverage = await this._getSubmissionLeverage(
          accountAddress,
          reviewed,
          order.b,
        );
        if (
          leverage?.type === reviewed.leverage.type &&
          leverage.value === reviewed.leverage.value
        ) {
          return;
        }
      }
    }
    throw new OneKeyLocalError(
      appLocale.intl.formatMessage({
        id: ETranslations.target_market_data_changed__msg,
      }),
    );
  }

  @backgroundMethod()
  async setReferrerCode(
    params: ISetReferrerRequest,
    options: IOrderAccountGuardOptions & {
      expectedAgentAddress?: string;
    } = {},
  ) {
    await this.checkAccountCanTrade();
    const client = this.exchangeClient;
    if (
      options.expectedAccountAddress &&
      this._userAddress?.toLowerCase() !==
        options.expectedAccountAddress.toLowerCase()
    ) {
      throw createStaleReferrerBindingError();
    }
    if (
      options.expectedAgentAddress &&
      this._account?.toLowerCase() !==
        options.expectedAgentAddress.toLowerCase()
    ) {
      throw createStaleReferrerBindingError();
    }
    const targetUserAddress = this._userAddress;
    const context = await this._buildLogContext();
    const startedAt = Date.now();
    try {
      const response = await convertHyperLiquidResponse(() =>
        client.setReferrer(params),
      );
      defaultLogger.perp.hyperliquid.setReferrer({
        ...context,
        request: params,
        response,
        ...buildHyperLiquidLogResult({ startedAt }),
      });
      const resolvedUserAddress = targetUserAddress || context.accountAddress;
      if (resolvedUserAddress) {
        await this.backgroundApi.serviceHyperliquidReferral.invalidateBannerCache(
          { userAddress: resolvedUserAddress },
        );
      }
      return response;
    } catch (error) {
      if (!isReferrerAlreadySetError(error)) {
        defaultLogger.perp.hyperliquid.setReferrer({
          ...context,
          request: params,
          response: extractHyperLiquidErrorResponse<
            IApiRequestResult | IApiErrorResponse
          >(error),
          error: serializeHyperLiquidError(error),
          ...buildHyperLiquidLogResult({ startedAt, error }),
        });
      }
      throw error;
    }
  }

  @backgroundMethod()
  async updateLeverage(
    params: ILeverageUpdateRequest,
    options: IOrderAccountGuardOptions = {},
  ): Promise<void> {
    let notApplied = true;
    try {
      const expectedAccountAddress =
        await this._resolveExpectedAccountAddress(options);
      await this.checkAccountCanTrade();

      const client = await this.getExchangeClientForTrading({
        expectedAccountAddress,
      });
      const context = await this._buildLogContext();
      const startedAt = Date.now();
      try {
        await convertHyperLiquidResponse(() => {
          this._assertExchangeUserAddress(expectedAccountAddress);
          this._assertSelectedAccountAddress(expectedAccountAddress);
          notApplied = false;
          return client.updateLeverage(params).catch((error: unknown) => {
            // Classify before convertHyperLiquidResponse unwraps signing errors.
            const sdkError = error as IApiErrorResponse | undefined;
            notApplied =
              sdkError?.name === 'ValidationError' ||
              sdkError?.name === 'AbstractWalletError' ||
              (sdkError?.name === 'ApiRequestError' &&
                isHyperLiquidErrorResult(sdkError.response));
            throw error;
          });
        });
        defaultLogger.perp.hyperliquid.updateLeverage({
          ...context,
          tradingUiMode: options.tradingUiMode ?? 'pro',
          request: params,
          response: { success: true },
          ...buildHyperLiquidLogResult({ startedAt }),
        });
      } catch (error) {
        defaultLogger.perp.hyperliquid.updateLeverage({
          ...context,
          tradingUiMode: options.tradingUiMode ?? 'pro',
          request: params,
          response: extractHyperLiquidErrorResponse<IApiErrorResponse>(error),
          error: serializeHyperLiquidError(error),
          ...buildHyperLiquidLogResult({ startedAt, error }),
        });
        throw error;
      }
    } catch (error) {
      if (notApplied) markLeverageUpdateNotApplied(error);
      throw error;
    }
  }

  @backgroundMethod()
  async updateIsolatedMargin(
    params: IUpdateIsolatedMarginRequest,
    options: IOrderAccountGuardOptions = {},
  ): Promise<void> {
    const expectedAccountAddress =
      await this._resolveExpectedAccountAddress(options);
    await this.checkAccountCanTrade();

    const client = await this.getExchangeClientForTrading({
      expectedAccountAddress,
    });
    const context = await this._buildLogContext();
    const startedAt = Date.now();
    try {
      const response = await convertHyperLiquidResponse(() => {
        this._assertExchangeUserAddress(expectedAccountAddress);
        this._assertSelectedAccountAddress(expectedAccountAddress);
        return client.updateIsolatedMargin(params);
      });
      defaultLogger.perp.hyperliquid.updateIsolatedMargin({
        ...context,
        tradingUiMode: options.tradingUiMode ?? 'pro',
        request: params,
        response,
        ...buildHyperLiquidLogResult({ startedAt }),
      });
    } catch (error) {
      defaultLogger.perp.hyperliquid.updateIsolatedMargin({
        ...context,
        tradingUiMode: options.tradingUiMode ?? 'pro',
        request: params,
        response: extractHyperLiquidErrorResponse<IApiErrorResponse>(error),
        error: serializeHyperLiquidError(error),
        ...buildHyperLiquidLogResult({ startedAt, error }),
      });
      throw error;
    }
  }

  private _assertAccountStatusSigner(
    activeAddress: string | null | undefined,
    options?: IAccountStatusSigningOptions,
  ) {
    const owner = (
      options?.expectedAccountAddress ?? this._userAddress
    )?.toLowerCase();
    if (
      !owner ||
      activeAddress?.toLowerCase() !== owner ||
      this._account?.toLowerCase() !== owner ||
      (options &&
        !this.backgroundApi.serviceHyperliquid.isAccountStatusCheckCurrent(
          options.checkSeq,
        ))
    ) {
      throw new OneKeyLocalError(
        appLocale.intl.formatMessage({
          id: ETranslations.active_trading_account_changed__msg,
        }),
      );
    }
    this._assertExchangeUserAddress(owner);
  }

  @backgroundMethod()
  async approveBuilderFee(
    params: IBuilderFeeRequest,
    options?: IAccountStatusSigningOptions,
  ) {
    await this.checkAccountCanTrade();
    const context = await this._buildLogContext();
    const selectedAccount = await perpsActiveAccountAtom.get();
    this._assertAccountStatusSigner(selectedAccount.accountAddress, options);
    const client = this.exchangeClient;
    const startedAt = Date.now();
    try {
      const response = await client.approveBuilderFee(params);
      defaultLogger.perp.hyperliquid.approveBuilderFee({
        ...context,
        request: params,
        response,
        ...buildHyperLiquidLogResult({ startedAt }),
      });
      return response;
    } catch (error) {
      defaultLogger.perp.hyperliquid.approveBuilderFee({
        ...context,
        request: params,
        response: extractHyperLiquidErrorResponse<
          IApiRequestResult | IApiErrorResponse
        >(error),
        error: serializeHyperLiquidError(error),
        ...buildHyperLiquidLogResult({ startedAt, error }),
      });
      // Preserve the external signer's localized failure inside the SDK wrapper.
      const walletError = error as
        | { name?: string; cause?: unknown }
        | undefined;
      if (
        selectedAccount.accountId &&
        accountUtils.isExternalAccount({
          accountId: selectedAccount.accountId,
        }) &&
        walletError?.name === 'AbstractWalletError' &&
        (walletError.cause instanceof Error ||
          isPlainWalletError(walletError.cause))
      ) {
        throw walletError.cause;
      }
      const errStr = String(error);
      // Abstract Wallet Error
      if (errStr.includes('Failed to sign typed data')) {
        throw new OneKeyLocalError({
          message: appLocale.intl.formatMessage({
            id: ETranslations.perps_connection_error,
          }),
        });
      }
      // Hyperliquid Error
      else if (errStr.includes('Too many builders approved')) {
        throw new OneKeyLocalError({
          message: appLocale.intl.formatMessage({
            id: ETranslations.perps_builder_max_error,
          }),
        });
      }
      throw new OneKeyLocalError({
        message: appLocale.intl.formatMessage({
          id: ETranslations.global_unknown_error,
        }),
      });
    }
  }

  @backgroundMethod()
  async setSpotDustingOptOut(
    params: ISpotDustingOptOutRequest,
  ): Promise<ISuccessResponse> {
    await this.checkAccountCanTrade();

    const client = await this.getExchangeClientForTrading();
    const context = await this._buildLogContext();
    const startedAt = Date.now();
    try {
      const response = await convertHyperLiquidResponse(() =>
        client.spotUser({ toggleSpotDusting: params }),
      );
      defaultLogger.perp.hyperliquid.setSpotDustingOptOut({
        ...context,
        request: params,
        response,
        ...buildHyperLiquidLogResult({ startedAt }),
      });
      await this.backgroundApi.serviceHyperliquid.updateSpotDustingOptOutStatus(
        {
          accountAddress: context.accountAddress,
          optOut: params.optOut,
          source: 'local',
        },
      );
      return response;
    } catch (error) {
      defaultLogger.perp.hyperliquid.setSpotDustingOptOut({
        ...context,
        request: params,
        response: extractHyperLiquidErrorResponse<
          ISuccessResponse | IApiErrorResponse
        >(error),
        error: serializeHyperLiquidError(error),
        ...buildHyperLiquidLogResult({ startedAt, error }),
      });
      throw error;
    }
  }

  private _takeAgentSignature(
    wallet: WalletHyperliquidOnekey | WalletHyperliquidProxy | null,
  ): {
    action: {
      type: string;
      signatureChainId: string;
      hyperliquidChain: string;
      agentAddress: string;
      agentName: string;
      nonce: number;
    };
    signature: IHyperLiquidSignatureRSV;
    nonce: number;
    signerAddress: string;
  } | null {
    const signedData =
      wallet && 'getTempSignatureAndClear' in wallet
        ? wallet.getTempSignatureAndClear()
        : undefined;
    if (
      !signedData?.value ||
      typeof signedData.signatureHex !== 'string' ||
      !signedData.signerAddress
    ) {
      return null;
    }

    const { value, signatureHex, signerAddress } = signedData;

    // These fields are NOT part of the signed EIP-712 message in SDK > 0.24.x,
    // so reading them from `value` is unreliable. Use stable constants instead.
    const actionType = 'approveAgent';
    const signatureChainId = PERPS_EVM_CHAIN_ID_HEX;
    // Only extract approveAgent signatures
    return {
      action: {
        type: actionType,
        signatureChainId,
        hyperliquidChain: value.hyperliquidChain as string,
        agentAddress: value.agentAddress as string,
        agentName: value.agentName as string,
        nonce: value.nonce as number,
      },
      signature: parseSignatureToRSV(signatureHex),
      nonce: value.nonce as number,
      signerAddress,
    };
  }

  @backgroundMethod()
  async extractAgentSignature() {
    return this._takeAgentSignature(this._wallet);
  }

  @backgroundMethod()
  async approveAgent(
    params: IAgentApprovalRequest,
    options?: IAccountStatusSigningOptions,
  ) {
    await this.checkAccountCanTrade();
    const requestPayload = {
      agentAddress: params.agent,
      agentName: params.agentName || null,
    };
    const context = await this._buildLogContext();
    const selectedAccount = await perpsActiveAccountAtom.get();
    this._assertAccountStatusSigner(selectedAccount.accountAddress, options);
    const client = this.exchangeClient;
    const wallet = this._wallet;
    const startedAt = Date.now();
    try {
      const response = await convertHyperLiquidResponse(() =>
        client.approveAgent(requestPayload),
      );
      defaultLogger.perp.hyperliquid.approveAgent({
        ...context,
        request: params,
        response,
        extra: {
          requestPayload,
          operation: params.authorize ? 'authorize' : 'revoke',
        },
        ...buildHyperLiquidLogResult({ startedAt }),
      });

      // Extract signature and report to backend after successful approval
      if (
        !DISABLE_PERPS_WALLET_BIND &&
        params.authorize &&
        response.status === 'ok' &&
        response.response.type === 'default'
      ) {
        try {
          const signatureInfo = this._takeAgentSignature(wallet);
          if (
            signatureInfo?.action.agentAddress?.toLowerCase() ===
              params.agent.toLowerCase() &&
            signatureInfo.signerAddress.toLowerCase() ===
              selectedAccount.accountAddress?.toLowerCase()
          ) {
            void this.backgroundApi.serviceHyperliquid.reportAgentApprovalToBackend(
              {
                ...signatureInfo,
                accountId: selectedAccount.accountId ?? undefined,
              },
            );
            void this.backgroundApi.serviceHyperliquid.notifyHyperliquidAccountBind(
              {
                accountId: selectedAccount.accountId ?? undefined,
                signerAddress: signatureInfo.signerAddress,
                action: signatureInfo.action,
                nonce: signatureInfo.nonce,
                signature: signatureInfo.signature,
              },
            );
          }
        } catch (error) {
          console.error('Failed to extract agent signature:', error);
        }
      }

      return response;
    } catch (error) {
      defaultLogger.perp.hyperliquid.approveAgent({
        ...context,
        request: params,
        response: extractHyperLiquidErrorResponse<
          IApiRequestResult | IApiErrorResponse
        >(error),
        error: serializeHyperLiquidError(error),
        extra: {
          requestPayload,
          operation: params.authorize ? 'authorize' : 'revoke',
        },
        ...buildHyperLiquidLogResult({ startedAt, error }),
      });
      throw error;
    }
  }

  @backgroundMethod()
  async removeAgent(
    params: Pick<IAgentApprovalRequest, 'agentName'>,
    options?: IAccountStatusSigningOptions,
  ) {
    await this.checkAccountCanTrade();
    const request: IAgentApprovalRequest = {
      agent: PERPS_EMPTY_ADDRESS,
      agentName: params.agentName,
      authorize: true,
    };
    const requestPayload = {
      agentAddress: PERPS_EMPTY_ADDRESS,
      agentName: params.agentName || null,
    };
    const context = await this._buildLogContext();
    const selectedAccount = await perpsActiveAccountAtom.get();
    this._assertAccountStatusSigner(selectedAccount.accountAddress, options);
    const client = this.exchangeClient;
    const startedAt = Date.now();
    try {
      const response = await convertHyperLiquidResponse(() =>
        client.approveAgent(requestPayload),
      );
      defaultLogger.perp.hyperliquid.removeAgent({
        ...context,
        request,
        response,
        extra: {
          requestPayload,
          operation: 'remove',
        },
        ...buildHyperLiquidLogResult({ startedAt }),
      });
      return response;
    } catch (error) {
      defaultLogger.perp.hyperliquid.removeAgent({
        ...context,
        request,
        response: extractHyperLiquidErrorResponse<
          IApiRequestResult | IApiErrorResponse
        >(error),
        error: serializeHyperLiquidError(error),
        extra: {
          requestPayload,
          operation: 'remove',
        },
        ...buildHyperLiquidLogResult({ startedAt, error }),
      });
      throw error;
    }
  }

  @backgroundMethod()
  async getAccount(): Promise<string | null> {
    return this._account;
  }

  @backgroundMethod()
  async placeOrderRaw(
    {
      orders,
      grouping,
    }: {
      orders: IOrderParams[];
      grouping: IOrderRequest['grouping'];
    },
    options: IPlaceOrderRawOptions = {},
  ): Promise<IOrderResponse> {
    const expectedClient = this._exchangeClient;
    const expectedAccountAddress =
      await this._resolveExpectedAccountAddress(options);
    await this.checkAccountCanTrade();

    const { formattedOrders, precisionMap } =
      await this._formatOrdersForHyperLiquid(orders, {
        allowZeroSize: grouping === 'positionTpsl',
      });
    const context = await this._buildLogContext(
      options.action !== undefined &&
        [
          'orderOpen',
          'orderTrigger',
          'multiOrder',
          'ordersClose',
          'setPositionTpsl',
        ].includes(options.action),
    );
    const client = await this.getExchangeClientForTrading({
      expectedAccountAddress,
      expectedSigner: options.expectedSigner,
      expectedClient,
    });
    const requestPayload: IHyperLiquidOrderRequestPayload = {
      orders: formattedOrders,
      grouping,
      builder: this._builderFeeInfo ?? null,
    };
    const extra = this._composeOrderLogExtra(options);
    const isFirstTime = await this._resolveOrderOpenIsFirstTime(
      options,
      context,
    );
    const firstTimePayload =
      typeof isFirstTime === 'boolean' ? { isFirstTime } : {};
    if (options.action === 'orderOpen' && options.tradingUiMode === 'simple') {
      await this._assertReviewedMarket(
        orders[0],
        options.expectedAccountAddress,
        options.reviewedMarket,
      );
    }
    const { sliderReview, spotLimitSize } = options;
    let liveMid: string | undefined;
    if (grouping === 'positionTpsl' || options.action === 'orderTrigger') {
      liveMid = await this._assertTriggerDirections(
        formattedOrders,
        precisionMap.get(formattedOrders[0].a)?.coin,
        options.action === 'orderTrigger',
      );
      this.assertOrderClientUnchanged(client);
    } else if (
      sliderReview &&
      'market' in sliderReview &&
      sliderReview.market
    ) {
      const { a } = formattedOrders[0];
      liveMid = await this._getOrderMid(a, precisionMap.get(a)?.coin, true);
    }
    const startedAt = Date.now();
    this._assertExchangeUserAddress(expectedAccountAddress);
    this._assertSelectedAccountAddress(options.expectedAccountAddress);
    if (spotLimitSize !== undefined) {
      this.assertOrderClientUnchanged(client);
      this._assertSpotLimitBalance(
        formattedOrders[0],
        spotLimitSize,
        options.expectedAccountAddress,
      );
    }
    if (sliderReview) {
      this.assertOrderClientUnchanged(client);
      const { t, p } = formattedOrders[0];
      // Sum all scale legs, but never count attached reduce-only TP/SL orders.
      this._assertSliderCapacity(
        options.action === 'multiOrder'
          ? formattedOrders
          : formattedOrders.slice(0, 1),
        precisionMap.get(formattedOrders[0].a),
        options.expectedAccountAddress,
        // Use the live mid only for capacity, leaving the wire price intact.
        'trigger' in sliderReview
          ? {
              ...sliderReview,
              price: 'trigger' in t && t.trigger.isMarket ? liveMid : String(p),
            }
          : { ...sliderReview, price: liveMid ?? sliderReview.price },
      );
    }
    try {
      const response = await convertHyperLiquidResponse(() =>
        client.order({
          orders: formattedOrders,
          grouping,
          builder: this._builderFeeInfo,
        }),
      );
      dispatchHyperLiquidOrderLog({
        scene: defaultLogger.perp.hyperliquid,
        action: options.action,
        payload: {
          ...context,
          ...firstTimePayload,
          tradingUiMode: options.tradingUiMode,
          request: requestPayload,
          response,
          extra,
          ...buildHyperLiquidLogResult({ startedAt }),
        },
      });
      // Record PERPS task completion for rookie guide
      void this.backgroundApi.serviceRookieGuide.recordTaskCompleted(
        ERookieTaskType.PERPS,
      );
      await this._markOrderOpenSucceeded(options, context, isFirstTime);
      return response;
    } catch (error) {
      dispatchHyperLiquidOrderLog({
        scene: defaultLogger.perp.hyperliquid,
        action: options.action,
        payload: {
          ...context,
          ...firstTimePayload,
          tradingUiMode: options.tradingUiMode,
          request: requestPayload,
          response: extractHyperLiquidErrorResponse<
            IOrderResponse | IApiErrorResponse
          >(error),
          error: serializeHyperLiquidError(error),
          extra,
          ...buildHyperLiquidLogResult({ startedAt, error }),
        },
      });
      this.backgroundApi.serviceHyperliquid.fetchExtraAgentsWithCache.clear();
      this.backgroundApi.serviceHyperliquid.getUserApprovedMaxBuilderFeeWithCache.clear();
      throw error;
    }
  }

  @backgroundMethod()
  async isSetup(): Promise<boolean> {
    return this._account !== null && this._exchangeClient !== null;
  }

  async dispose(): Promise<void> {
    this._withdrawReserveCache.clear();
    this._account = null;
    this._userAddress = null;
    this._userAccountId = undefined;
    this._agentName = undefined;
    this._exchangeClient = null;
    this._builderFeeInfo = undefined;
    this._wallet = null;
  }

  async checkAccountCanTrade() {
    const selectedAccount = await perpsActiveAccountAtom.get();
    if (selectedAccount.accountAddress && selectedAccount.accountId) {
      if (
        accountUtils.isWatchingAccount({ accountId: selectedAccount.accountId })
      ) {
        throw new WatchedAccountTradeError();
      }
    }
  }

  private assertOrderClientUnchanged(client: ExchangeClient | null) {
    if (this._exchangeClient !== client) {
      throw new OneKeyLocalError(
        appLocale.intl.formatMessage({
          id: ETranslations.active_trading_account_changed__msg,
        }),
      );
    }
  }

  @backgroundMethod()
  async placeOrder(params: IPlaceOrderParams): Promise<IOrderResponse> {
    const client = this._exchangeClient;
    await this.checkAccountCanTrade();
    this.assertOrderClientUnchanged(client);
    try {
      const price = params.limitPx || '0';

      if (
        'market' in params.orderType &&
        (!params.limitPx || params.limitPx === '0')
      ) {
        throw new OneKeyLocalError(
          'Market orders require current market price - not implemented yet',
        );
      }

      const orderParams: IOrderParams = {
        a: params.assetId,
        b: params.isBuy,
        p: price,
        s: params.sz,
        r: params.reduceOnly || false,
        t:
          'limit' in params.orderType
            ? {
                limit: {
                  tif: normalizeUserLimitTif(params.orderType.limit.tif),
                },
              }
            : {
                limit: { tif: MARKET_ORDER_TIF },
              },
      };

      const response = await this.placeOrderRaw(
        {
          orders: [orderParams],
          grouping: 'na',
        },
        {
          action: 'placeOrder',
          originalParams: params,
          extra: {
            reduceOnly: Boolean(params.reduceOnly),
          },
        },
      );
      return response;
    } catch (error) {
      throwOrderError(error, 'Failed to place order');
    }
  }

  @backgroundMethod()
  async placeScaleOrder({
    expectedAccountAddress,
    expectedSigner,
    fromPerpSlider,
    ...params
  }: IPlaceScaleOrderParams & IPerpOrderOptions): Promise<IOrderResponse> {
    const client = this._exchangeClient;
    await this.checkAccountCanTrade();
    this.assertOrderClientUnchanged(client);
    if (!this._account) {
      throw new OneKeyLocalError(
        'Exchange client not setup. Call setup() first.',
      );
    }

    const szDecimals = params.szDecimals ?? 2;
    const side = params.isBuy ? 'long' : 'short';
    const assetType =
      params.assetType ??
      (params.assetId >= SPOT_ASSET_ID_OFFSET ? 'spot' : 'perp');
    const tif =
      assetType === 'spot' ? 'Gtc' : normalizeUserLimitTif(params.tif);
    if (assetType === 'spot' && params.assetId < SPOT_ASSET_ID_OFFSET) {
      throw new OneKeyLocalError(
        `placeScaleOrder: invalid spot assetId ${params.assetId}, must be >= ${SPOT_ASSET_ID_OFFSET}`,
      );
    }
    const reduceOnly =
      assetType === 'spot' ? false : Boolean(params.reduceOnly);
    const legs = buildScaleOrderLegs({
      totalSize: params.size,
      lowerPrice: params.lowerPrice,
      upperPrice: params.upperPrice,
      orderCount: params.orderCount,
      szDecimals,
      side,
      sizeSkew: params.sizeSkew,
      assetType,
    });
    assertValidScaleOrderLegs({ legs });

    const orders: IOrderParams[] = legs.map((leg) => ({
      a: params.assetId,
      b: params.isBuy,
      p: leg.price,
      s: leg.size,
      r: reduceOnly,
      t: { limit: { tif } },
    }));

    try {
      return await this.placeOrderRaw(
        {
          orders,
          grouping: 'na',
        },
        {
          action: 'multiOrder',
          expectedAccountAddress,
          expectedSigner,
          sliderReview:
            fromPerpSlider && !reduceOnly && assetType === 'perp'
              ? {
                  size: params.size,
                  price: getScaleOrderReferencePrice(params).toFixed(),
                }
              : undefined,
          originalParams: params,
          extra: {
            orderCount: orders.length,
            reduceOnly,
            tif,
            sizeSkew: params.sizeSkew,
            assetType,
          },
        },
      );
    } catch (error) {
      if (fromPerpSlider && error instanceof OneKeyLocalError) throw error;
      throwOrderError(error, 'Failed to place scale order');
    }
  }

  private _calculateSpotSlippagePrice(params: {
    markPrice: string;
    isBuy: boolean;
    slippage: number;
    szDecimals: number;
  }): string {
    const price = new BigNumber(params.markPrice);
    const slippageMultiplier = params.isBuy
      ? new BigNumber(1).plus(params.slippage)
      : new BigNumber(1).minus(params.slippage);
    const adjustedPrice = price.multipliedBy(slippageMultiplier);
    return formatSpotPriceToValid(adjustedPrice.toFixed(), params.szDecimals);
  }

  private _assertSpotLimitBalance(
    order: IOrderParams,
    reviewedSize: string,
    owner: string | undefined,
  ) {
    const active = jotaiDefaultStore.get(spotActiveAssetAtom.atom());
    const snapshot = jotaiDefaultStore.get(perpsSpotBalancesAtom.atom());
    const live = jotaiDefaultStore.get(spotBalancesAtom.atom());
    const coin = order.b
      ? active.universe?.quoteName
      : active.universe?.baseName;
    const size = new BigNumber(order.s);
    const spend = order.b ? size.times(order.p) : size;
    if (
      owner &&
      snapshot?.accountAddress?.toLowerCase() === owner.toLowerCase() &&
      !snapshot.isDisplayCache &&
      live.isLoaded &&
      jotaiDefaultStore.get(tradingModeAtom.atom()) === 'spot' &&
      active.assetId === order.a &&
      coin &&
      size.eq(reviewedSize) &&
      spend.isFinite() &&
      spend.gt(0) &&
      // The live feed and the account-scoped snapshot publish in sequence.
      [live.balances, snapshot.balances].every((balances) => {
        const balance = balances.find((item) => item.coin === coin);
        return (
          balance && spend.lte(new BigNumber(balance.total).minus(balance.hold))
        );
      })
    )
      return;
    throw new OneKeyLocalError(
      appLocale.intl.formatMessage({
        id: ETranslations.target_market_data_changed__msg,
      }),
    );
  }

  @backgroundMethod()
  async placeSpotOrder({
    expectedAccountAddress,
    expectedSigner,
    fromSpotSlider,
    ...params
  }: ISpotOrderParams &
    IOrderAccountGuardOptions & {
      fromSpotSlider?: boolean;
    }): Promise<IOrderResponse> {
    const client = this._exchangeClient;
    await this.checkAccountCanTrade();
    this.assertOrderClientUnchanged(client);
    if (
      typeof params.assetId !== 'number' ||
      params.assetId < SPOT_ASSET_ID_OFFSET
    ) {
      throw new OneKeyLocalError(
        `placeSpotOrder: invalid spot assetId ${params.assetId}, must be >= ${SPOT_ASSET_ID_OFFSET}`,
      );
    }
    try {
      const isMarket = params.orderType === 'market';

      const price = isMarket
        ? this._calculateSpotSlippagePrice({
            markPrice: params.limitPx,
            isBuy: params.isBuy,
            slippage: params.slippage || this.slippage,
            szDecimals: params.szDecimals || 0,
          })
        : params.limitPx;

      const orderParams: IOrderParams = {
        a: params.assetId,
        b: params.isBuy,
        p: price,
        s: params.sz,
        r: false,
        t: isMarket
          ? { limit: { tif: params.tif || MARKET_ORDER_TIF } }
          : { limit: { tif: params.tif || 'Gtc' } },
      };

      const response = await this.placeOrderRaw(
        {
          orders: [orderParams],
          grouping: 'na',
        },
        {
          action: 'placeSpotOrder',
          spotLimitSize: fromSpotSlider && !isMarket ? params.sz : undefined,
          expectedAccountAddress,
          expectedSigner,
          originalParams: params,
          extra: {
            isMarket,
            isSpot: true,
          },
        },
      );
      return response;
    } catch (error) {
      if (error instanceof OneKeyLocalError) throw error;
      throwOrderError(error, 'Failed to place spot order');
    }
  }

  @backgroundMethod()
  async orderOpen(
    {
      expectedAccountAddress,
      expectedSigner,
      fromPerpSlider,
      ...params
    }: IOrderOpenParams & IPerpOrderOptions,
    options: IOrderAccountGuardOptions = {},
  ): Promise<IOrderResponse> {
    const client = this._exchangeClient;
    await this.checkAccountCanTrade();
    this.assertOrderClientUnchanged(client);
    try {
      const isMarket = params.type === 'market';

      const price = isMarket
        ? this._calculateSlippagePrice({
            markPrice: params.price,
            isBuy: params.isBuy,
            slippage: params.slippage || this.slippage,
          })
        : params.price;

      const orders: IOrderParams[] = [];

      const mainOrder: IOrderParams = {
        a: params.assetId,
        b: params.isBuy,
        p: price,
        s: params.size,
        r: params.reduceOnly ?? false,
        t: isMarket
          ? {
              limit: {
                tif: MARKET_ORDER_TIF,
              },
            }
          : { limit: { tif: normalizeUserLimitTif(params.tif) } },
      };
      orders.push(mainOrder);

      if (params.tpTriggerPx) {
        const originalTpPrice = params.tpTriggerPx;

        const executionPrice = this._calculateSlippagePrice({
          markPrice: originalTpPrice,
          isBuy: !params.isBuy,
          slippage: params.slippage || this.slippage,
        });

        const tpOrder: IOrderParams = {
          a: params.assetId,
          b: !params.isBuy,
          p: executionPrice,
          s: params.size,
          r: true,
          t: {
            trigger: {
              isMarket: true,
              triggerPx: originalTpPrice,
              tpsl: 'tp',
            },
          },
        };
        orders.push(tpOrder);
      }

      if (params.slTriggerPx) {
        const originalSlPrice = params.slTriggerPx;

        const executionPrice = this._calculateSlippagePrice({
          markPrice: originalSlPrice,
          isBuy: !params.isBuy,
          slippage: params.slippage || this.slippage,
        });

        const slOrder: IOrderParams = {
          a: params.assetId,
          b: !params.isBuy,
          p: executionPrice,
          s: params.size,
          r: true,
          t: {
            trigger: {
              isMarket: true,
              triggerPx: originalSlPrice,
              tpsl: 'sl',
            },
          },
        };
        orders.push(slOrder);
      }

      const response = await this.placeOrderRaw(
        {
          orders,
          grouping: getOrderOpenGrouping(orders.length),
        },
        {
          action: 'orderOpen',
          reviewedMarket: params.reviewedMarket,
          // The wire price already includes market slippage.
          sliderReview:
            fromPerpSlider &&
            !params.reduceOnly &&
            params.tradingUiMode !== 'simple'
              ? {
                  size: params.size,
                  price: params.price,
                  market: params.type === 'market',
                }
              : undefined,
          tradingUiMode: params.tradingUiMode ?? 'pro',
          expectedAccountAddress:
            options.expectedAccountAddress ?? expectedAccountAddress,
          expectedSigner: options.expectedSigner ?? expectedSigner,
          originalParams: params,
          extra: {
            hasTp: Boolean(params.tpTriggerPx),
            hasSl: Boolean(params.slTriggerPx),
            isMarket,
          },
        },
      );
      return response;
    } catch (error) {
      if (error instanceof OneKeyLocalError) {
        throw error;
      }
      throwOrderError(error, 'Failed to place market order open');
    }
  }

  @backgroundMethod()
  async orderTrigger({
    expectedAccountAddress,
    expectedSigner,
    fromPerpSlider,
    ...params
  }: ITriggerOrderParams & IPerpOrderOptions): Promise<IOrderResponse> {
    const client = this._exchangeClient;
    await this.checkAccountCanTrade();
    this.assertOrderClientUnchanged(client);
    try {
      const { isMarket } = mapTriggerOrderType(params.triggerOrderType);
      const { tpsl } = params;

      // Format trigger price
      const triggerPxDecimals = getValidPriceDecimals(params.triggerPx);
      const formattedTriggerPx = formatPriceToSignificantDigits(
        +params.triggerPx,
        MAX_DECIMALS_PERP - triggerPxDecimals,
      );

      // Determine execution price (p):
      // - Market trigger: apply slippage to triggerPx
      // - Limit trigger: use executionPx directly
      let executionPrice: string;
      if (isMarket) {
        executionPrice = this._calculateSlippagePrice({
          markPrice: params.triggerPx,
          isBuy: params.isBuy,
          slippage: params.slippage || this.slippage,
        });
      } else {
        if (!params.executionPx) {
          throw new OneKeyLocalError(
            'Limit trigger orders require an execution price',
          );
        }
        const execDecimals = getValidPriceDecimals(params.executionPx);
        executionPrice = formatPriceToSignificantDigits(
          +params.executionPx,
          MAX_DECIMALS_PERP - execDecimals,
        );
      }

      const order: IOrderParams = {
        a: params.assetId,
        b: params.isBuy,
        p: executionPrice,
        s: params.size,
        r: params.reduceOnly,
        t: {
          trigger: {
            isMarket,
            triggerPx: formattedTriggerPx,
            tpsl,
          },
        },
      };

      const response = await this.placeOrderRaw(
        {
          orders: [order],
          grouping: 'na',
        },
        {
          action: 'orderTrigger',
          expectedAccountAddress,
          expectedSigner,
          sliderReview:
            fromPerpSlider && !params.reduceOnly
              ? { size: params.size, trigger: true }
              : undefined,
          originalParams: params,
          extra: {
            triggerOrderType: params.triggerOrderType,
            isMarket,
            tpsl,
            reduceOnly: params.reduceOnly,
          },
        },
      );
      return response;
    } catch (error) {
      if (error instanceof OneKeyLocalError) {
        throw error;
      }
      throwOrderError(error, 'Failed to place trigger order');
    }
  }

  @backgroundMethod()
  async ordersClose(
    params: IOrderCloseParams[],
    options: IOrderAccountGuardOptions = {},
  ): Promise<IOrderResponse> {
    const expectedAccountAddress =
      await this._resolveExpectedAccountAddress(options);
    await this.checkAccountCanTrade();
    const ordersParam = params.map((param) => {
      let price: string;
      let tif: 'Gtc' | typeof MARKET_ORDER_TIF;

      if (param.limitPx) {
        price = param.limitPx;
        tif = 'Gtc';
      } else if (param.midPx) {
        price = this._calculateSlippagePrice({
          markPrice: param.midPx,
          isBuy: !param.isBuy,
          slippage: param.slippage || this.slippage,
        });
        tif = MARKET_ORDER_TIF;
      } else {
        throw new OneKeyLocalError(
          'Either limitPx or midPx must be provided for order close',
        );
      }

      const orderParams: IOrderParams = {
        a: param.assetId,
        b: !param.isBuy,
        p: price,
        s: param.size,
        r: true,
        t: { limit: { tif } },
      };

      return orderParams;
    });

    try {
      const response = await this.placeOrderRaw(
        {
          orders: ordersParam,
          grouping: 'na',
        },
        {
          action: 'ordersClose',
          expectedAccountAddress,
          expectedSigner: options.expectedSigner,
          tradingUiMode: options.tradingUiMode ?? 'pro',
          originalParams: params,
          extra: { orderCount: ordersParam.length },
        },
      );
      return response;
    } catch (error) {
      if (error instanceof OneKeyLocalError) {
        throw error;
      }
      throwOrderError(error, 'Failed to place close order');
    }
  }

  @backgroundMethod()
  async modifyOrder(
    params: IModifyOrderParams,
    options: IOrderAccountGuardOptions & { expiresAfter?: number } = {},
  ): Promise<IModifyResponse> {
    const expectedAccountAddress =
      await this._resolveExpectedAccountAddress(options);
    await this.checkAccountCanTrade();

    const order = buildHyperliquidModifyOrder(params);
    const { formattedOrders, precisionMap } =
      await this._formatOrdersForHyperLiquid([order], {
        allowZeroSize: params.allowZeroSize,
      });
    const [formattedOrder = order] = formattedOrders;

    const client = await this.getExchangeClientForTrading({
      expectedAccountAddress,
      expectedSigner: options.expectedSigner,
    });
    const requestPayload = buildHyperliquidModifyRequest({
      oid: params.oid,
      order: formattedOrder,
      alwaysPlace: params.alwaysPlace,
    });
    const context = await this._buildLogContext();
    const extra = { originalParams: params };
    if ('trigger' in formattedOrder.t) {
      await this._assertTriggerDirections(
        formattedOrders,
        precisionMap.get(order.a)?.coin,
      );
      this.assertOrderClientUnchanged(client);
      this._assertSelectedAccountAddress(options.expectedAccountAddress);
    }
    const startedAt = Date.now();

    try {
      const response = await convertHyperLiquidResponse(() => {
        this._assertExchangeUserAddress(expectedAccountAddress);
        return options.expiresAfter === undefined
          ? client.modify(requestPayload)
          : client.modify(requestPayload, {
              expiresAfter: options.expiresAfter,
            });
      });
      defaultLogger.perp.hyperliquid.modifyOrder({
        ...context,
        tradingUiMode: options.tradingUiMode ?? 'pro',
        request: requestPayload,
        response,
        extra,
        ...buildHyperLiquidLogResult({ startedAt }),
      });
      return response;
    } catch (error) {
      const sdkError = error as IApiErrorResponse | undefined;
      defaultLogger.perp.hyperliquid.modifyOrder({
        ...context,
        tradingUiMode: options.tradingUiMode ?? 'pro',
        request: requestPayload,
        response: extractHyperLiquidErrorResponse<
          IModifyResponse | IApiErrorResponse
        >(error),
        error: serializeHyperLiquidError(error),
        extra,
        ...buildHyperLiquidLogResult({ startedAt, error }),
      });
      // The UI bridge preserves the error key but drops the raw exchange response.
      if (
        options.expiresAfter !== undefined &&
        sdkError?.name === 'ApiRequestError' &&
        isHyperLiquidErrorResult(sdkError.response) &&
        sdkError.response.response === 'Action already expired'
      ) {
        throw new OneKeyLocalError({
          key: ETranslations.buy_error_quote_expired__msg,
        });
      }
      throw error;
    }
  }

  @backgroundMethod()
  async cancelOrder(
    cancels: ICancelOrderParams[],
    options: IOrderAccountGuardOptions = {},
  ): Promise<ICancelResponse> {
    const expectedAccountAddress =
      await this._resolveExpectedAccountAddress(options);
    await this.checkAccountCanTrade();

    const cancelParams = cancels.map((cancel) => ({
      a: cancel.assetId,
      o: cancel.oid,
    }));

    const client = await this.getExchangeClientForTrading({
      expectedAccountAddress,
      expectedSigner: options.expectedSigner,
    });
    const requestPayload = { cancels: cancelParams };
    const context = await this._buildLogContext();
    const extra = {
      originalParams: cancels,
      cancelCount: cancelParams.length,
    };
    const startedAt = Date.now();
    try {
      const response = await convertHyperLiquidResponse(() => {
        this._assertExchangeUserAddress(expectedAccountAddress);
        return client.cancel(requestPayload);
      });
      defaultLogger.perp.hyperliquid.cancelOrder({
        ...context,
        tradingUiMode: options.tradingUiMode ?? 'pro',
        request: requestPayload,
        response,
        extra,
        ...buildHyperLiquidLogResult({ startedAt }),
      });
      return response;
    } catch (error) {
      defaultLogger.perp.hyperliquid.cancelOrder({
        ...context,
        tradingUiMode: options.tradingUiMode ?? 'pro',
        request: requestPayload,
        response: extractHyperLiquidErrorResponse<
          ICancelResponse | IApiErrorResponse
        >(error),
        error: serializeHyperLiquidError(error),
        extra,
        ...buildHyperLiquidLogResult({ startedAt, error }),
      });
      throw error;
    }
  }

  @backgroundMethod()
  async placeTwapOrder({
    expectedAccountAddress,
    expectedSigner,
    fromPerpSlider,
    ...params
  }: IPlaceTwapOrderParams & IPerpOrderOptions): Promise<ITwapOrderResponse> {
    const expectedClient = this._exchangeClient;
    await this.checkAccountCanTrade();

    const precisionMap = await this._getOrderAssetPrecisionMap([
      params.assetId,
    ]);
    const precision = precisionMap.get(params.assetId);
    const szDecimals = params.szDecimals ?? precision?.szDecimals ?? 2;
    const size = formatHlSize(params.size, szDecimals);
    if (
      !isTwapTotalNotionalValid({
        size,
        price: params.referencePrice,
        szDecimals,
      })
    ) {
      throw new OneKeyLocalError(
        appLocale.intl.formatMessage(
          { id: ETranslations.perp_twap_min_order_notional__msg },
          {
            amount: formatTwapMinimumOrderNotional({
              price: params.referencePrice,
              szDecimals,
            }),
          },
        ),
      );
    }

    const assetType = precision?.type;
    const reduceOnly =
      assetType === 'spot' ? false : Boolean(params.reduceOnly);
    const formatOptionalTwapPrice = (
      price: string | undefined,
      fieldName: 'trigger' | 'stop',
    ) => {
      if (!price) {
        return undefined;
      }
      const formattedPrice = formatTwapPriceForOrder({
        price,
        szDecimals,
        assetType: assetType ?? 'perp',
      });
      if (!formattedPrice) {
        let messageId = params.isBuy
          ? ETranslations.perp_scale_upper_price_placeholder__desc
          : ETranslations.perp_scale_lower_price_placeholder__desc;
        if (fieldName === 'trigger') {
          messageId = ETranslations.perps_input_trigger_price;
        }
        throw new OneKeyLocalError(
          appLocale.intl.formatMessage({
            id: messageId,
          }),
        );
      }
      return formattedPrice;
    };
    const triggerPrice = formatOptionalTwapPrice(
      params.triggerPrice,
      'trigger',
    );
    const stopPrice = formatOptionalTwapPrice(params.stopPrice, 'stop');
    if (triggerPrice && typeof params.triggerAbove !== 'boolean') {
      throw new OneKeyLocalError(
        appLocale.intl.formatMessage({
          id: ETranslations.perps_input_trigger_price,
        }),
      );
    }
    // The mark can cross the trigger after the user confirmed its direction.
    if (
      triggerPrice &&
      getTwapTriggerAbove({
        triggerPrice,
        markPrice: params.markPrice,
      }) !== params.triggerAbove
    ) {
      throw new OneKeyLocalError(
        appLocale.intl.formatMessage({
          id: ETranslations.target_market_data_changed__msg,
        }),
      );
    }
    if (
      stopPrice &&
      !isTwapStopPriceValid({
        isBuy: params.isBuy,
        stopPrice,
        referencePrice: params.markPrice,
        triggerPrice,
      })
    ) {
      throw new OneKeyLocalError(
        appLocale.intl.formatMessage({
          id: getTwapStopPriceErrorKey({
            isBuy: params.isBuy,
            triggerPrice,
          }),
        }),
      );
    }
    const twap = {
      a: params.assetId,
      b: params.isBuy,
      s: size,
      r: reduceOnly,
      m: params.minutes,
      t: params.randomize,
    };
    const context = await this._buildLogContext(true);
    // Plain TWAPs must keep the pre-0.33 wire shape production has validated.
    const details =
      triggerPrice || stopPrice
        ? {
            t: triggerPrice
              ? { p: triggerPrice, a: params.triggerAbove as boolean }
              : null,
            s: stopPrice ?? null,
          }
        : undefined;
    const client = await this.getExchangeClientForTrading({
      expectedAccountAddress,
      expectedSigner,
      expectedClient,
    });
    const requestPayload = {
      twap: {
        assetId: params.assetId,
        isBuy: params.isBuy,
        size,
        reduceOnly,
        minutes: params.minutes,
        randomize: params.randomize,
        referencePrice: params.referencePrice,
        markPrice: params.markPrice,
      },
      details,
    };
    const startedAt = Date.now();

    if (triggerPrice) {
      // HIP-3 perpetual IDs are also above the spot offset.
      const spot = assetType === 'spot';
      const ctx = spot
        ? jotaiDefaultStore.get(spotActiveAssetCtxAtom.atom())
        : jotaiDefaultStore.get(perpsActiveAssetCtxAtom.atom());
      const data = spot
        ? undefined
        : jotaiDefaultStore.get(perpsActiveAssetDataAtom.atom());
      const markPrice =
        (ctx?.assetId === params.assetId &&
        (spot || ctx.coin === precision?.coin)
          ? ctx.ctx.markPrice
          : undefined) ??
        (data?.assetId === params.assetId && data.coin === precision?.coin
          ? data.markPx
          : undefined);
      if (
        getTwapTriggerAbove({ triggerPrice, markPrice: markPrice ?? '' }) !==
        params.triggerAbove
      ) {
        throw new OneKeyLocalError(
          appLocale.intl.formatMessage({
            id: ETranslations.target_market_data_changed__msg,
          }),
        );
      }
    }
    if (fromPerpSlider && !reduceOnly) {
      this._assertSelectedAccountAddress(expectedAccountAddress);
      this._assertSliderCapacity([twap], precision, expectedAccountAddress, {
        size: params.size,
      });
    }
    try {
      const response = await convertHyperLiquidResponse(() =>
        client.twapOrder({
          twap,
          ...(details ? { details } : {}),
        }),
      );
      defaultLogger.perp.hyperliquid.twapOrder({
        ...context,
        request: requestPayload,
        response,
        extra: {
          originalParams: params,
          builder: null,
        },
        ...buildHyperLiquidLogResult({ startedAt }),
      });
      void this.backgroundApi.serviceRookieGuide.recordTaskCompleted(
        ERookieTaskType.PERPS,
      );
      return response;
    } catch (error) {
      defaultLogger.perp.hyperliquid.twapOrder({
        ...context,
        request: requestPayload,
        response: extractHyperLiquidErrorResponse<
          ITwapOrderResponse | IApiErrorResponse
        >(error),
        error: serializeHyperLiquidError(error),
        extra: {
          originalParams: params,
          builder: null,
        },
        ...buildHyperLiquidLogResult({ startedAt, error }),
      });
      throw error;
    }
  }

  @backgroundMethod()
  async cancelTwapOrder(
    params: ICancelTwapOrderParams,
    options: IOrderAccountGuardOptions = {},
  ): Promise<ITwapCancelResponse> {
    const expectedAccountAddress =
      await this._resolveExpectedAccountAddress(options);
    await this.checkAccountCanTrade();

    const client = await this.getExchangeClientForTrading({
      expectedAccountAddress,
      expectedSigner: options.expectedSigner,
    });
    const context = await this._buildLogContext();
    const requestPayload = {
      assetId: params.assetId,
      twapId: params.twapId,
    };
    const startedAt = Date.now();

    try {
      const response = await convertHyperLiquidResponse(() => {
        this._assertExchangeUserAddress(expectedAccountAddress);
        return client.twapCancel({
          a: params.assetId,
          t: params.twapId,
        });
      });
      defaultLogger.perp.hyperliquid.twapCancel({
        ...context,
        request: requestPayload,
        response,
        extra: {
          originalParams: params,
        },
        ...buildHyperLiquidLogResult({ startedAt }),
      });
      return response;
    } catch (error) {
      defaultLogger.perp.hyperliquid.twapCancel({
        ...context,
        request: requestPayload,
        response: extractHyperLiquidErrorResponse<
          ITwapCancelResponse | IApiErrorResponse
        >(error),
        error: serializeHyperLiquidError(error),
        extra: {
          originalParams: params,
        },
        ...buildHyperLiquidLogResult({ startedAt, error }),
      });
      throw error;
    }
  }

  @backgroundMethod()
  async placeLimitOrderByCoin(params: {
    coin: string;
    isBuy: boolean;
    size: string;
    price: string;
    tif?: 'Gtc' | 'Ioc';
    reduceOnly?: boolean;
  }): Promise<IOrderResponse> {
    const symbolMeta =
      await this.backgroundApi.serviceHyperliquid.getSymbolMeta({
        coin: normalizeDexCoin(params.coin),
      });
    if (!symbolMeta) {
      throw new OneKeyLocalError(`Unknown coin: ${params.coin}`);
    }

    if (symbolMeta.isSpot) {
      const szDecimals = symbolMeta.spotUniverse?.baseSzDecimals ?? 0;
      return this.placeSpotOrder({
        assetId: symbolMeta.assetId,
        isBuy: params.isBuy,
        sz: params.size,
        limitPx: formatSpotPriceToValid(params.price, szDecimals),
        orderType: 'limit',
        tif: params.tif ?? 'Gtc',
        szDecimals,
      });
    }

    return this.placeOrder({
      assetId: symbolMeta.assetId,
      isBuy: params.isBuy,
      sz: params.size,
      limitPx: formatPriceToSignificantDigits(
        params.price,
        symbolMeta.universe?.szDecimals,
      ),
      orderType: { limit: { tif: params.tif ?? 'Gtc' } },
      reduceOnly: params.reduceOnly,
    });
  }

  @backgroundMethod()
  async placeOrderByCoin({
    expectedSigner,
    ...params
  }: IPlaceOrderByCoinParams &
    IOrderAccountGuardOptions): Promise<IOrderResponse> {
    const activeAccount = await perpsActiveAccountAtom.get();
    if (
      !activeAccount?.accountAddress ||
      activeAccount.accountAddress.toLowerCase() !==
        params.expectedAccountAddress.toLowerCase()
    ) {
      throw new OneKeyLocalError(
        appLocale.intl.formatMessage({
          id: ETranslations.active_trading_account_changed__msg,
        }),
      );
    }
    const symbolMeta =
      await this.backgroundApi.serviceHyperliquid.getSymbolMeta({
        coin: normalizeDexCoin(params.coin),
      });
    if (!symbolMeta) {
      throw new OneKeyLocalError(
        appLocale.intl.formatMessage({
          id: ETranslations.perp_token_info_not_found__msg,
        }),
      );
    }
    if (symbolMeta.isSpot) {
      throw new OneKeyLocalError(
        appLocale.intl.formatMessage({
          id: ETranslations.add_position_perpetuals_only__msg,
        }),
      );
    }

    return this.orderOpen(
      buildCoinScopedOrderOpenParams({
        params,
        assetId: symbolMeta.assetId,
      }),
      { expectedAccountAddress: params.expectedAccountAddress, expectedSigner },
    );
  }

  @backgroundMethod()
  async amendOrderPriceByOid(params: {
    tradingUiMode?: IPerpsTradingUiMode;
    coin: string;
    oid: number;
    newPrice: string;
    isBuy: boolean;
    size: string;
    reduceOnly: boolean;
    amendKind: IOrderAmendKind;
    cloid?: IHex | null;
    slippage?: number;
    alwaysPlace?: true;
    expiresAfter?: number;
    expectedAccountAddress?: string;
    expectedSigner?: IPerpsOrderSigner;
  }): Promise<IModifyResponse> {
    const symbolMeta =
      await this.backgroundApi.serviceHyperliquid.getSymbolMeta({
        coin: normalizeDexCoin(params.coin),
      });
    if (!symbolMeta) {
      throw new OneKeyLocalError(`Unknown coin: ${params.coin}`);
    }

    const formattedPrice = symbolMeta.isSpot
      ? formatSpotPriceToValid(
          params.newPrice,
          symbolMeta.spotUniverse?.baseSzDecimals ?? 0,
        )
      : formatPriceToSignificantDigits(
          params.newPrice,
          symbolMeta.universe?.szDecimals,
        );

    if (params.amendKind.kind === 'trigger') {
      const executionPrice = params.amendKind.isMarket
        ? this._calculateSlippagePrice({
            markPrice: params.newPrice,
            isBuy: params.isBuy,
            slippage: params.slippage ?? this.slippage,
            szDecimals: symbolMeta.universe?.szDecimals,
          })
        : formattedPrice;
      return this.modifyOrder(
        {
          oid: params.oid,
          assetId: symbolMeta.assetId,
          isBuy: params.isBuy,
          sz: params.size,
          price: executionPrice,
          reduceOnly: params.reduceOnly,
          orderType: {
            trigger: {
              isMarket: params.amendKind.isMarket,
              triggerPx: formattedPrice,
              tpsl: params.amendKind.tpsl,
            },
          },
          cloid: params.cloid,
          // Position TP/SL rests with sz "0"; keep it so HL preserves isPositionTpsl.
          allowZeroSize: new BigNumber(params.size).isZero(),
          alwaysPlace: params.alwaysPlace,
        },
        {
          expectedAccountAddress: params.expectedAccountAddress,
          expectedSigner: params.expectedSigner,
          tradingUiMode: params.tradingUiMode,
        },
      );
    }

    return this.modifyOrder(
      {
        oid: params.oid,
        assetId: symbolMeta.assetId,
        isBuy: params.isBuy,
        sz: params.size,
        price: formattedPrice,
        reduceOnly: params.reduceOnly,
        orderType: { limit: { tif: params.amendKind.tif } },
        cloid: params.cloid,
        alwaysPlace: params.alwaysPlace,
      },
      {
        expectedAccountAddress: params.expectedAccountAddress,
        expectedSigner: params.expectedSigner,
        tradingUiMode: params.tradingUiMode,
        expiresAfter: params.expiresAfter,
      },
    );
  }

  @backgroundMethod()
  async setPositionTpsl({
    expectedSigner,
    ...params
  }: IPositionTpslOrderParams &
    IOrderAccountGuardOptions): Promise<IOrderResponse> {
    await this.checkAccountCanTrade();
    try {
      const activeAccount = await perpsActiveAccountAtom.get();
      if (
        !activeAccount?.accountAddress ||
        activeAccount.accountAddress.toLowerCase() !==
          params.expectedAccountAddress.toLowerCase()
      ) {
        throw new OneKeyLocalError(
          appLocale.intl.formatMessage({
            id: ETranslations.active_trading_account_changed__msg,
          }),
        );
      }
      const {
        assetId,
        positionSize,
        isBuy,
        tpTriggerPx,
        slTriggerPx,
        slippage,
      } = params;
      const orders: IOrderParams[] = [];

      // Take Profit order
      if (tpTriggerPx) {
        const tpExecutionPrice = this._calculateSlippagePrice({
          markPrice: tpTriggerPx,
          isBuy: !isBuy,
          slippage: slippage || this.slippage,
        });

        const tpOrder: IOrderParams = {
          a: assetId,
          b: !isBuy,
          p: tpExecutionPrice,
          s: positionSize,
          r: true,
          t: {
            trigger: {
              isMarket: true,
              triggerPx: tpTriggerPx,
              tpsl: 'tp',
            },
          },
        };
        orders.push(tpOrder);
      }

      // Stop Loss order
      if (slTriggerPx) {
        const slExecutionPrice = this._calculateSlippagePrice({
          markPrice: slTriggerPx,
          isBuy: !isBuy,
          slippage: slippage || this.slippage,
        });

        const slOrder: IOrderParams = {
          a: assetId,
          b: !isBuy,
          p: slExecutionPrice,
          s: positionSize,
          r: true,
          t: {
            trigger: {
              isMarket: true,
              triggerPx: slTriggerPx,
              tpsl: 'sl',
            },
          },
        };
        orders.push(slOrder);
      }

      if (orders.length === 0) {
        throw new OneKeyLocalError(
          'At least one TP or SL price must be provided',
        );
      }

      const response = await this.placeOrderRaw(
        {
          orders,
          grouping: 'positionTpsl',
        },
        {
          action: 'setPositionTpsl',
          tradingUiMode: params.tradingUiMode ?? 'pro',
          expectedAccountAddress: params.expectedAccountAddress,
          expectedSigner,
          originalParams: params,
          extra: {
            hasTp: Boolean(tpTriggerPx),
            hasSl: Boolean(slTriggerPx),
          },
        },
      );
      return response;
    } catch (error) {
      if (error instanceof OneKeyLocalError) {
        throw error;
      }
      throwOrderError(error, 'Failed to set position TP/SL');
    }
  }

  assertCurrentAccount(accountId: string, address: string, checkSeq?: number) {
    const active = jotaiDefaultStore.get(perpsActiveAccountAtom.atom());
    const { serviceHyperliquid } = this.backgroundApi;
    if (
      active.accountId !== accountId ||
      active.accountAddress?.toLowerCase() !== address.toLowerCase() ||
      (checkSeq !== undefined &&
        !serviceHyperliquid.isAccountStatusCheckCurrent(checkSeq))
    ) {
      throw new OneKeyLocalError(
        appLocale.intl.formatMessage({
          id: ETranslations.active_trading_account_changed__msg,
        }),
      );
    }
  }

  @backgroundMethod()
  async setAbstractionWithUserWallet(params: {
    userAccountId: string;
    userAddress: string;
    checkSeq?: number;
    abstraction: 'disabled' | 'unifiedAccount' | 'portfolioMargin';
  }): Promise<void> {
    await this.checkAccountCanTrade();
    const { checkSeq, userAccountId, userAddress } = params;
    const assertCurrentAccount = (signingSeq?: number) =>
      this.assertCurrentAccount(userAccountId, userAddress, signingSeq);
    const wallet =
      await this.backgroundApi.serviceHyperliquidWallet.getOnekeyWallet({
        userAccountId: params.userAccountId,
        expectedUserAddress: params.userAddress,
        assertBeforeSign:
          checkSeq === undefined
            ? undefined
            : () => assertCurrentAccount(checkSeq),
      });
    if (checkSeq !== undefined) {
      if (
        !this.backgroundApi.serviceHyperliquid.isAccountStatusCheckCurrent(
          checkSeq,
        )
      )
        return;
      assertCurrentAccount();
    }
    const exchangeClient = this._createLoggedExchangeClient(
      new ExchangeClient({
        transport: new HttpTransport(),
        wallet,
        signatureChainId: PERPS_EVM_CHAIN_ID_HEX,
      }),
    );
    // TODO: i18n — HL returns English errors like "Cannot disable unified account with open positions..."
    // Need to add these to hyperliquidErrorLocales config for localization
    await convertHyperLiquidResponse(() =>
      exchangeClient.userSetAbstraction({
        user: params.userAddress as `0x${string}`,
        abstraction: params.abstraction,
      }),
    );
  }

  @backgroundMethod()
  async preloadUsdcWithdrawal(params?: {
    accountAddress?: string;
  }): Promise<void> {
    // The focus guard warms server policy. Public quotes can start before
    // account selection resolves, independently of the account reserve.
    if (await this._isLegacyUsdcWithdrawForced()) return;
    const { lastUsdcWithdrawDestinationId } =
      await perpsCustomSettingsAtom.get();
    const destination =
      getUsdcWithdrawDestination(lastUsdcWithdrawDestinationId) ??
      requireUsdcWithdrawDestination(DEFAULT_USDC_WITHDRAW_DESTINATION_ID);
    if (
      destination.transferType === 'cctp' &&
      destination.supportsLegacyBridge
    ) {
      const route = await getUsdcWithdrawRoute({ requireConfirmed: true });
      if (route !== 'cctp') return;
    }
    if (await this._isLegacyUsdcWithdrawForced()) return;
    await Promise.all([
      destination.transferType === 'cctp'
        ? getUsdcWithdrawFee(destination.id, this._callHyperEvmRpc)
        : undefined,
      params?.accountAddress
        ? this._preloadWithdrawReserve(params.accountAddress)
        : undefined,
    ]);
  }

  private async _preloadWithdrawReserve(accountAddress: string) {
    const active = await perpsActiveAccountAtom.get();
    if (
      !active?.accountId ||
      !active.accountAddress ||
      active.accountAddress === PERPS_EMPTY_ADDRESS ||
      active.accountAddress.toLowerCase() !== accountAddress.toLowerCase()
    ) {
      return;
    }
    await this._getWithdrawReserve(active.accountAddress, 'preview');
  }

  @backgroundMethod()
  async getUsdcWithdrawRoute(params?: {
    destinationId?: IUsdcWithdrawDestinationId;
    forceRefresh?: boolean;
  }): Promise<IUsdcWithdrawRoute | undefined> {
    const forceRefresh = params?.forceRefresh ?? false;
    const destination = requireUsdcWithdrawDestination(
      params?.destinationId ?? DEFAULT_USDC_WITHDRAW_DESTINATION_ID,
    );
    // Only Arbitrum has two routes. The OneKey emergency switch still
    // applies to every destination, including CCTP-only networks.
    const needsHlRoute =
      destination.transferType === 'cctp' && destination.supportsLegacyBridge;
    const pendingRoute =
      needsHlRoute &&
      !forceRefresh &&
      !(await this._isLegacyUsdcWithdrawForced())
        ? getUsdcWithdrawRoute({ forceRefresh, requireConfirmed: true })
        : undefined;
    const config =
      await this.backgroundApi.serviceHyperliquid.updatePerpsConfigByServerSilently(
        { ignoreCache: forceRefresh },
      );
    if (!config) return undefined;
    if (await this._isLegacyUsdcWithdrawForced()) {
      return 'bridge';
    }
    if (destination.transferType === 'hyperEvm') return undefined;
    if (!needsHlRoute) return 'cctp';
    const route = await (pendingRoute ??
      getUsdcWithdrawRoute({ forceRefresh, requireConfirmed: true }));
    // A normal lookup may still be in flight when the emergency switch arrives.
    return (await this._isLegacyUsdcWithdrawForced()) ? 'bridge' : route;
  }

  private async _isLegacyUsdcWithdrawForced() {
    const config = await perpsCommonConfigPersistAtom.get();
    return config.perpConfigCommon.withdrawChannel === 'legacy';
  }

  private _callHyperEvmRpc: IHyperEvmRpcCall = async (method, params) => {
    const [result] = await this.backgroundApi.serviceDApp.proxyRPCCall<unknown>(
      {
        networkId: getNetworkIdsMap().hyperevm,
        request: {
          jsonrpc: '2.0',
          id: 0,
          method,
          params,
        },
        origin: 'onekey://perps',
      },
    );
    return result;
  };

  @backgroundMethod()
  async getUsdcWithdrawFee(params: {
    destinationId: IUsdcWithdrawDestinationId;
  }): Promise<IUsdcWithdrawFeeQuote> {
    return getUsdcWithdrawFee(params.destinationId, this._callHyperEvmRpc);
  }

  @backgroundMethod()
  async getUsdcWithdrawReserve(params: { userAccountId: string }) {
    try {
      const wallet =
        await this.backgroundApi.serviceHyperliquidWallet.getOnekeyWallet(
          params,
        );
      const accountAddress = await wallet.getAddress();
      return await this._getWithdrawReserve(accountAddress, 'preview');
    } catch (error) {
      console.error('[getUsdcWithdrawReserve] Failed to check reserve:', error);
      return undefined;
    }
  }

  private readonly _withdrawReserveCache = new cacheUtils.LRUCache<
    string,
    ReturnType<ServiceHyperliquidExchange['_checkWithdrawReserve']>
  >({ max: 20, ttl: timerUtils.getTimeDurationMs({ minute: 5 }) });

  private async _getWithdrawReserve(
    accountAddress: string,
    mode: 'preview' | 'submit',
  ) {
    const key = accountAddress.toLowerCase();
    if (mode === 'preview') {
      const cached = this._withdrawReserveCache.get(key);
      if (cached) return cached;
    }
    // A submission always starts a fresh check, superseding any pending
    // preview so the form can recover with the latest reserve on a fee change.
    const request = this._checkWithdrawReserve(
      accountAddress,
      mode === 'preview',
    );
    this._withdrawReserveCache.set(key, request);
    let result;
    try {
      result = await request;
      return result;
    } finally {
      if (
        (!result || result.isEstimate) &&
        this._withdrawReserveCache.get(key) === request
      ) {
        this._withdrawReserveCache.delete(key);
      }
    }
  }

  private async _checkWithdrawReserve(
    accountAddress: string,
    allowEstimate: boolean,
  ) {
    try {
      const result = await hyperLiquidApiClients.infoClient.preTransferCheck({
        source: accountAddress,
        user: HYPEREVM_SYSTEM_ADDRESS,
      });
      const fee = result?.fee;
      if (
        typeof fee !== 'string' ||
        !/^\d+(\.\d+)?$/.test(fee) ||
        !new BigNumber(fee).isFinite() ||
        result.isSanctioned !== false
      ) {
        defaultLogger.perp.hyperliquid.preTransferCheckFailure({
          reason:
            result?.isSanctioned === true ? 'restricted' : 'invalidResponse',
          fallbackApplied: false,
        });
        return undefined;
      }
      return {
        accountAddress,
        // The cent is a minimum buffer, not an extra charge on top of the fee.
        reserve: BigNumber.maximum(fee, USDC_WITHDRAW_GAS_RESERVE).toFixed(),
        isEstimate: false,
      };
    } catch (error) {
      const httpStatus =
        error instanceof HttpRequestError ? error.response?.status : undefined;
      const fallbackApplied =
        allowEstimate &&
        error instanceof HttpRequestError &&
        // The SDK also wraps JSON parsing errors without a response.
        !(error.cause instanceof SyntaxError) &&
        (httpStatus === undefined || (httpStatus >= 500 && httpStatus < 600));
      defaultLogger.perp.hyperliquid.preTransferCheckFailure({
        reason: 'requestFailed',
        httpStatus,
        fallbackApplied,
      });
      if (fallbackApplied) {
        // Only the form may show a conservative estimate during an outage.
        // Leave the activation fee plus a gas buffer in the source account.
        return { accountAddress, reserve: '1.01', isEstimate: true };
      }
      return undefined;
    }
  }

  private async _prepareWithdrawalAccount(
    params: IWithdrawParams,
    needsReserve: boolean,
  ) {
    const source = jotaiDefaultStore.get(perpsAbstractionModeAtom.atom());
    let mode: string | undefined = source?.mode;
    // A failed lookup can populate the display cache. Retry it on every route.
    if (
      !mode ||
      source?.source === 'cache' ||
      source?.accountAddress?.toLowerCase() !==
        params.userAddress?.toLowerCase()
    ) {
      this.assertCurrentAccount(params.userAccountId, params.userAddress);
      mode = await this.backgroundApi.serviceHyperliquid.fetchUserAbstraction(
        params.userAddress as IHex,
      );
      this.assertCurrentAccount(params.userAccountId, params.userAddress);
      if (!mode) {
        throw new OneKeyLocalError(
          appLocale.intl.formatMessage({
            id: ETranslations.global_unknown_error_retry_message,
          }),
        );
      }
    }
    const assertActive = () => {
      this.assertCurrentAccount(params.userAccountId, params.userAddress);
      const current = jotaiDefaultStore.get(perpsAbstractionModeAtom.atom());
      if (
        !mode ||
        current?.mode !== mode ||
        current.source === 'cache' ||
        current.accountAddress?.toLowerCase() !==
          params.userAddress?.toLowerCase()
      ) {
        throw new OneKeyLocalError(
          appLocale.intl.formatMessage({
            id: ETranslations.active_trading_account_changed__msg,
          }),
        );
      }
    };
    let reserve = '0';
    const assertCanWithdraw = () => {
      assertActive();
      // A live mode can arrive before the corresponding balance stream.
      const balance = isUnifiedPortfolioMode(mode)
        ? jotaiDefaultStore.get(perpsSpotBalancesAtom.atom())
        : jotaiDefaultStore.get(perpsActiveAccountSummaryAtom.atom());
      if (balance?.isDisplayCache) {
        throw new OneKeyLocalError(
          appLocale.intl.formatMessage({
            id: ETranslations.global_unknown_error_retry_message,
          }),
        );
      }
      // Both the route preflight and the wallet prompt can outlive the form balance.
      const { availableUsdc } = jotaiDefaultStore.get(
        perpsComputedAccountValueAtom.atom(),
      );
      const maximum = new BigNumber(availableUsdc ?? '')
        .minus(reserve)
        .decimalPlaces(USDC_TOKEN_INFO.decimals, BigNumber.ROUND_DOWN);
      const amount = new BigNumber(params.amount);
      if (!maximum.isFinite() || !amount.gt(0) || !amount.lte(maximum)) {
        throw new OneKeyLocalError(
          appLocale.intl.formatMessage({
            id: ETranslations.earn_insufficient_balance,
          }),
        );
      }
    };
    assertActive();
    const wallet =
      await this.backgroundApi.serviceHyperliquidWallet.getOnekeyWallet({
        userAccountId: params.userAccountId,
        expectedUserAddress: params.userAddress,
        assertBeforeSign: assertCanWithdraw,
      });
    const userAddress = await wallet.getAddress();
    // An external account ID can stay the same while the signer changes.
    if (
      !params.userAddress ||
      userAddress.toLowerCase() !== params.userAddress.toLowerCase()
    ) {
      throw new OneKeyLocalError(
        appLocale.intl.formatMessage({
          id: ETranslations.active_trading_account_changed__msg,
        }),
      );
    }
    assertActive();
    const liveReserve = needsReserve
      ? await this._getWithdrawReserve(userAddress, 'submit')
      : undefined;
    reserve = liveReserve?.reserve ?? '0';
    return {
      wallet,
      userAddress,
      liveReserve,
      mode,
      assertActive,
      assertCanWithdraw,
    };
  }

  @backgroundMethod()
  async withdraw(params: IWithdrawParams): Promise<void> {
    await this.checkAccountCanTrade();
    const destinationConfig = requireUsdcWithdrawDestination(
      params.destinationId,
    );
    const forceLegacyUsdcWithdraw = await this._isLegacyUsdcWithdrawForced();
    const isExternal = destinationConfig.transferType === 'cctp';
    const needsHlRoute =
      isExternal &&
      destinationConfig.supportsLegacyBridge &&
      !forceLegacyUsdcWithdraw;
    const expectsCctp =
      isExternal && !forceLegacyUsdcWithdraw && params.expectedRoute === 'cctp';
    const needsReserve =
      !forceLegacyUsdcWithdraw &&
      (destinationConfig.transferType === 'hyperEvm' || expectsCctp);
    const context = await this._buildLogContext();
    const startedAt = Date.now();
    const {
      userAccountId: _userAccountId,
      userAddress: _userAddress,
      ...safeWithdrawParams
    } = params;
    // Declared outside the try so a failure before the action still logs them.
    let route: IUsdcWithdrawRoute | undefined;
    let sourceDex: '' | 'spot' | undefined;
    try {
      // The preview only selects which reads to start. Check policy and route
      // first so a stale fee request cannot mask a change of withdrawal channel.
      const [config, account, hlRoute, feeQuote] = await Promise.allSettled([
        this.backgroundApi.serviceHyperliquid.updatePerpsConfigByServerSilently(
          { ignoreCache: true },
        ),
        this._prepareWithdrawalAccount(params, needsReserve),
        needsHlRoute ? getLiveUsdcWithdrawRoute() : undefined,
        expectsCctp
          ? getLiveUsdcWithdrawFee(params.destinationId, this._callHyperEvmRpc)
          : undefined,
      ]);
      if (config.status === 'rejected' || !config.value) {
        throw new OneKeyLocalError(
          'Unable to refresh withdrawal configuration. Please try again.',
        );
      }
      if (
        (await this._isLegacyUsdcWithdrawForced()) !==
          forceLegacyUsdcWithdraw ||
        (forceLegacyUsdcWithdraw && params.destinationId !== 'arbitrum')
      ) {
        throw new OneKeyLocalError(
          'Withdrawal route changed. Review the updated fee and try again.',
        );
      }
      if (account.status === 'rejected') throw account.reason;
      const { wallet, userAddress, liveReserve, assertActive } = account.value;
      assertActive();
      if (hlRoute.status === 'rejected') throw hlRoute.reason;
      if (isExternal) {
        route = forceLegacyUsdcWithdraw ? 'bridge' : 'cctp';
        if (needsHlRoute) route = hlRoute.value;
        if (!route || params.expectedRoute !== route) {
          throw new OneKeyLocalError(
            'Withdrawal route changed. Review the updated fee and try again.',
          );
        }
      }
      if (feeQuote.status === 'rejected') throw feeQuote.reason;
      const liveFeeQuote = feeQuote.value;
      if (needsReserve) {
        if (!liveReserve || liveReserve.isEstimate) {
          throw new OneKeyLocalError(
            appLocale.intl.formatMessage({
              id: ETranslations.global_unknown_error_retry_message,
            }),
          );
        }
        // Never spend more of the source balance than the form reserved.
        const expected = new BigNumber(params.expectedReserve ?? '');
        if (!expected.isFinite() || expected.lt(liveReserve.reserve)) {
          throw new OneKeyLocalError(
            'Withdrawal fee changed. Review the updated fee and try again.',
          );
        }
      }
      if (route === 'cctp') {
        const cctpFee = liveFeeQuote?.components.find(
          (component) => component.kind === 'cctpForwarding',
        );
        if (!cctpFee?.amount) {
          throw new OneKeyLocalError('Unable to quote CCTP withdrawal fee');
        }
        if (
          !params.expectedCctpFee ||
          !new BigNumber(params.expectedCctpFee).eq(cctpFee.amount)
        ) {
          throw new OneKeyLocalError(
            'Withdrawal fee changed. Review the updated fee and try again.',
          );
        }
        if (new BigNumber(params.amount).lte(cctpFee.amount)) {
          throw new OneKeyLocalError(
            'Withdrawal amount must exceed the CCTP fee',
          );
        }
      }
      const exchangeClient = this._createLoggedExchangeClient(
        new ExchangeClient({
          transport: new HttpTransport(),
          wallet,
          signatureChainId: destinationConfig.signatureChainId,
        }),
      );
      await convertHyperLiquidResponse(async () => {
        // Reconfirm after all async preparation, before opening signing. A
        // submitted action is never retried on another rail automatically.
        if (
          (await this._isLegacyUsdcWithdrawForced()) !== forceLegacyUsdcWithdraw
        ) {
          throw new OneKeyLocalError(
            'Withdrawal route changed. Review the updated fee and try again.',
          );
        }
        account.value.assertCanWithdraw();
        if (destinationConfig.transferType === 'hyperEvm' || route === 'cctp') {
          sourceDex = isUnifiedPortfolioMode(account.value.mode) ? 'spot' : '';
        }
        if (destinationConfig.transferType === 'hyperEvm') {
          return exchangeClient.sendAsset({
            destination: HYPEREVM_SYSTEM_ADDRESS,
            sourceDex: sourceDex ?? '',
            destinationDex: 'spot',
            token: 'USDC',
            amount: params.amount,
            fromSubAccount: '',
          });
        }
        if (route === 'cctp') {
          const destination = buildCctpWithdrawDestination({
            destinationId: params.destinationId,
            ownerAddress: userAddress,
          });
          return exchangeClient.sendToEvmWithData({
            token: 'USDC',
            amount: params.amount,
            sourceDex: sourceDex ?? '',
            destinationRecipient: destination.destinationRecipient,
            addressEncoding: destination.addressEncoding,
            destinationChainId: destination.destinationChainId,
            gasLimit: destination.gasLimit,
            data: destination.data,
          });
        }
        return exchangeClient.withdraw3({
          amount: params.amount,
          destination: userAddress,
        });
      });
      // A first transfer can change the reserve required on the next one.
      if (needsReserve) {
        this._withdrawReserveCache.delete(userAddress.toLowerCase());
      }
      defaultLogger.perp.hyperliquid.withdraw({
        ...context,
        tradingUiMode: params.tradingUiMode ?? 'pro',
        request: { ...safeWithdrawParams, route, sourceDex },
        response: { success: true },
        ...buildHyperLiquidLogResult({ startedAt }),
      });
    } catch (error) {
      defaultLogger.perp.hyperliquid.withdraw({
        ...context,
        tradingUiMode: params.tradingUiMode ?? 'pro',
        request: { ...safeWithdrawParams, route, sourceDex },
        response: extractHyperLiquidErrorResponse<IApiErrorResponse>(error),
        error: serializeHyperLiquidError(error),
        ...buildHyperLiquidLogResult({ startedAt, error }),
      });
      throw error;
    }
  }
}
