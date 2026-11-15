import BigNumber from 'bignumber.js';

import { getCardSecurityFindings } from '../SecurityCheckCard/securityCheckModel';

import type {
  ISignatureConfirmPageKind,
  ISignatureConfirmPageModel,
} from '../../pageModel/signatureConfirmPageModel';
import type {
  ISecurityCheckFinding,
  ISecurityCheckViewModel,
} from '../SecurityCheckCard/securityCheckModel';

// What a request gives away: the power to spend tokens or move a whole collection, or something SignGuard can't read.
export type ISignGuardAllowance =
  | { kind: 'tokens'; symbol: string; amount?: string }
  | { kind: 'collection'; name: string }
  | { kind: 'unreadable' };

export type ISignGuardFinding = {
  // A warning asks for a look and a 1 s hold; a malicious finding makes Reject the button and asks for a ticked statement
  // and a 3 s hold. An incomplete check on a request that gives away the power to spend asks for a look and a grey 1 s
  // hold: nothing was found, so nothing is amber.
  kind: 'warning' | 'critical' | 'incomplete';
  // S2.17: nothing was found but the site isn't verified; it reads as an unfinished check, named for the site.
  isSiteUnverified?: boolean;
  // The button's name when the finding's own title is too long, for a request the page can name itself (T5.12).
  fallbackTitle?: string;
  // The finding the button names: the worst, in the card's own order.
  lead?: ISecurityCheckFinding;
  // What the details list, worst first.
  findings: ISecurityCheckFinding[];
  allowance?: ISignGuardAllowance;
};

function isWholeBalance(amount?: string, balance?: string) {
  if (!amount || !balance) {
    return false;
  }
  const value = new BigNumber(amount);
  const held = new BigNumber(balance);
  return held.gt(0) && value.gte(held);
}

// A request that hands over the power to spend — any Permit, an unlimited or whole-balance approval, a whole collection —
// or one SignGuard can't read doesn't confirm as usual while its check is unfinished. Approvals count whether or not the
// address was approved before, until that history is known.
export function getSignGuardAllowance({
  kind,
  pageModel,
}: {
  kind: ISignatureConfirmPageKind;
  pageModel: ISignatureConfirmPageModel | undefined;
}): ISignGuardAllowance | undefined {
  for (const hero of pageModel?.hero ?? []) {
    if (hero.kind === 'approval') {
      const { approval } = hero;
      const symbol = approval.token.info.symbol;
      if (approval.isInfiniteAmount) {
        return { kind: 'tokens', symbol };
      }
      // A Permit for nothing takes the power to spend away (a revoke); it gives none.
      const isRevoke = new BigNumber(approval.amountParsed ?? '').isZero();
      if (
        !isRevoke &&
        (kind === 'message' ||
          isWholeBalance(approval.amountParsed, approval.balanceParsed))
      ) {
        return { kind: 'tokens', symbol, amount: approval.amountParsed };
      }
    }
    if (hero.kind === 'collection' && !hero.revoke) {
      return { kind: 'collection', name: hero.name };
    }
    if (hero.kind === 'unreadable') {
      return { kind: 'unreadable' };
    }
  }
  return undefined;
}

// Only a request with something to accept has a finding on its button; anything else confirms as usual. A risk names
// itself as soon as it lands, even while other checks still run: it will not un-happen.
export function getSignGuardFinding(
  model: Pick<
    ISecurityCheckViewModel,
    'confirmation' | 'hasRisk' | 'status' | 'findings'
  >,
): ISignGuardFinding | undefined {
  if (
    model.confirmation !== 'risk' &&
    !(model.confirmation === 'pending' && model.hasRisk)
  ) {
    return undefined;
  }
  const { allDecisionFindings, visibleFindings } = getCardSecurityFindings(
    model.findings,
    model.status,
  );
  return {
    kind: model.status === 'critical' ? 'critical' : 'warning',
    lead: allDecisionFindings[0],
    findings: [
      ...allDecisionFindings,
      ...visibleFindings.filter(
        (finding) => !allDecisionFindings.includes(finding),
      ),
    ],
  };
}

// A finding's own title names it on the button when it is short; a long server sentence stays in the details.
const BUTTON_TITLE_MAX = 32;

export function getSignGuardButtonTitle(
  finding: ISignGuardFinding,
  fallback: string,
) {
  const title = finding.lead?.title.trim();
  return title && title.length <= BUTTON_TITLE_MAX
    ? title
    : (finding.fallbackTitle ?? fallback);
}
