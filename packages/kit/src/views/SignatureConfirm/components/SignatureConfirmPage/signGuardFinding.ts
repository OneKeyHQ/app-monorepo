import BigNumber from 'bignumber.js';

import type { IDisplayComponentApprove } from '@onekeyhq/shared/types/signatureConfirm';

import { getLeadLines } from '../../pageModel/signatureConfirmPageModel';
import { getCardSecurityFindings } from '../SecurityCheckCard/securityCheckModel';

import type {
  ISignatureConfirmPageKind,
  ISignatureConfirmPageModel,
} from '../../pageModel/signatureConfirmPageModel';
import type {
  ISecurityCheckFinding,
  ISecurityCheckViewModel,
} from '../SecurityCheckCard/securityCheckModel';

// What a request gives away: the power to spend tokens (each with the most it allows, unless that is any amount) or move
// a whole collection, or something SignGuard can't read.
export type ISignGuardAllowance =
  | { kind: 'tokens'; tokens: { symbol: string; amount?: string }[] }
  | { kind: 'collection'; name: string }
  | { kind: 'unreadable' };

export type ISignGuardFinding = {
  // A warning asks for a look and a 1 s hold; a malicious finding makes Reject the button and asks for a ticked statement
  // and a 3 s hold. An incomplete check on a request that gives away the power to spend asks for a look and a grey 1 s
  // hold: nothing was found, so nothing is amber.
  kind: 'warning' | 'critical' | 'incomplete';
  // S2.17: nothing was found but the site isn't verified; it reads as an unfinished check, named for the site.
  isSiteUnverified?: boolean;
  // S2.15: the site check didn't answer; the check stays unfinished, as while it runs.
  isSiteUnanswered?: boolean;
  // The button's name when the finding's own title is too long, for a request the page can name itself (T5.12).
  fallbackTitle?: string;
  // The finding the button names: the worst, in the card's own order.
  lead?: ISecurityCheckFinding;
  // What the details list, worst first.
  findings: ISecurityCheckFinding[];
  allowance?: ISignGuardAllowance;
};

// What a phone's hold under the statement takes from the request: how long, whether anything else blocks it, what it
// goes past and what confirms.
export type ISignGuardGoAhead = {
  holdMs: number;
  isBlocked: boolean;
  reason: string;
  onHeld: () => void;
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
  const hero = pageModel?.hero ?? [];
  // A Permit for nothing takes the power to spend away (a revoke); it gives none.
  const isGiven = (approval: IDisplayComponentApprove) =>
    approval.isInfiniteAmount ||
    (!new BigNumber(approval.amountParsed ?? '').isZero() &&
      (kind === 'message' ||
        isWholeBalance(approval.amountParsed, approval.balanceParsed)));
  for (const line of hero) {
    if (line.kind === 'approval' && isGiven(line.approval)) {
      // Every token the request hands over, in the order the page leads with them.
      const tokens = getLeadLines(hero)
        .flatMap((lead) => {
          if (lead.kind === 'approvalGroup') {
            return lead.approvals;
          }
          return lead.kind === 'approval' ? [lead.approval] : [];
        })
        .filter(isGiven)
        .map((approval) => ({
          symbol: approval.token.info.symbol,
          ...(approval.isInfiniteAmount
            ? {}
            : { amount: approval.amountParsed }),
        }));
      return { kind: 'tokens', tokens };
    }
    if (line.kind === 'collection' && !line.revoke) {
      return { kind: 'collection', name: line.name };
    }
    if (line.kind === 'unreadable') {
      return { kind: 'unreadable' };
    }
  }
  return undefined;
}

export const ADDRESS_RISK_FINDING_ID = 'address-risk';
// The server's call for a review is what follows from a finding, not one: with the flagged address named, it drops out.
const REVIEW_REQUIRED_FINDING_IDS = new Set([
  'tx-confirmation-required',
  'message-confirmation-required',
]);

// A warning on a request the server flags for one of its addresses names that address, in the tag's own words, and
// its details show it; whatever else the server said stays under it.
export function withAddressRisk(
  finding: ISignGuardFinding,
  addressRisk: { title: string },
): ISignGuardFinding {
  const lead: ISecurityCheckFinding = {
    id: ADDRESS_RISK_FINDING_ID,
    category: 'operation',
    status: 'warning',
    title: addressRisk.title,
  };
  return {
    ...finding,
    lead,
    findings: [
      lead,
      ...finding.findings.filter(
        (item) => !REVIEW_REQUIRED_FINDING_IDS.has(item.id),
      ),
    ],
  };
}

// Only a request with something to accept has a finding on its button; anything else confirms as usual. A risk names
// itself as soon as it lands, even while other checks still run: it will not un-happen. A site check that didn't answer
// leaves a request that hands over the power to spend with only what lands whatever the site is (S2.15).
export function getSignGuardFinding(
  model: Pick<
    ISecurityCheckViewModel,
    'confirmation' | 'hasRisk' | 'status' | 'findings' | 'isSiteUnanswered'
  >,
): ISignGuardFinding | undefined {
  const hasFinding = model.isSiteUnanswered
    ? model.hasRisk
    : model.confirmation === 'risk' ||
      (model.confirmation === 'pending' && model.hasRisk);
  if (!hasFinding) {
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
