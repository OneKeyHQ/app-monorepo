// A page opened in the desktop window has its name and the way back in its bar, so it needs no trail as well.
import type { ComponentProps } from 'react';

import { useIsDesktopModeUIInTabPages } from '../../hooks';
import { useMedia } from '../../hooks/useStyle';

// @ts-ignore The explicit extension reaches the shared file instead of this one.
import { Breadcrumb as SharedBreadcrumb } from './index.tsx';

export type * from './index.tsx';

function Trail(props: ComponentProps<typeof SharedBreadcrumb>) {
  const { gtMd } = useMedia();
  const isTabPage = useIsDesktopModeUIInTabPages();
  return gtMd && isTabPage ? null : <SharedBreadcrumb {...props} />;
}

export const Breadcrumb = Object.assign(Trail, SharedBreadcrumb);
