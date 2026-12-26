import {
  useCallback,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
} from 'react';
import type { ReactElement } from 'react';

import { useRoute } from '@react-navigation/native';
import { AppState } from 'react-native';

import { Page, YStack } from '@onekeyhq/components';
import {
  createIntercomMessengerSession,
  getIntercomSessionGeneration,
  peekIntercomMessengerSession,
  subscribeToIntercomSessionGeneration,
} from '@onekeyhq/kit/src/views/Intercom/client';
import { useAppIsLockedAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock';
import { usePrimePersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/prime';
import type { IIntercomMessengerSession } from '@onekeyhq/shared/src/modules3rdParty/intercom/messengerTypes';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type {
  EIntercomRoutes,
  IIntercomParamList,
  IIntercomSupportRoute,
} from '@onekeyhq/shared/src/routes/intercom';

import {
  SupportPanelContext,
  useSupportIsFocused,
  useSupportNavigation,
} from '../hooks/useSupportNavigation';
import { useSupportResource } from '../hooks/useSupportResource';

import type { RouteProp } from '@react-navigation/native';

export type ISupportSessionProps = {
  route: IIntercomSupportRoute;
  session?: IIntercomMessengerSession;
  active: boolean;
  sessionError?: () => void;
};

function SupportSessionContent({
  route,
  children,
}: {
  route: IIntercomSupportRoute;
  children: (props: ISupportSessionProps) => ReactElement;
}) {
  const focused = useSupportIsFocused();
  const [foreground, setForeground] = useState(
    !platformEnv.isNative || AppState.currentState === 'active',
  );
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) =>
      setForeground(state === 'active'),
    );
    return () => subscription.remove();
  }, []);
  const createSession = useCallback(
    () =>
      createIntercomMessengerSession(route.userId, {
        requestId: route.requestId,
      }),
    [route.userId, route.requestId],
  );
  const session = useSupportResource(createSession, focused && foreground);
  // A screen that opens again renders the live session's cached answers at
  // once. Only a revalidated session makes the screen active and sends reads.
  // A failed revalidation keeps this fallback only while the session is live:
  // retiring it remounts the screen (see SupportSessionBoundary).
  const [liveSession] = useState(() =>
    peekIntercomMessengerSession(route.userId),
  );
  const retrySession = () => {
    void session.refresh();
  };
  const sharedProps = {
    session: session.data ?? liveSession,
    active: focused && foreground && !!session.data,
    sessionError: session.failed ? retrySession : undefined,
    route,
  };
  return children(sharedProps);
}

export function SupportSessionBoundary({
  children,
}: {
  children: (props: ISupportSessionProps) => ReactElement;
}) {
  const route = useRoute<RouteProp<IIntercomParamList, EIntercomRoutes>>();
  const navigation = useSupportNavigation();
  const [{ isLoggedIn, onekeyUserId }] = usePrimePersistAtom();
  const [locked] = useAppIsLockedAtom();
  // A retired session (lock, account change, revoked or replaced visitor)
  // remounts the screen, dropping its fallback session and every answer it
  // rendered for the previous identity.
  const sessionGeneration = useSyncExternalStore(
    subscribeToIntercomSessionGeneration,
    getIntercomSessionGeneration,
    getIntercomSessionGeneration,
  );
  const sameUser = (isLoggedIn ? onekeyUserId : null) === route.params.userId;
  // Support of another user closes. A page does it with a redirect, which goes
  // back in the app's own navigation. In the panel that would close the page
  // behind it.
  const inPanel = !!useContext(SupportPanelContext);
  const closesPanel = inPanel && !sameUser;
  useEffect(() => {
    if (closesPanel) navigation.close();
  }, [closesPanel, navigation]);
  if (!sameUser || locked)
    return (
      <Page
        shouldRedirect={() => !sameUser && !inPanel}
        onRedirected={() => navigation.close()}
      />
    );
  const content = (
    <SupportSessionContent
      key={`${route.key}-${route.params.userId ?? 'anonymous'}-${sessionGeneration}`}
      route={route.params}
    >
      {children}
    </SupportSessionContent>
  );
  if (platformEnv.isNative) return content;
  // The whole support window shows the arrow cursor: its tabs, cards and rows
  // show they can be pressed by their hover background, and its text does not
  // switch the cursor to an I-beam. Text fields keep theirs.
  return (
    <YStack flex={1} cursor="default">
      {content}
    </YStack>
  );
}
