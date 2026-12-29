import { useEffect } from 'react';

import type { IEarnAssetClass } from '@onekeyhq/shared/types/earn/earnAssetSelect';

import {
  answerEarnHomeRequest,
  isEarnHomeRequestAnswered,
} from '../phoneHome/earnHomeRequestStore';

/** A link's request for one kind of token; the time tells one from the next */
export type IEarnDesktopHomeCategoryRequest = {
  category: IEarnAssetClass;
  at: number;
};

/**
 * Answers each category request once. A wide home opens its Earn tab on the
 * category (onOpenTab); at a phone's width, where the home has no tabs, the
 * tokens page opens instead
 */
export function useEarnHomeCategoryRequest({
  request,
  isWide,
  onOpenTab,
  onOpenTokensPage,
}: {
  request?: IEarnDesktopHomeCategoryRequest;
  isWide: boolean;
  onOpenTab: (request: IEarnDesktopHomeCategoryRequest) => void;
  onOpenTokensPage: () => void;
}) {
  useEffect(() => {
    if (!request || isEarnHomeRequestAnswered('category', request.at)) {
      return;
    }
    answerEarnHomeRequest('category', request.at);
    if (isWide) {
      onOpenTab(request);
    } else {
      onOpenTokensPage();
    }
  }, [isWide, onOpenTab, onOpenTokensPage, request]);
}
