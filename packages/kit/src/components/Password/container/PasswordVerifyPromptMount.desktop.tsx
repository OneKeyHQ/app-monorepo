// Where the desktop asks for the passcode in the middle of something. With Touch ID only the system's prompt comes, over the
// darkened app; the dialog comes when that was closed, failed or can't be asked for. Setting a passcode for the first time is
// the shared one's.
import { Suspense, useCallback, useEffect, useState } from 'react';

import { useIntl } from 'react-intl';

import { AppDialog } from '@onekeyhq/components/src/desktop/AppDialog';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { preloadTasksOnIdle } from '@onekeyhq/kit/src/provider/preloadComponents';
import { usePasswordBiologyAuthInfoAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/password';
import { usePasswordPromptPromiseTriggerAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock';
import LazyLoad from '@onekeyhq/shared/src/lazyLoad';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EPasswordPromptType } from '@onekeyhq/shared/types/password';

import { TurnContext } from '../components/DialogField.desktop';

// @ts-ignore The explicit extension reaches the shared file instead of this one.
import SharedMount from './PasswordVerifyPromptMount.tsx';

const PasswordVerifyContainer = LazyLoad(
  () => import('./PasswordVerifyContainer'),
);

// What the dialog would wait for the first time: its content, and whether the finger can be asked for. React shows what was waited
// for a third of a second later at the soonest, with the app dark and nothing on it, so both are there before.
function Ready() {
  const [isIdle, setIsIdle] = useState(false);
  useEffect(
    () =>
      preloadTasksOnIdle(
        [
          {
            name: 'PasswordVerifyContainer',
            preload: async () => {
              setIsIdle(true);
              await PasswordVerifyContainer.preload();
            },
          },
        ],
        'PasscodeDialog',
      ),
    [],
  );
  return isIdle ? (
    <Suspense fallback={null}>
      <Finger />
    </Suspense>
  ) : null;
}
function Finger() {
  usePasswordBiologyAuthInfoAtom();
  return null;
}

export default function PasswordVerifyPromptMount() {
  return (
    <>
      <Ready />
      <Prompt />
    </>
  );
}

function Prompt() {
  const intl = useIntl();
  const [{ passwordPromptPromiseTriggerData: data }] =
    usePasswordPromptPromiseTriggerAtom();
  // Kept until the next one, as what is on the screen takes a moment to leave.
  const [last, setLast] = useState(data);
  if (data && data !== last) setLast(data);
  const id = last?.idNumber;
  const [shownId, setShownId] = useState<number>();
  const show = useCallback(() => setShownId(id), [id]);

  if (!last || id === undefined) return null;
  if (last.type === EPasswordPromptType.PASSWORD_SETUP) return <SharedMount />;
  return (
    <AppDialog
      key={id}
      title={intl.formatMessage({ id: ETranslations.auth_enter_your_passcode })}
      isOpen={Boolean(data)}
      onClose={() => {
        void backgroundApiProxy.servicePassword.cancelPasswordPromptDialog(id);
      }}
      onGone={() => setLast((was) => (was === last ? undefined : was))}
      // To be skipped in case the system's prompt is not to be seen.
      waiting={shownId === id ? undefined : { onSkip: show }}
    >
      <TurnContext.Provider value={show}>
        <PasswordVerifyContainer
          enforcePasswordErrorProtection={last.enforcePasswordErrorProtection}
          manualPasswordOnly={last.manualPasswordOnly}
          skipPostVerifyBackgroundTasks={last.skipPostVerifyBackgroundTasks}
          kdfParams={last.kdfParams}
          onVerifyRes={async (password) => {
            await backgroundApiProxy.servicePassword.resolvePasswordPromptDialog(
              id,
              { password },
            );
          }}
        />
      </TurnContext.Provider>
    </AppDialog>
  );
}
