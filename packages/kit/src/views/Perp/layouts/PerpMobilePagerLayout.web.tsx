// The native pager is never rendered on web. Reuse the mobile web layout
// so the Perps entry does not bundle the native pager and its dependencies.
export { PerpMobileLayout as PerpMobilePagerLayout } from './PerpMobileLayout';
