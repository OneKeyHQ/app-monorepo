import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import type { ReactElement } from 'react';

import { useRoute } from '@react-navigation/native';
import { AppState } from 'react-native';

import { Page } from '@onekeyhq/components';
import type { IModalNavigationProp } from '@onekeyhq/components';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useRouteIsFocused } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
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
  const focused = useRouteIsFocused();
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
  const navigation =
    useAppNavigation<IModalNavigationProp<IIntercomParamList>>();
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
  const focused = useRouteIsFocused();
  const params = route.params;
  // An explicit null identifies a visitor. Missing route params do not.
  const sameUser =
    params?.userId !== undefined &&
    params.userId === (isLoggedIn ? onekeyUserId : null);
  useEffect(() => {
    // The modal navigator can briefly mount its default screen while resolving
    // another flow. Only dismiss a route that actually belongs to support.
    if (focused && params && !sameUser) navigation.popStack();
  }, [focused, navigation, params, sameUser]);
  if (!sameUser || locked) return <Page />;
  return (
    <SupportSessionContent
      key={`${route.key}-${params.userId ?? 'anonymous'}-${sessionGeneration}`}
      route={params}
    >
      {children}
    </SupportSessionContent>
  );
}
