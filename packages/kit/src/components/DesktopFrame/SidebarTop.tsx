// The sidebar's top row. Hide belongs to the window: it sits by the traffic lights, and stays when the sidebar goes.
// Search and notifications are the app's: they end the row, and go with the sidebar.
import { useEffect, useMemo, useState } from 'react';

import { useIntl } from 'react-intl';

import { Popover } from '@onekeyhq/components';
import { Glyph } from '@onekeyhq/components/src/desktop/Glyph';
import { Count, Tool } from '@onekeyhq/components/src/desktop/parts';
import { Tip } from '@onekeyhq/components/src/desktop/tip';
import { MenuHamburger } from '@onekeyhq/components/src/layouts/Navigation/Tab/TabBar/Menu';
import { useNotificationsAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalRoutes } from '@onekeyhq/shared/src/routes';
import type { ETabRoutes } from '@onekeyhq/shared/src/routes/tab';
import { EUniversalSearchPages } from '@onekeyhq/shared/src/routes/universalSearch';
import { EShortcutEvents } from '@onekeyhq/shared/src/shortcuts/shortcuts.enum';

import useAppNavigation from '../../hooks/useAppNavigation';
import { shouldRedirectOnboardingToTravelMode } from '../../utils/onboardingEntryGate';
import { NotificationListViewPopover } from '../../views/Notifications/components/NotificationListView';
import { getUniversalSearchSource } from '../../views/UniversalSearch/universalSearchSource';

import type { usePeek } from './peek';

// The Mac's own shortcut for this; Windows and Linux have none.
export const TOGGLE_KEYS = platformEnv.isDesktopMac
  ? ['⌃', '⌘', 'S']
  : undefined;

// Beside the sidebar: 14 past its edge.
const BELL_PANEL_OFFSET = 24;
const BELL_PANEL_SIZE = { width: 434, maxWidth: 434, height: 592 } as const;
const BELL_PANEL = { ...BELL_PANEL_SIZE, px: 0, overflow: 'hidden' } as const;

// The button sits outside the Popover, which would remount it on first use.
function NotificationButton({ collapsed }: { collapsed: boolean }) {
  const intl = useIntl();
  // A dot until the notifications guide has been opened, then the unread count.
  const [{ firstTimeGuideOpened, badge }] = useNotificationsAtom();
  const unread = firstTimeGuideOpened ? (badge ?? 0) : 0;
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const label = intl.formatMessage({ id: ETranslations.global_notifications });
  // The button goes away with the sidebar, so its panel does too.
  useEffect(() => {
    if (collapsed) setOpen(false);
  }, [collapsed]);
  return (
    <>
      <Tip label={label} side="bottom" disabled={open}>
        <button
          ref={setAnchor}
          type="button"
          className="ws-tool ws-bell ws-only-open"
          data-testid="header-right-notification"
          aria-label={unread ? `${label}, ${unread}` : label}
          aria-expanded={open}
          onClick={() => {
            if (shouldRedirectOnboardingToTravelMode()) return;
            setOpen((value) => !value);
          }}
        >
          <Glyph name="bell" />
          {firstTimeGuideOpened ? null : <Count />}
          {unread ? <Count value={unread} /> : null}
        </button>
      </Tip>
      <Popover
        title=""
        showHeader={false}
        placement="right-start"
        offset={BELL_PANEL_OFFSET}
        open={open}
        onOpenChange={setOpen}
        webAnchorElement={anchor ?? undefined}
        renderTrigger={null}
        floatingPanelProps={BELL_PANEL}
        renderContent={
          <NotificationListViewPopover
            showPageHeader={false}
            containerStyle={BELL_PANEL_SIZE}
          />
        }
      />
    </>
  );
}

// The overlay-entry marker makes DesktopDragZoneBox cut a clickable hole for each button. Without it the page's bar, which
// moves the window, covers them once the sidebar is hidden, and the click never arrives.
export function SidebarTop({
  collapsed,
  peek,
  focused,
  onToggle,
}: {
  collapsed: boolean;
  peek: ReturnType<typeof usePeek>;
  focused: string;
  onToggle: () => void;
}) {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const searchParams = useMemo(
    () => ({ source: getUniversalSearchSource(focused as ETabRoutes) }),
    [focused],
  );
  return (
    <div className="ws-tools" data-onekey-overlay-entry="">
      {platformEnv.isDesktopMac ? null : (
        <span className="ws-window-menu app-region-no-drag">
          <MenuHamburger />
        </span>
      )}
      <Tool
        glyph="sidebar"
        label={collapsed ? 'Show sidebar' : 'Hide sidebar'}
        shortcut={TOGGLE_KEYS}
        className="ws-toggle"
        data-testid="sidebar-toggle"
        aria-expanded={!collapsed}
        onPointerEnter={peek.onPoint}
        onClick={onToggle}
      />
      <Tool
        glyph="search"
        label={intl.formatMessage({ id: ETranslations.global_search })}
        shortcut={EShortcutEvents.UniversalSearch}
        className="ws-search ws-only-open"
        data-testid="home-header-search-btn"
        onClick={() =>
          navigation.pushModal(EModalRoutes.UniversalSearchModal, {
            screen: EUniversalSearchPages.UniversalSearch,
            params: searchParams,
          })
        }
      />
      <NotificationButton collapsed={collapsed} />
    </div>
  );
}
