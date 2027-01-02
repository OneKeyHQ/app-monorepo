import { StackActions } from '@react-navigation/native';

import { rootNavigationRef } from '@onekeyhq/components';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalRoutes, ERootRoutes } from '@onekeyhq/shared/src/routes';
import { EIntercomRoutes } from '@onekeyhq/shared/src/routes/intercom';
import type { IIntercomSupportRoute } from '@onekeyhq/shared/src/routes/intercom';

import { recordRecentFeature } from '../../RecentFeatures/utils/recordRecentFeature';

import { isSupportPanelOpen, openSupportPanel } from './supportPanel';

// The desktop app, the web app and the extension in a full tab, from the width
// at which the app takes its desktop layout ($gtMd). Phones, tablets, the
// extension's popup and side panel, and narrower windows show a page.
function hasRoomForPanel() {
  const { isDesktop, isExtensionUiExpandTab, isWeb, isWebMobile } = platformEnv;
  const matches = (query: string) => globalThis.matchMedia(query).matches;
  // A tablet browser that requests the desktop site sends a desktop user agent.
  // Its primary pointer still tells that it is a tablet.
  const isWebOnComputer =
    isWeb && !isWebMobile && !matches('(pointer: coarse)');
  return (
    !!(isDesktop || isExtensionUiExpandTab || isWebOnComputer) &&
    matches('(min-width: 768px)')
  );
}

function isSupportPageOnTop() {
  const state = rootNavigationRef.current?.getRootState();
  const current = state?.routes[state.index];
  const currentModal = current?.state;
  // A partial (rehydrated) stack state without an index focuses its last route.
  const focusedModal =
    currentModal?.routes[currentModal.index ?? currentModal.routes.length - 1];
  return (
    current?.name === ERootRoutes.Modal &&
    (focusedModal?.name === EModalRoutes.IntercomModal ||
      (!!current.params &&
        'screen' in current.params &&
        current.params.screen === EModalRoutes.IntercomModal))
  );
}

// Support that is already open keeps its form when the window's width changes.
export function opensSupportInPanel() {
  return isSupportPanelOpen() || (hasRoomForPanel() && !isSupportPageOnTop());
}

export function presentIntercomSupportUi(
  params: IIntercomSupportRoute,
  {
    hasUnread = false,
    // What the caller went by before support was ready to show.
    inPanel = opensSupportInPanel(),
  }: { hasUnread?: boolean; inPanel?: boolean } = {},
) {
  const navigation = rootNavigationRef.current;
  if (!navigation?.isReady()) return false;
  // A targeted conversation wins; otherwise unread replies open the message
  // list directly instead of the support home.
  let screen = EIntercomRoutes.Home;
  let selectedBranch: 'rn-conversation' | 'rn-messages' | 'rn-home' = 'rn-home';
  if (params.conversationId) {
    screen = EIntercomRoutes.Conversation;
    selectedBranch = 'rn-conversation';
  } else if (hasUnread) {
    screen = EIntercomRoutes.Messages;
    selectedBranch = 'rn-messages';
  }
  const modalParams = {
    screen: EModalRoutes.IntercomModal,
    params: { screen, params },
  };
  if (inPanel || isSupportPanelOpen()) {
    openSupportPanel({ screen, params });
    // The panel is not a page, so navigation does not show its opening.
    recordRecentFeature('support');
  } else if (isSupportPageOnTop()) {
    navigation.navigate({
      name: ERootRoutes.Modal,
      params: modalParams,
      pop: true,
    });
  } else {
    // Keep the caller's modal (including a mandatory update) underneath
    // support so closing the conversation cannot dismiss its guard.
    navigation.dispatch({
      ...StackActions.push(ERootRoutes.Modal, modalParams),
      target: navigation.getRootState().key,
    });
  }
  defaultLogger.notification.support.supportReplyBranch({
    conversationId: params.conversationId,
    selectedBranch,
  });
  return true;
}
