import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';

import ServiceStaking from './ServiceStaking';

describe('dismissing an Earn send whose outcome is unknown', () => {
  const previousBackgroundScope = globalThis.$onekeyIsInBackground;

  beforeAll(() => {
    globalThis.$onekeyIsInBackground = true;
  });
  afterAll(() => {
    globalThis.$onekeyIsInBackground = previousBackgroundScope;
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('reads which attempt can be dismissed from the store', async () => {
    const getAbandonCandidate = jest.fn(async () => ({ attemptId: 'lost' }));
    const service = new ServiceStaking({ backgroundApi: {} });
    Reflect.set(service, 'earnFunding', { getAbandonCandidate });
    await expect(
      service.getEarnFundingAbandonCandidate('scope'),
    ).resolves.toEqual({ attemptId: 'lost' });
    expect(getAbandonCandidate).toHaveBeenCalledWith('scope');
  });

  it('removes the dismissed attempt, logs why and tells every view', async () => {
    const abandonFunding = jest.fn(async () => ({
      applied: true,
      funding: null,
      consumedScope: undefined,
    }));
    const emit = jest.spyOn(appEventBus, 'emit');
    const diagnostic = jest.spyOn(
      defaultLogger.staking.page,
      'workflowDiagnostic',
    );
    const service = new ServiceStaking({ backgroundApi: {} });
    Reflect.set(service, 'earnFunding', { abandonFunding });
    await expect(service.abandonEarnFunding('scope', 'lost')).resolves.toEqual({
      applied: true,
      funding: null,
    });
    expect(abandonFunding).toHaveBeenCalledWith('scope', 'lost');
    expect(diagnostic).toHaveBeenCalledWith({
      flow: 'funding',
      step: 'abandonFunding',
      attemptId: 'lost',
      reason: 'userDismissed',
    });
    expect(emit).toHaveBeenCalledWith(EAppEventBusNames.EarnFundingChanged, {
      scope: 'scope',
    });
  });

  it('leaves a record that moved on and announces nothing', async () => {
    const funding = { status: 'submitted' as const, txId: 'tx' };
    const abandonFunding = jest.fn(async () => ({ applied: false, funding }));
    const emit = jest.spyOn(appEventBus, 'emit');
    const diagnostic = jest.spyOn(
      defaultLogger.staking.page,
      'workflowDiagnostic',
    );
    const service = new ServiceStaking({ backgroundApi: {} });
    Reflect.set(service, 'earnFunding', { abandonFunding });
    await expect(service.abandonEarnFunding('scope', 'lost')).resolves.toEqual({
      applied: false,
      funding,
    });
    expect(diagnostic).toHaveBeenCalledWith(
      expect.objectContaining({ reason: 'claimUnchanged' }),
    );
    expect(emit).not.toHaveBeenCalledWith(
      EAppEventBusNames.EarnFundingChanged,
      expect.anything(),
    );
  });

  it('logs a storage failure and passes it on', async () => {
    const error = new Error('storage unavailable');
    const abandonFunding = jest.fn(async () => {
      throw error;
    });
    const diagnostic = jest.spyOn(
      defaultLogger.staking.page,
      'workflowDiagnostic',
    );
    const service = new ServiceStaking({ backgroundApi: {} });
    Reflect.set(service, 'earnFunding', { abandonFunding });
    await expect(service.abandonEarnFunding('scope', 'lost')).rejects.toBe(
      error,
    );
    expect(diagnostic).toHaveBeenCalledWith(
      expect.objectContaining({
        step: 'abandonFunding',
        reason: 'storageFailed',
      }),
      error,
    );
  });
});
