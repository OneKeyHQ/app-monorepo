// cspell:ignore rews
import { getSafeErrorIdentifiers } from '@onekeyhq/shared/src/utils/sensitiveErrorMessageUtils';
import { ERequestWalletTypeEnum } from '@onekeyhq/shared/types/account';
import { HYPERLIQUID_REFERRAL_CODE } from '@onekeyhq/shared/types/hyperliquid/perp.constants';
import type {
  IApiErrorResponse,
  IApiRequestError,
  IApiRequestResult,
  ICancelResponse,
  IModifyResponse,
  IOrderParams,
  IOrderRequest,
  IOrderResponse,
  ISuccessResponse,
  ITwapCancelResponse,
  ITwapOrderResponse,
} from '@onekeyhq/shared/types/hyperliquid/sdk';
import { ETriggerOrderType } from '@onekeyhq/shared/types/hyperliquid/types';
import type {
  IAgentApprovalRequest,
  IBuilderFeeRequest,
  ICancelTwapOrderParams,
  ILeverageUpdateRequest,
  IPerpsTradingUiMode,
  IPlaceTwapOrderParams,
  ISetReferrerRequest,
  ISpotDustingOptOutRequest,
  IUpdateIsolatedMarginRequest,
  IWithdrawParams,
} from '@onekeyhq/shared/types/hyperliquid/types';

import { BaseScene } from '../../../base/baseScene';
import { LogToLocal, LogToServer } from '../../../base/decorators';
import { NO_LOG_OUTPUT } from '../../../types';
import { redactErrorMessageForLocalLog } from '../../../utils/redactErrorMessage';

import type { IDeviceType } from '@onekeyfe/hd-core';

export interface IHyperLiquidAccountContext {
  accountAddress: string | null;
  exchangeAccountAddress: string | null;
  walletType: string;
}

export type IHyperLiquidEventStatus = 'success' | 'fail';

// Only fixed categories may cross the log boundary, including calls from RPC.
const REFERRAL_STEPS = [
  'start',
  'build_typed_data',
  'sign_message',
  'submit_request',
  'complete',
  'error',
] as const;
const REFERRAL_CONDITIONS = [
  'origin_and_action',
  'account_type',
  'user_role',
  'existing_referrer',
  'all_conditions',
  'banner_snoozed',
  'get_referral_info',
] as const;
const REFERRAL_ERRORS = [
  'invalid_signature',
  'action_cancelled',
  'api_non_ok',
  'binding_failed',
] as const;

export type IReferralBindingErrorCode = (typeof REFERRAL_ERRORS)[number];
export interface IReferralBindingStep {
  step: (typeof REFERRAL_STEPS)[number];
  errorCode?: IReferralBindingErrorCode;
}

function getReferralWalletType(walletType: string) {
  return (
    Object.values(ERequestWalletTypeEnum).find((type) => type === walletType) ??
    ERequestWalletTypeEnum.UNKNOWN
  );
}

export interface IHyperLiquidLogResult {
  status: IHyperLiquidEventStatus;
  duration: number;
  errorCode?: string;
}

export interface IHyperLiquidLogParams<TRequest, TResponse>
  extends IHyperLiquidAccountContext, IHyperLiquidLogResult {
  request: TRequest;
  response?: TResponse;
  error?: Record<string, unknown>;
  extra?: Record<string, unknown>;
  isFirstTime?: boolean;
  tradingUiMode?: IPerpsTradingUiMode;
  deviceType?: IDeviceType;
}

export type IHyperLiquidApiFailureEndpoint = 'info' | 'exchange';

export interface IHyperLiquidApiFailureLogParams extends Partial<IHyperLiquidAccountContext> {
  endpoint: IHyperLiquidApiFailureEndpoint;
  action: string;
  request?: unknown;
  response?: unknown;
  error?: Record<string, unknown>;
  message?: string;
  extra?: Record<string, unknown>;
}

const SENSITIVE_ACCOUNT_KEYS = new Set([
  'accountAddress',
  'exchangeAccountAddress',
  'expectedAccountAddress',
  'expectedSigner',
  'accountId',
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

function omitSensitiveAccountKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(omitSensitiveAccountKeys);
  }
  if (!isPlainObject(value)) {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !SENSITIVE_ACCOUNT_KEYS.has(key))
      .map(([key, nested]) => [key, omitSensitiveAccountKeys(nested)]),
  );
}

export type IHyperLiquidServerLogPayload<TRequest, TResponse> = Omit<
  IHyperLiquidLogParams<TRequest, TResponse>,
  'accountAddress' | 'exchangeAccountAddress' | 'request'
