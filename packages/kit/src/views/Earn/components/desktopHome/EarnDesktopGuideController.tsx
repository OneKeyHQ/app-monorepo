import type { IEarnGuide } from './earnGuideStore';

export type IEarnDesktopGuideControllerProps = {
  guide: IEarnGuide;
  currentScope: string;
  isScopePending?: boolean;
  isActive: boolean;
  onOpenPortfolio: () => void;
};

export function EarnDesktopGuideController(
  _props: IEarnDesktopGuideControllerProps,
) {
  return null;
}
