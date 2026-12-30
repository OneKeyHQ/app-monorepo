/** @jest-environment jsdom */

import { renderHook } from '@testing-library/react';

import { usePerpTabConfig } from './usePerpTabConfig';

const mockConfig = {
  perpConfigLoaded: false,
  perpConfigCommon: { disablePerp: false, usePerpWeb: false },
};

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  usePerpsCommonConfigPersistAtom: () => [mockConfig],
}));

it('keeps Perps hidden in the OTA QA bundle before and after remote config loads', () => {
  const { result, rerender } = renderHook(() => usePerpTabConfig());
  expect(result.current).toEqual({ perpDisabled: true });

  mockConfig.perpConfigLoaded = true;
  rerender();
  expect(result.current).toEqual({ perpDisabled: true });

  mockConfig.perpConfigCommon.usePerpWeb = true;
  rerender();
  expect(result.current).toEqual({ perpDisabled: true });
});
