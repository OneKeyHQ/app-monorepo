// The desktop's lock screen. What locks, checks the passcode and guards the screen is the app's own (../index.tsx); this draws
// it and opens it. Its looks are in components/src/desktop/lock.
import { useCallback, useLayoutEffect, useRef } from 'react';
import type { ReactNode, Ref } from 'react';

import { usePresence } from '@tamagui/use-presence';
import { useIntl } from 'react-intl';

import { Door } from '@onekeyhq/components/src/desktop/lock/Door';
import { putStyles } from '@onekeyhq/components/src/desktop/styles';
import { MS } from '@onekeyhq/components/src/desktop/tokens';
import { Button } from '@onekeyhq/components/src/desktop/ui/button';
import { useResetApp } from '@onekeyhq/kit/src/views/Setting/hooks';
import { useV4migrationAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/v4migration';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { AppStateContainer } from '../components/AppStateContainer';

import { skipFirstFrameWhenOpen, useFirstFrame } from './firstFrame';
import { settlePage } from './settlePage';
import { useLogsEntry } from './useLogsEntry';

import type { ViewInstance } from 'react-native';

// It can be there before the window's frame is, which brings these otherwise.
putStyles();
skipFirstFrameWhenOpen();

function Forgot() {
  const intl = useIntl();
  const resetApp = useResetApp({ inAppStateLock: true });
  const [v4migrationData] = useV4migrationAtom();
  // It resets the app, which must not happen while the old one is being moved into it.
  if (v4migrationData?.isMigrationModalOpen || v4migrationData?.isProcessing)
    return null;
  return (
    // A plain button of the desktop's own: it has the DOM's test id.
    // oxlint-disable-next-line onekey/require-testid
    <Button
      data-testid="unlock-forgot-passcode"
      variant="ghost"
      size="sm"
      className="unl-forgot"
      onClick={() => void resetApp()}
    >
      {intl.formatMessage({ id: ETranslations.login_forgot_passcode })}
    </Button>
  );
}

export function Lock({
  passwordVerifyContainer,
  lockContainerRef,
}: {
  passwordVerifyContainer: ReactNode;
  lockContainerRef: Ref<ViewInstance>;
}) {
  const intl = useIntl();
  const label = intl.formatMessage({
    id: ETranslations.auth_enter_your_passcode,
  });
  const loadingLabel = intl.formatMessage({
    id: ETranslations.tray_loading_title,
  });
  const doorRef = useRef<HTMLDivElement>(null);
  const setDoor = useCallback(
    (door: HTMLDivElement | null) => {
      doorRef.current = door;
      const node = door as unknown as ViewInstance | null;
      if (typeof lockContainerRef === 'function') lockContainerRef(node);
      else if (lockContainerRef) lockContainerRef.current = node;
    },
    [lockContainerRef],
  );
  useFirstFrame(doorRef, { label, loadingLabel });
  const onMarkClick = useLogsEntry();

  const [isPresent, leave] = usePresence();
  const leaveRef = useRef(leave);
  leaveRef.current = leave;
  useLayoutEffect(() => {
    if (isPresent) return undefined;
    const isStill = globalThis.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches;
    const timer = setTimeout(
      () => leaveRef.current?.(),
      (isStill ? MS['lock-open-still'] : MS['lock-open']) + 60,
    );
    if (isStill) return () => clearTimeout(timer);
    const back = settlePage(doorRef.current);
    return () => {
      clearTimeout(timer);
      back();
    };
  }, [isPresent]);

  return (
    <AppStateContainer>
      <Door
        ref={setDoor}
        data-testid="unlock-screen"
        data-base-ui-portal=""
        data-opening={isPresent ? undefined : ''}
        label={label}
        loadingLabel={loadingLabel}
        asked={passwordVerifyContainer}
        foot={<Forgot />}
        onMarkClick={onMarkClick}
      />
    </AppStateContainer>
  );
}
