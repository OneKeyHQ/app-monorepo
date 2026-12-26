// PROTO(unlock) — the desktop's lock screen, dev-only (12-25). What locks, checks the passcode and guards the screen stays the
// app's own; this draws it and opens it. The looks that were not chosen are in desktop-70/unlock/round-*.
// To remove: delete this folder, AppStateLock.desktop.tsx, PasswordVerify.desktop.tsx and the PROTO(unlock) block in
// apps/desktop/app/app.ts.
import { useLayoutEffect, useRef } from 'react';
import type { ReactNode, Ref } from 'react';

import { usePresence } from '@tamagui/use-presence';
import { useIntl } from 'react-intl';

import { putStyles } from '@onekeyhq/components/src/desktop/styles';
import { Button } from '@onekeyhq/components/src/desktop/ui/button';
import { useV4migrationAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/v4migration';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { AppStateContainer } from '../../provider/Container/AppStateLockContainer/components/AppStateContainer';
import { useResetApp } from '../../views/Setting/hooks';

import { BOOT_CSS, Waiting, useBoot } from './Boot';
import { CSS } from './css';
import { HOURS_CSS, useHour } from './hours';
import { MARK_CSS, Mark } from './Mark';
import { OPENS, OPENS_STILL, isStill, settlePage } from './opening';
import { Caught, Ground, PANE_CSS, Pane, Words, useScenes } from './Pane';
import { fromTools, unlock, useUnlock } from './store';
import { Support } from './Support';

import type { ViewInstance } from 'react-native';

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

// Two leaves that meet across the window, with the mark on the seam. It goes with the lower one, and so does what is asked.
export function ProtoLock({
  passwordVerifyContainer,
  lockContainerRef,
}: {
  passwordVerifyContainer: ReactNode;
  lockContainerRef: Ref<ViewInstance>;
}) {
  const { time, view } = useUnlock();
  const scenes = useScenes(useHour(time));
  const [isPresent, leave] = usePresence();
  const leaveRef = useRef(leave);
  leaveRef.current = leave;
  const insideRef = useRef<HTMLSpanElement>(null);
  useBoot(insideRef, time);
  useLayoutEffect(() => {
    if (view === 'start' || view === 'slow')
      insideRef.current?.parentElement
        ?.querySelector<HTMLInputElement>('.unl-waiting input')
        ?.focus();
  }, [view]);

  useLayoutEffect(() => {
    if (isPresent) return undefined;
    const still = isStill();
    const timer = setTimeout(
      () => leaveRef.current?.(),
      (still ? OPENS_STILL : OPENS) + 60,
    );
    if (still) return () => clearTimeout(timer);
    const inside = insideRef.current;
    unlock.set({ view: undefined });
    const back = settlePage(inside);
    return () => {
      clearTimeout(timer);
      back();
    };
  }, [isPresent]);

  return (
    <AppStateContainer>
      <div
        ref={lockContainerRef as unknown as Ref<HTMLDivElement>}
        className="unl"
        data-testid="unlock-screen"
        data-base-ui-portal=""
        data-opening={isPresent ? undefined : ''}
        data-view={isPresent ? view : undefined}
      >
        <div className="unl-leaf unl-upper">
          <Pane scenes={scenes} />
          <Words scenes={scenes} />
        </div>
        <div className="unl-leaf unl-lower">
          <Ground scenes={scenes} />
          <Support>
            <Mark light={<Caught scenes={scenes} />} />
          </Support>
          <div className="unl-asked">
            {passwordVerifyContainer}
            <Waiting />
          </div>
          <Forgot />
        </div>
        <span ref={insideRef} hidden />
        <div className="app-region-drag unl-top" />
      </div>
    </AppStateContainer>
  );
}

if (platformEnv.isDev && platformEnv.isDesktop) {
  // It can be there before the window's frame is, which brings these otherwise.
  putStyles();
  const style =
    document.getElementById('proto-unl-css') ??
    document.head.appendChild(
      Object.assign(document.createElement('style'), { id: 'proto-unl-css' }),
    );
  style.textContent = CSS + MARK_CSS + HOURS_CSS + PANE_CSS + BOOT_CSS;
  Object.assign(globalThis, {
    $$unlock: fromTools,
  });
}
