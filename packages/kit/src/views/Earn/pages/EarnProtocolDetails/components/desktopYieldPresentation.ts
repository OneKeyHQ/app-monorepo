import type { IEarnText } from '@onekeyhq/shared/types/staking';

import type { IHeadlineApyParts } from '../mobile/yieldSegments.utils';

export function getDesktopYieldPresentation({
  parts,
  description,
  title,
  fixedRateLabel,
}: {
  parts: IHeadlineApyParts | undefined;
  description: IEarnText | undefined;
  title: IEarnText | undefined;
  // A market with a maturity: its figure is its fixed rate, said as the list
  // says it ("Fixed Rate"). The server's own title there is "Rewards (%)", a
  // column head of the old page (QA 081)
  fixedRateLabel?: string;
}): {
  label: string | undefined;
  description: IEarnText | undefined;
  omitPartsUnit: boolean;
} {
  if (parts) {
    return {
      label: parts.unit || fixedRateLabel || title?.text,
      description,
      omitPartsUnit: Boolean(parts.unit),
    };
  }
  // Move only a standalone percentage's explicit unit. Points and mixed
  // reward copy stay intact instead of being interpreted as an APY or APR.
  const match = description?.text.match(
    /^\s*(<?[+-]?\d+(?:[.,]\d+)?%)\s*(APY|APR)\s*$/i,
  );
  if (!match || !description) {
    return {
      label: fixedRateLabel || title?.text,
      description,
      omitPartsUnit: false,
    };
  }
  return {
    label: match[2].toUpperCase(),
    description: { ...description, text: match[1] },
    omitPartsUnit: false,
  };
}
