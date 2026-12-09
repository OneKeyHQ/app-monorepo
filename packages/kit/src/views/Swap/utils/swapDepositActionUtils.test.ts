import {
  isSwapBalanceLoadedShort,
  isSwapBalanceLoadedZero,
  shouldOfferSwapDepositAction,
  shouldReportSwapStockSellShortfall,
} from './swapDepositActionUtils';

describe('isSwapBalanceLoadedZero', () => {
  it('accepts only a finite zero', () => {
    expect(isSwapBalanceLoadedZero('0')).toBe(true);
    expect(isSwapBalanceLoadedZero('0.0')).toBe(true);
    expect(isSwapBalanceLoadedZero('0.5')).toBe(false);
  });

  it('treats an unloaded or unparsable balance as not zero', () => {
    expect(isSwapBalanceLoadedZero('')).toBe(false);
    expect(isSwapBalanceLoadedZero(undefined)).toBe(false);
    expect(isSwapBalanceLoadedZero('n/a')).toBe(false);
  });
});

describe('isSwapBalanceLoadedShort', () => {
  it('accepts a loaded balance below the typed amount', () => {
    expect(isSwapBalanceLoadedShort({ balance: '0.5', amount: '1' })).toBe(
      true,
    );
    expect(isSwapBalanceLoadedShort({ balance: '0', amount: '1' })).toBe(true);
  });

  it('rejects a balance that covers the amount', () => {
    expect(isSwapBalanceLoadedShort({ balance: '1', amount: '1' })).toBe(false);
    expect(isSwapBalanceLoadedShort({ balance: '2', amount: '1' })).toBe(false);
  });

  it('needs a loaded balance and a positive amount', () => {
    expect(isSwapBalanceLoadedShort({ balance: '', amount: '1' })).toBe(false);
    expect(isSwapBalanceLoadedShort({ balance: 'n/a', amount: '1' })).toBe(
      false,
    );
    expect(isSwapBalanceLoadedShort({ balance: '0.5' })).toBe(false);
    expect(isSwapBalanceLoadedShort({ balance: '0.5', amount: '' })).toBe(
      false,
    );
    expect(isSwapBalanceLoadedShort({ balance: '0.5', amount: '0' })).toBe(
      false,
    );
    expect(isSwapBalanceLoadedShort({ balance: '0.5', amount: 'NaN' })).toBe(
      false,
    );
  });
});

const ready = {
  balance: '0',
  hasFromToken: true,
  hasToToken: true,
  hasFromAddress: true,
  noConnectWallet: false,
  noProviderSupportsTrade: false,
  isStockBalanceUnavailable: false,
};

describe('shouldOfferSwapDepositAction', () => {
  it('offers deposit for a loaded zero balance, even before an amount', () => {
    expect(shouldOfferSwapDepositAction(ready)).toBe(true);
    expect(shouldOfferSwapDepositAction({ ...ready, balance: '0.0' })).toBe(
      true,
    );
  });

  it('offers deposit once the typed amount exceeds a partial balance', () => {
    expect(
      shouldOfferSwapDepositAction({ ...ready, balance: '0.5', amount: '1' }),
    ).toBe(true);
  });

  it('leaves a partial balance alone until the amount exceeds it', () => {
    expect(shouldOfferSwapDepositAction({ ...ready, balance: '0.5' })).toBe(
      false,
    );
    expect(
      shouldOfferSwapDepositAction({ ...ready, balance: '0.5', amount: '0.5' }),
    ).toBe(false);
    expect(
      shouldOfferSwapDepositAction({ ...ready, balance: '0.5', amount: '0.1' }),
    ).toBe(false);
  });

  it('offers deposit for a shortfall the surface already reports', () => {
    expect(
      shouldOfferSwapDepositAction({
        ...ready,
        balance: undefined,
        hasReportedShortfall: true,
      }),
    ).toBe(true);
    expect(
      shouldOfferSwapDepositAction({
        ...ready,
        balance: undefined,
        hasReportedShortfall: true,
        isStockSell: true,
      }),
    ).toBe(false);
  });

  it('never offers deposit when selling a stock token', () => {
    expect(shouldOfferSwapDepositAction({ ...ready, isStockSell: true })).toBe(
      false,
    );
    expect(
      shouldOfferSwapDepositAction({
        ...ready,
        balance: '0.5',
        amount: '1',
        isStockSell: true,
      }),
    ).toBe(false);
  });

  it('waits until the balance has loaded', () => {
    expect(shouldOfferSwapDepositAction({ ...ready, balance: '' })).toBe(false);
    expect(shouldOfferSwapDepositAction({ ...ready, balance: undefined })).toBe(
      false,
    );
    expect(shouldOfferSwapDepositAction({ ...ready, balance: 'n/a' })).toBe(
      false,
    );
  });

  it('lets the form-completion and connection states win', () => {
    expect(
      shouldOfferSwapDepositAction({ ...ready, hasFromToken: false }),
    ).toBe(false);
    expect(shouldOfferSwapDepositAction({ ...ready, hasToToken: false })).toBe(
      false,
    );
    expect(
      shouldOfferSwapDepositAction({ ...ready, hasFromAddress: false }),
    ).toBe(false);
    expect(
      shouldOfferSwapDepositAction({ ...ready, noConnectWallet: true }),
    ).toBe(false);
  });

  it('lets unsupported pairs and stock balance gaps win', () => {
    expect(
      shouldOfferSwapDepositAction({ ...ready, noProviderSupportsTrade: true }),
    ).toBe(false);
    expect(
      shouldOfferSwapDepositAction({
        ...ready,
        isStockBalanceUnavailable: true,
      }),
    ).toBe(false);
  });
});

describe('shouldReportSwapStockSellShortfall', () => {
  const stockSell = { ...ready, isStockSell: true };

  it('reports a typed amount above the stock balance', () => {
    expect(
      shouldReportSwapStockSellShortfall({ ...stockSell, amount: '1' }),
    ).toBe(true);
    expect(
      shouldReportSwapStockSellShortfall({
        ...stockSell,
        balance: '0.5',
        amount: '1',
      }),
    ).toBe(true);
    expect(
      shouldReportSwapStockSellShortfall({
        ...stockSell,
        balance: undefined,
        hasReportedShortfall: true,
      }),
    ).toBe(true);
  });

  it('stays quiet without an amount or when the balance covers it', () => {
    expect(shouldReportSwapStockSellShortfall(stockSell)).toBe(false);
    expect(
      shouldReportSwapStockSellShortfall({
        ...stockSell,
        balance: '1',
        amount: '1',
      }),
    ).toBe(false);
  });

  it('applies to stock sells only and yields to the blocking states', () => {
    expect(shouldReportSwapStockSellShortfall({ ...ready, amount: '1' })).toBe(
      false,
    );
    expect(
      shouldReportSwapStockSellShortfall({
        ...stockSell,
        amount: '1',
        noProviderSupportsTrade: true,
      }),
    ).toBe(false);
    expect(
      shouldReportSwapStockSellShortfall({
        ...stockSell,
        amount: '1',
        hasToToken: false,
      }),
    ).toBe(false);
  });
});
