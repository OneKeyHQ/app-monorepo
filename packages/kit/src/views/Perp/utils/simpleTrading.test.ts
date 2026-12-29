import type { IPerpsFrontendOrder } from '@onekeyhq/shared/types/hyperliquid/sdk';

import { getSimpleOrderSummary, getSimpleTpslPnl } from './simpleOrderSummary';
import {
  applySimpleAmountKey,
  getSimpleLimitPricePreset,
  getSimpleOrderPreview,
  validateSimpleAmountInput,
} from './simpleTrading';

const orderMetadata = {
  oid: 1,
  cloid: null,
  timestamp: 1_700_000_000_000,
  children: [],
  tif: 'Gtc',
  triggerCondition: 'Price below 10',
} satisfies Partial<IPerpsFrontendOrder>;

const order = {
  inputAmount: '100',
  price: '50000',
  leverage: 5,
  szDecimals: 5,
  maxSize: '1',
};

describe('simple order summaries', () => {
  it.each([false, true])(
    'uses the correct display price for a trigger=%s order',
    (isTrigger) => {
      const orderData = {
        ...orderMetadata,
        coin: 'xyz:SOXL',
        side: 'A' as const,
        reduceOnly: true,
        orderType: isTrigger ? 'Stop Limit' : 'Limit',
        sz: '0.3',
        origSz: '0.3',
        isPositionTpsl: false,
        limitPx: '12',
        triggerPx: '10',
        isTrigger,
      } as const;
      expect(getSimpleOrderSummary(orderData)).toEqual({
        coin: orderData.coin,
        side: 'A',
        reduceOnly: true,
        orderType: orderData.orderType,
        size: '0.3',
        price: isTrigger ? '10' : '12',
      });
    },
  );
});

it.each([
  [true, '0', '0', true],
  [true, '1', '1', false],
  [true, '1', '0', false],
  [false, '0', '0', false],
  [true, '', '', false],
] as const)(
  'recognizes position-sized TP/SL (%s, %s, %s)',
  (isPositionTpsl, origSz, sz, expected) => {
    const data = { isPositionTpsl, origSz, sz };
    expect(
      getSimpleOrderSummary({
        ...orderMetadata,
        ...data,
        coin: 'UNI',
        side: 'A',
        orderType: 'Stop Market',
        reduceOnly: true,
        isTrigger: true,
        triggerPx: '6.5',
        limitPx: '6',
      }).size,
    ).toBe(expected ? '--' : sz);
  },
);

it.each([
  ['A', 'Price above 10', 'Take Profit Market'],
  ['A', 'Price below 10', 'Stop Market'],
  ['B', 'Price above 10', 'Stop Market'],
  ['B', 'Price below 10', 'Take Profit Market'],
] as const)(
  'normalizes a position trigger for %s / %s',
  (side, triggerCondition, expected) => {
    const summary = getSimpleOrderSummary({
      ...orderMetadata,
      side,
      triggerCondition,
      coin: 'UNI',
      sz: '0',
      origSz: '0',
      reduceOnly: true,
      // The exchange also returns bare Trigger values outside the SDK union.
      orderType: 'Trigger' as IPerpsFrontendOrder['orderType'],
      isPositionTpsl: true,
      isTrigger: true,
      triggerPx: '10',
      limitPx: '9',
    });
    expect(summary.orderType).toBe(expected);
    expect(summary.price).toBe('10');
  },
);

describe('simple position TP/SL estimates', () => {
  const position = { coin: 'BTC', entryPx: '100', szi: '-2' };
  const stop = {
    ...orderMetadata,
    coin: 'BTC',
    side: 'B',
    orderType: 'Stop Market',
    triggerPx: '95',
    limitPx: '98',
    isPositionTpsl: true,
    isTrigger: true,
    reduceOnly: true,
    origSz: '0',
    sz: '0',
  } satisfies IPerpsFrontendOrder;

  it('uses the side and current size even for a stop that locks in a profit', () => {
    expect(getSimpleTpslPnl(stop, position)).toBe('10.00');
    expect(getSimpleTpslPnl({ ...stop, triggerPx: '110' }, position)).toBe(
      '-20.00',
    );
    expect(getSimpleTpslPnl({ ...stop, triggerPx: '100' }, position)).toBe(
      '0.00',
    );
  });

  it('uses the limit price and caps the remaining size at the position size', () => {
    const partial = {
      ...stop,
      orderType: 'Stop Limit',
      origSz: '3',
      sz: '0.5',
    } satisfies IPerpsFrontendOrder;
    expect(getSimpleTpslPnl(partial, position)).toBe('1.00');
    expect(getSimpleTpslPnl({ ...partial, sz: '3' }, position)).toBe('4.00');
  });

  it('does not invent PnL for missing, mismatched or invalid data', () => {
    expect(getSimpleTpslPnl(stop)).toBeUndefined();
    expect(
      getSimpleTpslPnl({ ...stop, isPositionTpsl: false }, position),
    ).toBeUndefined();
    expect(
      getSimpleTpslPnl(stop, { ...position, coin: 'xyz:BTC' }),
    ).toBeUndefined();
    expect(getSimpleTpslPnl(stop, { ...position, szi: '2' })).toBeUndefined();
    expect(
      getSimpleTpslPnl(stop, { ...position, entryPx: '' }),
    ).toBeUndefined();
    expect(
      getSimpleTpslPnl({ ...stop, triggerPx: '0' }, position),
    ).toBeUndefined();
    expect(
      getSimpleTpslPnl({ ...stop, origSz: '3', sz: '0' }, position),
    ).toBeUndefined();
  });
});

