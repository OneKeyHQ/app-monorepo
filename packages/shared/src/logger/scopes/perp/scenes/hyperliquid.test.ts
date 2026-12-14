import { AgentLifeCycleScene } from './agentLifeCycle';
import { HyperLiquidScene, stripSensitiveFields } from './hyperliquid';

const accountAddress = '0x1111111111111111111111111111111111111111';
const exchangeAccountAddress = '0x2222222222222222222222222222222222222222';

describe('hyperliquid log payload', () => {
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

  test('keeps only diagnostic fields on failed exchange events', () => {
    const message = `User ${accountAddress} must deposit for ${exchangeAccountAddress}`;
    const payload = stripSensitiveFields({
      accountAddress,
      exchangeAccountAddress,
      walletType: 'hd',
      status: 'fail',
      duration: 9,
      errorCode: '400',
      request: { orders: [] },
      extra: { message },
      response: { status: 'err', response: message },
      error: { message, response: { message } },
    });
    expect(payload).toEqual({
      walletType: 'hd',
      status: 'fail',
      duration: 9,
      errorCode: '400',
    });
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

  test.each(['success', 'fail'] as const)(
    'omits both wallet addresses from %s trigger order events',
    (status) => {
      const scene = new HyperLiquidScene();
      const emit = jest.spyOn(scene, '_emitLog').mockImplementation(() => {});
      const request = { orders: [], grouping: 'na' as const };
      scene.orderTrigger({
        accountAddress,
        exchangeAccountAddress,
        walletType: 'hd',
        status,
        duration: 12,
        request,
        extra: {
          originalParams: {
            assetId: 1,
            expectedAccountAddress: accountAddress,
          },
        },
      });
      expect(emit).toHaveBeenCalledWith(
        'orderTrigger',
        [
          {
            walletType: 'hd',
            status,
            duration: 12,
            ...(status === 'success' && {
              request,
              extra: { originalParams: { assetId: 1 } },
            }),
          },
        ],
        [expect.objectContaining({ type: 'server' })],
      );
    },
  );

  test('drops wallet addresses nested inside extra.originalParams', () => {
    const payload = stripSensitiveFields({
      accountAddress,
      exchangeAccountAddress,
      walletType: 'hd',
      status: 'success',
      duration: 12,
      request: { orders: [], grouping: 'positionTpsl' as const },
      extra: {
        originalParams: {
          assetId: 1,
          expectedAccountAddress: accountAddress,
          positionSize: '0.5',
          isBuy: true,
          tpTriggerPx: '100',
        },
        hasTp: true,
        hasSl: false,
      },
    });

    const serialized = JSON.stringify(payload);
    expect(serialized).not.toContain(accountAddress);
    expect(serialized).not.toContain(exchangeAccountAddress);
    expect(payload.extra).toEqual({
      originalParams: {
        assetId: 1,
        positionSize: '0.5',
        isBuy: true,
        tpTriggerPx: '100',
      },
      hasTp: true,
      hasSl: false,
    });
    expect(payload.request).toEqual({ orders: [], grouping: 'positionTpsl' });
    expect(payload.status).toBe('success');
  });

  test('drops account keys inside arrays of nested params', () => {
    const payload = stripSensitiveFields({
      accountAddress,
      exchangeAccountAddress,
      walletType: 'hd',
      status: 'success',
      duration: 3,
      request: { cancels: [] },
      extra: {
        originalParams: [
          { assetId: 1, oid: 10, accountAddress },
          { assetId: 2, oid: 11, expectedAccountAddress: accountAddress },
        ],
        cancelCount: 2,
      },
    });

    expect(JSON.stringify(payload)).not.toContain(accountAddress);
    expect(payload.extra).toEqual({
      originalParams: [
        { assetId: 1, oid: 10 },
        { assetId: 2, oid: 11 },
      ],
      cancelCount: 2,
    });
  });

  test('leaves payloads without extra unchanged apart from the account context', () => {
    const payload = stripSensitiveFields({
      accountAddress,
      exchangeAccountAddress,
      walletType: 'hw',
      status: 'success',
      duration: 1,
      request: { leverage: 5 },
      response: { status: 'ok' },
    });

    expect(payload).toEqual({
      walletType: 'hw',
      status: 'success',
      duration: 1,
      request: { leverage: 5 },
      response: { status: 'ok' },
    });
    expect(payload).not.toHaveProperty('extra');
  });
});
