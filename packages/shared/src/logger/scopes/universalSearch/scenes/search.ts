import { SEARCH_ITEM_ID } from '@onekeyhq/shared/src/consts/discovery';
import { EUniversalSearchType } from '@onekeyhq/shared/types/search';

import { BaseScene } from '../../../base/baseScene';
import { LogToLocal, LogToServer } from '../../../base/decorators';
import { NO_LOG_OUTPUT } from '../../../types';
import { getSearchTypeTrackingName } from '../types';

import type {
  ISearchResultClickParams,
  IUniversalSearchParams,
} from '../types';

// Results matched against the user's own wallet are not part of these events.
const WALLET_RESULT_TYPES = new Set<EUniversalSearchType>([
  EUniversalSearchType.Address,
  EUniversalSearchType.AccountAssets,
]);
const WALLET_RESULT_TRACKING_NAMES = new Set(
  Array.from(WALLET_RESULT_TYPES, getSearchTypeTrackingName),
);

export class SearchScene extends BaseScene {
  /**
   * Track when user performs a search
   * Includes per-type result breakdown for exposure/reach rate analysis.
   * Logs only aggregate counts, without the query and the wallet's own matches.
   */
  @LogToServer()
  @LogToLocal({ level: 'info' })
  public universalSearchQuery({
    source,
    resultCount,
    exposedTypes,
  }: IUniversalSearchParams) {
    let walletResultCount = 0;
    const publicTypes = exposedTypes.split(',').filter((entry) => {
      const [trackingName, count] = entry.split(':');
      if (!WALLET_RESULT_TRACKING_NAMES.has(trackingName)) {
        return Boolean(entry);
      }
      walletResultCount += Number(count) || 0;
      return false;
    });
    return {
      source,
      resultCount: Math.max(0, resultCount - walletResultCount),
      exposedTypes: publicTypes.join(','),
    };
  }

  /**
   * Track when user clicks a search result
   * Represents completed feature reach. A click on a wallet match is not
   * logged at all; other rows log their ID and title unless the title repeats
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
    if (WALLET_RESULT_TYPES.has(type)) {
      return NO_LOG_OUTPUT;
    }
    const trackingType = getSearchTypeTrackingName(type);
    // The rows of a web search and of a typed address are titled with the query.
    if (
      type === EUniversalSearchType.Dapp &&
      (!itemId || itemId === SEARCH_ITEM_ID)
    ) {
      return { source, type: trackingType, itemId };
    }
    return { source, type: trackingType, itemId, itemTitle };
  }
}