describe('simple limit price presets', () => {
  it.each([
    ['long', 0, '50000'],
    ['long', 2, '49000'],
    ['short', 2, '51000'],
  ] as const)(
    'applies the %s limit preset at %s percent',
    (side, percent, expected) => {
      expect(getSimpleLimitPricePreset('50000', 5, percent, side)).toBe(
        expected,
      );
    },
  );
  it('respects market price precision and rejects missing prices', () => {
    expect(getSimpleLimitPricePreset('77637', 5, 1, 'long')).toBe('76860');
    expect(getSimpleLimitPricePreset('77637', 5, 1, 'short')).toBe('78413');
    expect(getSimpleLimitPricePreset('', 5, 1, 'long')).toBe('');
    expect(getSimpleLimitPricePreset('', 5, 1, 'short')).toBe('');
  });
});

describe('simple order preview', () => {
  it.each([
    ['usd', '500', '50000', 5, '0.01', '500'],
    ['token', '0.00032', '75920', 27, '0.00032', '24.2944'],
    ['margin', '100', '50000', 5, '0.01', '500'],
    ['margin', '100', '33333', 5, '0.015', '499.995'],
    ['margin', '100', '25000', 5, '0.02', '500'],
  ] as const)(
    'converts %s %s at price %s into a market lot',
    (inputUnit, inputAmount, price, leverage, size, value) => {
      const preview = getSimpleOrderPreview({
        ...order,
        inputUnit,
        inputAmount,
        price,
        leverage,
      });
      expect([
        preview.size.toFixed(),
        preview.value.toFixed(),
        preview.error,
      ]).toEqual([size, value, undefined]);
    },
  );

  it.each(['', '-1', 'NaN', 'Infinity', '1e3', '0'])(
    'rejects invalid margin %s',
    (inputAmount) => {
      expect(
        getSimpleOrderPreview({ ...order, inputAmount }).error,
      ).toBeDefined();
    },
  );
  it('blocks dust and amounts above the account limit', () => {
    expect(getSimpleOrderPreview({ ...order, inputAmount: '1' }).error).toBe(
      'minimumOrderValue',
    );
    expect(getSimpleOrderPreview({ ...order, maxSize: '0.009' }).error).toBe(
      'insufficientMargin',
    );
  });
  it('reports the minimum order value when a positive margin rounds to zero tokens', () => {
    const preview = getSimpleOrderPreview({
      ...order,
      inputAmount: '0.04',
      price: '77639.5',
      leverage: 3,
    });
    expect(preview.error).toBe('minimumOrderValue');
  });
  it('does not use a fallback leverage or an unavailable price to authorize an order', () => {
    expect(
      getSimpleOrderPreview({ ...order, leverage: 0 }).error,
    ).toBeDefined();
    expect(getSimpleOrderPreview({ ...order, price: '0' }).error).toBeDefined();
  });
});

describe('simple margin keypad', () => {
  it.each(['usd', 'margin'] as const)(
    'limits %s to 12 integer digits without consuming decimal precision',
    (unit) => {
      expect(validateSimpleAmountInput('999999999999.99', 2, unit)).toBe(true);
      expect(validateSimpleAmountInput('999999999999.', 2, unit)).toBe(true);
      expect(validateSimpleAmountInput('1000000000000', 2, unit)).toBe(false);
      expect(validateSimpleAmountInput('1.001', 2, unit)).toBe(false);
      expect(validateSimpleAmountInput('', 2, unit)).toBe(true);
      expect(validateSimpleAmountInput('1e12', 2, unit)).toBe(false);
    },
  );
  it('allows deleting a legacy oversized draft without allowing it to grow', () => {
    const value = '2222222222222222.22';
    expect(
      validateSimpleAmountInput(value.slice(0, -1), 2, 'margin', value),
    ).toBe(true);
    expect(validateSimpleAmountInput(`${value}2`, 2, 'margin', value)).toBe(
      false,
    );
    expect(validateSimpleAmountInput('3333333333333', 2, 'margin', value)).toBe(
      false,
    );
  });
  it('matches Pro token precision without adding a fiat integer limit', () => {
    expect(validateSimpleAmountInput('1234567890123.12345', 5, 'token')).toBe(
      true,
    );
    expect(validateSimpleAmountInput('0.123456', 5, 'token')).toBe(false);
  });
  it.each([
    ['', '.', '0.'],
    ['0', '7', '7'],
    ['0.', '0', '0.0'],
    ['1.20', 'backspace', '1.2'],
    ['1.', '.', '1.'],
    ['', 'backspace', ''],
    ['12345678901234567890', '1', '123456789012345678901'],
    ['1', 'e', '1'],
  ])(
    'edits %s with %s without losing decimal precision',
    (value, key, result) => {
      expect(applySimpleAmountKey(value, key)).toBe(result);
    },
  );
});
