import type {
  IDustSweepEntry,
  IDustSweepReason,
} from '@onekeyhq/shared/types/swap/dustSweep';

import { BaseScene } from '../../../base/baseScene';
import { LogToServer } from '../../../base/decorators';

export class DustSweepScene extends BaseScene {
  @LogToServer()
  dustSweepPageVisited(params: {
    page: 'select' | 'progress';
    entry?: IDustSweepEntry;
    tokenCount: number;
    hiddenTokenCount: number;
  }) {
    return params;
  }

  @LogToServer()
  dustSweepAddHidden({ hiddenCount }: { hiddenCount: number }) {
    return { hiddenCount };
  }

  // The Home banner offering Dust sweep was closed for good.
  @LogToServer()
  dustSweepHomeBannerDismissed(params: { tokenCount: number }) {
    return params;
  }

  @LogToServer()
  dustSweepStart({
    network,
    tokenCount,
    slippage,
  }: {
    network: string;
    tokenCount: number;
    slippage: number;
  }) {
    return { network, tokenCount, slippage };
  }

  @LogToServer()
  dustSweepItemResult({
    network,
    status,
    reason,
  }: {
    network: string;
    status: 'success' | 'skipped' | 'failed';
    reason: IDustSweepReason | '';
  }) {
    return { network, status, reason };
  }

  @LogToServer()
  dustSweepResult({
    network,
    totalCount,
    successCount,
    skippedCount,
    failedCount,
    receiptAvailable,
    durationSec,
    endReason,
  }: {
    network: string;
    totalCount: number;
    successCount: number;
    skippedCount: number;
    failedCount: number;
    receiptAvailable: boolean;
    durationSec: number;
    endReason: 'completed' | 'stopped' | 'left';
  }) {
    return {
      network,
      totalCount,
      successCount,
      skippedCount,
      failedCount,
      receiptAvailable,
      durationSec,
      endReason,
    };
  }
}
