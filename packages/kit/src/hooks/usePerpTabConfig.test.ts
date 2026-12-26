/**
 * @jest-environment jsdom
 */

import { renderHook } from '@testing-library/react';

import type { IPerpsCommonConfigPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';

import {
  __resetSessionPerpTabConfigForTests,
  getSessionPerpTabConfig,
  usePerpTabConfig,
} from './usePerpTabConfig';

let mockConfig: IPerpsCommonConfigPersistAtom;
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  perpsCommonConfigPersistAtom: { get: async () => mockConfig },
  usePerpsCommonConfigPersistAtom: () => [mockConfig],
}));

const NATIVE_TAB = { perpDisabled: false };
const WEB_TAB = { perpDisabled: false, perpTabShowWeb: true };
const NO_TAB = { perpDisabled: true };

function loaded(
  perpConfigCommon: IPerpsCommonConfigPersistAtom['perpConfigCommon'],
): IPerpsCommonConfigPersistAtom {
  return { perpConfigCommon, perpConfigLoaded: true };
}

describe('usePerpTabConfig', () => {
  beforeEach(() => {
    __resetSessionPerpTabConfigForTests();
  });

  it('keeps the native or web route of this launch until the next one', async () => {
    mockConfig = loaded({ usePerpWeb: false });
    const { result, rerender } = renderHook(() => usePerpTabConfig());
    expect(result.current).toEqual(NATIVE_TAB);

    mockConfig = loaded({ usePerpWeb: true });
    rerender();
    expect(result.current).toEqual(NATIVE_TAB);
    expect(await getSessionPerpTabConfig()).toEqual({
      disablePerp: false,
      usePerpWeb: false,
    });

    __resetSessionPerpTabConfigForTests();
    rerender();
    expect(result.current).toEqual(WEB_TAB);
  });

  it('applies a disable at once and keeps it until the next launch', () => {
    mockConfig = loaded({ disablePerp: false });
    const { result, rerender } = renderHook(() => usePerpTabConfig());
    expect(result.current).toEqual(NATIVE_TAB);

    mockConfig = loaded({ disablePerp: true });
    rerender();
    expect(result.current).toEqual(NO_TAB);

    mockConfig = loaded({ disablePerp: false });
    rerender();
    expect(result.current).toEqual(NO_TAB);

    __resetSessionPerpTabConfigForTests();
    rerender();
    expect(result.current).toEqual(NATIVE_TAB);
  });

  it('does not freeze the default config before the first remote load', () => {
    mockConfig = {
      perpConfigCommon: { disablePerp: true },
      perpConfigLoaded: false,
    };
    const { result, rerender } = renderHook(() => usePerpTabConfig());
    expect(result.current).toEqual(NATIVE_TAB);

    mockConfig = loaded({ usePerpWeb: true });
    rerender();
    expect(result.current).toEqual(WEB_TAB);
  });
});
