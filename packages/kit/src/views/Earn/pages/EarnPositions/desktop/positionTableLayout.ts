/**
 * The columns of My portfolio's wide tables, the detail pages' holding
 * tables and the Rewards tables. A row's button is the row's last cell, past
 * its value (the product owner, 12-09 and 12-10, to QA's "put it at the
 * end": beside the name it read as part of the name. This takes back the
 * 11-03 pick of the first column's end). The cell is kept on every row of a
 * table that has a button, so the values end on one edge; a table with none
 * keeps no such column. What only says something about a row (a Pending
 * mark, the info mark of an explanation) is no button: it stays with the
 * words it is about. The first column is as wide in every table, so the
 * amounts start at one x down a page; on a detail page they start under the
 * second of the figures above the table (OK-69518)
 */

// The rows' own inset, the wallet table's ($2)
const ROW_INSET = 8;
export const PROTOCOL_TABLE_COLUMN_GAP = '$5' as const;
// A fixed first column, so every table on a page starts its amounts at the
// same x, with buttons or without
const POSITION_COLUMN_WIDTH = 240;
// The detail pages' figures: three columns, each $3 past the page's edges.
// Less the gap, the first of them is the table's first column
const COLUMN_UNDER_FIGURES = 'calc((100% + 24px) / 3 - 20px)' as const;
// The amounts can be long and stacked; the value is a single number
const BALANCE_FLEX = 1.5;
const USD_FLEX = 1;
// The app's small button reading "Sell Early"; a longer label is cut short
const ACTION_COLUMN_WIDTH = 112;
// A lending supply's collateral switch, or the mark of an asset that is none,
// at the end of the first column: the amounts and values after it start and
// end where every other table's do
export const POSITION_COLLATERAL_SLOT_WIDTH = 56;

/**
 * The room the chevron after a total takes on the line above a table (the
 * icon, $5, and its gap, $1): a table under such a line keeps it free, so
 * its last column ends under that total
 */
export const TOTAL_CHEVRON_SLOT = 24;

type IColumnProps = {
  width?: number | typeof COLUMN_UNDER_FIGURES;
  flex?: number;
  flexBasis?: number;
  flexShrink?: number;
  minWidth?: number;
  ai?: 'flex-start' | 'flex-end';
};

export type IPositionTableColumns = {
  /** the strip's and the rows' insets */
  inset: { pl: number; pr: number };
  /** the token and its name, and what is said of the row */
  first: IColumnProps;
  second: IColumnProps;
  /** the value, right-aligned */
  value: IColumnProps;
  /** the row's button, the row's last cell; none where no row has one */
  action?: IColumnProps;
};

export function positionTableColumns({
  hasActions,
  endInset = ROW_INSET,
  isUnderFigures = false,
}: {
  /** whether any row of the table has a button */
  hasActions: boolean;
  /** the room kept at the right: TOTAL_CHEVRON_SLOT under a total */
  endInset?: number;
  /** a detail page's table, under the figures of its holding */
  isUnderFigures?: boolean;
}): IPositionTableColumns {
  return {
    inset: { pl: ROW_INSET, pr: Math.max(endInset, ROW_INSET) },
    first: {
      width: isUnderFigures ? COLUMN_UNDER_FIGURES : POSITION_COLUMN_WIDTH,
      flexShrink: 0,
      minWidth: 0,
    },
    second: {
      flex: BALANCE_FLEX,
      flexBasis: 0,
      minWidth: 0,
    },
    value: {
      flex: USD_FLEX,
      flexBasis: 0,
      minWidth: 0,
      ai: 'flex-end',
    },
    ...(hasActions
      ? { action: { width: ACTION_COLUMN_WIDTH, flexShrink: 0 } }
      : undefined),
  };
}
