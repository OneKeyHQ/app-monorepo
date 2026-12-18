/** @jest-environment jsdom */

import { render } from '@testing-library/react';

import type { IDiscoveryBanner } from '@onekeyhq/shared/types/discovery';

const mockBanner = jest.fn((_props: Record<string, unknown>) => null);
const mockStack = jest.fn((_props: Record<string, unknown>) => undefined);
jest.mock('@onekeyhq/components', () => ({
  Banner: (props: Record<string, unknown>) => mockBanner(props),
  Skeleton: () => null,
  Stack: ({ children, ...props }: { children: React.ReactNode }) => {
    mockStack(props);
    return children;
  },
}));
const mockData = [{ bannerId: '1', imgUrl: 'a.png' }];
jest.mock('../../hooks/useBannerData', () => ({
  useBannerData: () => ({ data: mockData, closeAllBanners: jest.fn() }),
}));
jest.mock('../../hooks/useWebSiteHandler', () => ({
  useWebSiteHandler: () => jest.fn(),
}));
const mockFrame = jest.fn();
jest.mock('../../hooks/useBannerFrame', () => ({
  useBannerFrame: () => mockFrame() as unknown,
}));

const { DashboardBanner } = require('./Banner') as typeof import('./Banner');

const banners: IDiscoveryBanner[] = [];
const renderBanner = () => {
  render(
    <DashboardBanner banners={banners} isLoading={false} autoplayEnabled />,
  );
  return {
    stack: mockStack.mock.calls.at(-1)?.[0],
    banner: mockBanner.mock.calls.at(-1)?.[0],
  };
};

describe('DashboardBanner', () => {
  it('keeps the fixed height and responsive width without a frame', () => {
    mockFrame.mockReturnValue({ isMeasuring: false, frame: undefined });
    const { stack, banner } = renderBanner();
    expect(stack).toMatchObject({ h: 120, w: '100%', $gtSm: { w: 360 } });
    expect(banner).toMatchObject({
      height: 120,
      w: '100%',
      $gtSm: { w: 360 },
      isLoading: false,
      data: mockData,
      itemContainerStyle: undefined,
    });
  });

  it('sizes itself to the frame and shows whole images on iPad', () => {
    mockFrame.mockReturnValue({
      isMeasuring: false,
      frame: { width: 360, height: 198 },
    });
    const { stack, banner } = renderBanner();
    expect(stack).toMatchObject({ h: 198, w: 360 });
    expect(stack).not.toHaveProperty('$gtSm');
    expect(banner).toMatchObject({
      height: 198,
      w: 360,
      data: [{ bannerId: '1', imgUrl: 'a.png', imgResizeMode: 'contain' }],
    });
    expect(banner).not.toHaveProperty('$gtSm');
  });

  it('passes an unknown loading state through', () => {
    mockFrame.mockReturnValue({ isMeasuring: false, frame: undefined });
    render(
      <DashboardBanner
        banners={banners}
        isLoading={undefined}
        autoplayEnabled
      />,
    );
    expect(mockBanner.mock.calls.at(-1)?.[0].isLoading).toBeUndefined();
  });

  it('hands over the same slides when only the parent renders again', () => {
    mockFrame.mockImplementation(() => ({
      isMeasuring: false,
      frame: { width: 360, height: 198 },
    }));
    const { rerender } = render(
      <DashboardBanner banners={banners} isLoading={false} autoplayEnabled />,
    );
    const before = mockBanner.mock.calls.at(-1)?.[0].data;
    rerender(
      <DashboardBanner
        banners={banners}
        isLoading={false}
        autoplayEnabled={false}
      />,
    );
    expect(mockBanner.mock.calls.at(-1)?.[0].data).toBe(before);
  });

  it('waits for the frame before showing the images', () => {
    mockFrame.mockReturnValue({ isMeasuring: true, frame: undefined });
    expect(renderBanner().banner).toMatchObject({ isLoading: true });
  });
});
