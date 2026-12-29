import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import { sanitizeSolanaTxDiagnosticEvent } from '@onekeyhq/shared/src/utils/solanaTxDiagnostics';
import type { EUtxoSelectionStrategy } from '@onekeyhq/shared/types/send';
import type { ISolanaTxDiagnosticEvent } from '@onekeyhq/shared/types/solanaTxDiagnostics';

import { BaseScene } from '../../../base/baseScene';
import { LogToLocal, LogToServer } from '../../../base/decorators';
import { NO_LOG_OUTPUT } from '../../../types';

import type {
  IGasAccountActionParams,
  IGasAccountAnalyticsContext,
  ISendCexDepositWarningActionParams,
  ISendCexDepositWarningContext,
} from '../types';
import type { IDeviceType } from '@onekeyfe/hd-core';

type ISendMode = 'public' | 'private';
type IPrivateSendQuoteStatus = 'success' | 'failed';
type IPrivateSendFinalStatus = 'done' | 'failed';

interface ISendModeSwitchParams {
  fromMode: ISendMode;
  toMode: ISendMode;
  network: string | undefined;
  tokenSymbol: string | undefined;
}

interface ISendPrivateQuoteParams {
  status: IPrivateSendQuoteStatus;
  provider: string | undefined;
  network: string | undefined;
  tokenSymbol: string | undefined;
  receivedTokenSymbol: string | undefined;
  sendAmount: string | undefined;
  estimatedReceived: string | undefined;
  arrivalEta: string | number | undefined;
  message: string | undefined;
}

interface ISendPrivateValueDropWarningParams {
  dropPercent: number | undefined;
  provider: string | undefined;
  network: string | undefined;
  tokenSymbol: string | undefined;
  receivedTokenSymbol: string | undefined;
}

interface ISendPrivateCreateOrderParams {
  walletType: string | undefined;
  provider: string | undefined;
  network: string | undefined;
  tokenSymbol: string | undefined;
  receivedTokenSymbol: string | undefined;
  sendAmount: string | undefined;
  sendValue: string | undefined;
  estimatedReceived: string | undefined;
}

// The deposit to the user's Binance account. The network and the coin
// only: never the link, the return nonce or an address.
interface IBinanceDepositEventContext {
  network: string;
  tokenSymbol: string | undefined;
}

interface ISendPrivateOrderFinalStatusParams {
  orderId: string | undefined;
  finalStatus: IPrivateSendFinalStatus;
  failedReason: string | undefined;
  provider: string | undefined;
  network: string | undefined;
  tokenSymbol: string | undefined;
  receivedTokenSymbol: string | undefined;
  sendAmount: string | undefined;
  receivedAmount: string | undefined;
  duration: number | undefined;
}

export class SendScene extends BaseScene {
  @LogToLocal()
  public solanaTxDiagnostic(params: ISolanaTxDiagnosticEvent) {
    return sanitizeSolanaTxDiagnosticEvent(params) ?? NO_LOG_OUTPUT;
  }

  private _sendFlowId: string | undefined;

  private _addressInputMethod: string | undefined;

  get sendFlowId() {
    return this._sendFlowId;
  }

  startNewFlow(sendFlowId = generateUUID()) {
    this._sendFlowId = sendFlowId;
    this._addressInputMethod = undefined;
    return this._sendFlowId;
  }

  clearFlow() {
    this._sendFlowId = undefined;
    this._addressInputMethod = undefined;
  }

  @LogToLocal()
  public coinControlSelected({
    network,
    selectedUtxoCount,
    totalUtxoCount,
    selectedUtxoKeys,
  }: {
    network: string | undefined;
    selectedUtxoCount: number;
    totalUtxoCount: number;
    selectedUtxoKeys: string[];
  }) {
    return {
      network,
      selectedUtxoCount,
      totalUtxoCount,
      selectedUtxoKeys,
    };
  }

  @LogToLocal()
  public coinControlResult({
    network,
    inputCount,
    outputCount,
    fee,
    txSize,
    strategy,
  }: {
    network: string | undefined;
    inputCount: number | undefined;
    outputCount: number | undefined;
    fee: string | number | undefined;
    txSize: number | undefined;
    strategy: EUtxoSelectionStrategy | undefined;
  }) {
    return {
      network,
      inputCount,
      outputCount,
      fee,
      txSize,
      strategy,
    };
  }

  @LogToServer()
  public sendSelect({
    network,
    tokenType,
    tokenSymbol,
    tokenAddress,
  }: {
    network: string | undefined;
    tokenType: string | undefined;
    tokenSymbol: string | undefined;
    tokenAddress: string | undefined;
  }) {
    this.startNewFlow();
    return {
      sendFlowId: this._sendFlowId,
      network,
      tokenType,
      tokenSymbol,
      tokenAddress,
    };
  }

