import { getCardSecurityFindings } from '../SecurityCheckCard/securityCheckModel';

import type {
  ISecurityCheckFinding,
  ISecurityCheckViewModel,
} from '../SecurityCheckCard/securityCheckModel';

export type ISignGuardFinding = {
  // A warning asks for a look and a 1 s hold; a malicious finding makes Reject the button and asks for a ticked statement
  // and a 3 s hold.
  kind: 'warning' | 'critical';
  // The finding the button names: the worst, in the card's own order.
  lead?: ISecurityCheckFinding;
  // What the details list, worst first.
  findings: ISecurityCheckFinding[];
};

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
  return title && title.length <= BUTTON_TITLE_MAX ? title : fallback;
}
