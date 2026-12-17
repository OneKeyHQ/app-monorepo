import {
  EModalRoutes,
  EModalStakingRoutes,
  ETabEarnRoutes,
} from '@onekeyhq/shared/src/routes';
import { EManagePositionType } from '@onekeyhq/shared/types/staking';

import { safePushToEarnRoute } from '../Earn/earnUtils';
import { isEarnDesktopDesignPlatform } from '../Earn/hooks/useEarnLayout';

import { BorrowNavigation } from './borrowUtils';

import type { IAppNavigation } from '../../hooks/useAppNavigation';

jest.mock('../Earn/earnUtils', () => ({
  __esModule: true,
  safePushToEarnRoute: jest.fn(async () => undefined),
}));
jest.mock('../Earn/hooks/useEarnLayout', () => ({
  __esModule: true,
  isEarnDesktopDesignPlatform: jest.fn(() => true),
}));

const RESERVE = {
  networkId: 'evm--1',
  provider: 'aave',
  marketAddress: '0xmarket',
  reserveAddress: '0xreserve',
  symbol: 'ETH',
  logoURI: 'https://logo/eth.png',
  accountId: 'account-1',
  indexedAccountId: 'indexed-1',
};

function createNavigation() {
  const push = jest.fn();
  const pushModal = jest.fn();
  const navigate = jest.fn();
  return {
    navigation: { push, pushModal, navigate } as unknown as IAppNavigation,
    push,
    pushModal,
    navigate,
  };
}

beforeEach(() => {
  jest.mocked(safePushToEarnRoute).mockClear();
  jest.mocked(isEarnDesktopDesignPlatform).mockReturnValue(true);
});

// G4.5: the reserve page holds no form (12-04), so what was typed in the
// Loans window (a WETH amount, say) is not carried to it
describe('pushToBorrowReserveDetails', () => {
  it('opens the modal page on its side, without the typed amount', () => {
    const { navigation, push } = createNavigation();
    BorrowNavigation.pushToBorrowReserveDetails(navigation, {
      ...RESERVE,
      isModal: true,
      tab: 'borrow',
      amount: '1.5',
    });
    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith(
      EModalStakingRoutes.BorrowReserveDetails,
      {
        ...RESERVE,
        tab: 'borrow',
      },
    );
    expect(push.mock.calls[0][1]).not.toHaveProperty('amount');
  });

  it('opens the tab page on its side, without the typed amount', () => {
    const { navigation, push } = createNavigation();
    BorrowNavigation.pushToBorrowReserveDetails(navigation, {
      ...RESERVE,
      tab: 'supply',
      amount: '1.5',
    });
    expect(push).not.toHaveBeenCalled();
    expect(safePushToEarnRoute).toHaveBeenCalledWith(
      navigation,
      ETabEarnRoutes.BorrowReserveDetails,
      { ...RESERVE, tab: 'supply' },
    );
    expect(
      jest.mocked(safePushToEarnRoute).mock.calls[0][2],
    ).not.toHaveProperty('amount');
  });
});

describe('pushToBorrowManagePosition', () => {
  it("opens the reserve page's Supply window alone (D341)", () => {
    const { navigation, pushModal } = createNavigation();
    BorrowNavigation.pushToBorrowManagePosition(navigation, {
      ...RESERVE,
      type: EManagePositionType.Supply,
      depositOnly: true,
    });
    expect(pushModal).toHaveBeenCalledWith(EModalRoutes.StakingModal, {
      screen: EModalStakingRoutes.BorrowManagePosition,
      params: expect.objectContaining({
        ...RESERVE,
        type: EManagePositionType.Supply,
        depositOnly: true,
      }),
    });
  });
});

// QA 072: pushed in the Earn window's own stack, History took the window's
// place and resized it
describe('History opened from a window', () => {
  const LOAN_HISTORY = {
    accountId: 'account-1',
    networkId: 'evm--1',
    provider: 'aave',
    marketAddress: '0xmarket',
  };
  const EARN_HISTORY = {
    accountId: 'account-1',
    networkId: 'evm--1',
    symbol: 'USDT',
    provider: 'spark',
  };

  it('opens over the window on desktop and web', () => {
    const { navigation, push, pushModal, navigate } = createNavigation();
    BorrowNavigation.pushToBorrowHistory(navigation, {
      ...LOAN_HISTORY,
      isModal: true,
    });
    BorrowNavigation.pushToStakingHistory(navigation, {
      ...EARN_HISTORY,
      isModal: true,
    });
    expect(push).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    expect(pushModal.mock.calls).toEqual([
      [
        EModalRoutes.StakingModal,
        {
          screen: EModalStakingRoutes.BorrowHistoryList,
          params: expect.objectContaining(LOAN_HISTORY),
        },
      ],
      [
        EModalRoutes.StakingModal,
        {
          screen: EModalStakingRoutes.HistoryList,
          params: expect.objectContaining(EARN_HISTORY),
        },
      ],
    ]);
  });

  it("stays the next page of a phone's sheet", () => {
    jest.mocked(isEarnDesktopDesignPlatform).mockReturnValue(false);
    const { navigation, push, pushModal, navigate } = createNavigation();
    BorrowNavigation.pushToBorrowHistory(navigation, {
      ...LOAN_HISTORY,
      isModal: true,
    });
    BorrowNavigation.pushToStakingHistory(navigation, {
      ...EARN_HISTORY,
      isModal: true,
    });
    expect(pushModal).not.toHaveBeenCalled();
    expect(push).toHaveBeenCalledWith(
      EModalStakingRoutes.BorrowHistoryList,
      expect.objectContaining(LOAN_HISTORY),
    );
    expect(navigate).toHaveBeenCalledWith(
      EModalStakingRoutes.HistoryList,
      expect.objectContaining(EARN_HISTORY),
    );
  });
});
