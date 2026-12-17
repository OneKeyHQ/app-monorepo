import { formatMarketStockListingLines } from './marketStockListingLines';

describe('formatMarketStockListingLines', () => {
  it('leads with the trimmed company name over the ticker', () => {
    expect(
      formatMarketStockListingLines({ name: '  Apple  ', ticker: 'AAPL' }),
    ).toEqual({ title: 'Apple', subtitle: 'AAPL' });
  });

  it.each([undefined, null, '', '   '])(
    'keeps the ticker as the title when the name is %p',
    (name) => {
      expect(formatMarketStockListingLines({ name, ticker: 'AAPL' })).toEqual({
        title: 'AAPL',
      });
    },
  );

  it('uses the ticker exactly as the caller displays it', () => {
    expect(
      formatMarketStockListingLines({ name: 'Apple', ticker: 'aapl.x' }),
    ).toEqual({ title: 'Apple', subtitle: 'aapl.x' });
  });
});