> & { request?: TRequest };

function getEventOutcome({
  walletType,
  status,
  duration,
  errorCode,
}: IHyperLiquidLogResult & { walletType: string }) {
  return {
    walletType,
    status,
    duration,
    ...(errorCode && { errorCode: redactErrorMessageForLocalLog(errorCode) }),
  };
}

function isSafeOrderExtraEntry(
  entry: [string, unknown],
): entry is [string, boolean | number | string] {
  const [key, value] = entry;
  switch (key) {
    case 'isMarket':
    case 'hasTp':
    case 'hasSl':
    case 'isSpot':
    case 'reduceOnly':
      return typeof value === 'boolean';
    case 'orderCount':
    case 'cancelCount':
      return (
        typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
      );
    case 'sizeSkew':
      return typeof value === 'number' && Number.isFinite(value);
    case 'tif':
      return value === 'Gtc' || value === 'Ioc' || value === 'Alo';
    case 'assetType':
      return value === 'perp' || value === 'spot';
    case 'triggerOrderType':
      return (
        value === ETriggerOrderType.TRIGGER_MARKET ||
        value === ETriggerOrderType.TRIGGER_LIMIT
      );
    case 'tpsl':
      return value === 'tp' || value === 'sl';
    default:
      return false;
  }
}

function getExchangeLogSummary<TRequest, TResponse>(
  params: IHyperLiquidLogParams<TRequest, TResponse>,
) {
  const { errorCode, ...outcome } = getEventOutcome(params);
  // buildHyperLiquidLogResult combines codes, statuses and error names in one field.
  const identifiers = getSafeErrorIdentifiers({
    code: errorCode,
    name: errorCode,
    className: errorCode,
  });
  const safeCode = identifiers.errorCode ?? identifiers.errorName;
  return {
    ...outcome,
    ...(safeCode && { errorCode: safeCode }),
    isFirstTime: params.isFirstTime,
    tradingUiMode: params.tradingUiMode,
    deviceType: params.deviceType,
  };
}

export function stripSensitiveFields<TRequest, TResponse>(
  params: IHyperLiquidLogParams<TRequest, TResponse>,
) {
  // Order IDs can appear in both successful responses and cancellation requests.
  const extra = Object.fromEntries(
    Object.entries(params.extra ?? {}).filter(isSafeOrderExtraEntry),
  );
  return {
    ...getExchangeLogSummary(params),
    ...(Object.keys(extra).length > 0 && { extra }),
  };
}

function getNonOrderLogPayload<TRequest, TResponse>(
  params: IHyperLiquidLogParams<TRequest, TResponse>,
): IHyperLiquidServerLogPayload<TRequest, TResponse> {
  // The exchange can echo the wallet or signer in multiple error fields.
  if (params.status === 'fail') {
    return getExchangeLogSummary(params);
  }
  const { accountAddress, exchangeAccountAddress, extra, ...rest } = params;
  void accountAddress;
  void exchangeAccountAddress;
  if (!extra) {
    return rest;
  }
  // Callers forward their raw params as extra.originalParams, so wallet
  // addresses nested there would otherwise bypass the top-level strip.
  return {
    ...rest,
    extra: omitSensitiveAccountKeys(extra) as Record<string, unknown>,
  };
}

export interface IHyperLiquidOrderRequestPayload {
  orders: IOrderParams[];
  grouping: IOrderRequest['grouping'];
  builder?: {
    b: `0x${string}`;
    f: number;
  } | null;
}

export class HyperLiquidScene extends BaseScene {
  @LogToLocal({ level: 'error' })
  public apiRequestFailure(params: IHyperLiquidApiFailureLogParams) {
    const { endpoint, action } = params;
    if (['setReferrer', 'userRole', 'referral'].includes(action)) {
      return { endpoint, action };
    }
    // Both requests and responses can identify the wallet in exported logs.
    return {
      endpoint,
      action,
      message: redactErrorMessageForLocalLog(params.message),
    };
  }

  @LogToServer()
  @LogToLocal({ level: 'error' })
  public preTransferCheckFailure(params: {
    reason: 'requestFailed' | 'invalidResponse' | 'restricted';
    httpStatus?: number;
    fallbackApplied: boolean;
  }) {
    return params;
  }

  @LogToServer()
  public setReferrer(
    params: IHyperLiquidLogParams<
      ISetReferrerRequest,
      IApiRequestResult | IApiErrorResponse
    >,
  ) {
    return getNonOrderLogPayload(params);
  }

