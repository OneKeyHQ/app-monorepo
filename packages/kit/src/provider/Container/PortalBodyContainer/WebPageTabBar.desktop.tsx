import { useMedia } from '@onekeyhq/components';

import DesktopCustomTabBar from '../../../views/Discovery/pages/DesktopCustomTabBar';
// PROTO(wide-sidebar) — dev-only; remove with packages/kit/src/components/ProtoWideSidebar.
// oxlint-disable-next-line import-js/order
import '../../../components/ProtoWideSidebar';
// /PROTO(wide-sidebar)

export function WebPageTabBar({ isExpanded }: { isExpanded?: boolean }) {
  const { gtMd } = useMedia();
  if (!gtMd) {
    return null;
  }
  return <DesktopCustomTabBar isExpanded={isExpanded} />;
}
