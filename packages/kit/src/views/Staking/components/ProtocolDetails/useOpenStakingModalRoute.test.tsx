/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { renderHook } from '@testing-library/react';

import { EModalRoutes, EModalStakingRoutes } from '@onekeyhq/shared/src/routes';

import { EarnSheetPageContext } from '../../../Earn/pages/EarnRouter/phone/earnSheetPageContext';

import { useOpenStakingModalRoute } from './useOpenStakingModalRoute';

import type { IStakingModalRoute } from './useOpenStakingModalRoute';

const mockPushModal = jest.fn();
const mockPush = jest.fn();

jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ pushModal: mockPushModal, push: mockPush }),
}));

const historyRoute: IStakingModalRoute = {
  screen: EModalStakingRoutes.HistoryList,
  params: {
    accountId: 'account-1',
    networkId: 'evm--1',
    symbol: 'USDC',
    provider: 'morpho',
    protocolVault: '0xvault',
  },
};

function SheetWrapper({ children }: { children: ReactNode }) {
  return (
    <EarnSheetPageContext.Provider value>
      {children}
    </EarnSheetPageContext.Provider>
  );
}

describe('useOpenStakingModalRoute', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('opens the staking modal on the screen from a page outside it', () => {
    const { result } = renderHook(() => useOpenStakingModalRoute());
    result.current(historyRoute);

    expect(mockPushModal).toHaveBeenCalledWith(
      EModalRoutes.StakingModal,
      historyRoute,
    );
    expect(mockPush).not.toHaveBeenCalled();
  });

  // P490: the vault page the Earn panel pushes already sits on the staking
  // modal's stack, so a second modal would stand over the panel
  it("pushes the screen on the staking modal's stack from the vault page in the Earn panel's sheet", () => {
    const { result } = renderHook(() => useOpenStakingModalRoute(), {
      wrapper: SheetWrapper,
    });
    result.current(historyRoute);

    expect(mockPush).toHaveBeenCalledWith(
      EModalStakingRoutes.HistoryList,
      historyRoute.params,
    );
    expect(mockPushModal).not.toHaveBeenCalled();
  });
});
