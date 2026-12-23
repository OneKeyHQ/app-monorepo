import type {
  EIntercomRoutes,
  IIntercomSupportRoute,
} from '@onekeyhq/shared/src/routes/intercom';

// The support panel at the bottom right of a wide window (see SupportPanel).
// Only this state is part of the app's start; the panel loads when it opens.
export type ISupportPanel = {
  // One opening: the pages inside live from here until the panel is gone.
  id: number;
  // What was asked for last. An open panel goes there.
  request: { screen: EIntercomRoutes; params: IIntercomSupportRoute };
  // False while the panel plays its exit.
  open: boolean;
};

let panel: ISupportPanel | undefined;
let lastId = 0;
const listeners = new Set<() => void>();

function setPanel(next: ISupportPanel | undefined) {
  panel = next;
  listeners.forEach((listener) => listener());
}

export const getSupportPanel = () => panel;

export const isSupportPanelOpen = () => !!panel?.open;

export const SUPPORT_PANEL_ID = 'support-panel';

// The desktop app gets its shortcuts from the system, not as key events that
// the panel could stop. Those for the page in front ask this first.
export const isSupportPanelFocused = () =>
  !!document.activeElement?.closest(`#${SUPPORT_PANEL_ID}`);

export function subscribeToSupportPanel(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function openSupportPanel(request: ISupportPanel['request']) {
  // Never a second panel. One that is closing, or shows another user's
  // conversations, has nothing to keep and starts anew.
  if (!panel?.open || panel.request.params.userId !== request.params.userId)
    lastId += 1;
  setPanel({ id: lastId, request, open: true });
}

export function closeSupportPanel() {
  if (panel?.open) setPanel({ ...panel, open: false });
}

export function removeSupportPanel(id: number) {
  if (panel?.id === id && !panel.open) setPanel(undefined);
}
