import { useLayoutEffect, useRef } from 'react';

import type { IThemeDemoId } from './hardwareThemeDemo';
import type { IThemeDemoStage } from './HardwareThemeDemoTransfer';

export const themeWorkbenchChannel = 'onekey-theme-workbench';

export type IThemeWorkbenchState = {
  stage: IThemeDemoStage;
  progress: number;
  current: IThemeDemoId;
  selected: IThemeDemoId;
  lang: 'zh' | 'en';
  requestId: string | null;
  errorKind?: 'apply' | 'readback' | null;
};

type IEndpoint = {
  state: IThemeWorkbenchState;
  decide?: (allow: boolean) => void;
  accepted: string | null;
};

const endpoints: Partial<Record<'details' | 'modal', IEndpoint>> = {};

function activeEndpoint() {
  return endpoints.modal ?? endpoints.details;
}

function postState(state: IThemeWorkbenchState) {
  if (globalThis.parent === globalThis.self) return;
  globalThis.parent.postMessage(
    { channel: themeWorkbenchChannel, type: 'state', ...state },
    globalThis.location.origin,
  );
}

function idleState(state: IThemeWorkbenchState): IThemeWorkbenchState {
  return {
    ...state,
    stage: 'idle',
    progress: 0,
    selected: state.current,
    requestId: null,
    errorKind: null,
  };
}

export function useThemeDemoBridge(
  scope: 'details' | 'modal',
  state: IThemeWorkbenchState,
  decide?: (allow: boolean) => void,
  options?: { enabled?: boolean },
) {
  const enabled = options?.enabled ?? true;
  const endpoint = useRef<IEndpoint>({ state, decide, accepted: null });

  useLayoutEffect(() => {
    endpoint.current.state = state;
    endpoint.current.decide = decide;
  });

  useLayoutEffect(() => {
    if (!enabled || !globalThis.parent || globalThis.parent === globalThis.self)
      return undefined;
    const owner = endpoint.current;
    endpoints[scope] = owner;
    const onMessage = (event: MessageEvent) => {
      if (
        activeEndpoint() !== owner ||
        event.source !== globalThis.parent ||
        event.origin !== globalThis.location.origin
      )
        return;
      const data: unknown = event.data;
      if (
        !data ||
        typeof data !== 'object' ||
        !('channel' in data) ||
        data.channel !== themeWorkbenchChannel ||
        !('type' in data)
      )
        return;
      if (data.type === 'ready') {
        postState(owner.state);
        return;
      }
      if (
        data.type !== 'decision' ||
        scope !== 'modal' ||
        owner.state.stage !== 'confirming' ||
        !('requestId' in data) ||
        typeof data.requestId !== 'string' ||
        data.requestId !== owner.state.requestId ||
        data.requestId === owner.accepted ||
        !('allow' in data) ||
        typeof data.allow !== 'boolean'
      )
        return;
      owner.accepted = data.requestId;
      owner.decide?.(data.allow);
    };
    const onHide = () => {
      if (activeEndpoint() === owner) postState(idleState(owner.state));
    };
    globalThis.addEventListener('message', onMessage);
    globalThis.addEventListener('pagehide', onHide);
    return () => {
      globalThis.removeEventListener('message', onMessage);
      globalThis.removeEventListener('pagehide', onHide);
      const wasActive = activeEndpoint() === owner;
      if (endpoints[scope] === owner) delete endpoints[scope];
      if (wasActive)
        postState(activeEndpoint()?.state ?? idleState(owner.state));
    };
  }, [enabled, scope]);

  const { stage, progress, current, selected, lang, requestId, errorKind } =
    state;
  useLayoutEffect(() => {
    if (enabled && activeEndpoint() === endpoint.current)
      postState(endpoint.current.state);
  }, [current, enabled, errorKind, lang, progress, requestId, selected, stage]);
}
