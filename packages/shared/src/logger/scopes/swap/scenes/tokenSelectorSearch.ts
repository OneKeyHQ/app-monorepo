import type {
  ESwapDirectionType,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';

import { BaseScene } from '../../../base/baseScene';
import { LogToLocal, LogToServer } from '../../../base/decorators';

export class TokenSelectorSearchScene extends BaseScene {
  /**
   * Token selector search after its results load. Logs an explicit allowlist
   * and never the typed text: a search box takes anything a user pastes.
   */
  @LogToServer()
  @LogToLocal({ level: 'info' })
  public swapTokenSelectorSearch({
    resultCount,
    networkId,
    networkName,
    network,
    tokenRole,
    tokenListType,
    direction,
    from,
  }: {
    resultCount: number;
    networkId: string;
    networkName: string;
    network?: string;
    tokenRole?: string;
    tokenListType?: string;
    direction: ESwapDirectionType;
    from?: ESwapTabSwitchType | 'pro';
  }) {
    return {
      resultCount,
      networkId,
      networkName,
      network,
      tokenRole,
      tokenListType,
      direction,
      from,
    };
  }
}
