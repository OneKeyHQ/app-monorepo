import LazyLoad from '@onekeyhq/shared/src/lazyLoad';

// Form preloads share this lazy route without importing the Staking router.
export const EarnPayWithTokenSelect = LazyLoad(
  () =>
    import(
      /* webpackChunkName: "defi-asset-pickers" */ '@onekeyhq/kit/src/views/Earn/pages/EarnPayWithTokenSelect'
    ),
);
export const preloadEarnPayWithTokenSelect = () =>
  EarnPayWithTokenSelect.preload();