  @LogToServer()
  public amountInput({
    tokenType,
    tokenSymbol,
    tokenAddress,
  }: {
    tokenType: string | undefined;
    tokenSymbol: string | undefined;
    tokenAddress: string | undefined;
  }) {
    return {
      sendFlowId: this._sendFlowId,
      tokenType,
      tokenSymbol,
      tokenAddress,
    };
  }

  @LogToServer()
  public addressInput({
    addressInputMethod,
  }: {
    addressInputMethod: string | undefined;
  }) {
    this._addressInputMethod = addressInputMethod;
    return {
      sendFlowId: this._sendFlowId,
      addressInputMethod,
    };
  }

  @LogToServer()
  public sendConfirm({
    walletType,
    deviceType,
    network,
    txnType,
    interactContract,
    tokenType,
    tokenSymbol,
    tokenAddress,
    feeToken,
    feeFiatValue,
    txnParseType,
    txnOrigin,
    addressInputMethod,
    tronIsResourceRentalNeeded,
    tronIsResourceRentalEnabled,
    tronIsSwapTrxEnabled,
    tronPayCoinCode,
    tronUseCredit,
    tronUseRedemptionCode,
    tronIsCreditAutoClaimed,
  }: {
    walletType: string;
    deviceType: IDeviceType | undefined;
    network: string | undefined;
    txnType: string | undefined;
    txnParseType: string | undefined;
    txnOrigin: string | undefined;
    interactContract: string | undefined;
    tokenType: string | undefined;
    tokenSymbol: string | undefined;
    tokenAddress: string | undefined;
    feeToken: string | undefined;
    feeFiatValue: string | undefined;
    addressInputMethod?: string | undefined;
    tronIsResourceRentalNeeded: boolean | undefined;
    tronIsResourceRentalEnabled: boolean | undefined;
    tronIsSwapTrxEnabled: boolean | undefined;
    tronPayCoinCode: string | undefined;
    tronUseCredit: boolean | undefined;
    tronUseRedemptionCode: boolean | undefined;
    tronIsCreditAutoClaimed: boolean | undefined;
  }) {
    const result = {
      walletType,
      deviceType,
      sendFlowId: this._sendFlowId,
      network,
      txnType,
      txnParseType,
      txnOrigin,
      interactContract,
      tokenType,
      tokenSymbol,
      tokenAddress,
      feeToken,
      feeFiatValue,
      addressInputMethod: addressInputMethod ?? this._addressInputMethod,
      tronIsResourceRentalNeeded,
      tronIsResourceRentalEnabled,
      tronIsSwapTrxEnabled,
      tronPayCoinCode,
      tronUseCredit,
      tronUseRedemptionCode,
      tronIsCreditAutoClaimed,
    };
    this.clearFlow();
    return result;
  }

  @LogToServer()
  @LogToLocal()
  public quickSelectTap({
    network,
    tab,
    recipientType,
    isSearchMode,
    searchKeyLength,
    matchCount,
  }: {
    network: string | undefined;
    tab: 'recent' | 'account' | 'addressBook';
    recipientType: 'walletAccount' | 'addressBook' | 'recentRecipient';
    isSearchMode: boolean;
    searchKeyLength: number;
    matchCount: number;
  }) {
    return {
      sendFlowId: this._sendFlowId,
      network,
      tab,
      recipientType,
      isSearchMode,
      searchKeyLength,
      matchCount,
    };
  }

  @LogToServer()
  @LogToLocal()
  public quickSelectNavigation({
    network,
    tab,
    skippedToAmount,
  }: {
    network: string | undefined;
    tab: 'recent' | 'account' | 'addressBook';
    skippedToAmount: boolean;
  }) {
    return {
      sendFlowId: this._sendFlowId,
      network,
      tab,
      skippedToAmount,
    };
  }

  @LogToServer()
  @LogToLocal()
  public quickSelectTabSwitch({
    network,
    fromTab,
    toTab,
    isAutoSwitch,
  }: {
    network: string | undefined;
    fromTab: 'recent' | 'account' | 'addressBook';
    toTab: 'recent' | 'account' | 'addressBook';
    isAutoSwitch: boolean;
  }) {
    return {
      sendFlowId: this._sendFlowId,
      network,
      fromTab,
      toTab,
      isAutoSwitch,
    };
  }

  @LogToServer()
  public sendModeSwitch(params: ISendModeSwitchParams) {
    return params;
  }

  @LogToServer()
  public sendPrivateQuote(params: ISendPrivateQuoteParams) {
    return params;
  }

  @LogToServer()
  public sendPrivateValueDropWarning(
    params: ISendPrivateValueDropWarningParams,
  ) {
    return params;
  }

  @LogToServer()
  public sendCexDepositWarningShow(params: ISendCexDepositWarningContext) {
    return {
      sendFlowId: this._sendFlowId,
      ...params,
    };
  }

  @LogToServer()
  public sendCexDepositWarningAction(
    params: ISendCexDepositWarningActionParams,
  ) {
    return {
      sendFlowId: this._sendFlowId,
      ...params,
    };
  }

  @LogToServer()
  public sendPrivateCreateOrder(params: ISendPrivateCreateOrderParams) {
    return params;
  }

