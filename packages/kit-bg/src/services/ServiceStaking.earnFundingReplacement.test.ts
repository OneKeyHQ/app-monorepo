import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';

import ServiceStaking from './ServiceStaking';

// PR-30: History tells Earn funding about a speed-up or a cancel; every
// window showing a record that followed it reads it again
describe('recording a replaced Earn funding transaction', () => {
  const previousBackgroundScope = globalThis.$onekeyIsInBackground;
  const change = {
    networkId: 'evm--1',
    prevTxId: '0xa',
    nextTxId: '0xb',
    cancel: true,
    nonce: 7,
  };

  beforeAll(() => {
    globalThis.$onekeyIsInBackground = true;
  });
  afterAll(() => {
    globalThis.$onekeyIsInBackground = previousBackgroundScope;
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('announces each record that followed and logs the kind', async () => {
    const recordReplacement = jest.fn(async () => ['first', 'second']);
    const emit = jest.spyOn(appEventBus, 'emit');
    const diagnostic = jest.spyOn(
      defaultLogger.staking.page,
      'workflowDiagnostic',
    );
    const service = new ServiceStaking({ backgroundApi: {} });
    Reflect.set(service, 'earnFunding', { recordReplacement });
    await expect(service.recordEarnFundingReplacement(change)).resolves.toEqual(
      ['first', 'second'],
    );
    expect(recordReplacement).toHaveBeenCalledWith(change);
    expect(emit).toHaveBeenCalledWith(EAppEventBusNames.EarnFundingChanged, {
      scope: 'first',
    });
    expect(emit).toHaveBeenCalledWith(EAppEventBusNames.EarnFundingChanged, {
      scope: 'second',
    });
    expect(diagnostic).toHaveBeenCalledWith({
      flow: 'funding',
      step: 'recordReplacement',
      networkId: 'evm--1',
      reason: 'cancel',
    });
  });

  it('stays quiet when no record waited on the transaction', async () => {
    const emit = jest.spyOn(appEventBus, 'emit');
    const diagnostic = jest.spyOn(
      defaultLogger.staking.page,
      'workflowDiagnostic',
    );
    const service = new ServiceStaking({ backgroundApi: {} });
    Reflect.set(service, 'earnFunding', {
      recordReplacement: jest.fn(async () => []),
    });
    await service.recordEarnFundingReplacement(change);
    expect(emit).not.toHaveBeenCalledWith(
      EAppEventBusNames.EarnFundingChanged,
      expect.anything(),
    );
    expect(diagnostic).not.toHaveBeenCalled();
  });
});
