import type { IPerpsTradingUiMode } from '@onekeyhq/shared/types/hyperliquid/types';

import { BaseScene } from '../../../base/baseScene';
import {
  LogToLocal,
  LogToLocalDevOnly,
  LogToServer,
} from '../../../base/decorators';

import type {
  EPerpPageEnterSource,
  IPerpAccountStatusParams,
  IPerpShareActionClickParams,
  IPerpShareParams,
  IPerpTradeButtonClickParams,
  IPerpTradingModeSwitchParams,
} from '../type';

export type IPerpSplitStorageFailure =
  | { stage: 'prepareTimeout'; errorName: 'Timeout' }
  | {
      stage: 'prepareReadFailed' | 'prepareLatePrimeFailed';
      errorName: 'ReadFailed';
    }
  | {
      stage: 'splitWriteRejected' | 'splitRemovalRejected';
      errorName: 'CommitRejected';
    }
  | { stage: 'splitManifestUnconfirmed'; errorName: 'MissingRecord' }
  | { stage: 'splitFlushFailed'; errorName: 'FlushFailed' }
  | { stage: 'coreWriteFailed'; errorName: 'WriteFailed' };

export class CommonScene extends BaseScene {
  /** One Perps perf census window; only written when the census is enabled locally. */
  @LogToLocalDevOnly({ level: 'info' })
  public perpPerfCensus(params: { line: string }) {
    return params;
  }

  /**
   * A Perps split-storage step that failed and fell back to a cache miss or
   * the legacy record. Carries only the stage and the error class, never
   * keys, addresses or cached content.
   */
  @LogToLocal({ level: 'warn' })
  public perpSplitStorageFailed({
    stage,
    errorName,
  }: IPerpSplitStorageFailure) {
    return { stage, errorName };
  }

  @LogToLocal({ level: 'warn' })
  public assetCtxsSnapshotRequestFailed({
    stage,
    errorName,
  }: {
    stage: 'mount' | 'patchMismatch';
    errorName:
      | 'AbortError'
      | 'TimeoutError'
      | 'TypeError'
      | 'Error'
      | 'Unknown';
  }) {
    return { stage, errorName };
  }

  /** Track opening the mode selector, including visits without a switch. */
  @LogToServer()
  @LogToLocal({ level: 'info' })
  public perpTradingModeSelectorOpen(params: {
    tradingUiMode: IPerpsTradingUiMode;
  }) {
    return params;
  }

  /** Track confirmed changes and the entry that led to professional mode. */
  @LogToServer()
  @LogToLocal({ level: 'info' })
  public perpTradingModeSwitch(params: IPerpTradingModeSwitchParams) {
    return params;
  }

  /** Track the entry click before preparing share data. */
  @LogToServer()
  @LogToLocal({ level: 'info' })
  public perpShareClick(params: IPerpShareParams) {
    return params;
  }

  /** Track each share dialog opening once. */
  @LogToServer()
  @LogToLocal({ level: 'info' })
  public perpShareDialogOpen(params: IPerpShareParams) {
    return params;
  }

  /** Track action intent, not successful delivery to a share destination. */
  @LogToServer()
  @LogToLocal({ level: 'info' })
  public perpShareActionClick(params: IPerpShareActionClickParams) {
    return params;
  }

  @LogToServer()
  @LogToLocal({ level: 'info' })
  public perpPageView({
    source,
    walletType,
  }: {
    source: EPerpPageEnterSource;
    walletType: string;
  }) {
    return { source, walletType, pageName: 'Perp' };
  }

  @LogToServer()
  @LogToLocal({ level: 'info' })
  public perpTradeButtonClick(params: IPerpTradeButtonClickParams) {
    return params;
  }

  @LogToServer()
  @LogToLocal({ level: 'info' })
  public perpAccountStatus(params: IPerpAccountStatusParams) {
    return params;
  }

  @LogToServer()
  @LogToLocal({ level: 'info' })
  public perpWebviewPlaceOrder({
    userAddress,
    chainId,
    builderAddress,
    builderFee,
    grouping,
    orders,
    nonce,
    errorMessage,
    walletType,
    status,
    errorCode,
  }: {
    userAddress: string;
    chainId: string;
    builderAddress: string;
    builderFee: number;
    grouping: string;
    orders: object[];
    nonce: number;
    errorMessage: string;
    walletType: string;
    status: 'success' | 'fail';
    errorCode?: string;
  }) {
    void userAddress;
    const result = {
      chainId,
      builder: {
        b: builderAddress,
        f: builderFee,
      },
      grouping,
      orders,
      nonce,
      errorMessage,
      walletType,
      status,
      errorCode,
    };
    return result;
  }
}
