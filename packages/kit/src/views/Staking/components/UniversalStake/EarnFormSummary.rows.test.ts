import {
  splitPendleRewardRows,
  withoutPendleDateRows,
} from './pendleRewardRows';

const row = (title: string, description: string) => ({
  title: { text: title },
  description: { text: description },
});

describe("Pendle's rows in the window", () => {
  const rows = [
    row('Effective Fixed APY', '5.93%'),
    row('Maturity', '30 Nov 2027'),
    row('At Maturity You Get', '21.1541 USDe'),
  ];

  it('leaves the maturity date to the strip under the form (12-10)', () => {
    expect(withoutPendleDateRows(rows).map((item) => item.title.text)).toEqual([
      'Effective Fixed APY',
      'At Maturity You Get',
    ]);
  });

  it('takes what you get at maturity as the result, the date left out', () => {
    const { outcomeRow, detailRows } = splitPendleRewardRows(rows);
    expect(outcomeRow?.title.text).toBe('At Maturity You Get');
    expect(detailRows.map((item) => item.title.text)).toEqual([
      'Effective Fixed APY',
    ]);
  });
});
