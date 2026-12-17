export type IOverviewCols = 3 | 4 | 5;

export type IOverviewMediaFlags = {
  gtXl?: boolean;
  gtLg?: boolean;
  // The home's trade column sits beside the content.
  docked?: boolean;
};

/**
 * How many protocols one row of the wide DeFi tab's overview stands for. The
 * overview and the list stop at three rows' worth (`getOverviewCellsLimit`);
 * More shows the rest.
 *
 *   gtXl (>=1280), docked  -> 4
 *   gtXl (>=1280)          -> 5
 *   gtLg (>=1024)          -> 4
 *   otherwise              -> 3
 *
 * Beside the docked trade column (from 1280 on the web) the home content keeps
 * to 800 inside: narrower than it gets just below 1280.
 *
 * The DeFi tableLayout branch already gates everything behind gtMd upstream,
 * so the resolver doesn't need a gtMd input.
 */
export function resolveOverviewCols(media: IOverviewMediaFlags): IOverviewCols {
  if (media.gtXl) return media.docked ? 4 : 5;
  if (media.gtLg) return 4;
  return 3;
}
