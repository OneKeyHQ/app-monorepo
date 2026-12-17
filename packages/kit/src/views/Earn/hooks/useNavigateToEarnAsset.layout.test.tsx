/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type { IEarnAvailableAsset } from '@onekeyhq/shared/types/earn';

import { EarnNavigation } from '../earnUtils';

import { useNavigateToEarnAsset } from './useNavigateToEarnAsset';

let mockIsEarnDesktopDesign = false;

jest.mock('./useEarnLayout', () => ({
  ...jest.requireActual<typeof import('./useEarnLayout')>('./useEarnLayout'),
  useIsEarnDesktopDesign: () => mockIsEarnDesktopDesign,
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: { staking: { page: { selectAsset: jest.fn() } } },
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({ activeAccount: { ready: false } }),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('../earnUtils', () => ({
  EarnNavigation: { pushToEarnProtocols: jest.fn() },
}));

const selectAssetSpy = jest.spyOn(defaultLogger.staking.page, 'selectAsset');
const pushToEarnProtocolsSpy = jest.spyOn(
  EarnNavigation,
  'pushToEarnProtocols',
);

const asset = {
  symbol: 'USDC',
  logoURI: '',
  protocols: [],
} as unknown as IEarnAvailableAsset;

it.each([
  [false, 'P'],
  [true, 'D'],
] as const)(
  'names the design an asset pick happened in (desktop design %s)',
  async (isDesktopDesign, layout) => {
    mockIsEarnDesktopDesign = isDesktopDesign;
    const { result } = renderHook(() => useNavigateToEarnAsset());
    await act(async () => {
      await result.current(asset);
    });
    expect(selectAssetSpy).toHaveBeenLastCalledWith({
      tokenSymbol: 'USDC',
      layout,
    });
    expect(pushToEarnProtocolsSpy).toHaveBeenCalled();
  },
);
