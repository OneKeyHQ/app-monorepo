import { renderHook } from '@testing-library/react-native';

import { useMobileDetailLayout } from './useMobileDetailLayout';

let mockIsWebHorizontalLayout = false;

// Every case is at a wide width: the layout must not follow gtMd alone
jest.mock('@onekeyhq/components', () => ({
  useMedia: () => ({ gtMd: true, gtLg: true }),
  useIsWebHorizontalLayout: () => mockIsWebHorizontalLayout,
}));

describe('useMobileDetailLayout', () => {
  it('gives a wide native window (iPad, the iOS app on a Mac) the phone layout', () => {
    // Native is never the web horizontal layout, whatever its width
    mockIsWebHorizontalLayout = false;
    const { result } = renderHook(() => useMobileDetailLayout());
    expect(result.current).toBe(true);
  });

  it('keeps the wide layout for the desktop design', () => {
    mockIsWebHorizontalLayout = true;
    const { result } = renderHook(() => useMobileDetailLayout());
    expect(result.current).toBe(false);
  });
});