  @LogToServer()
  public sendPrivateOrderFinalStatus(
    params: ISendPrivateOrderFinalStatusParams,
  ) {
    return params;
  }

  @LogToServer()
  @LogToLocal()
  public quickSelectSearchNoResult({
    network,
    searchKeyLength,
  }: {
    network: string | undefined;
    searchKeyLength: number;
  }) {
    return {
      sendFlowId: this._sendFlowId,
      network,
      searchKeyLength,
    };
  }

  @LogToServer()
  public binanceDepositEntryShow(params: IBinanceDepositEventContext) {
    return { sendFlowId: this._sendFlowId, ...params };
  }

  @LogToServer()
  public binanceDepositStart(
    params: IBinanceDepositEventContext & { trigger: 'entry' | 'tryAgain' },
  ) {
    return { sendFlowId: this._sendFlowId, ...params };
  }

  @LogToServer()
  public binanceDepositOpen(
    params: IBinanceDepositEventContext & { isReopen: boolean },
  ) {
    return { sendFlowId: this._sendFlowId, ...params };
  }

  // deepLink: brought back by Binance; relaunch: the same, but the system
  // had closed the app meanwhile; manual: came back without the return link.
  @LogToServer()
  public binanceDepositReturn(
    params: IBinanceDepositEventContext & {
      returnType: 'deepLink' | 'relaunch' | 'manual';
    },
  ) {
    return { sendFlowId: this._sendFlowId, ...params };
  }

  // Confirmed in Binance, but the return never reached this phone.
  @LogToServer()
  public binanceDepositNotReturned(params: IBinanceDepositEventContext) {
    return { sendFlowId: this._sendFlowId, ...params };
  }

  @LogToServer()
  public binanceDepositAddressReceived(
    params: IBinanceDepositEventContext & { isResumed: boolean },
  ) {
    return { sendFlowId: this._sendFlowId, ...params };
  }

  // reason: why the session ended, `create_failed` when the create got no
  // answer, or `request_rejected` with the code a request was refused with.
  @LogToServer()
  public binanceDepositFail(
    params: IBinanceDepositEventContext & {
      reason: string;
      errorCode?: number;
    },
  ) {
    return { sendFlowId: this._sendFlowId, ...params };
  }

  // The check right before signing: conflict, an address no longer valid,
  // nothing decided (no answer, a pause, the rate limit: see errorCode), or a
  // Max send that fell below Binance's minimum once its fee was taken out.
  @LogToServer()
  public binanceDepositVerifyFail(
    params: IBinanceDepositEventContext & {
      type: 'conflict' | 'invalid' | 'unavailable' | 'below_minimum';
      errorCode?: number;
    },
  ) {
    return { sendFlowId: this._sendFlowId, ...params };
  }

  @LogToServer()
  public gasAccountDecision(params: IGasAccountAnalyticsContext) {
    return params;
  }

  @LogToServer()
  public gasAccountAction(params: IGasAccountActionParams) {
    return params;
  }

  @LogToServer()
  public insufficientFeeOnConfirm(
    params: {
      network: string | undefined;
      tokenSymbol: string | undefined;
      fillUpAmount: string | undefined;
      feeType: 'native' | 'token';
    } & Partial<Omit<IGasAccountAnalyticsContext, 'network'>>,
  ) {
    return {
      sendFlowId: this._sendFlowId,
      ...params,
    };
  }

  @LogToLocal()
  public recentRecipientsSkipWrite({
    accountId,
    networkId,
    reason,
  }: {
    accountId: string;
    networkId: string;
    reason: 'unresolvedIdentity';
  }) {
    return {
      accountId,
      networkId,
      reason,
    };
  }

  @LogToLocal()
  public rawTxFetchFailed({
    network,
    txids,
    error,
    attemptNumber,
    retriesLeft,
  }: {
    network: string | undefined;
    txids: string[];
    error: string;
    attemptNumber: number;
    retriesLeft: number;
  }) {
    return {
      network,
      txids,
      error,
      attemptNumber,
      retriesLeft,
    };
  }

  // An approval's Wallet balance couldn't be read on chain, so the choice was left out. The reason is the app's own, never
  // the node's message, which can carry the account's address.
  @LogToLocal()
  public tokenApproveBalanceReadFailed({
    network,
    reason,
  }: {
    network: string;
    reason: 'rpcReadFailed';
  }) {
    return { network, reason };
  }

  @LogToLocal()
  public refTxFetchFailed({
    network,
    error,
  }: {
    network: string | undefined;
    error: string;
  }) {
    return {
      network,
      error,
    };
  }

  // Logged when a refTx field arrives empty and is read as 0 — the only trace
  // if that substitution was actually wrong.
  @LogToLocal()
  public refTxFieldDefaulted({
    network,
    txId,
    field,
  }: {
    network: string | undefined;
    txId: string;
    field: string;
  }) {
    return {
      network,
      txId,
      field,
    };
  }
}