  @LogToServer()
  public updateLeverage(
    params: IHyperLiquidLogParams<
      ILeverageUpdateRequest,
      { success: true } | IApiErrorResponse
    >,
  ) {
    return getNonOrderLogPayload(params);
  }

  @LogToServer()
  public updateIsolatedMargin(
    params: IHyperLiquidLogParams<
      IUpdateIsolatedMarginRequest,
      ISuccessResponse | IApiErrorResponse
    >,
  ) {
    return getNonOrderLogPayload(params);
  }

  @LogToServer()
  public approveBuilderFee(
    params: IHyperLiquidLogParams<
      IBuilderFeeRequest,
      IApiRequestResult | IApiErrorResponse
    >,
  ) {
    return getNonOrderLogPayload(params);
  }

  @LogToServer()
  public setSpotDustingOptOut(
    params: IHyperLiquidLogParams<
      ISpotDustingOptOutRequest,
      ISuccessResponse | IApiErrorResponse
    >,
  ) {
    return getNonOrderLogPayload(params);
  }

  @LogToServer()
  public approveAgent(
    params: IHyperLiquidLogParams<
      IAgentApprovalRequest,
      IApiRequestResult | IApiErrorResponse
    >,
  ) {
    return {
      ...getEventOutcome(params),
      extra: { operation: params.request.authorize ? 'authorize' : 'revoke' },
    };
  }

  @LogToServer()
  public removeAgent(
    params: IHyperLiquidLogParams<
      IAgentApprovalRequest,
      IApiRequestResult | IApiErrorResponse
    >,
  ) {
    return { ...getEventOutcome(params), extra: { operation: 'remove' } };
  }

  @LogToServer()
  public placeOrder(
    params: IHyperLiquidLogParams<
      IHyperLiquidOrderRequestPayload,
      IOrderResponse | IApiErrorResponse
    >,
  ) {
    return stripSensitiveFields(params);
  }

  @LogToServer()
  public placeSpotOrder(
    params: IHyperLiquidLogParams<
      IHyperLiquidOrderRequestPayload,
      IOrderResponse | IApiErrorResponse
    >,
  ) {
    return stripSensitiveFields(params);
  }

  @LogToServer()
  public orderOpen(
    params: IHyperLiquidLogParams<
      IHyperLiquidOrderRequestPayload,
      IOrderResponse | IApiErrorResponse
    >,
  ) {
    return stripSensitiveFields(params);
  }

  @LogToServer()
  public perpTermsAgree(params: {
    walletType: string;
    tradingUiMode?: IPerpsTradingUiMode;
  }) {
    return params;
  }

  @LogToServer()
  public perpTermsReject(params: {
    walletType: string;
    tradingUiMode?: IPerpsTradingUiMode;
  }) {
    return params;
  }

  @LogToServer()
  public ordersClose(
    params: IHyperLiquidLogParams<
      IHyperLiquidOrderRequestPayload,
      IOrderResponse | IApiErrorResponse
    >,
  ) {
    return stripSensitiveFields(params);
  }

  @LogToServer()
  public multiOrder(
    params: IHyperLiquidLogParams<
      IHyperLiquidOrderRequestPayload,
      IOrderResponse | IApiErrorResponse
    >,
  ) {
    return stripSensitiveFields(params);
  }

  @LogToServer()
  public setPositionTpsl(
    params: IHyperLiquidLogParams<
      IHyperLiquidOrderRequestPayload,
      IOrderResponse | IApiErrorResponse
    >,
  ) {
    return stripSensitiveFields(params);
  }

  @LogToServer()
  public orderTrigger(
    params: IHyperLiquidLogParams<
      IHyperLiquidOrderRequestPayload,
      IOrderResponse | IApiErrorResponse
    >,
  ) {
    return stripSensitiveFields(params);
  }

  @LogToServer()
  public cancelOrder(
    params: IHyperLiquidLogParams<
      { cancels: Array<{ a: number; o: number }> },
      ICancelResponse | IApiErrorResponse
    >,
  ) {
    return stripSensitiveFields(params);
  }

  @LogToServer()
  public modifyOrder(
    params: IHyperLiquidLogParams<
      { oid: number; order: IOrderParams; a?: true },
      IModifyResponse | IApiErrorResponse
    >,
  ) {
    return stripSensitiveFields(params);
  }

