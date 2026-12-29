import { appEventBus } from '@onekeyhq/shared/src/eventBus/appEventBus';
import { EAppEventBusNames } from '@onekeyhq/shared/src/eventBus/appEventBusNames';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  ERootRoutes,
  ETabDiscoveryRoutes,
  ETabRoutes,
} from '@onekeyhq/shared/src/routes';

import { EarnNavigation } from './earnUtils';

import type { IAppNavigation } from '../../hooks/useAppNavigation';

const mockSwitchTab = jest.fn();
const mockRootNavigate = jest.fn();
const mockRequestCategory = jest.fn();
const mockRequestLoansTab = jest.fn();

jest.mock('@onekeyhq/components', () => ({
  // No Discovery stack in the state: the home's params go by navigate
  rootNavigationRef: {
    current: {
      getRootState: () => undefined,
      navigate: (...args: unknown[]): unknown => mockRootNavigate(...args),
    },
  },
  switchTab: (...args: unknown[]): unknown => mockSwitchTab(...args),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('./components/phoneHome/earnHomeRequestStore', () => ({
  requestEarnHomeCategory: (category: string): unknown =>
    mockRequestCategory(category),
  requestEarnHomeLoansTab: (): unknown => mockRequestLoansTab(),
}));

const initialIsNative = platformEnv.isNative;

const navigation = {
  switchTab: jest.fn(),
  navigate: jest.fn(),
  pushModal: jest.fn(),
  popToMainRoute: jest.fn(async () => undefined),
  popToTop: jest.fn(),
} as unknown as IAppNavigation;

function persistedHomeParams() {
  const call = mockRootNavigate.mock.lastCall as
    | [string, { screen: string; params: { screen: string; params: unknown } }]
    | undefined;
  return call;
}

beforeEach(() => {
  jest.useFakeTimers();
  platformEnv.isNative = true;
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  jest.clearAllMocks();
  platformEnv.isNative = initialIsNative;
});

describe('popToEarnHome on the phone apps', () => {
  it('asks the phone home for its Loans tab, the way back carrying no params', async () => {
    const popping = EarnNavigation.popToEarnHome(navigation, {
      mode: 'borrow',
    });
    // Asked before the home shows, for a home that mounts later too
    expect(mockRequestLoansTab).toHaveBeenCalledTimes(1);
    expect(mockRequestCategory).not.toHaveBeenCalled();
    await jest.runAllTimersAsync();
    await popping;
    expect(persistedHomeParams()).toEqual([
      ERootRoutes.Main,
      {
        screen: ETabRoutes.Discovery,
        params: {
          screen: ETabDiscoveryRoutes.TabDiscovery,
          params: {
            defaultTab: ETranslations.global_earn,
            earnTab: 'assets',
          },
        },
      },
    ]);
    expect(mockSwitchTab).toHaveBeenCalledWith(ETabRoutes.Discovery);
  });

  it("asks the phone home for Compare all's kind", async () => {
    const popping = EarnNavigation.popToEarnHome(navigation, {
      openCategory: 'stable',
    });
    expect(mockRequestCategory).toHaveBeenCalledWith('stable');
    expect(mockRequestLoansTab).not.toHaveBeenCalled();
    await jest.runAllTimersAsync();
    await popping;
  });

  it('asks for nothing on a plain way back, the tab kept', async () => {
    const emit = jest.spyOn(appEventBus, 'emit');

    const popping = EarnNavigation.popToEarnHome(navigation, {
      tab: 'portfolio',
    });
    await jest.runAllTimersAsync();
    await popping;
    expect(mockRequestLoansTab).not.toHaveBeenCalled();
    expect(mockRequestCategory).not.toHaveBeenCalled();
    expect(persistedHomeParams()?.[1].params.params).toEqual({
      defaultTab: ETranslations.global_earn,
      earnTab: 'portfolio',
    });
    expect(emit).toHaveBeenCalledWith(EAppEventBusNames.SwitchEarnTab, {
      tab: 'portfolio',
    });
  });
});
