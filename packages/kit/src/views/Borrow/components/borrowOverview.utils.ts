import type { IEarnText } from '@onekeyhq/shared/types/staking';

export function withNetApySignColor(netApy?: IEarnText): IEarnText | undefined {
  if (!netApy) {
    return undefined;
  }
  const numeric = Number.parseFloat(netApy.text.replace(/[^\d.-]/g, ''));
  if (!Number.isFinite(numeric) || numeric === 0) {
    return netApy;
  }
  return {
    ...netApy,
    color: numeric > 0 ? '$textSuccess' : '$textCritical',
  };
}

// The figure among an account's own loans (My portfolio's loan card, Your
// loans on the home): green where the position earns more than its loans
// cost. A loss stays in the text's color, the normal cost of a loan, as the
// home's Loans list writes it: red is left for what is at risk (12-08)
export function withNetApyGainColor(netApy?: IEarnText): IEarnText | undefined {
  const colored = withNetApySignColor(netApy);
  return colored?.color === '$textCritical' ? netApy : colored;
}
