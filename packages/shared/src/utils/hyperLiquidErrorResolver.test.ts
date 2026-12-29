import {
  convertHyperLiquidResponse,
  extractHyperLiquidErrorMessage,
  hyperLiquidErrorResolver,
} from './hyperLiquidErrorResolver';

describe('hyperLiquidErrorResolver', () => {
  afterEach(() => {
    hyperLiquidErrorResolver.updateLocales(undefined);
  });

  it('extracts SDK response errors', () => {
    expect(
      extractHyperLiquidErrorMessage({
        response: {
          status: 'err',
          response: 'Price too far from oracle',
        },
      }),
    ).toBe('Price too far from oracle');
  });

  it('extracts axios response data errors', () => {
    expect(
      extractHyperLiquidErrorMessage({
        response: {
          data: {
            status: 'err',
            response: 'Must deposit before performing actions. User: 0x00',
          },
        },
      }),
    ).toBe('Must deposit before performing actions. User: 0x00');
  });

  it('extracts embedded response JSON from wrapped messages', () => {
    expect(
      extractHyperLiquidErrorMessage(
        'Hyperliquid API error 8712: AxiosError, ERR_BAD_REQUEST, Request failed with status code 422, 422, Unprocessable Entity, {"status":"err","response":"Price too far from oracle"}',
      ),
    ).toBe('Price too far from oracle');
  });

  it('extracts trailing business messages from wrapped messages', () => {
    expect(
      extractHyperLiquidErrorMessage(
        'Hyperliquid API error 8712: AxiosError, ERR_BAD_REQUEST, Request failed with status code 422, 422, Unprocessable Entity, Price too far from oracle',
      ),
    ).toBe('Price too far from oracle');
  });

  it('keeps commas inside trailing business messages from wrapped messages', () => {
    expect(
      extractHyperLiquidErrorMessage(
        'Hyperliquid API error 8712: AxiosError, ERR_BAD_REQUEST, Request failed with status code 422, 422, Unprocessable Entity, Invalid order: reduce only, no position',
      ),
    ).toBe('Invalid order: reduce only, no position');
  });

  it('extracts order business messages from ApiRequestError wrappers', () => {
    expect(
      extractHyperLiquidErrorMessage(
        'Failed to place market order open: ApiRequestError: Order 0: Price too far from oracle asset=110029',
      ),
    ).toBe('Price too far from oracle');
  });

  it('does not reclassify regular errors without HyperLiquid payloads', () => {
    const error = new Error('Top level message');
    Object.assign(error, {
      cause: new Error('Nested cause message'),
    });

    expect(extractHyperLiquidErrorMessage(error)).toBeUndefined();
  });

  it('does not overflow on circular error causes', () => {
    const error = new Error('Top level message') as Error & {
      cause?: unknown;
    };
    error.cause = error;

    expect(extractHyperLiquidErrorMessage(error)).toBeUndefined();
  });

  it('preserves a plain wallet rejection and its toast preference', async () => {
    const cause = { code: 4001, message: 'User rejected', autoToast: false };
    const error = Object.assign(new Error('Signing failed'), {
      name: 'AbstractWalletError',
      cause,
    });
    await expect(
      convertHyperLiquidResponse(() => Promise.reject(error)),
    ).rejects.toBe(cause);
  });

  it.each([undefined, null, {}, { message: '  ' }, { message: 117 }])(
    'keeps the SDK error when its cause has no usable message: %p',
    async (cause) => {
      const error = Object.assign(new Error('Signing failed'), {
        name: 'AbstractWalletError',
        cause,
      });
      await expect(
        convertHyperLiquidResponse(() => Promise.reject(error)),
      ).rejects.toBe(error);
    },
  );

  describe('per-order SDK rejections', () => {
    const minimum = {
      i18nKey: 'perps_error_order_minimum_value',
      rawMessage: 'Order must have minimum value of $10.',
      localizedMessage: '订单金额不能低于 10 美元',
      variables: [],
      matcher: {
        type: 'regex' as const,
        pattern: '^Order must have minimum value of (?:\\$10|10 USDC)\\.$',
      },
    };
    const price = {
      i18nKey: 'perps_error_order_price_too_far_from_reference_price',
      rawMessage:
        'Order price cannot be more than 95% away from the reference price',
      localizedMessage: '订单价格与参考价格的偏离不能超过 95%',
      variables: [],
      matcher: {
        type: 'exact' as const,
        value:
          'Order price cannot be more than 95% away from the reference price',
      },
    };

    function orderError(statuses: unknown[], message: string) {
      return Object.assign(new Error(message), {
        name: 'ApiRequestError',
        response: {
          status: 'ok',
          response: { type: 'order', data: { statuses } },
        },
      });
    }

    beforeEach(() => hyperLiquidErrorResolver.updateLocales([minimum, price]));

    it.each([
      [minimum.rawMessage, minimum.localizedMessage],
      [price.rawMessage, price.localizedMessage],
      [`${minimum.rawMessage} asset=0`, minimum.localizedMessage],
    ])(
      'localizes the individual rejection before wrapping it: %s',
      async (raw, localized) => {
        const error = orderError([{ error: raw }], `order 0: ${raw}`);
        await expect(
          convertHyperLiquidResponse(() => Promise.reject(error)),
        ).rejects.toBe(error);
        expect(error.message).toBe(localized);
        expect(error.response.response.data.statuses).toEqual([{ error: raw }]);
        expect(
          extractHyperLiquidErrorMessage(
            `Failed to place order: ${String(error)}`,
          ),
        ).toBe(localized);
      },
    );

    it('preserves order indices and unmatched messages across a partial batch failure', async () => {
      const error = orderError(
        [
          { resting: { oid: 42 } },
          { error: price.rawMessage },
          { error: 'Other reason' },
        ],
        `order 1: ${price.rawMessage}, order 2: Other reason`,
      );
      await expect(
        convertHyperLiquidResponse(() => Promise.reject(error)),
      ).rejects.toMatchObject({
        message: `order 1: ${price.localizedMessage}, order 2: Other reason`,
      });
    });

    it('keeps the SDK message when there is no matching translation', async () => {
      const error = orderError(
        [{ error: 'Other reason asset=0' }],
        'order 0: Other reason asset=0',
      );
      await expect(
        convertHyperLiquidResponse(() => Promise.reject(error)),
      ).rejects.toMatchObject({
        message: 'order 0: Other reason asset=0',
      });
    });
  });

  it('resolves extracted messages through locale matchers', async () => {
    hyperLiquidErrorResolver.updateLocales([
      {
        i18nKey: 'perp_price_too_far',
        rawMessage: 'Price too far from oracle',
        localizedMessage: '价格偏离预言机',
        variables: [],
        matcher: {
          type: 'exact',
          value: 'Price too far from oracle',
        },
      },
    ]);

    const error = new Error('Hyperliquid API error 8712');
    Object.assign(error, {
      response: {
        status: 'err',
        response: 'Price too far from oracle',
      },
    });

    await expect(
      convertHyperLiquidResponse(() => Promise.reject(error)),
    ).rejects.toMatchObject({
      message: '价格偏离预言机',
    });
  });
});
