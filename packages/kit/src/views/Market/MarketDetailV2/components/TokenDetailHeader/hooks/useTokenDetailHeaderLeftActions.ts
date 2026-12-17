import { useCallback } from 'react';

import { useClipboard } from '@onekeyhq/components';
import { getCopyableMarketTokenAddress } from '@onekeyhq/kit/src/views/Market/utils/marketContractAddress';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  ECopyFrom,
  EVisitTarget,
} from '@onekeyhq/shared/src/logger/scopes/dex';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';
import type { IMarketTokenDetail } from '@onekeyhq/shared/types/marketV2';

interface IUseTokenDetailHeaderLeftActionsParams {
  tokenDetail?: IMarketTokenDetail;
  isNative?: boolean;
  networkId?: string;
}

export function useTokenDetailHeaderLeftActions({
  tokenDetail,
  isNative,
  networkId,
}: IUseTokenDetailHeaderLeftActionsParams) {
  const { copyText } = useClipboard();

  const { symbol = '', address = '', extraData } = tokenDetail || {};
  const copyableAddress = getCopyableMarketTokenAddress({
    address,
    isNative: isNative || tokenDetail?.isNative,
    networkId: networkId || tokenDetail?.networkId,
  });

  const { website, twitter } = extraData || {};

  const handleCopyAddress = useCallback(() => {
    if (copyableAddress) {
      copyText(copyableAddress);
      // Dex analytics
      defaultLogger.dex.actions.dexCopyCA({
        copyFrom: ECopyFrom.Detail,
        copiedContent: copyableAddress,
      });
    }
  }, [copyableAddress, copyText]);

  const handleOpenWebsite = useCallback(() => {
    if (website) {
      openUrlExternal(website);
      // Dex analytics
      defaultLogger.dex.actions.dexVisitSite({
        visitTarget: EVisitTarget.OfficialWebsite,
      });
    }
  }, [website]);

  const handleOpenTwitter = useCallback(() => {
    if (twitter) {
      openUrlExternal(twitter);
      // Dex analytics
      defaultLogger.dex.actions.dexVisitSite({
        visitTarget: EVisitTarget.X,
      });
    }
  }, [twitter]);

  const handleOpenXSearch = useCallback(() => {
    if (address) {
      const searchTerms = [];
      if (symbol) searchTerms.push(`$${symbol}`);
      searchTerms.push(address);
      const q = encodeURIComponent(
        searchTerms.length > 1
          ? `(${searchTerms.join(' OR ')})`
          : searchTerms[0],
      );
      const searchUrl = `https://x.com/search?q=${q}&src=typed_query&f=live`;
      openUrlExternal(searchUrl);
      // Dex analytics
      defaultLogger.dex.actions.dexVisitSite({
        visitTarget: EVisitTarget.SearchOnX,
      });
    }
  }, [symbol, address]);

  return {
    copyableAddress,
    handleCopyAddress,
    handleOpenWebsite,
    handleOpenTwitter,
    handleOpenXSearch,
  };
}
