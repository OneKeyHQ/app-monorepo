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

export const PROTOCOL_TABLE_COLUMN_GAP = '$5' as const;
// A fixed first column, so every table on a page starts its amounts at the
// same x, with buttons or without
const POSITION_COLUMN_WIDTH = 240;
const DETAIL_TABLE = {
  inset: { px: '$2' },
  header: { bg: '$bgSubdued', borderRadius: '$1' },
} as const;
// The second figure starts at (table width + 24px) / 3. The 8px left
// inset covers 24px / 3, so restore both insets to the content width
// before taking a third and subtracting the column gap.
const COLUMN_UNDER_FIGURES = 'calc((100% + 16px) / 3 - 20px)' as const;
// The amounts can be long and stacked; the value is a single number
const BALANCE_FLEX = 1.5;
const USD_FLEX = 1;
// The app's small button reading "Sell Early"; a longer label is cut short
const ACTION_COLUMN_WIDTH = 112;
// Supply beside Withdraw: 192px holds the widest pair of labels the app has
// (German, 191px). The amount and the value keep 212px first, so a narrow or
// zoomed-in window goes back to one button's width, and the pair stacks
const SUPPLY_ACTIONS_WIDTH = 'clamp(112px, 100% - 512px, 192px)' as const;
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
  width?: number | typeof COLUMN_UNDER_FIGURES | typeof SUPPLY_ACTIONS_WIDTH;
  flex?: number;
  flexBasis?: number;
  flexShrink?: number;
  minWidth?: number;
  ai?: 'flex-start' | 'flex-end';
};

export type IPositionTableColumns = {
  /** Shared by the header and its rows. Only detail tables have a shaded header. */
  inset: { pr: number } | typeof DETAIL_TABLE.inset;
  header?: typeof DETAIL_TABLE.header;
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
  hasSupplyAction = false,
  endInset = 0,
  isUnderFigures = false,
}: {
  /** whether any row of the table has a button */
  hasActions: boolean;
  /** whether any row has Supply beside its Withdraw */
  hasSupplyAction?: boolean;
  /** the room kept at the right: TOTAL_CHEVRON_SLOT under a total */
  endInset?: number;
  /** a detail page's table, under the figures of its holding */
  isUnderFigures?: boolean;
}): IPositionTableColumns {
  return {
    ...(isUnderFigures ? DETAIL_TABLE : { inset: { pr: endInset } }),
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
      ? {
          action: {
            width: hasSupplyAction ? SUPPLY_ACTIONS_WIDTH : ACTION_COLUMN_WIDTH,
            flexShrink: 0,
          },
        }
      : undefined),
  };
}
