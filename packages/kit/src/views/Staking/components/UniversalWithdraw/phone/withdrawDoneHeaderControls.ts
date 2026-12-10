import type { IHeaderRightViewProps } from '../../../pages/ManagePosition/components/HeaderRight';

/**
 * The phone withdraw done view's header (P268, P269): the History the form
 * last lifted, alone. The quote controls and the pending count went with the
 * form; none where the form had no History
 */
export function getWithdrawDoneHeaderControls(
  formControls: IHeaderRightViewProps | null,
): IHeaderRightViewProps | null {
  if (!formControls?.showHistory || formControls.historyInactive) {
    return null;
  }
  return {
    ...formControls,
    pendingCount: 0,
    showPendleControls: false,
    showQuoteRefresh: false,
  };
}