  @LogToServer()
  public twapOrder(
    params: IHyperLiquidLogParams<
      { twap: Omit<IPlaceTwapOrderParams, 'szDecimals'> },
      ITwapOrderResponse | IApiErrorResponse
    >,
  ) {
    return stripSensitiveFields(params);
  }

  @LogToServer()
  public twapCancel(
    params: IHyperLiquidLogParams<
      ICancelTwapOrderParams,
      ITwapCancelResponse | IApiErrorResponse
    >,
  ) {
    return stripSensitiveFields(params);
  }

  @LogToServer()
  public withdraw(
    params: IHyperLiquidLogParams<
      // The two new branch points: rails fail differently and charge
      // differently, and neither choice is visible anywhere else.
      Omit<IWithdrawParams, 'userAccountId' | 'userAddress'> & {
        route?: string;
        sourceDex?: string;
      },
      { success: true } | IApiErrorResponse
    >,
  ) {
    return getNonOrderLogPayload(params);
  }

  // ============ Referral Binding Flow Logs ============

  /**
   * Log referral promotion checkbox user interaction
   */
  @LogToServer()
  @LogToLocal()
  public referralCheckboxInteraction(params: {
    isChecked: boolean;
    action: 'shown' | 'checked' | 'unchecked';
    walletType: string;
  }) {
    const { action, isChecked, walletType } = params;
    if (
      !['shown', 'checked', 'unchecked'].includes(action) ||
      typeof isChecked !== 'boolean'
    ) {
      return NO_LOG_OUTPUT;
    }
    return { action, isChecked, walletType: getReferralWalletType(walletType) };
  }

  /**
   * Log referral binding flow step
   */
  @LogToLocal()
  public referralBindingStep({ step, errorCode }: IReferralBindingStep) {
    if (!REFERRAL_STEPS.includes(step)) return NO_LOG_OUTPUT;
    return {
      step,
      ...(step === 'error' &&
        errorCode &&
        REFERRAL_ERRORS.includes(errorCode) && { errorCode }),
    };
  }

  /**
   * Log referral binding result to server
   */
  @LogToServer()
  public referralBindingResult({
    success,
    errorCode,
    walletType,
  }: {
    success: boolean;
    errorCode?: IReferralBindingErrorCode;
    walletType: string;
  }) {
    if (typeof success !== 'boolean') return NO_LOG_OUTPUT;
    return {
      success,
      walletType: getReferralWalletType(walletType),
      referralCode: HYPERLIQUID_REFERRAL_CODE,
      ...(!success &&
        errorCode &&
        REFERRAL_ERRORS.includes(errorCode) && { errorMessage: errorCode }),
    };
  }

  /**
   * Log referral promotion condition check
   */
  @LogToLocal({ level: 'info' })
  public referralConditionCheck({
    condition,
    passed,
  }: {
    condition: (typeof REFERRAL_CONDITIONS)[number];
    passed: boolean;
  }) {
    if (!REFERRAL_CONDITIONS.includes(condition) || typeof passed !== 'boolean')
      return NO_LOG_OUTPUT;
    return { condition, passed };
  }

  // ============ WebSocket Subscription Lifecycle Logs ============

  /**
   * Defensive log for the socket "open" handler async body.
   * Emitted when the open handler's body throws/rejects — caught to prevent
   * unhandled rejection from escalating into a fatal RuntimeScheduler error.
   */
  @LogToLocal({ level: 'error' })
  public subscriptionSocketOpenError(params: { error: unknown }) {
    return params;
  }

  /**
   * Defensive log for the WS subscription message hot path.
   * Emitted when _handleSubscriptionData throws synchronously inside the
   * SDK's HyperliquidEventTarget dispatch. Hyperliquid streams up to ~10
   * L2 book updates per second; any uncaught throw here would propagate
   * via dispatchEvent → fatal RuntimeScheduler task → SIGABRT.
   */
  @LogToLocal({ level: 'error' })
  public subscriptionHandlerError(params: { type: string; error: unknown }) {
    return params;
  }

  /**
   * Trace log for socket transport dispose — fires when ServiceHyperliquid
   * tears down the rews ReconnectingWebSocket. Useful to correlate orphan
   * timer cleanup with rapid Perp/Discovery tab switching scenarios.
   */
  @LogToLocal({ level: 'info' })
  public subscriptionTransportDispose(params: { clientId: string }) {
    return params;
  }

  /**
   * Defensive log for inner SDK SubscriptionClient dispose errors.
   */
  @LogToLocal({ level: 'error' })
  public subscriptionInnerClientDisposeError(params: { error: unknown }) {
    return params;
  }

