// In a narrower window a page can have a top row of its own: back, its name, what acts on it. That row is its bar.
import type { ComponentProps } from 'react';

import { DesktopDragZoneBox, Page, useMedia } from '@onekeyhq/components';
import { useIsDesktopModeUIInTabPages } from '@onekeyhq/components/src/hooks';

// @ts-ignore The explicit extension reaches the shared file instead of this one.
import { TabPageHeaderContainer as SharedContainer } from './TabPageHeaderContainer.tsx';

type IProps = ComponentProps<typeof SharedContainer>;

export function TabPageHeaderContainer(props: IProps) {
  const { gtMd } = useMedia();
  const isTabPage = useIsDesktopModeUIInTabPages();
  const { children, hideNavigationHeader = true } = props;
  if (!gtMd || !isTabPage) return <SharedContainer {...props} />;
  return (
    <>
      {hideNavigationHeader ? <Page.Header headerShown={false} /> : null}
      <DesktopDragZoneBox>
        <header className="ws-bar" data-fill="">
          <div className="ws-bar-fill">{children}</div>
        </header>
      </DesktopDragZoneBox>
    </>
  );
}
