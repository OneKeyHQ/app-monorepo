import { renderHook } from '@testing-library/react-native';
import { BigNumber } from 'bignumber.js';

import { EPerpsSizeInputMode } from '@onekeyhq/shared/types/hyperliquid';

import {
  type ITradingFormReferencePriceFormData,
  useTradingFormReferencePrice,
} from './useTradingFormReferencePrice';

const mockUseTradingPrice = jest.fn();
const mockUseOrderPrice = jest.fn();

jest.mock('../../../hooks/useTradingPrice', () => ({
  useTradingPrice: (options: unknown) =>
    mockUseTradingPrice(options) as unknown,
}));
jest.mock('../../../hooks/useOrderPrice', () => ({
  useOrderPrice: (side: unknown, options: unknown) =>
    mockUseOrderPrice(side, options) as unknown,
}));
jest.mock('../../../hooks/useTwapReferencePrice', () => ({
  useTwapReferencePrice: () => ({
    sizePriceBN: new BigNumber(0),
    markPriceBN: new BigNumber(0),
  }),
}));

const emptyMarketOrder: ITradingFormReferencePriceFormData = {
  side: 'long',
  type: 'market',
  price: '',
  bboPriceMode: null,
  orderMode: 'standard',
  triggerOrderType: undefined,
  triggerPrice: '',
  executionPrice: '',
  scaleLowerPrice: '',
  scaleUpperPrice: '',
  sizeInputMode: EPerpsSizeInputMode.MANUAL,
  size: '',
  sizePercent: 0,
};

describe('useTradingFormReferencePrice', () => {
  beforeEach(() => {
    mockUseTradingPrice.mockReturnValue({
      midPrice: '124.26',
      midPriceBN: new BigNumber('124.26'),
    });
    mockUseOrderPrice.mockReturnValue({ price: new BigNumber('124.26') });
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('follows the display price for an empty perp market order', () => {
    const { result } = renderHook(() =>
      useTradingFormReferencePrice({
        formData: emptyMarketOrder,
        isSpot: false,
        sizeSzDecimals: 2,
      }),
    );

    expect(result.current.priceSource).toBe('display');
    expect(mockUseOrderPrice).toHaveBeenCalledWith('long', {
      priceSource: 'display',
    });
    expect(result.current.referencePriceString).toBe('124.26');
  });

  it('follows the live price once an order has a size', () => {
    const { result } = renderHook(() =>
      useTradingFormReferencePrice({
        formData: { ...emptyMarketOrder, size: '10' },
        isSpot: false,
        sizeSzDecimals: 2,
      }),
    );

    expect(result.current.priceSource).toBe('live');
  });

  it('subscribes to no price and no BBO when disabled', () => {
    const { result } = renderHook(() =>
      useTradingFormReferencePrice({
        formData: {
          ...emptyMarketOrder,
          type: 'limit',
          bboPriceMode: { type: 'counterparty', offsetTicks: 5 },
        },
        isSpot: false,
        sizeSzDecimals: 2,
        enabled: false,
      }),
    );

    expect(result.current.priceSource).toBe('disabled');
    expect(mockUseTradingPrice).toHaveBeenCalledWith(
      expect.objectContaining({ source: 'disabled' }),
    );
    expect(mockUseOrderPrice).toHaveBeenCalledWith(undefined, {
      priceSource: 'disabled',
    });
  });
});