  /**
   * Local-only diagnostics for non-blocking cold-start market snapshot writes.
   */
  @LogToLocal({ level: 'error' })
  public cacheSnapshotError(params: {
    type:
      | 'active_asset_ctx_simple_db'
      | 'all_dexs_asset_ctxs_simple_db'
      | 'l2_book_simple_db'
      | 'l2_book_swr'
      | 'l2_book_ui_cache';
    error: unknown;
  }) {
    return params;
  }

  /**
   * Local-only diagnostics for non-blocking cold-start initialization steps.
   */
  @LogToLocal({ level: 'error' })
  public coldStartInitializationError(params: {
    type:
      | 'refresh_trading_meta'
      | 'refresh_spot_meta'
      | 'active_asset_ctx_snapshot'
      | 'active_asset_ctx_cache'
      | 'prewarm_subscriptions';
    coin?: string;
    error: unknown;
  }) {
    return params;
  }

  @LogToLocal({ level: 'info' })
  public coldStartBenchmark(params: {
    tag: 'PerpsColdStartBenchmark';
    label: string;
    elapsed: number;
    sessionId: number;
    detail?: Record<string, unknown>;
  }) {
    return params;
  }
}

export type IHyperLiquidOrderAction =
  | 'placeOrder'
  | 'placeSpotOrder'
  | 'orderOpen'
  | 'orderTrigger'
  | 'ordersClose'
  | 'multiOrder'
  | 'setPositionTpsl';

export function dispatchHyperLiquidOrderLog({
  scene,
  action,
  payload,
}: {
  scene: HyperLiquidScene;
  action?: IHyperLiquidOrderAction;
  payload: IHyperLiquidLogParams<
    IHyperLiquidOrderRequestPayload,
    IOrderResponse | IApiErrorResponse
  >;
}) {
  const resolvedAction = action ?? 'placeOrder';
  switch (resolvedAction) {
    case 'orderOpen':
      scene.orderOpen(payload);
      break;
    case 'ordersClose':
      scene.ordersClose(payload);
      break;
    case 'multiOrder':
      scene.multiOrder(payload);
      break;
    case 'setPositionTpsl':
      scene.setPositionTpsl(payload);
      break;
    case 'orderTrigger':
      scene.orderTrigger(payload);
      break;
    case 'placeSpotOrder':
      scene.placeSpotOrder(payload);
      break;
    case 'placeOrder':
    default:
      scene.placeOrder(payload);
      break;
  }
}

function normalizeHyperLiquidErrorCode(value: unknown): string | undefined {
  if (typeof value === 'string' || typeof value === 'number') {
    return String(value);
  }
  return undefined;
}

export function buildHyperLiquidLogResult({
  startedAt,
  error,
}: {
  startedAt: number;
  error?: unknown;
}): IHyperLiquidLogResult {
  if (!error) {
    return {
      status: 'success',
      duration: Math.max(0, Date.now() - startedAt),
    };
  }

  const requestError = error as IApiRequestError & {
    code?: unknown;
    status?: unknown;
  };
  const errorCode =
    normalizeHyperLiquidErrorCode(requestError.code) ??
    normalizeHyperLiquidErrorCode(requestError.status) ??
    (error instanceof Error ? error.name : undefined);

  return {
    status: 'fail',
    duration: Math.max(0, Date.now() - startedAt),
    ...(errorCode ? { errorCode } : {}),
  };
}

export function extractHyperLiquidErrorResponse<T>(
  error: unknown,
): T | undefined {
  const requestError = error as IApiRequestError | undefined;
  if (requestError?.response) {
    return requestError.response as unknown as T;
  }
  return undefined;
}

export function serializeHyperLiquidError(
  error: unknown,
): Record<string, unknown> | undefined {
  if (!error) {
    return undefined;
  }

  const result: Record<string, unknown> = {};

  if (error instanceof Error) {
    result.name = error.name;
    result.message = error.message;
  } else if (typeof error === 'string') {
    result.message = error;
  } else {
    result.message = String(error);
  }

  const requestError = error as IApiRequestError | undefined;
  if (requestError?.response) {
    result.response = requestError.response;
  }
  // @ts-expect-error
  if (typeof requestError?.status !== 'undefined') {
    // @ts-expect-error
    result.status = requestError.status;
  }
  // @ts-expect-error
  if ('code' in (requestError ?? {}) && requestError?.code) {
    // @ts-expect-error
    result.code = requestError.code;
  }

  return result;
}
