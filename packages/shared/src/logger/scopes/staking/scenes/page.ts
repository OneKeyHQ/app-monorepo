import type { IToken } from '@onekeyhq/shared/types/token';

import { BaseScene } from '../../../base/baseScene';
import { LogToLocal, LogToServer } from '../../../base/decorators';

const diagnosticErrorNames = new Set([
  'AbortError',
  'AxiosError',
  'CanceledError',
  'Error',
  'OneKeyLocalError',
  'TypeError',
]);
const diagnosticErrorCodes = new Set([
  'ECONNABORTED',
  'ERR_BAD_REQUEST',
  'ERR_BAD_RESPONSE',
  'ERR_CANCELED',
  'ERR_NETWORK',
  'ETIMEDOUT',
]);
const localAttemptId =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

// The design the screen showed, on the Earn funnel events: D in the window
// (non-native, 768 px and wider), P on native and in narrower windows. A
// non-native platform can show either, so the platform alone can't tell
// them apart (12-06, PHONE-BUILD-PLAN §5 Q7)
export type IEarnAnalyticsLayout = 'D' | 'P';

export class PageScene extends BaseScene {
  // OK-59196: first-trade risk disclaimer tracking
  @LogToServer()
  @LogToLocal()
  public earnRiskDisclaimerAgree({
    stakingProtocol,
    tokenSymbol,
    networkId,
  }: {
    stakingProtocol: string;
    tokenSymbol: string;
    networkId?: string;
  }) {
    return { stakingProtocol, tokenSymbol, networkId };
  }

  @LogToServer()
  @LogToLocal()
  public earnRiskDisclaimerReject({
    stakingProtocol,
    tokenSymbol,
    networkId,
  }: {
    stakingProtocol: string;
    tokenSymbol: string;
    networkId?: string;
  }) {
    return { stakingProtocol, tokenSymbol, networkId };
  }

  @LogToServer()
  @LogToLocal()
  public staking({
    token,
    stakingProtocol,
    layout,
  }: {
    token?: IToken;
    stakingProtocol: string;
    layout?: IEarnAnalyticsLayout;
  }) {
    return {
      tokenSymbol: token?.symbol,
      tokenAddress: token?.address,
      stakingProtocol,
      layout,
    };
  }

  @LogToServer()
  @LogToLocal()
  public unstaking({
    token,
    stakingProtocol,
    layout,
  }: {
    token?: IToken;
    stakingProtocol: string;
    layout?: IEarnAnalyticsLayout;
  }) {
    return {
      tokenSymbol: token?.symbol,
      tokenAddress: token?.address,
      stakingProtocol,
      layout,
    };
  }

  @LogToServer()
  @LogToLocal()
  public enterEarn(params?: { layout?: IEarnAnalyticsLayout }) {
    return { ...params };
  }

  @LogToServer()
  @LogToLocal()
  public earnModeSwitch(params: {
    mode: 'earn' | 'borrow';
    switchType: 'default' | 'tap' | 'swipe';
    layout?: IEarnAnalyticsLayout;
  }) {
    return params;
  }

  @LogToServer()
  @LogToLocal()
  public selectAsset({
    tokenSymbol,
    layout,
  }: {
    tokenSymbol: string;
    layout?: IEarnAnalyticsLayout;
  }) {
    return {
      tokenSymbol,
      layout,
    };
  }

  @LogToServer()
  @LogToLocal()
  public selectProvider({
    network,
    stakeProvider,
    layout,
  }: {
    network: string;
    stakeProvider: string;
    layout?: IEarnAnalyticsLayout;
  }) {
    return {
      network,
      stakeProvider,
      layout,
    };
  }

  @LogToLocal()
  public permitSignError({ error }: { error: string }) {
    return {
      error,
    };
  }

  @LogToLocal({ level: 'warn' })
  public workflowDiagnostic(
    {
      flow,
      step,
      reason,
      attemptId,
      networkId,
    }: {
      flow: 'earn' | 'borrow' | 'funding' | 'withdrawal' | 'confirmation';
      step: string;
      reason?: string;
      attemptId?: string;
      networkId?: string;
    },
    error?: unknown,
  ) {
    let errorName: string | undefined;
    let errorCode: number | string | undefined;
    try {
      const name = error instanceof Error ? error.name : undefined;
      if (name && diagnosticErrorNames.has(name)) errorName = name;
      const code =
        error && typeof error === 'object'
          ? (Object.getOwnPropertyDescriptor(error, 'code')?.value as unknown)
          : undefined;
      if (
        (typeof code === 'number' &&
          Number.isSafeInteger(code) &&
          ((code >= 100 && code <= 599) ||
            (code >= 70_000 && code <= 79_999) ||
            (code >= -32_768 && code <= -32_000) ||
            (code >= 4001 && code <= 4999))) ||
        (typeof code === 'string' && diagnosticErrorCodes.has(code))
      ) {
        errorCode = code;
      }
    } catch {
      // Unrecognized error objects can still be diagnosed from the call-site reason.
    }
    return {
      flow,
      step,
      reason,
      attemptId:
        typeof attemptId === 'string' && localAttemptId.test(attemptId)
          ? attemptId
          : undefined,
      networkId:
        typeof networkId === 'string' &&
        /^[a-z0-9]{1,20}--[0-9]{1,16}$/u.test(networkId)
          ? networkId
          : undefined,
      errorName,
      errorCode,
    };
  }
}
