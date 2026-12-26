import { useEffect, useRef } from 'react';

import { Page, Spinner, YStack, usePageNavigation } from '@onekeyhq/components';

import { whenAppUnlocked } from '../../../utils/passwordUtils';

type IProps = {
  // False while the check of the site is still running.
  isSiteChecked: boolean;
  onUnlocked: (
    close: (extra?: { flag?: string }) => void,
  ) => Promise<void> | void;
};

// Stands in for a question that needs no answer: the request goes on by itself
// as soon as the site is checked and the app is unlocked.
export function DAppUnlockContent({ isSiteChecked, onUnlocked }: IProps) {
  const { pop } = usePageNavigation();
  const goOnRef = useRef(() => onUnlocked(pop));
  goOnRef.current = () => onUnlocked(pop);

  useEffect(() => {
    if (!isSiteChecked) {
      return undefined;
    }
    const controller = new AbortController();
    void (async () => {
      // The page is mounted behind the lock screen.
      await whenAppUnlocked(controller.signal);
      if (!controller.signal.aborted) {
        await goOnRef.current();
      }
    })();
    return () => controller.abort();
  }, [isSiteChecked]);

  return (
    <Page.Body>
      <YStack py="$20" alignItems="center">
        <Spinner size="large" />
      </YStack>
    </Page.Body>
  );
}
