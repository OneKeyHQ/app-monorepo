import type { ReactNode } from 'react';
import { Suspense, lazy, useCallback, useLayoutEffect, useState } from 'react';

import { Popover, useMedia } from '@onekeyhq/components';
import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector/AccountSelectorProvider';
import type { IActivityHubOpenReferral } from '@onekeyhq/kit/src/components/ActivityHub';
import { useAccountSelectorContextData } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector/atoms';

import type { IWebAccountPanelView } from './WebAccountPanelPopoverContent';

export interface IWebAccountPanelPopoverProps {
  renderTrigger: ReactNode;
  initialView?: IWebAccountPanelView;
  connected?: boolean;
  showPerpsActivityCenter?: boolean;
}

const PANEL_WIDTH = 352;

const PANEL_ENABLED_NUM = [0];

const FLOATING_PANEL_PROPS = {
  width: PANEL_WIDTH,
  maxWidth: PANEL_WIDTH,
  p: 0,
  overflow: 'hidden',
  style: { transformOrigin: 'top right' },
} as const;

const LazyWebAccountPanelPopoverContent = lazy(
  () => import('./WebAccountPanelPopoverContent'),
);

const LazyPerpsReferralEntry = lazy(async () => {
  const { PerpsReferralEntry } =
    await import('@onekeyhq/kit/src/views/Perp/components/PerpsActivityCenterAction');
  return { default: PerpsReferralEntry };
});

type IWebAccountPanelPopoverBaseProps = Omit<
  IWebAccountPanelPopoverProps,
  'showPerpsActivityCenter'
> & {
  onOpenPerpsReferral?: IActivityHubOpenReferral;
};

function WebAccountPanelPopoverBase({
  renderTrigger,
  initialView = 'main',
  connected = true,
  onOpenPerpsReferral,
}: IWebAccountPanelPopoverBaseProps) {
  const { config } = useAccountSelectorContextData();
  const { md } = useMedia();
  const presentation = md ? 'sheet' : 'anchored';
  const [open, setOpen] = useState(false);
  // Let the original presentation finish closing across a breakpoint.
  const [openedAs, setOpenedAs] = useState<typeof presentation>(presentation);
  const isOpen = open && (!connected || openedAs === presentation);
  const handleOpenChange = useCallback(
    (nextOpen: boolean) => {
      if (nextOpen) {
        setOpenedAs(presentation);
      }
      setOpen(nextOpen);
    },
    [presentation],
  );

  useLayoutEffect(() => {
    if (!connected || !open) {
      return;
    }
    if (openedAs !== presentation) {
      setOpen(false);
      return;
    }
    if (presentation === 'sheet') {
      return;
    }

    const openingWidth = globalThis.innerWidth;
    const handleResize = () => {
      if (globalThis.innerWidth !== openingWidth) {
        setOpen(false);
      }
    };
    globalThis.addEventListener('resize', handleResize);
    return () => globalThis.removeEventListener('resize', handleResize);
  }, [connected, open, openedAs, presentation]);

  // Popover renders `renderContent` as a component (<RenderContent/> in
  // RawPopover), so React keys the whole panel subtree by this function's
  // identity. Memoizing keeps the identity stable while the header re-renders.
  const renderContent = useCallback(
    ({ closePopover }: { isOpen?: boolean; closePopover: () => void }) =>
      config ? (
        <AccountSelectorProviderMirror
          enabledNum={PANEL_ENABLED_NUM}
          config={config}
        >
          <Suspense fallback={null}>
            <LazyWebAccountPanelPopoverContent
              initialView={initialView}
              connected={connected}
              closePopover={closePopover}
              onOpenPerpsReferral={onOpenPerpsReferral}
            />
          </Suspense>
        </AccountSelectorProviderMirror>
      ) : null,
    [config, initialView, connected, onOpenPerpsReferral],
  );
  return (
    <Popover
      open={isOpen}
      onOpenChange={handleOpenChange}
      webPresentation={connected ? openedAs : undefined}
      title=""
      showHeader={false}
      placement="bottom-end"
      offset={6}
      floatingPanelProps={FLOATING_PANEL_PROPS}
      renderTrigger={renderTrigger}
      renderContent={renderContent}
    />
  );
}

export function WebAccountPanelPopover({
  showPerpsActivityCenter = false,
  ...props
}: IWebAccountPanelPopoverProps) {
  return showPerpsActivityCenter ? (
    <Suspense fallback={props.renderTrigger}>
      <LazyPerpsReferralEntry>
        {(openReferralPage) => (
          <WebAccountPanelPopoverBase
            {...props}
            onOpenPerpsReferral={openReferralPage}
          />
        )}
      </LazyPerpsReferralEntry>
    </Suspense>
  ) : (
    <WebAccountPanelPopoverBase {...props} />
  );
}
