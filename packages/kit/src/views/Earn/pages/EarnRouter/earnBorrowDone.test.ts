import { getBorrowDoneInfo } from './earnBorrowDone';

describe('getBorrowDoneInfo', () => {
  it.each(['repay', 'withdraw'] as const)(
    "takes a loan's %s that went out to its done view",
    (borrowAction) => {
      expect(
        getBorrowDoneInfo({
          amount: '12.5',
          symbol: 'USDC',
          logoURI: 'https://example.test/usdc.png',
          borrowAction,
        }),
      ).toEqual({
        action: borrowAction,
        amount: '12.5',
        symbol: 'USDC',
        logoURI: 'https://example.test/usdc.png',
      });
    },
  );

  it.each([
    ['no success info', undefined],
    ['an Earn withdrawal', { amount: '1', symbol: 'USDC' }],
    ['no amount', { borrowAction: 'repay' as const }],
    ['a zero amount', { amount: '0', borrowAction: 'withdraw' as const }],
    ['an unreadable amount', { amount: 'abc', borrowAction: 'repay' as const }],
  ])('leaves %s to the other done views or the close', (_name, info) => {
    expect(getBorrowDoneInfo(info)).toBeUndefined();
  });
});
