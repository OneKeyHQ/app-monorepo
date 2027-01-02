/** @jest-environment jsdom */

import { renderHook } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { useRecentFeaturesEntry } from './useRecentFeaturesEntry';

const mockPushModal = jest.fn();
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ pushModal: mockPushModal }),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {},
}));

describe('useRecentFeaturesEntry', () => {
  afterEach(() => {
    Object.keys(platformEnv).forEach((key) => {
      delete (platformEnv as unknown as Record<string, unknown>)[key];
    });
  });

  it('opens the page', () => {
    const { result } = renderHook(() => useRecentFeaturesEntry());
    result.current?.open();
    expect(mockPushModal).toHaveBeenCalledWith('MainModal', {
      screen: 'RecentFeatures',
    });
  });

  // Both profile menus draw their row from this hook only.
  it.each([
    'isExtensionUiPopup',
    'isExtensionUiSidePanel',
    'isExtensionUiExpandTab',
  ])('gives no entry in the extension (%s)', (ui) => {
    Object.assign(platformEnv, { isExtension: true, [ui]: true });
    const { result } = renderHook(() => useRecentFeaturesEntry());
    expect(result.current).toBeUndefined();
  });
});
