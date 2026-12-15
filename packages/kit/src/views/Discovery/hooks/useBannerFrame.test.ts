/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

const mockPlatformEnv = { isNativeIOSPad: true };
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: mockPlatformEnv,
}));

type ISizeRequest = {
  resolve: (width: number, height: number) => void;
  reject: () => void;
};
const mockRequests = new Map<string, ISizeRequest>();
const mockGetSize = jest.fn(
  (
    uri: string,
    resolve: ISizeRequest['resolve'],
    reject: ISizeRequest['reject'],
  ) => {
    mockRequests.set(uri, { resolve, reject });
  },
);
jest.mock('react-native', () => ({ Image: { getSize: mockGetSize } }));

const { useBannerFrame } =
  require('./useBannerFrame') as typeof import('./useBannerFrame');

const answer = (uri: string, width: number, height: number) =>
  act(async () => mockRequests.get(uri)?.resolve(width, height));
const fail = (uri: string) => act(async () => mockRequests.get(uri)?.reject());

describe('useBannerFrame', () => {
  beforeEach(() => {
    mockPlatformEnv.isNativeIOSPad = true;
    mockGetSize.mockClear();
    mockRequests.clear();
  });

  it('leaves phones and desktop alone without measuring anything', () => {
    mockPlatformEnv.isNativeIOSPad = false;
    const { result } = renderHook(() => useBannerFrame(['phone.png']));
    expect(result.current).toEqual({ isMeasuring: false, frame: undefined });
    expect(mockGetSize).not.toHaveBeenCalled();
  });

  it('gives iPad a frame with the ratio of the image', async () => {
    const { result } = renderHook(() => useBannerFrame(['wide.png']));
    expect(result.current).toEqual({
      isMeasuring: true,
      frame: { width: 360, height: 120 },
    });
    await answer('wide.png', 1150, 460);
    expect(result.current).toEqual({
      isMeasuring: false,
      frame: { width: 360, height: 144 },
    });
  });

  it('fits the tallest image, so no slide changes the height', async () => {
    const urls = ['tall.png', 'short.png'];
    const { result } = renderHook(() => useBannerFrame(urls));
    await answer('short.png', 1200, 400);
    expect(result.current.isMeasuring).toBe(true);
    await answer('tall.png', 1000, 500);
    expect(result.current.frame).toEqual({ width: 360, height: 180 });
  });

  it.each([
    ['square.png', 500, 500, 203],
    ['strip.png', 1200, 100, 120],
  ])('keeps the height of %s within bounds', async (src, w, h, height) => {
    const { result } = renderHook(() => useBannerFrame([src]));
    await answer(src, w, h);
    expect(result.current.frame).toEqual({ width: 360, height });
  });

  it('falls back to the usual height when an image cannot be measured', async () => {
    const { result } = renderHook(() => useBannerFrame(['broken.png']));
    await fail('broken.png');
    expect(result.current).toEqual({
      isMeasuring: false,
      frame: { width: 360, height: 120 },
    });
  });

  it('does not measure the same image twice', async () => {
    const first = renderHook(() => useBannerFrame(['again.png']));
    await answer('again.png', 1000, 400);
    first.unmount();
    const { result } = renderHook(() => useBannerFrame(['again.png']));
    expect(result.current.frame).toEqual({ width: 360, height: 144 });
    expect(mockGetSize).toHaveBeenCalledTimes(1);
  });
});
