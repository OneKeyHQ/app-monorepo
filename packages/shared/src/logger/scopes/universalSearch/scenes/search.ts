import { SEARCH_ITEM_ID } from '@onekeyhq/shared/src/consts/discovery';
import { EUniversalSearchType } from '@onekeyhq/shared/types/search';

import { BaseScene } from '../../../base/baseScene';
import { LogToLocal, LogToServer } from '../../../base/decorators';
import { getSearchTypeTrackingName } from '../types';

import type {
  ISearchResultClickParams,
  IUniversalSearchParams,
} from '../types';

// Rows from the user's own wallet: their IDs and labels are account IDs,
// addresses, account names and held tokens.
const WALLET_RESULT_TYPES = new Set<EUniversalSearchType>([
  EUniversalSearchType.Address,
  EUniversalSearchType.AccountAssets,
]);

export class SearchScene extends BaseScene {
  /**
   * Track when user performs a search
   * Includes per-type result breakdown for exposure/reach rate analysis.
   * Only these aggregate fields are logged: the query itself can be a wallet
   * address or an account name.
   */
  @LogToServer()
  @LogToLocal({ level: 'info' })
  public universalSearchQuery({
    source,
    resultCount,
    exposedTypes,
  }: IUniversalSearchParams) {
    return { source, resultCount, exposedTypes };
  }

  /**
   * Track when user clicks a search result
   * Represents completed feature reach. Logs the result type, and the row's
   * ID and title only when they do not identify the user's wallet or repeat
   * the query.
   */
  @LogToServer()
  @LogToLocal({ level: 'info' })
  public universalSearchClick({
    source,
    type,
    itemId,
    itemTitle,
  }: ISearchResultClickParams) {
    const trackingType = getSearchTypeTrackingName(type);
    if (WALLET_RESULT_TYPES.has(type)) {
      return { source, type: trackingType };
    }
    // The web search row is titled with the query.
    if (type === EUniversalSearchType.Dapp && itemId === SEARCH_ITEM_ID) {
      return { source, type: trackingType, itemId };
    }
    return { source, type: trackingType, itemId, itemTitle };
  }
}
