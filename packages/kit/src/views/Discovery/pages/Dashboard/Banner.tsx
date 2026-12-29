import { useCallback, useMemo } from 'react';

import { Banner, Skeleton, Stack } from '@onekeyhq/components';
import { EEnterMethod } from '@onekeyhq/shared/src/logger/scopes/discovery/scenes/dapp';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IDiscoveryBanner } from '@onekeyhq/shared/types/discovery';

import { useBannerData } from '../../hooks/useBannerData';
import { useBannerFrame } from '../../hooks/useBannerFrame';
import { useWebSiteHandler } from '../../hooks/useWebSiteHandler';
import { DiscoveryTestIDs } from '../../testIDs';

const DEFAULT_HEIGHT = 120;
// Shows around an image shorter than its frame, so that the white close button
// and dots stay visible.
const FRAMED_ITEM_STYLE = { bg: '$neutral8' } as const;
const RESPONSIVE_WIDTH = { w: '100%', $gtSm: { w: 360 } } as const;

export function DashboardBanner({
  banners,
  isLoading: isDataLoading,
  autoplayEnabled,
}: {
  banners: IDiscoveryBanner[];
  isLoading: boolean | undefined;
  autoplayEnabled: boolean;
}) {
  const { data, closeAllBanners } = useBannerData(banners);
  const { isMeasuring, frame } = useBannerFrame(
    useMemo(() => data.map((item) => item.imgUrl), [data]),
  );
  const isLoading = isMeasuring || isDataLoading;
  const height = frame?.height ?? DEFAULT_HEIGHT;
  const widthProps = frame ? { w: frame.width } : RESPONSIVE_WIDTH;
  const hasFrame = !!frame;
  const items = useMemo(
    () =>
      hasFrame
        ? data.map((item) => ({ ...item, imgResizeMode: 'contain' as const }))
        : data,
    [data, hasFrame],
  );
  const handleWebSite = useWebSiteHandler();

  const emptyComponent = useMemo(
    () =>
      isLoading ? (
        <Skeleton
          h={120}
          w="100%"
          $gtMd={{
            w: 360,
          }}
        />
      ) : undefined,
    [isLoading],
  );

  const handleBannerItemPress = useCallback(
    (item: IDiscoveryBanner) => {
      if (item.href) {
        handleWebSite({
          webSite: {
            url: item.href,
            title: item.href,
            logo: undefined,
            sortIndex: undefined,
          },
          useSystemBrowser: item.useSystemBrowser,
          enterMethod: EEnterMethod.banner,
        });
      }
    },
    [handleWebSite],
  );

  return (
    <Stack
      testID={DiscoveryTestIDs.bannerCarousel}
      h={height}
      {...widthProps}
      justifyContent="center"
      alignItems="center"
    >
      <Banner
        // The swiper reads its height once, when it mounts.
        key={height}
        // Set on the banner, not on its slides: a slide is inert while it moves,
        // so its own cursor would turn into an arrow at every change of slide.
        cursor={platformEnv.isNative ? undefined : 'pointer'}
        autoplayEnabled={autoplayEnabled}
        onBannerClose={closeAllBanners}
        showCloseButton
        showPaginationButton={false}
        height={height}
        {...widthProps}
        data={items}
        isLoading={isLoading}
        itemTitleContainerStyle={{ display: 'none' }}
        itemContainerStyle={frame ? FRAMED_ITEM_STYLE : undefined}
        emptyComponent={emptyComponent}
        onItemPress={handleBannerItemPress}
      />
    </Stack>
  );
}
