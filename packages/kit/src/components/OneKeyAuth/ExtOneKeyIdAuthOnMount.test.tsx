/** @jest-environment jsdom */

import { act, cleanup, render } from '@testing-library/react';

import { EExtOneKeyIdAuthFlow } from '@onekeyhq/shared/src/consts/authConsts';
import {
  PrimeLoginDialogCancelError,
  PrimeLoginDialogViewPrimeError,
  PrimeLoginHandedOffToExtExpandTabError,
} from '@onekeyhq/shared/src/errors';
import { EPrimeFeatures } from '@onekeyhq/shared/src/routes/prime';

import { ExtOneKeyIdAuthOnMount } from './ExtOneKeyIdAuthOnMount';

const mockLoginOneKeyId = jest.fn();
const mockRunPendingAction = jest.fn();
const mockClearPendingActionCreatedBefore = jest.fn();
const mockShowLegacyBind = jest.fn();
const mockOpenPrimeDashboard = jest.fn();
const mockLogLoginResult = jest.fn();
let mockFlowInfo:
  | { flow: EExtOneKeyIdAuthFlow; freeTrialFeatureId?: EPrimeFeatures }
  | undefined;

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isExtensionUiExpandTab: true },
}));

jest.mock('./extOneKeyIdAuthExpandTab', () => ({
  consumeExtOneKeyIdAuthFlowFromUrl: () => {
    const info = mockFlowInfo;
    mockFlowInfo = undefined;
    return info;
  },
}));

jest.mock('./useOneKeyAuth', () => ({
  useOneKeyAuth: () => ({
    loginOneKeyId: (params: unknown) => mockLoginOneKeyId(params) as unknown,
  }),
}));

jest.mock(
  '@onekeyhq/kit/src/views/Prime/hooks/usePrimeFreeTrialPendingAction',
  () => ({
    usePrimeFreeTrialPendingActionRunner: () => mockRunPendingAction,
  }),
);

jest.mock(
  '@onekeyhq/kit/src/views/Prime/hooks/usePrimeFreeTrialUpgrade',
  () => ({
    usePrimeFreeTrialUpgrade: () => ({
      openPrimeDashboard: mockOpenPrimeDashboard,
    }),
  }),
);

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    prime: {
      subscription: {
        primeFreeTrialLoginResult: (params: unknown) =>
          mockLogLoginResult(params) as unknown,
      },
    },
  },
}));

jest.mock('../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    servicePrimeFreeTrial: {
      clearPendingActionCreatedBefore: (params: unknown) =>
        mockClearPendingActionCreatedBefore(params) as unknown,
    },
  },
}));

jest.mock(
  '@onekeyhq/kit/src/views/Prime/components/oneKeyIdLoginToastUtils',
  () => ({
    getSanitizedAuthErrorText: () => '',
    logOneKeyIdLoginFailureReason: () => undefined,
  }),
);

jest.mock(
  '../../views/Prime/components/OneKeyIdLegacyOAuthBind/OneKeyIdLegacyOAuthBind',
  () => ({
    showOneKeyIdLegacyOAuthBindDialog: (params: unknown) =>
      mockShowLegacyBind(params) as unknown,
  }),
);

jest.mock('@onekeyhq/shared/src/utils/timerUtils', () => ({
  __esModule: true,
  default: { wait: async () => undefined },
}));

async function mountWithFlow(
  flow: EExtOneKeyIdAuthFlow,
  freeTrialFeatureId?: EPrimeFeatures,
) {
  mockFlowInfo = { flow, freeTrialFeatureId };
  render(<ExtOneKeyIdAuthOnMount />);
  await act(async () => {
    for (let i = 0; i < 10; i += 1) {
      await Promise.resolve();
    }
  });
}

describe('ExtOneKeyIdAuthOnMount free-trial hand-off', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(cleanup);

  it('continues the saved action after the relayed login succeeds', async () => {
    mockLoginOneKeyId.mockResolvedValue(undefined);

    await mountWithFlow(EExtOneKeyIdAuthFlow.Login);

    expect(mockRunPendingAction).toHaveBeenCalledTimes(1);
    expect(mockClearPendingActionCreatedBefore).not.toHaveBeenCalled();
  });

  it('only drops actions saved before a cancelled login started', async () => {
    mockLoginOneKeyId.mockRejectedValue(new PrimeLoginDialogCancelError());
    const before = Date.now();

    await mountWithFlow(EExtOneKeyIdAuthFlow.Login);

    expect(mockRunPendingAction).not.toHaveBeenCalled();
    expect(mockClearPendingActionCreatedBefore).toHaveBeenCalledTimes(1);
    const [{ timestamp }] = mockClearPendingActionCreatedBefore.mock
      .calls[0] as [{ timestamp: number }];
    expect(timestamp).toBeGreaterThanOrEqual(before);
  });

  it('treats a nested hand-off like a cancel of this login', async () => {
    mockLoginOneKeyId.mockRejectedValue(
      new PrimeLoginHandedOffToExtExpandTabError(),
    );

    await mountWithFlow(EExtOneKeyIdAuthFlow.Login);

    expect(mockRunPendingAction).not.toHaveBeenCalled();
  });

  it('reports the free-trial login result the popup handed off', async () => {
    mockLoginOneKeyId.mockResolvedValue(undefined);

    await mountWithFlow(
      EExtOneKeyIdAuthFlow.Login,
      EPrimeFeatures.BulkCopyAddresses,
    );

    expect(mockLogLoginResult).toHaveBeenCalledWith({
      featureName: EPrimeFeatures.BulkCopyAddresses,
      featureId: EPrimeFeatures.BulkCopyAddresses,
      result: 'success',
    });
  });

  it('opens the dashboard of the saved action after Get Prime', async () => {
    mockLoginOneKeyId.mockRejectedValue(new PrimeLoginDialogViewPrimeError());
    mockClearPendingActionCreatedBefore.mockResolvedValue({
      networkId: 'evm--1',
    });

    await mountWithFlow(
      EExtOneKeyIdAuthFlow.Login,
      EPrimeFeatures.AddressRiskCheck,
    );

    expect(mockRunPendingAction).not.toHaveBeenCalled();
    expect(mockLogLoginResult).toHaveBeenCalledWith(
      expect.objectContaining({ result: 'viewPrime' }),
    );
    expect(mockOpenPrimeDashboard).toHaveBeenCalledWith({
      featureId: EPrimeFeatures.AddressRiskCheck,
      networkId: 'evm--1',
      freeTrialReason: 'loginDialog',
    });
  });

  it('opens no dashboard and reports a cancel when the dialog is closed', async () => {
    mockLoginOneKeyId.mockRejectedValue(new PrimeLoginDialogCancelError());

    await mountWithFlow(
      EExtOneKeyIdAuthFlow.Login,
      EPrimeFeatures.AddressRiskCheck,
    );

    expect(mockOpenPrimeDashboard).not.toHaveBeenCalled();
    expect(mockLogLoginResult).toHaveBeenCalledWith(
      expect.objectContaining({ result: 'cancelled' }),
    );
  });

  it('never consumes the slot for the legacy OAuth bind flow', async () => {
    mockShowLegacyBind.mockResolvedValue(undefined);

    await mountWithFlow(EExtOneKeyIdAuthFlow.LegacyOAuthBind);

    expect(mockShowLegacyBind).toHaveBeenCalledTimes(1);
    expect(mockLoginOneKeyId).not.toHaveBeenCalled();
    expect(mockRunPendingAction).not.toHaveBeenCalled();
  });
});
