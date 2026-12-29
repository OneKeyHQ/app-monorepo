import { pick } from 'lodash';

import type { ESwapTwapFormError } from '@onekeyhq/shared/src/utils/swapTwapUtils';
import type { ITwapProtectionAnalytics } from '@onekeyhq/shared/types/swap/reviewAnalytics';
import type { ESwapTwapOrderStatus } from '@onekeyhq/shared/types/swap/twapTypes';

import { BaseScene } from '../../../base/baseScene';
import { LogToServer } from '../../../base/decorators';

export type ITwapSubmitStage =
  | 'prepare'
  | 'wrap'
  | 'resetApprove'
  | 'approve'
  | 'create'
  | 'persist';

export type ITwapFormState =
  | ESwapTwapFormError
  | 'start'
  | 'ready'
  | 'noWallet'
  | 'noAddress'
  | 'unsupportedPair'
  | 'noQuote'
  | 'quoteError'
  | 'highProtection';

export type ITwapOrderAction =
  | {
      action: 'switchTab';
      tab: 'open' | 'history' | 'positions';
      source: 'desktop' | 'native' | 'historyDialog';
    }
  | {
      action: 'detail';
      source: 'desktop' | 'native' | 'historyDialog' | 'unknown';
      tab: 'open' | 'history';
      orderStatus: ESwapTwapOrderStatus;
    }
  | { action: 'warning'; reason: 'insufficient balance' | 'allowance' }
  | {
      action:
        | 'cancelOpen'
        | 'cancelConfirm'
        | 'approveConfirm'
        | 'explorer'
        | 'support';
    }
  | {
      action: 'cancelResult' | 'approveResult';
      status:
        | 'submitted'
        | 'rejected'
        | 'failed'
        | 'unnecessary'
        | 'unverified'
        | 'recordFailed';
    };

export type ITwapInteraction =
  | { action: 'partsChange'; numberOfParts: number }
  | { action: 'intervalChange'; intervalSeconds: number }
  | {
      action: 'protectionConfirm' | 'protectionUncheck';
      checked: boolean;
      changedAtMs: number;
      protectionRange: number;
    }
  | {
      action: 'chartOpen' | 'chartReverse' | 'chartRetry' | 'rateReverse';
      layout: 'inline' | 'dialog';
    }
  | {
      action: 'chartPeriod';
      layout: 'inline' | 'dialog';
      fromPeriod: string;
      toPeriod: string;
    };

export class SwapTwapScene extends BaseScene {
  @LogToServer()
  public enterSwapTwap(params: {
    visitId: string;
    source: 'tab' | 'route' | 'tradeAgain' | 'default';
    layout: 'desktop' | 'tablet' | 'compact';
    isPrefilled: boolean;
  }) {
    return pick(params, ['visitId', 'source', 'layout', 'isPrefilled']);
  }

  @LogToServer()
  public swapTwapForm(params: {
    visitId: string;
    state: ITwapFormState;
    networkId?: string;
  }) {
    return pick(params, ['visitId', 'state', 'networkId']);
  }

  @LogToServer()
  public swapTwapSubmitResult(
    params: ITwapProtectionAnalytics & {
      reviewSessionId: string;
      attempt: number;
      stage: ITwapSubmitStage;
      status:
        | 'recorded'
        | 'pending'
        | 'rejected'
        | 'failed'
        | 'interrupted'
        | 'gasShortfall';
      hasTxId?: boolean;
      durationMs: number;
    },
  ) {
    return pick(params, [
      'reviewSessionId',
      'attempt',
      'stage',
      'status',
      'hasTxId',
      'durationMs',
      'protectionMode',
      'protectionRange',
      'highProtectionConfirmed',
      'highProtectionConfirmedAtMs',
    ]);
  }

  @LogToServer()
  public swapTwapOrderAction(
    params: ITwapOrderAction & { networkId?: string },
  ) {
    return pick(params, [
      'action',
      'networkId',
      'source',
      'tab',
      'orderStatus',
      'reason',
      'status',
    ]);
  }

  @LogToServer()
  public swapTwapInteraction(params: { visitId: string } & ITwapInteraction) {
    return pick(params, [
      'action',
      'visitId',
      'layout',
      'checked',
      'changedAtMs',
      'protectionRange',
      'fromPeriod',
      'toPeriod',
      'numberOfParts',
      'intervalSeconds',
    ]);
  }
}
