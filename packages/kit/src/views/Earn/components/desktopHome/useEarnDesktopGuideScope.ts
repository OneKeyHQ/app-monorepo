import { getGuideScope } from './earnGuide.utils';

export type IEarnDesktopGuideScopeParams = {
  accountId?: string;
  indexedAccountId?: string;
};

export function useEarnDesktopGuideScope(params: IEarnDesktopGuideScopeParams) {
  return { scope: getGuideScope(params), isPending: false };
}
