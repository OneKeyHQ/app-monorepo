import { HYPERLIQUID_REFERRAL_CODE } from '@onekeyhq/shared/src/consts/perp';

import { AgentLifeCycleScene } from './agentLifeCycle';
import { HyperLiquidScene, stripSensitiveFields } from './hyperliquid';

const accountAddress = '0x1111111111111111111111111111111111111111';
const exchangeAccountAddress = '0x2222222222222222222222222222222222222222';

describe('hyperliquid log payload', () => {
  test.each(['setReferrer', 'userRole', 'referral'])(
    'omits response text from %s API failure logs',
    (action) => {
      const scene = new HyperLiquidScene();
      const emit = jest.spyOn(scene, '_emitLog').mockImplementation(() => {});
      const endpoint = action === 'setReferrer' ? 'exchange' : 'info';
      scene.apiRequestFailure({
        endpoint,
        action,
        message: 'Referrer already set',
        response: { user: accountAddress },
      });
      expect(emit).toHaveBeenCalledWith(
        'apiRequestFailure',
        [{ endpoint, action }],
        [expect.objectContaining({ type: 'local', level: 'error' })],
      );
    },
  );

  test('emits only referral metadata even if callers pass the old payload', () => {
    const scene = new HyperLiquidScene();
    const emit = jest.spyOn(scene, '_emitLog').mockImplementation(() => {});
    const legacy = {
      userAddress: accountAddress,
      accountId: 'test-account',
      message: `0x${'a'.repeat(130)}`,
      reason: exchangeAccountAddress,
      referralCode: accountAddress,
      error: 'b'.repeat(130),
      errorMessage: 'raw diagnostic text',
      response: { signedData: 'test-data' },
    };
    scene.referralBindingStep({ ...legacy, step: 'submit_request' });
    scene.referralCheckboxInteraction({
      ...legacy,
      action: 'checked',
      isChecked: true,
      walletType: 'hd',
    });
    scene.referralConditionCheck({
      ...legacy,
      condition: 'get_referral_info',
      passed: false,
    });
    scene.referralBindingResult({
      ...legacy,
      success: false,
      walletType: 'hw',
      errorCode: 'action_cancelled',
    });
    const local = [expect.objectContaining({ type: 'local' })];
    expect(emit.mock.calls).toEqual([
      ['referralBindingStep', [{ step: 'submit_request' }], local],
      [
        'referralCheckboxInteraction',
        [{ action: 'checked', isChecked: true, walletType: 'hd' }],
        [
          expect.objectContaining({ type: 'local' }),
          expect.objectContaining({ type: 'server' }),
        ],
      ],
      [
        'referralConditionCheck',
        [{ condition: 'get_referral_info', passed: false }],
        local,
      ],
      [
        'referralBindingResult',
        [
          {
            success: false,
            walletType: 'hw',
            referralCode: HYPERLIQUID_REFERRAL_CODE,
            errorMessage: 'action_cancelled',
          },
        ],
        [expect.objectContaining({ type: 'server' })],
      ],
    ]);
  });

  test('rejects unexpected referral category values at runtime', () => {
    const scene = new HyperLiquidScene();
    const emit = jest.spyOn(scene, '_emitLog').mockImplementation(() => {});
    scene.referralBindingStep({ step: accountAddress as 'start' });
    scene.referralConditionCheck({
      condition: accountAddress as 'account_type',
      passed: true,
    });
    scene.referralBindingResult({
      success: false,
      walletType: accountAddress,
      errorCode: accountAddress as 'invalid_signature',
    });
    expect(emit.mock.calls).toEqual([
      [
        'referralBindingResult',
        [
          {
            success: false,
            walletType: 'unknown',
            referralCode: HYPERLIQUID_REFERRAL_CODE,
          },
        ],
        [expect.objectContaining({ type: 'server' })],
      ],
    ]);
  });

  test('sends precheck failures through the server and local error loggers', () => {
    const scene = new HyperLiquidScene();
    const emit = jest.spyOn(scene, '_emitLog').mockImplementation(() => {});
    scene.preTransferCheckFailure({
      reason: 'requestFailed',
      httpStatus: 500,
      fallbackApplied: true,
    });
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith(
      'preTransferCheckFailure',
      [{ reason: 'requestFailed', httpStatus: 500, fallbackApplied: true }],
      [
        expect.objectContaining({ type: 'local', level: 'error' }),
        expect.objectContaining({ type: 'server' }),
      ],
    );
  });

  test('redacts wallet addresses from local API failure diagnostics', () => {
    const scene = new HyperLiquidScene();
    const emit = jest.spyOn(scene, '_emitLog').mockImplementation(() => {});
    const message = `User ${accountAddress} must deposit for ${exchangeAccountAddress}`;
    scene.apiRequestFailure({
      endpoint: 'exchange',
      action: 'approveAgent',
      accountAddress,
      exchangeAccountAddress,
      request: {
        user: accountAddress,
        agentAddress: exchangeAccountAddress,
        orders: [{ assetId: 1, expectedAccountAddress: accountAddress }],
      },
      message,
      response: { data: message },
      error: { message },
      extra: { user: accountAddress },
    });
    expect(emit).toHaveBeenCalledWith(
      'apiRequestFailure',
      [
        {
          endpoint: 'exchange',
          action: 'approveAgent',
          message: 'User [address] must deposit for [address]',
        },
      ],
      [expect.objectContaining({ type: 'local', level: 'error' })],
    );
  });

  test('omits extra when every order field is unsafe or malformed', () => {
    const message = `User ${accountAddress} must deposit for ${exchangeAccountAddress}`;
    const payload = stripSensitiveFields({
      accountAddress,
      exchangeAccountAddress,
      walletType: 'hd',
      status: 'fail',
      duration: 9,
      errorCode: '400',
      request: { orders: [] },
      extra: {
        message,
        isMarket: 'true',
        hasTp: { accountAddress },
        hasSl: [true],
        isSpot: null,
        reduceOnly: 1,
        orderCount: '10',
        cancelCount: -1,
        sizeSkew: Number.NaN,
        tif: accountAddress,
        assetType: message,
        triggerOrderType: exchangeAccountAddress,
        tpsl: 'Invalid order',
      },
      response: { status: 'err', response: message },
      error: { message, response: { message } },
    });
    expect(payload).toEqual({
      walletType: 'hd',
      status: 'fail',
      duration: 9,
      errorCode: '400',
    });
    expect(payload).not.toHaveProperty('extra');
  });

  test.each(['approveAgent', 'removeAgent'] as const)(
    'omits agent identity from %s',
    (event) => {
      const scene = new HyperLiquidScene();
      const emit = jest.spyOn(scene, '_emitLog').mockImplementation(() => {});
      scene[event]({
        accountAddress,
        exchangeAccountAddress,
        walletType: 'hd',
        status: 'success',
        duration: 5,
        request: {
          agent: exchangeAccountAddress,
          agentName: accountAddress,
          authorize: true,
        },
        extra: { requestPayload: { agentAddress: exchangeAccountAddress } },
      });
      expect(emit).toHaveBeenCalledWith(
        event,
        [
          {
            walletType: 'hd',
            status: 'success',
            duration: 5,
            extra: {
              operation: event === 'approveAgent' ? 'authorize' : 'remove',
            },
          },
        ],
        [expect.objectContaining({ type: 'server' })],
      );
    },
  );

  test('keeps grant details anonymous in local and server lifecycle events', () => {
    const scene = new AgentLifeCycleScene();
    const emit = jest.spyOn(scene, '_emitLog').mockImplementation(() => {});
    scene.trackReason({
      reason: 'agent_address_mismatch',
      accountAddress,
      accountId: 'hd-1',
      statusDetails: {
        agentAddress: accountAddress,
        agentName: accountAddress,
        chainAgentAddress: accountAddress,
        localAgentAddress: exchangeAccountAddress,
        validUntil: 1_799_040_320_123,
        errorMessage: `Unknown ${accountAddress}`,
        agentOk: false,
        extraAgentsCount: 2,
      },
    });
    expect(emit).toHaveBeenCalledWith(
      'trackReason',
      [
        {
          reason: 'agent_address_mismatch',
          statusDetails: { agentOk: false, extraAgentsCount: 2 },
        },
      ],
      [
        expect.objectContaining({ type: 'local' }),
        expect.objectContaining({ type: 'server' }),
      ],
    );
  });

  test.each([
    ['placeOrder', 'success', { reduceOnly: false }],
    ['placeSpotOrder', 'success', { isMarket: false, isSpot: true }],
    ['orderOpen', 'success', { isMarket: true, hasTp: true, hasSl: false }],
    ['ordersClose', 'success', { orderCount: 2 }],
    ['setPositionTpsl', 'success', { hasTp: false, hasSl: true }],
    [
      'multiOrder',
      'success',
      {
        orderCount: 3,
        reduceOnly: false,
        tif: 'Alo',
        sizeSkew: 1.5,
        assetType: 'perp',
      },
    ],
    [
      'orderTrigger',
      'success',
      {
        triggerOrderType: 'triggerMarket',
        isMarket: true,
        tpsl: 'tp',
        reduceOnly: true,
      },
    ],
    [
      'orderTrigger',
      'fail',
      {
        triggerOrderType: 'triggerLimit',
        isMarket: false,
        tpsl: 'sl',
        reduceOnly: false,
      },
    ],
  ] as const)(
    'keeps only product metadata on %s (%s)',
    (event, status, extra) => {
      const scene = new HyperLiquidScene();
      const emit = jest.spyOn(scene, '_emitLog').mockImplementation(() => {});
      const outcome = { walletType: 'hd', status, duration: 12 };
      const message = `Order rejected for ${accountAddress}`;
      scene[event]({
        ...outcome,
        accountAddress,
        exchangeAccountAddress,
        request: { orders: [], grouping: 'na' },
        ...(status === 'fail' && { errorCode: message, error: { message } }),
        extra: {
          ...extra,
          accountAddress,
          exchangeAccountAddress,
          expectedAccountAddress: accountAddress,
          expectedSigner: { accountId: 'hd-1', mode: 'main' },
          accountId: 'hd-1',
          originalParams: {
            expectedAccountAddress: accountAddress,
            isSpot: false,
          },
          oid: 10,
          twapId: 11,
          cloid: 'client-order-id',
          message,
          unknownFlag: true,
        },
      });
      expect(emit).toHaveBeenCalledWith(
        event,
        [{ ...outcome, extra }],
        [expect.objectContaining({ type: 'server' })],
      );
    },
  );

  test('omits exchange identifiers from successful orders and cancellations', () => {
    const scene = new HyperLiquidScene();
    const emit = jest.spyOn(scene, '_emitLog').mockImplementation(() => {});
    const outcome = {
      walletType: 'hd',
      status: 'success' as const,
      duration: 12,
      isFirstTime: true,
      tradingUiMode: 'pro' as const,
    };
    const context = { ...outcome, accountAddress, exchangeAccountAddress };
    scene.orderOpen({
      ...context,
      request: { orders: [], grouping: 'na' },
      response: {
        status: 'ok',
        response: {
          type: 'order',
          data: { statuses: [{ resting: { oid: 10 } }] },
        },
      },
    });
    scene.modifyOrder({
      ...context,
      request: {
        oid: 10,
        order: {
          a: 1,
          b: true,
          p: '100',
          s: '1',
          r: false,
          t: { limit: { tif: 'Gtc' } },
        },
      },
      extra: { originalParams: { oid: 10 } },
    });
    scene.twapOrder({
      ...context,
      extra: { originalParams: { assetId: 1 }, builder: null },
      request: {
        twap: {
          assetId: 1,
          isBuy: true,
          size: '1',
          reduceOnly: false,
          minutes: 5,
          randomize: false,
          referencePrice: '100',
          markPrice: '100',
        },
      },
      response: {
        status: 'ok',
        response: {
          type: 'twapOrder',
          data: { status: { running: { twapId: 11 } } },
        },
      },
    });
    scene.cancelOrder({
      ...context,
      request: { cancels: [{ a: 1, o: 10 }] },
      extra: {
        cancelCount: 1,
        originalParams: [{ oid: 10, expectedAccountAddress: accountAddress }],
      },
    });
    scene.twapCancel({
      ...context,
      request: { assetId: 1, twapId: 11 },
      extra: { originalParams: { twapId: 11 } },
    });
    for (const event of [
      'orderOpen',
      'modifyOrder',
      'twapOrder',
      'twapCancel',
    ]) {
      expect(emit).toHaveBeenCalledWith(
        event,
        [outcome],
        [expect.objectContaining({ type: 'server' })],
      );
    }
    expect(emit).toHaveBeenCalledWith(
      'cancelOrder',
      [{ ...outcome, extra: { cancelCount: 1 } }],
      [expect.objectContaining({ type: 'server' })],
    );
  });

  test('preserves non-order analytics while removing nested account keys', () => {
    const scene = new HyperLiquidScene();
    const emit = jest.spyOn(scene, '_emitLog').mockImplementation(() => {});
    const event = {
      walletType: 'hw',
      status: 'success' as const,
      duration: 1,
      request: { asset: 0, leverage: 5, isCross: true },
      response: { success: true as const },
    };
    scene.updateLeverage({
      ...event,
      accountAddress,
      exchangeAccountAddress,
      extra: {
        originalParams: [
          {
            asset: 0,
            expectedAccountAddress: accountAddress,
            expectedSigner: { accountId: 'hd-1', mode: 'main' },
            accountId: 'hd-1',
          },
        ],
      },
    });
    expect(emit).toHaveBeenCalledWith(
      'updateLeverage',
      [{ ...event, extra: { originalParams: [{ asset: 0 }] } }],
      [expect.objectContaining({ type: 'server' })],
    );
  });

  test('keeps non-order failures free of exchange details and extra', () => {
    const scene = new HyperLiquidScene();
    const emit = jest.spyOn(scene, '_emitLog').mockImplementation(() => {});
    const message = `Invalid signer ${exchangeAccountAddress}`;
    const outcome = {
      walletType: 'hw',
      status: 'fail' as const,
      duration: 1,
      errorCode: 'ApiRequestError',
    };
    scene.updateLeverage({
      ...outcome,
      accountAddress,
      exchangeAccountAddress,
      request: { asset: 0, leverage: 5, isCross: true },
      error: { message, response: { message } },
      extra: { message, isMarket: true },
    });
    expect(emit).toHaveBeenCalledWith(
      'updateLeverage',
      [outcome],
      [expect.objectContaining({ type: 'server' })],
    );
  });
});
