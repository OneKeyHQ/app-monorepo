/** @jest-environment jsdom */

import { renderHook } from '@testing-library/react';

import { RECENT_FEATURE_IDS } from '@onekeyhq/shared/src/consts/recentFeatures';
import { EModalRoutes } from '@onekeyhq/shared/src/routes';
import { EPrimePages } from '@onekeyhq/shared/src/routes/prime';

import { useRecentFeatureActions } from './useRecentFeatureActions';

const mockPushModal = jest.fn();
const mockPushFullModal = jest.fn();
const mockOther = jest.fn(async () => undefined);

jest.mock('@onekeyhq/components', () => ({ switchTabAsync: jest.fn() }));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({
    pushModal: mockPushModal,
    pushFullModal: mockPushFullModal,
  }),
}));
jest.mock('@onekeyhq/kit/src/components/ReviewControl', () => ({
  useReviewControl: () => true,
}));
jest.mock('@onekeyhq/kit/src/hooks/useReferFriends', () => ({
  useReferFriends: () => ({ toReferFriendsPage: mockOther }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useShowAddressBook', () => ({
  useShowAddressBook: () => mockOther,
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({ activeAccount: { network: { id: 'evm--1' } } }),
}));
jest.mock(
  '@onekeyhq/kit/src/states/jotai/contexts/accountSelector/actionsLazy',
  () => ({ useAccountSelectorLazyAction: () => mockOther }),
);
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/tokenList/cells', () => ({
  useHomeTokenListSnapshot: () => ({ tokens: [], keys: '', map: {} }),
}));
jest.mock('@onekeyhq/kit/src/views/BulkSend/hooks/useOpenBulkSend', () => ({
  useOpenBulkSend: () => ({ openBulkSend: mockOther }),
}));
jest.mock(
  '@onekeyhq/kit/src/views/DeviceManagement/hooks/useDeviceManagerModalStyle',
  () => ({ useDeviceManagerModalStyle: () => ({ isModalStack: true }) }),
);
jest.mock(
  '@onekeyhq/kit/src/views/DeviceManagement/hooks/useDeviceManagerNavigation',
  () => ({
    useDeviceManagerNavigation: () => ({ pushToDeviceList: mockOther }),
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Home/components/WalletActions/useIsApprovalSupported',
  () => ({ useIsApprovalSupported: () => true }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Home/components/WalletActions/useWalletActionConfig',
  () => ({ useWalletActionConfig: () => ({ isActionEnabled: () => true }) }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Home/hooks/useNavigateToApprovalList',
  () => ({
    useNavigateToApprovalList: () => mockOther,
  }),
);
jest.mock('@onekeyhq/kit/src/views/Intercom/client', () => ({
  showIntercom: () => mockOther(),
}));
jest.mock('@onekeyhq/kit/src/views/Prime/hooks/usePrimeToolNavigation', () => ({
  usePrimeToolNavigation: () => ({
    openBulkCopyAddresses: mockOther,
    openAddressRiskCheck: mockOther,
  }),
}));
jest.mock('@onekeyhq/kit/src/views/ScanQrCode/hooks/useScanQrCodeLazy', () => ({
  __esModule: true,
  default: () => ({ start: mockOther, PARSE_HANDLER_NAMES: {} }),
}));
jest.mock(
  '@onekeyhq/kit/src/views/Redemption/components/RedemptionCenterDialog',
  () => ({ showRedemptionCenterDialog: jest.fn() }),
);

describe('useRecentFeatureActions', () => {
  beforeEach(() => jest.clearAllMocks());

  it('opens Prime as a modal, over the page', () => {
    const { result } = renderHook(() => useRecentFeatureActions());
    result.current.openers.prime();
    expect(mockPushModal).toHaveBeenCalledWith(EModalRoutes.PrimeModal, {
      screen: EPrimePages.PrimeDashboard,
      params: { networkId: 'evm--1' },
    });
  });

  // On iOS a full-screen modal opens under the page, which is a modal.
  it.each(RECENT_FEATURE_IDS)('does not open %s full screen', (id) => {
    const { result } = renderHook(() => useRecentFeatureActions());
    result.current.openers[id]();
    expect(mockPushFullModal).not.toHaveBeenCalled();
  });
});
