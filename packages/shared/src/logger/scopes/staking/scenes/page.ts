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
  }: {
    token?: IToken;
    stakingProtocol: string;
  }) {
    return {
      tokenSymbol: token?.symbol,
      tokenAddress: token?.address,
      stakingProtocol,
    };
  }

  @LogToServer()
  @LogToLocal()
  public unstaking({
    token,
    stakingProtocol,
  }: {
    token?: IToken;
    stakingProtocol: string;
  }) {
    return {
      tokenSymbol: token?.symbol,
      tokenAddress: token?.address,
      stakingProtocol,
    };
  }

  @LogToServer()
  @LogToLocal()
  public enterEarn() {
    return {};
  }

  @LogToServer()
  @LogToLocal()
  public earnModeSwitch(params: {
    mode: 'earn' | 'borrow';
    switchType: 'default' | 'tap' | 'swipe';
  }) {
    return params;
  }

  @LogToServer()
  @LogToLocal()
  public selectAsset({ tokenSymbol }: { tokenSymbol: string }) {
    return {
      tokenSymbol,
    };
  }

  @LogToServer()
  @LogToLocal()
  public selectProvider({
    network,
    stakeProvider,
  }: {
    network: string;
    stakeProvider: string;
  }) {
    return {
      network,
      stakeProvider,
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
