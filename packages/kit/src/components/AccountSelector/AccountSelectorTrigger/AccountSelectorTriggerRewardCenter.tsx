import { Suspense, lazy, useCallback, useEffect, useState } from 'react';

import { Popover, Spinner, YStack, useMedia } from '@onekeyhq/components';
import { useAccountSelectorContextData } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { AccountSelectorProviderMirror } from '../AccountSelectorProvider';

import { AccountSelectorRewardPill } from './AccountSelectorRewardPill';

const LazyPopoverContent = lazy(
  () => import('./AccountSelectorRewardPopoverContent'),
);

const floatingPanelProps = {
  width: 320,
  maxWidth: '100%',
  p: 0,
  overflow: 'hidden',
  trapFocus: true,
} as const;

export function AccountSelectorTriggerRewardCenter({
  num,
  linkNetworkId,
}: {
  num: number;
  linkNetworkId?: string;
  // The trigger has a single, compact look. Kept for its caller.
  compact?: boolean;
}) {
  const media = useMedia();
  const { config } = useAccountSelectorContextData();
  // Whether the popover is open, and the number of its latest opening.
  const [popover, setPopover] = useState({ open: false, opening: 0 });
  const { open, opening } = popover;
  const handleOpenChange = useCallback((nextOpen: boolean) => {
    setPopover((prev) => {
      if (prev.open === nextOpen) {
        return prev;
      }
      return {
        open: nextOpen,
        opening: nextOpen ? prev.opening + 1 : prev.opening,
      };
    });
  }, []);
  // What the content of one opening starts can outlive it: creating an
  // address goes on after the popover was dismissed, and its completion asks
  // to close. By then another opening may be on screen, which that request
  // must leave alone, so each opening gets a close that only closes itself.
  const closeThisOpening = useCallback(() => {
    setPopover((prev) =>
      prev.open && prev.opening === opening ? { open: false, opening } : prev,
    );
  }, [opening]);
  const usePopover = Boolean(
    media.gtMd && (platformEnv.isDesktop || platformEnv.isWeb),
  );
  useEffect(() => {
    if (!usePopover) {
      handleOpenChange(false);
    }
  }, [usePopover, handleOpenChange]);
  const openPopover = useCallback(
    () => handleOpenChange(true),
    [handleOpenChange],
  );
  const renderContent = useCallback(
    () =>
      config ? (
        <AccountSelectorProviderMirror config={config} enabledNum={[num]}>
          <Suspense
            fallback={
              <YStack height={200} alignItems="center" justifyContent="center">
                <Spinner />
              </YStack>
            }
          >
            <LazyPopoverContent
              num={num}
              linkNetworkId={linkNetworkId}
              closePopover={closeThisOpening}
            />
          </Suspense>
        </AccountSelectorProviderMirror>
      ) : null,
    [closeThisOpening, config, linkNetworkId, num],
  );

  const trigger = (
    <AccountSelectorRewardPill
      num={num}
      linkNetworkId={linkNetworkId}
      onPress={usePopover ? openPopover : undefined}
    />
  );

  return usePopover ? (
    <Popover
      title=""
      showHeader={false}
      open={open}
      onOpenChange={handleOpenChange}
      placement="bottom-end"
      offset={8}
      floatingPanelProps={floatingPanelProps}
      renderTrigger={trigger}
      renderContent={renderContent}
    />
  ) : (
    trigger
  );
}
