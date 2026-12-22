import { LazyLoadPage } from '@onekeyhq/kit/src/components/LazyLoadPage';

// Keep the dialog synchronous. Only mount the order form after the user
// opens it. The explicit extension selects the shared form, not this adapter.
export default LazyLoadPage(
  () => import('./AddPositionModal.tsx'),
  undefined,
  true,
);
