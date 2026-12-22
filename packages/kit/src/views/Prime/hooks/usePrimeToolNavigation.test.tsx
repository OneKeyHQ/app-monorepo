/** @jest-environment jsdom */

import { renderHook } from '@testing-library/react';

import { EModalRoutes } from '@onekeyhq/shared/src/routes';
import { EPrimeFeatures } from '@onekeyhq/shared/src/routes/prime';

import { usePrimeToolNavigation } from './usePrimeToolNavigation';

const mockPushModal = jest.fn<void, unknown[]>();
const mockEnsureFeatureAccess = jest.fn<
  Promise<{ granted: boolean }>,
  unknown[]
>();

jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ pushModal: mockPushModal }),
}));

jest.mock('./usePrimeFeatureAccess', () => ({
  usePrimeFeatureAccess: () => ({
    ensureFeatureAccess: mockEnsureFeatureAccess,
  }),
}));

const isContextValid = () => true;

beforeEach(() => {
  mockPushModal.mockReset();
  mockEnsureFeatureAccess.mockReset().mockResolvedValue({ granted: true });
});

describe('usePrimeToolNavigation', () => {
  it('opens bulk copy on Bitcoin when all networks are selected', async () => {
    const { result } = renderHook(() => usePrimeToolNavigation());
    await result.current.openBulkCopyAddresses({
      walletId: 'hd-1',
      networkId: 'onekeyall--0',
      isContextValid,
    });

    expect(mockEnsureFeatureAccess).toHaveBeenCalledWith(
      expect.objectContaining({
        featureId: EPrimeFeatures.BulkCopyAddresses,
        networkId: 'onekeyall--0',
        isContextValid,
      }),
    );
    expect(mockPushModal).toHaveBeenCalledWith(
      EModalRoutes.BulkCopyAddressesModal,
      expect.objectContaining({
        params: { walletId: 'hd-1', networkId: 'btc--0' },
      }),
    );
  });

  it('asks only for login before the address risk check', async () => {
    const { result } = renderHook(() => usePrimeToolNavigation());
    await result.current.openAddressRiskCheck({
      networkId: 'evm--1',
      isContextValid,
    });

    expect(mockEnsureFeatureAccess).toHaveBeenCalledWith(
      expect.objectContaining({
        featureId: EPrimeFeatures.AddressRiskCheck,
        loginOnly: true,
      }),
    );
    expect(mockPushModal).toHaveBeenCalledWith(
      EModalRoutes.AddressRiskCheckModal,
      expect.objectContaining({ params: { networkId: 'evm--1' } }),
    );
  });

  it('opens nothing when the gate refuses', async () => {
    mockEnsureFeatureAccess.mockResolvedValue({ granted: false });
    const { result } = renderHook(() => usePrimeToolNavigation());
    await result.current.openBulkCopyAddresses({
      walletId: 'hd-1',
      networkId: 'evm--1',
      isContextValid,
    });
    await result.current.openAddressRiskCheck({
      networkId: 'evm--1',
      isContextValid,
    });
    expect(mockPushModal).not.toHaveBeenCalled();
  });
});
