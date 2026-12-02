export type IEarnGuideSelectorGuardParams = {
  scope: string;
  currentScope: string;
  isScopePending?: boolean;
};
export type IEarnGuideSelectorGuard = {
  isCurrent: () => boolean;
  isOwnerCurrent: () => boolean;
};

export function useEarnGuideSelectorGuard(
  _params: IEarnGuideSelectorGuardParams,
) {
  return { isCurrent: () => false, isOwnerCurrent: () => false };
}
