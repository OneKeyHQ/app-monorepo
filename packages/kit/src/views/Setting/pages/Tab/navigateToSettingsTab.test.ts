import {
  EModalAddressBookRoutes,
  EModalRoutes,
  EModalSettingRoutes,
  ERootRoutes,
  ESettingsTabNames,
  type ISettingsTabPage,
} from '@onekeyhq/shared/src/routes';

import { tryNavigateToSettingsTabInModal } from './navigateToSettingsTab';

const mockNavigate = jest.fn();
const mockGetRootState = jest.fn();

jest.mock('@onekeyhq/components', () => ({
  rootNavigationRef: {
    current: {
      getRootState: () => {
        const state: unknown = mockGetRootState();
        return state;
      },
      navigate: (...args: unknown[]) => {
        mockNavigate(...args);
      },
    },
  },
}));

describe('tryNavigateToSettingsTabInModal', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it.each([
    {
      name: 'route params',
      settingRoute: {
        name: ERootRoutes.Modal,
        params: { screen: EModalRoutes.SettingModal },
      },
    },
    {
      name: 'nested navigation state',
      settingRoute: {
        name: ERootRoutes.Modal,
        state: {
          index: 0,
          routes: [{ name: EModalRoutes.SettingModal }],
        },
      },
    },
  ])('selects the mounted settings tab from $name', ({ settingRoute }) => {
    mockGetRootState.mockReturnValue({
      index: 1,
      routes: [{ name: ERootRoutes.Main }, settingRoute],
    });

    expect(
      tryNavigateToSettingsTabInModal(ESettingsTabNames.Notifications),
    ).toBe(true);
    expect(mockNavigate).toHaveBeenCalledWith(
      EModalSettingRoutes.SettingListModal,
      { screen: ESettingsTabNames.Notifications },
    );
  });

  it('opens a page inside the selected tab', () => {
    mockGetRootState.mockReturnValue({
      index: 1,
      routes: [
        { name: ERootRoutes.Main },
        {
          name: ERootRoutes.Modal,
          params: { screen: EModalRoutes.SettingModal },
        },
      ],
    });
    const page: ISettingsTabPage = {
      screen: EModalAddressBookRoutes.ListItemModal,
      initial: false,
      pop: true,
    };

    expect(
      tryNavigateToSettingsTabInModal(ESettingsTabNames.Wallet, page),
    ).toBe(true);
    expect(mockNavigate).toHaveBeenCalledWith(
      EModalSettingRoutes.SettingListModal,
      { screen: ESettingsTabNames.Wallet, params: page },
    );
  });

  it('does not navigate when another modal is active', () => {
    mockGetRootState.mockReturnValue({
      index: 1,
      routes: [
        { name: ERootRoutes.Main },
        {
          name: ERootRoutes.Modal,
          params: { screen: EModalRoutes.UniversalSearchModal },
        },
      ],
    });

    expect(
      tryNavigateToSettingsTabInModal(ESettingsTabNames.Notifications),
    ).toBe(false);
    expect(mockNavigate).not.toHaveBeenCalled();
  });
});
