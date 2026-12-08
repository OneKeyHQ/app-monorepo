import { shouldShowGuide } from './earnGuide.utils';

import type { IEarnGuideSaved, IEarnGuideStep } from './earnGuide.utils';
import type { IEarnGuideLive } from './earnGuideStore';

export function shouldCollapseGuideOnScroll({
  active,
  offset,
  currentScope,
  live,
  saved,
  previewStep,
}: {
  active: boolean;
  offset: number;
  currentScope: string;
  live?: IEarnGuideLive;
  saved: Record<string, IEarnGuideSaved>;
  previewStep?: IEarnGuideStep;
}) {
  if (!active || !live || live.scope !== currentScope || previewStep) {
    return false;
  }
  const accountState = saved[currentScope] ?? {};
  return Boolean(
    offset >= 120 &&
    !accountState.collapsed &&
    shouldShowGuide({ ...live, saved: accountState, isDesktop: true }),
  );
}
