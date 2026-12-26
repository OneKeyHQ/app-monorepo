// A page in the window's frame: edge to edge under its bar, where the shared one is a card with a line around it.
import { useLayoutEffect, useMemo, useState } from 'react';

import { HEAD } from '../../desktop/head';
import { useIsDesktopModeUIInTabPages } from '../../hooks';
import { Stack } from '../../primitives';

// @ts-ignore The explicit extension reaches the shared file instead of this one.
import { BasicPage as SharedPage } from './BasicPage.tsx';

import type { IBasicPageProps } from './type';

function FramedPage({ children, testID, backgroundColor }: IBasicPageProps) {
  // As in the shared page: what loads later would otherwise run its effects twice.
  const [isLayoutMount, setIsLayoutMount] = useState(false);
  useLayoutEffect(() => {
    setIsLayoutMount(true);
  }, []);
  const height = useMemo(() => ({ height: `calc(100vh - ${HEAD}px)` }), []);
  return isLayoutMount ? (
    <Stack
      backgroundColor={backgroundColor ?? '$bgApp'}
      flex={1}
      testID={testID}
      {...height}
    >
      {children}
    </Stack>
  ) : null;
}

export function BasicPage(props: IBasicPageProps) {
  return useIsDesktopModeUIInTabPages() ? (
    <FramedPage {...props} />
  ) : (
    <SharedPage {...props} />
  );
}
