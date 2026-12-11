import { snapLoanLtv } from './loanRouter.utils';

const clamp01 = (value: number) => Math.max(0, Math.min(1, value));

/**
 * Where an LTV sits along the bar: the thumb's centre stops `inset` from
 * each end of a track `width` wide
 */
export function getLoanLtvTrackX({
  value,
  width,
  inset,
}: {
  value: number;
  width: number;
  inset: number;
}) {
  return inset + Math.max(0, width - inset * 2) * clamp01(value);
}

/**
 * The LTV a finger at `x` on the bar sets: the nearest whole percent, kept
 * between what is borrowed already (`lower`) and Max LTV (`upper`). A
 * track with no room to move on keeps the lower bound
 */
export function getLoanLtvAtTrackX({
  x,
  width,
  inset,
  lower,
  upper,
}: {
  x: number;
  width: number;
  inset: number;
  lower: number;
  upper: number;
}) {
  if (width <= inset * 2) return lower;
  return snapLoanLtv((x - inset) / (width - inset * 2), { lower, upper });
}

/**
 * The left edge of a label centred under an LTV on the bar, moved in where
 * it would run past either end (a high Max on a narrow bar)
 */
export function getLoanLtvLabelLeft({
  at,
  width,
  inset,
  labelWidth,
}: {
  at: number;
  width: number;
  inset: number;
  labelWidth: number;
}) {
  const centred =
    getLoanLtvTrackX({ value: at, width, inset }) - labelWidth / 2;
  return Math.max(0, Math.min(Math.max(0, width - labelWidth), centred));
}
