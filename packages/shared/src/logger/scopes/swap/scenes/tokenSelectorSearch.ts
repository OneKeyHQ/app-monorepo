import type {
  ESwapDirectionType,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';

import { BaseScene } from '../../../base/baseScene';
import { LogToLocal, LogToServer } from '../../../base/decorators';

export class TokenSelectorSearchScene extends BaseScene {
  @LogToServer()
  @LogToLocal({ level: 'info' })
  public swapTokenSelectorSearch({
    query: _query,
    ...params
  }: {
    query: string;
    resultCount: number;
    networkId: string;
    networkName: string;
    network?: string;
    tokenRole?: string;
    tokenListType?: string;
    direction: ESwapDirectionType;
    from?: ESwapTabSwitchType | 'pro';
  }) {
    return params;
  }
}
