import { useEffect, useRef } from 'react';

import { Page, Spinner, YStack, usePageNavigation } from '@onekeyhq/components';

import { whenAppUnlocked } from '../../../utils/passwordUtils';

type IProps = {
  onUnlocked: (
    close: (extra?: { flag?: string }) => void,
  ) => Promise<void> | void;
};

// Stands in for a question that needs no answer: the request goes on by itself
// as soon as the app is unlocked.
export function DAppUnlockContent({ onUnlocked }: IProps) {
  const { pop } = usePageNavigation();
  const goOnRef = useRef(() => onUnlocked(pop));
  goOnRef.current = () => onUnlocked(pop);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      // The page is mounted behind the lock screen.
      await whenAppUnlocked(controller.signal);
      if (!controller.signal.aborted) {
        await goOnRef.current();
      }
    })();
    return () => controller.abort();
  }, []);

  return (
    <Page.Body>
      <YStack py="$20" alignItems="center">
        <Spinner size="large" />
      </YStack>
    </Page.Body>
  );
}
