/** @jest-environment jsdom */

import { StackRouter } from '@react-navigation/core';
import { renderHook } from '@testing-library/react';

import { EModalRoutes, ERootRoutes } from '@onekeyhq/shared/src/routes';
import { EPrimeFeatures, EPrimePages } from '@onekeyhq/shared/src/routes/prime';

import { usePrimeFreeTrialUpgrade } from './usePrimeFreeTrialUpgrade';

import type {
  ParamListBase,
  StackNavigationState,
} from '@react-navigation/core';

const mockPushModal = jest.fn();
const mockPushFullModal = jest.fn();
const mockPlatformEnv = { isNativeIOS: false };
const mockRootRef: { current: unknown } = { current: undefined };

jest.mock('@react-navigation/native', () =>
  jest.requireActual<object>('@react-navigation/core'),
);
jest.mock('@onekeyhq/components', () => ({
  get rootNavigationRef() {
    return mockRootRef;
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({
    pushModal: mockPushModal,
    pushFullModal: mockPushFullModal,
  }),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  get default() {
    return mockPlatformEnv;
  },
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({ defaultLogger: {} }));

const routeNames = [
  ERootRoutes.Main,
  ERootRoutes.Modal,
  ERootRoutes.iOSFullScreen,
];
const options = { routeNames, routeParamList: {}, routeGetIdList: {} };
const router = StackRouter({});
let state: StackNavigationState<ParamListBase>;

type IAction = Parameters<typeof router.getStateForAction>[1];
const dispatch = (action: IAction) => {
  const next = router.getStateForAction(state, action, options);
  state = router.getRehydratedState(next ?? state, options);
};
// The app's root stack, with the routes that are open.
const start = (...names: ERootRoutes[]) => {
  state = router.getRehydratedState(
    {
      index: names.length - 1,
      routes: names.map((name) => ({
        name,
        params: { screen: `page under ${name}` },
      })),
    },
    options,
  );
  mockRootRef.current = {
    getRootState: () => state,
    dispatch,
    navigate: (name: string, params: object) =>
      dispatch({ type: 'NAVIGATE', payload: { name, params } }),
  };
};
const openNames = () => state.routes.map(({ name }) => name);
const open = (afterPageExit?: boolean) =>
  renderHook(() =>
    usePrimeFreeTrialUpgrade(),
  ).result.current.openPrimeDashboard({
    featureId: EPrimeFeatures.BulkSend,
    afterPageExit,
  });

describe('openPrimeDashboard', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPlatformEnv.isNativeIOS = true;
  });

  it('opens over a modal that is open on iOS', () => {
    start(ERootRoutes.Main, ERootRoutes.Modal);
    open();
    expect(mockPushFullModal).not.toHaveBeenCalled();
    expect(mockPushModal).toHaveBeenCalledWith(
      EModalRoutes.PrimeModal,
      expect.objectContaining({ screen: EPrimePages.PrimeDashboard }),
    );
  });

  it('returns to the modal left open once it is closed on iOS', () => {
    start(ERootRoutes.Main, ERootRoutes.Modal);
    const below = state.routes[1];
    open(true);
    expect(openNames()).toEqual([
      ERootRoutes.Main,
      ERootRoutes.Modal,
      ERootRoutes.Modal,
    ]);
    expect(state.routes[2].params).toMatchObject({
      screen: EModalRoutes.PrimeModal,
      params: { screen: EPrimePages.PrimeDashboard },
    });
    dispatch({ type: 'GO_BACK' });
    expect(state.routes[state.index]).toEqual(below);
  });

  it.each([
    ['iOS without a modal', true, [ERootRoutes.Main]],
    ['another platform', false, [ERootRoutes.Main, ERootRoutes.Modal]],
  ])('stays full screen on %s', (_name, isNativeIOS, names) => {
    mockPlatformEnv.isNativeIOS = isNativeIOS;
    start(...names);
    open();
    expect(mockPushModal).not.toHaveBeenCalled();
    expect(mockPushFullModal).toHaveBeenCalledTimes(1);
    open(true);
    expect(openNames()).toEqual([...names, ERootRoutes.iOSFullScreen]);
  });
});
